/**
 * Walk the journey the business is about to launch, end to end.
 *
 * scripts/verify-lifecycle.mts proves the two money journeys — a ride and a
 * delivery — and creates its driver already APPROVED and ONLINE. It therefore
 * skips the whole of onboarding. Meanwhile the suite proves every onboarding
 * piece in isolation: the upload rules, the approval gate, readUploads, the
 * payout arithmetic. What nothing proved is the chain between them.
 *
 * That gap is where a field name that does not match, or a relation nobody
 * selected, passes every unit test and then fails in front of a real driver. So
 * this walks it:
 *
 *   sign up → refused for having no documents → upload → approved →
 *   go online → complete a trip → be owed money → be paid
 *
 * Through the REAL ROUTE HANDLERS wherever one exists, against a real
 * PostgreSQL, because a script that writes the rows itself proves only that the
 * database accepts rows.
 *
 * WHAT IS STUBBED, AND WHY ONLY THIS. Supabase Storage is not available here, so
 * the storage seam stands in for the bucket. The bucket's own policies — who may
 * upload, who may read — are proved separately against a real PostgreSQL by
 * `npm run verify:rls`, including that an applicant cannot read another's
 * document. This script is about whether the domain composes, not about whether
 * the policies are right.
 *
 *   ALLOW_MOCK_DATA=true DATABASE_URL=postgresql://... npx tsx scripts/verify-onboarding.mts
 */

import { randomUUID } from "node:crypto";
import { assertFixtureDatabase } from "./fixture-target";

if (process.env.ALLOW_MOCK_DATA !== "true") {
  console.error("Refusing to run: set ALLOW_MOCK_DATA=true. This script creates fabricated accounts.");
  process.exit(1);
}
if (process.env.NODE_ENV === "production") {
  console.error("Refusing to run with NODE_ENV=production.");
  process.exit(1);
}
assertFixtureDatabase();

/**
 * ADMIN_REQUIRE_AUTH is set deliberately. Without it `isPublicAdminAllowed()`
 * opens the admin routes to everybody when Supabase is absent, and every
 * assertion about the operator guard below would be about nothing.
 */
Object.assign(process.env, {
  NODE_ENV: process.env.NODE_ENV || "test",
  ENTERPRISE_DEMO: "true",
  ADMIN_REQUIRE_AUTH: "true",
  NOWWW_DRIVER_KEEP_RATE: process.env.NOWWW_DRIVER_KEEP_RATE || "0.8",
});
delete process.env.VERCEL_ENV;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** The bucket. Only objects this script says arrived are readable. */
const stored = new Set<string>();
Object.assign(globalThis, {
  nowwwOnboardingStorage: async () => ({
    signedReadUrl: async (path: string) => (stored.has(path) ? `https://storage.invalid/${path}?token=t` : null),
    exists: async (path: string) => stored.has(path),
  }),
});

const { prisma } = await import("../lib/prisma");
const ledger = await import("../lib/ledger");
const payouts = await import("../lib/payouts");
const { DRIVER_DOC_CHECKLIST } = await import("../lib/onboarding");

const target = await import("../app/api/onboarding/documents/target/route");
const documents = await import("../app/api/onboarding/documents/route");
const approvals = await import("../app/api/admin/approvals/route");
const operatorDocs = await import("../app/api/admin/approvals/documents/route");
const driverMe = await import("../app/api/drivers/me/route");
const payoutsRoute = await import("../app/api/admin/payouts/route");

const run = randomUUID().slice(0, 8);
const tag = `onboarding-${run}`;
let passed = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}
const eq = (name: string, actual: unknown, expected: unknown) =>
  check(name, actual === expected, `expected ${String(expected)}, got ${String(actual)}`);

const created = { users: [] as string[], bookings: [] as string[], payouts: [] as string[] };

async function makeUser(role: "USER" | "DRIVER" | "ADMIN", label: string, supabaseId?: string) {
  const user = await prisma.user.create({
    data: {
      email: `${tag}-${label}@test.invalid`,
      phone: `+2798${String(Date.now()).slice(-7)}${created.users.length}`,
      name: `${label} Tester`,
      role,
      supabaseId: supabaseId ?? null,
    },
  });
  created.users.push(user.id);
  return user;
}

async function cleanup() {
  try {
    await prisma.payout.deleteMany({ where: { reference: { in: created.payouts } } });
    await prisma.onboardingDocument.deleteMany({ where: { userId: { in: created.users } } });
    await prisma.ledgerEntry.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.bookingEvent.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.dispatchOffer.deleteMany({ where: { bookingId: { in: created.bookings } } });
    await prisma.notificationDelivery.deleteMany({ where: { notification: { userId: { in: created.users } } } });
    await prisma.notification.deleteMany({ where: { userId: { in: created.users } } });
    await prisma.booking.deleteMany({ where: { id: { in: created.bookings } } });
    await prisma.driver.deleteMany({ where: { userId: { in: created.users } } });
    await prisma.user.deleteMany({ where: { id: { in: created.users } } });
  } catch (e) {
    console.error("cleanup failed:", e);
  }
}

