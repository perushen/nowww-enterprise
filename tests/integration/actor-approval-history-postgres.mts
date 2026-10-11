import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Prisma } from "@prisma/client";
import { applyActorApproval, type ApprovalActor } from "../../lib/actor-approval";

const database = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname), "Only a disposable local database is allowed");
assert.equal(database.pathname, "/nowww_ci", "Integration database must be nowww_ci");
const { prisma } = await import("../../lib/prisma");
after(async () => { await prisma.$disconnect(); });

async function fixture(actor: ApprovalActor, run: (id: string) => Promise<void>) {
  const key = randomUUID();
  const user = await prisma.user.create({ data: { name: "Synthetic approval subject", email: `${key}@example.invalid`, phone: `approval-${key}` } });
  let id = "";
  try {
    id = actor === "MERCHANT"
      ? (await prisma.vendor.create({ data: { userId: user.id, businessName: "Synthetic approval fixture", services: ["GROCERY"] } })).id
      : (await prisma.driver.create({ data: { userId: user.id, vehicle: "Synthetic vehicle" } })).id;
    await run(id);
  } finally {
    if (id) {
      if (actor === "MERCHANT") await prisma.vendor.delete({where:{id}});
      else await prisma.driver.delete({where:{id}});
    }
    await prisma.user.delete({where:{id:user.id}});
    // Append-only synthetic history intentionally remains until this entire
    // disposable database is discarded; it must not cascade with the subject.
  }
}
const decide = (actor: ApprovalActor, id: string, action: string, next: "APPROVED" | "SUSPENDED") =>
  prisma.$transaction(tx => applyActorApproval(tx, {actor,id,action,next,note:"Synthetic offline evidence checked",override:true,operator:"fixture-operator@example.invalid"}));

function afterDriverRead(tx: Prisma.TransactionClient, hook: () => Promise<void>) {
  return new Proxy(tx, { get(target, key) {
    if (key !== "driver") return Reflect.get(target,key);
    return new Proxy(target.driver, { get(model, method) {
      if (method !== "findUnique") return Reflect.get(model,method);
      return async (args: Prisma.DriverFindUniqueArgs) => {
        const row = await model.findUnique(args); await hook(); return row;
      };
    } });
  } });
}

for (const actor of ["MERCHANT", "DRIVER"] as const) {
  test(`${actor}: real database retains approval/override after suspension, reinstatement and profile deletion`, async () => {
    let subject = "";
    await fixture(actor, async id => {
      subject = id;
      for (const [action,next] of [["approve","APPROVED"],["suspend","SUSPENDED"],["reinstate","APPROVED"]] as const) {
        assert.equal((await decide(actor,id,action,next)).error,undefined);
      }
      const rows = await prisma.actorApprovalDecision.findMany({where:{actor,actorId:id},orderBy:{createdAt:"asc"}});
      assert.equal(rows.length,3); assert.match(rows[0].note!,/APPROVED WITHOUT DOCUMENTS/);
      assert.deepEqual(rows.map(r => [r.previousStatus,r.nextStatus]),[["SUBMITTED","APPROVED"],["APPROVED","SUSPENDED"],["SUSPENDED","APPROVED"]]);
    });
    assert.equal(await prisma.actorApprovalDecision.count({where:{actor,actorId:subject}}),3);
  });
  test(`${actor}: database audit constraint failure rolls back the actor update`, async () => fixture(actor, async id => {
    await assert.rejects(decide(actor,id,"invalid-action","APPROVED"));
    const row = actor === "MERCHANT" ? await prisma.vendor.findUniqueOrThrow({where:{id}}) : await prisma.driver.findUniqueOrThrow({where:{id}});
    assert.equal(row.approvalStatus,"SUBMITTED");
    assert.equal(await prisma.actorApprovalDecision.count({where:{actor,actorId:id}}),0);
  }));
}

