import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdminApi, getAdminSession } from "@/lib/auth/admin";
import { enforceShared } from "@/lib/rate-limit-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (value: unknown, status = 200) => NextResponse.json(value, {
  status, headers: { "Cache-Control": "private, no-store" },
});
const ID = /^[a-zA-Z0-9_-]{1,100}$/;
const REF = /^[a-zA-Z0-9:_./-]{8,130}$/;
const HASH = /^[0-9a-f]{64}$/;
const sources = ["FIAT_CONVERSION", "TREASURY_PREFUND"] as const;

/**
 * This admin API records human-reviewed evidence; it does NOT independently
 * verify a bank credit or convert USDC. The 2-person approval records must
 * follow separate inspection of original bank/off-ramp evidence. Never use
 * a blockchain receipt as evidence that spendable ZAR exists.
 */
export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const rows = await prisma.x402MainnetFiatCoverage.findMany({
    take: 100, orderBy: { createdAt: "desc" },
    select: {
      id: true, intentId: true, coveredCents: true, source: true,
      fundingReference: true, evidenceSha256: true,
      verifiedBy: true, verifiedAt: true,
      approvedBy: true, approvedAt: true,
      revokedAt: true, revokedBy: true, revocationReason: true,
    },
  });
  return reply({ rows, notice:
    "Review independent bank or off-ramp evidence before second-person approval. Attestation does not move or refund money." });
}
type Submitted = {
  action?: string; intentId?: string; coverageId?: string;
  source?: string; fundingReference?: string;
  evidenceSha256?: string; reason?: string;
};
export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const origin = req.headers.get("origin");
  if (!origin || origin !== new URL(req.url).origin)
    return reply({ error: "Same-origin operator action required." }, 403);
  const session = await getAdminSession(req);
  const operator = session.email?.toLowerCase().trim();
  if (!operator || operator.length > 120)
    return reply({ error: "Verified operator session required." }, 401);
  const limited = await enforceShared(req, "checkout", "fiat-coverage:" + operator,
    "Too many funding evidence requests.");
  if (limited) return limited;
  let input: Submitted;
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw, "utf8") > 1024) return reply({ error: "Request too large." }, 413);
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data))
      return reply({ error: "Invalid data." }, 400);
    input = data as Submitted;
  } catch { return reply({ error: "Invalid JSON." }, 400); }

  if (input.action === "RECORD") {
    if (!input.intentId || !ID.test(input.intentId) ||
        !input.source || !sources.includes(input.source as typeof sources[number]) ||
        !input.fundingReference || !REF.test(input.fundingReference) ||
        !input.evidenceSha256 || !HASH.test(input.evidenceSha256))
      return reply({ error: "Original intent and funding evidence reference required." }, 400);
    try {
      const result = await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT "id" FROM "X402MainnetIntent" WHERE "id" = ${input.intentId} FOR UPDATE`;
        const intent = await tx.x402MainnetIntent.findUnique({
          where: { id: input.intentId }, include: { fiatCoverage: true },
        });
        if (!intent || intent.status !== "PAID" || intent.fiatCoverage ||
            !intent.settlementReceipt || !intent.transaction || !intent.proofDigest)
          throw new Error("Original independently settled receipt required. An existing attestation cannot be replaced.");
        const receipt = intent.settlementReceipt;
        if (!receipt || typeof receipt !== "object" || Array.isArray(receipt) ||
            (receipt as Record<string,unknown>).independentlyVerified !== true)
          throw new Error("Authoritative original chain receipt not verified.");
        const funding = await tx.x402MainnetFiatCoverage.create({ data: {
          intentId: intent.id, coveredCents: intent.amountCents,
          source: input.source!, fundingReference: input.fundingReference!,
          evidenceSha256: input.evidenceSha256!, verifiedBy: operator,
        } });
        await tx.x402MainnetEvent.create({ data: {
          intentId: intent.id, eventKey: "fiat:recorded:" + funding.id,
          fromState: "PAID", toState: "PAID", actor: operator,
          evidence: { source: funding.source, evidenceSha256: funding.evidenceSha256,
            amountCents: funding.coveredCents, fundingReference: funding.fundingReference },
        } });
        return funding;
      }, { maxWait: 10_000, timeout: 15_000 });
      return reply({ id: result.id, status: "AWAITING_SECOND_PERSON", coveredCents: result.coveredCents }, 201);
    } catch { return reply({ error: "Evidence could not be recorded. Review original settlement and source uniqueness." }, 409); }
  }

  if (!input.coverageId || !ID.test(input.coverageId))
    return reply({ error: "Existing coverage ID required." }, 400);
  if (input.action !== "APPROVE" && input.action !== "REVOKE")
    return reply({ error: "RECORD, APPROVE or REVOKE is required." }, 400);
  if (input.action === "REVOKE" && (!input.reason || input.reason.trim().length < 12 || input.reason.length > 400))
    return reply({ error: "Provide a concrete revocation reason." }, 400);

  try {
    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "X402MainnetFiatCoverage" WHERE "id" = ${input.coverageId} FOR UPDATE`;
      const item = await tx.x402MainnetFiatCoverage.findUnique({
        where: { id: input.coverageId },
        include: { intent: { select: { status: true } } },
      });
      if (!item || item.intent.status !== "PAID")
        throw new Error("Original payment cannot support liquidity approval.");
      if (input.action === "APPROVE") {
        if (item.approvedAt || item.revokedAt || item.verifiedBy === operator)
          throw new Error("A different independent operator must approve unchanged evidence.");
        const approved = await tx.x402MainnetFiatCoverage.update({
          where: { id: item.id }, data: { approvedBy: operator, approvedAt: new Date() },
        });
        await tx.x402MainnetEvent.create({ data: {
          intentId: item.intentId, eventKey: "fiat:approved:" + item.id,
          fromState: "PAID", toState: "PAID", actor: operator,
          evidence: { coverageId: item.id, fundingReference: item.fundingReference },
        } });
        return { id: approved.id, status: "APPROVED" };
      }
      if (!item.approvedAt || item.revokedAt)
        throw new Error("Only an existing approval may be revoked.");
      const updated = await tx.x402MainnetFiatCoverage.update({
        where: { id: item.id }, data: {
          revokedBy: operator, revokedAt: new Date(),
          revocationReason: input.reason!.trim(),
        },
      });
      await tx.x402MainnetEvent.create({ data: {
        intentId: item.intentId, eventKey: "fiat:revoked:" + item.id,
        fromState: "PAID", toState: "PAID", actor: operator,
        evidence: { coverageId: item.id, reason: updated.revocationReason },
      } });
      return { id: updated.id, status: "REVOKED" };
    }, { maxWait: 10_000, timeout: 15_000 });
    return reply(result);
  } catch {
    return reply({ error: "Attestation state changed or operator approval is not authorised." }, 409);
  }
}