const asUser = (id: string) => ({ "content-type": "application/json", "x-nowww-user-id": id });
const post = (path: string, who: string, body: unknown) =>
  new Request(`https://nowww.invalid${path}`, { method: "POST", headers: asUser(who), body: JSON.stringify(body) });
const patch = (path: string, who: string, body: unknown) =>
  new Request(`https://nowww.invalid${path}`, { method: "PATCH", headers: asUser(who), body: JSON.stringify(body) });
const get = (path: string, who: string) =>
  new Request(`https://nowww.invalid${path}`, { headers: { "x-nowww-user-id": who } });

try {
  console.log(`\nNOWWW onboarding journey · run ${run}\n`);
  console.log("A General, from sign-up to paid");

  const supabaseId = randomUUID();
  const operator = await makeUser("ADMIN", "operator");
  const applicant = await makeUser("DRIVER", "applicant", supabaseId);
  const customer = await makeUser("USER", "customer");

  const driver = await prisma.driver.create({
    data: {
      userId: applicant.id,
      vehicle: "Toyota Corolla 2019 White",
      plate: `NX${run.slice(0, 5).toUpperCase()}`,
      vehicleMake: "Toyota", vehicleModel: "Corolla", vehicleYear: 2019, vehicleColour: "White",
      approvalStatus: "SUBMITTED",
      status: "OFFLINE",
    },
  });

  // ---- nothing works before an operator says so ---------------------------
  const preOnline = await driverMe.PATCH(patch("/api/drivers/me", applicant.id, {
    status: "ONLINE", currentLat: -29.85, currentLng: 31.02, accuracy: 10,
  }));
  check("an unapproved General cannot go online", preOnline.status !== 200, `status ${preOnline.status}`);

  // ---- and cannot be approved on nothing ----------------------------------
  const blocked = await approvals.POST(post("/api/admin/approvals", operator.id, {
    actor: "DRIVER", id: driver.id, action: "approve",
  }));
  eq("and cannot be approved with no documents", blocked.status, 409);
  const blockedBody = await blocked.json();
  eq("the refusal names every required document", (blockedBody.missingRequired ?? []).length, 4);
  eq("and the account is untouched", (await prisma.driver.findUnique({ where: { id: driver.id } }))?.approvalStatus, "SUBMITTED");

  // ---- upload, through the routes an applicant actually uses --------------
  const required = DRIVER_DOC_CHECKLIST.filter((d) => d.required).map((d) => d.id);

  // The first one, step by step, to assert the seams the others then reuse.
  const firstTarget = await target.POST(post("/api/onboarding/documents/target", applicant.id, {
    kind: required[0], contentType: "image/jpeg", sizeBytes: 2048,
  }));
  eq("the applicant is issued a path", firstTarget.status, 200);
  const firstPath = (await firstTarget.json()).storagePath as string;
  check("prefixed with the auth id, not our account id", firstPath.startsWith(`${supabaseId}/`), firstPath);
  check("and never with the account id", !firstPath.includes(applicant.id), firstPath);

  // Reported without ever arriving: the check that stops a checklist being
  // completed by assertion.
  const phantom = await documents.POST(post("/api/onboarding/documents", applicant.id, {
    kind: required[0], contentType: "image/jpeg", sizeBytes: 2048, storagePath: firstPath,
  }));
  eq("an upload that never arrived is not recorded", phantom.status, 409);
  eq("and wrote no row", await prisma.onboardingDocument.count({ where: { userId: applicant.id } }), 0);

  for (const kind of required) {
    const issued = await target.POST(post("/api/onboarding/documents/target", applicant.id, {
      kind, contentType: "image/jpeg", sizeBytes: 2048,
    }));
    const path = (await issued.json()).storagePath as string;
    stored.add(path);
    const recorded = await documents.POST(post("/api/onboarding/documents", applicant.id, {
      kind, contentType: "image/jpeg", sizeBytes: 2048, storagePath: path, originalName: `${kind}.jpg`,
    }));
    if (recorded.status !== 201) {
      check(`recording ${kind}`, false, `status ${recorded.status}: ${JSON.stringify(await recorded.json())}`);
    }
  }
  eq("every required document is recorded", await prisma.onboardingDocument.count({ where: { userId: applicant.id } }), required.length);

  const own = await documents.GET(get("/api/onboarding/documents", applicant.id));
  const ownBody = await own.json();
  eq("the applicant's own checklist reports nothing outstanding", (ownBody.outstanding ?? []).length, 0);

  // ---- the operator can see what they are about to approve ----------------
  const visible = await operatorDocs.GET(get(`/api/admin/approvals/documents?actor=DRIVER&id=${driver.id}`, operator.id));
  const visibleBody = await visible.json();
  eq("the operator sees every uploaded document", (visibleBody.documents ?? []).length, required.length);
  check("with a live link for each", (visibleBody.documents ?? []).every((d: { url: string | null }) => Boolean(d.url)));
  eq("and nothing is reported missing", (visibleBody.missingRequired ?? []).length, 0);

  // ---- now the gate opens -------------------------------------------------
  const approved = await approvals.POST(post("/api/admin/approvals", operator.id, {
    actor: "DRIVER", id: driver.id, action: "approve",
  }));
  eq("the same approval now succeeds", approved.status, 200);
  eq("and the account is approved", (await prisma.driver.findUnique({ where: { id: driver.id } }))?.approvalStatus, "APPROVED");
  const note = (await prisma.driver.findUnique({ where: { id: driver.id } }))?.approvalNote;
  check("without an override note, because nothing was overridden", !note || !note.startsWith("APPROVED WITHOUT DOCUMENTS"), String(note));

  const online = await driverMe.PATCH(patch("/api/drivers/me", applicant.id, {
    status: "ONLINE", currentLat: -29.85, currentLng: 31.02, accuracy: 10,
  }));
  eq("an approved General can go online", online.status, 200);

  // ---- a completed trip, and the money it owes ---------------------------
  const ride = await prisma.booking.create({
    data: {
      userId: customer.id, type: "RIDE", status: "COMPLETED", paymentStatus: "PAID",
      total: 150, totalCents: 15_000, currency: "zar", fulfillment: "delivery",
      merchantStatus: "PENDING", driverId: driver.id,
      pickup: { address: "Pickup", lat: -29.85, lng: 31.02 },
      dropoff: { address: "Dropoff", lat: -29.86, lng: 31.03 },
    },
  });
  created.bookings.push(ride.id);
  await ledger.postSettlement(ride.id);
  await ledger.postCompletion(ride.id, driver.id);

  const owed = await payouts.owedToDriver(driver.id);
  eq("the General is owed their share of the fare", owed.owedCents, ledger.driverShareCents(15_000));
  eq("all of it is ready to pay", owed.readyCents, owed.owedCents);
  eq("and none of it has been paid", owed.paidCents, 0);

  // ---- the payout queue sees them ----------------------------------------
  const queue = await payoutsRoute.GET(get("/api/admin/payouts", operator.id));
  const queueBody = await queue.json();
  const row = (queueBody.parties ?? []).find((p: { actor: string; id: string }) => p.actor === "DRIVER" && p.id === driver.id);
  check("the payout queue lists the General", Boolean(row), "not in the queue");
  eq("with the same figure the ledger reports", row?.balance?.readyCents, owed.owedCents);
  eq("and no bank letter on file yet", row?.bankLetterAt, null);

  // A bank letter, through the same upload path.
  const letterTarget = await target.POST(post("/api/onboarding/documents/target", applicant.id, {
    kind: "bank", contentType: "application/pdf", sizeBytes: 4096,
  }));
  const letterPath = (await letterTarget.json()).storagePath as string;
  stored.add(letterPath);
  await documents.POST(post("/api/onboarding/documents", applicant.id, {
    kind: "bank", contentType: "application/pdf", sizeBytes: 4096, storagePath: letterPath, originalName: "letter.pdf",
  }));

  const withLetter = await payoutsRoute.GET(get("/api/admin/payouts", operator.id));
  const letterRow = ((await withLetter.json()).parties ?? []).find((p: { id: string }) => p.id === driver.id);
  check("once a bank letter is uploaded the payout card can see it", Boolean(letterRow?.bankLetterAt), String(letterRow?.bankLetterAt));

  const onlyBank = await operatorDocs.GET(get(`/api/admin/approvals/documents?actor=DRIVER&id=${driver.id}&kind=bank`, operator.id));
  const onlyBankBody = await onlyBank.json();
  eq("and the operator can open that letter alone", (onlyBankBody.documents ?? []).length, 1);
  eq("without signing links to their licence", (onlyBankBody.documents ?? [])[0]?.kind, "bank");

  // ---- paying them -------------------------------------------------------
  const reference = `${tag}-eft-1`;
  const paid = await payoutsRoute.POST(post("/api/admin/payouts", operator.id, {
    actor: "DRIVER", id: driver.id, amountCents: owed.readyCents, rail: "MANUAL", reference, note: "Weekly run",
  }));
  created.payouts.push(reference);
  eq("an operator can record the payment", paid.status, 201);

  const settled = await payouts.owedToDriver(driver.id);
  eq("and the General is no longer owed it", settled.owedCents, 0);
  eq("it is recorded as paid", settled.paidCents, owed.owedCents);

  // Paying more than is ready must still be refused at the end of all this.
  const over = await payoutsRoute.POST(post("/api/admin/payouts", operator.id, {
    actor: "DRIVER", id: driver.id, amountCents: 5_000, rail: "MANUAL", reference: `${tag}-eft-2`,
  }));
  eq("and cannot be paid twice", over.status, 409);

  // ---- and the books still balance ---------------------------------------
  eq("the booking ledger still sums to zero", await ledger.bookingLedgerBalance(ride.id), 0);
} catch (error) {
  failures.push(`threw: ${error instanceof Error ? error.stack || error.message : String(error)}`);
  console.error("\nUnhandled failure:", error);
} finally {
  await cleanup();
  await prisma.$disconnect();
}

console.log(`\n${passed} checks passed, ${failures.length} failed`);
if (failures.length) {
  console.log("Failed:\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log("The onboarding journey completed against a real database. Fixtures were removed.");