test("database refuses history update, deletion and truncation", async () => {
  const id = randomUUID();
  await prisma.actorApprovalDecision.create({data:{id,actor:"MERCHANT",actorId:`synthetic-${id}`,operator:"fixture-operator",action:"review",previousStatus:"SUBMITTED",nextStatus:"UNDER_REVIEW",evidence:[]}});
  await assert.rejects(prisma.actorApprovalDecision.update({where:{id},data:{note:"erased history"}}),/append-only/);
  await assert.rejects(prisma.actorApprovalDecision.delete({where:{id}}),/append-only/);
  await assert.rejects(prisma.$executeRaw`TRUNCATE TABLE "ActorApprovalDecision"`,/append-only/);
  assert.equal((await prisma.actorApprovalDecision.findUniqueOrThrow({where:{id}})).note,null);
});

test("a client database role with table grants still cannot read or append operator history", async () => {
  const role = `approval_client_${randomUUID().replaceAll("-", "")}`;
  // Identifier is generated locally from UUID hex, never request/provider data.
  try {
    await prisma.$executeRawUnsafe(`CREATE ROLE "${role}" NOLOGIN`);
    await prisma.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO "${role}"`);
    await prisma.$executeRawUnsafe(`GRANT SELECT, INSERT ON "ActorApprovalDecision" TO "${role}"`);
    const rows = await prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE "${role}"`);
      return tx.actorApprovalDecision.findMany();
    });
    assert.deepEqual(rows,[]);
    await assert.rejects(prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE "${role}"`);
      await tx.actorApprovalDecision.create({data:{actor:"DRIVER",actorId:"forged",operator:"forged",action:"approve",previousStatus:"SUBMITTED",nextStatus:"APPROVED",evidence:[]}});
    }),/row-level security/);
  } finally {
    await prisma.$executeRawUnsafe(`DROP OWNED BY "${role}"`);
    await prisma.$executeRawUnsafe(`DROP ROLE "${role}"`);
  }
});

test("overlapping administrator snapshots permit exactly one versioned decision", async () => fixture("DRIVER", async id => {
  let arrivals = 0;
  let release!: () => void;
  const barrier = new Promise<void>(resolve => {release = resolve;});
  const timer = setTimeout(release,5000);
  const read = async () => { if (++arrivals === 2) release(); await barrier; };
  let results;
  try {
    results = await Promise.all([
      ["approve","APPROVED"], ["suspend","SUSPENDED"],
    ].map(([action,next]) => prisma.$transaction(tx => applyActorApproval(afterDriverRead(tx,read), {
      actor:"DRIVER",id,action,next: next as "APPROVED" | "SUSPENDED",note:"Synthetic offline evidence checked",override:true,operator:"fixture-operator",
    }),{timeout:10000})));
  } finally { clearTimeout(timer); }
  assert.equal(arrivals,2,"Both real transactions must read the same pre-write snapshot");
  const successful = results.filter(r => r.error === undefined);
  const rows = await prisma.actorApprovalDecision.findMany({where:{actor:"DRIVER",actorId:id},orderBy:{createdAt:"asc"}});
  assert.equal(successful.length,1); assert.equal(rows.length,1);
  assert.equal(results.filter(r => r.status === 409).length,1);
  assert.equal(rows[0].previousStatus,"SUBMITTED");
  const driver = await prisma.driver.findUniqueOrThrow({where:{id}});
  assert.equal(driver.approvalStatus,rows.at(-1)!.nextStatus);
}));

test("a real driver BUSY update after the approval read refuses a stale OFFLINE suspension", async () => fixture("DRIVER", async id => {
  await prisma.driver.update({where:{id},data:{approvalStatus:"APPROVED",status:"ONLINE"}});
  const result = await prisma.$transaction(tx => applyActorApproval(afterDriverRead(tx,async () => {
    await prisma.driver.update({where:{id},data:{status:"BUSY"}});
  }), {actor:"DRIVER",id,action:"suspend",next:"SUSPENDED",note:"Synthetic review",override:false,operator:"fixture-operator"}));
  assert.equal(result.status,409);
  const driver = await prisma.driver.findUniqueOrThrow({where:{id}});
  assert.equal(driver.status,"BUSY"); assert.equal(driver.approvalStatus,"APPROVED");
  assert.equal(await prisma.actorApprovalDecision.count({where:{actor:"DRIVER",actorId:id}}),0);
}));
