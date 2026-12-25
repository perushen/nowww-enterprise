import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Query = { where: { vendorId: string; status?: unknown; createdAt?: unknown; paymentStatus?: string|{notIn:string[]} }; take?: number };
const merchant = { id: "store", services: ["BEAUTY"], _count: { products: 5 } };
const queries: Query[] = [];
const oldActive = { id: "old", type: "GROCERY", status: "IN_PROGRESS", paymentStatus: "PAID", total: 50 };
const prismaBooking: Record<string, (q: Query) => Promise<unknown>> = {
  findMany: async (q: Query) => { queries.push(q); return q.where.status ? [oldActive] : [oldActive, {id: "recent", total: 10}]; },
  count: async (q: Query) => { queries.push(q); return 87; },
  aggregate: async (q: Query) => { queries.push(q); return {_sum: {total: 4567.89}}; },
};
Object.assign(globalThis, { prisma: {
  user: { findUnique: async ({where}: {where: {id: string}}) => where.id === "merchant" ? {id: "merchant", role: "VENDOR"} : where.id === "customer" ? {id: "customer", role: "USER"} : null },
  vendor: { findUnique: async ({where}: {where: {userId: string}}) => { assert.equal(where.userId, "merchant"); return merchant; } },
  booking: prismaBooking,
}});
const {GET} = await import("../app/api/vendors/me/route");
const request = (actor?: string) => new Request("https://nowww.invalid/api/vendors/me", {headers: actor ? {"x-nowww-user-id": actor} : {}});

test("merchant dashboard rejects anonymous and customer identities before reading store data", async () => {
  assert.equal((await GET(request())).status, 401);
  assert.equal((await GET(request("customer"))).status, 403);
  assert.equal(queries.length, 0);
});
test("merchant metrics cover the complete week while active orders survive age and service changes", async () => {
  const response = await GET(request("merchant"));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.metrics.weekDemand, 87, "not the capped display list");
  assert.equal(data.metrics.weekGmvPaid, 4567.89);
  assert.deepEqual(data.recentDemand.map((row: {id: string}) => row.id), ["old", "recent"]);
  assert.ok(queries.every(q => q.where.vendorId === "store"), "all queries must be tenant scoped");
  const active = queries.find(q => q.where.status)!;
  assert.equal(active.where.createdAt, undefined, "old unresolved orders remain actionable");
  assert.equal("type" in active.where, false, "changed store services must not hide accepted orders");
  const aggregate = queries.find(q => q.where.paymentStatus==="PAID")!;
  assert.deepEqual(active.where.paymentStatus,{notIn:["TEST_PAID","TEST_REFUNDED"]});
  assert.ok(queries.filter(q=>typeof q.where.paymentStatus==="object").length>=3);
  assert.equal(aggregate.where.paymentStatus, "PAID");
  assert.equal(aggregate.take, undefined, "weekly totals must not be page limited");
});

test("a store's order list carries what was ordered, never the customer's address, route or payment session", async () => {
  const leaky = {
    id: "leaky", type: "GROCERY", status: "PENDING", paymentStatus: "PAID", total: 99,
    dropoff: { address: "12 Seaview Road, Umkomaas", lat: -30.2, lng: 30.8 },
    aiAgentLog: { fulfillment: "delivery", items: [{ name: "Milk", quantity: 2, unitCents: 2000 }], route: { geometry: { coordinates: [[30.8, -30.2]] } }, sessionId: "cs_secret" },
  };
  const before = prismaBooking.findMany;
  // The route asks for no drop-off; a row that still had one must not pass it on either.
  prismaBooking.findMany = async (q: Query) => { queries.push(q); return [leaky]; };
  try {
    const data = await (await GET(request("merchant"))).json();
    const row = data.recentDemand.find((r: { id: string }) => r.id === "leaky");
    assert.deepEqual(row.aiAgentLog, { fulfillment: "delivery", items: [{ name: "Milk", quantity: 2 }] });
    const select = (queries.at(-1) as unknown as { select?: Record<string, unknown> }).select;
    assert.equal(select?.dropoff, undefined, "the drop-off is still being read for the store");
    for (const secret of ["cs_secret", "coordinates", "unitCents"]) assert.equal(JSON.stringify(row).includes(secret), false, secret);
  } finally { prismaBooking.findMany = before; }
});

test("the store's console offers Accept only on an order still waiting for it", async () => {
  // A cancelled order paid late (refund pending) is PAID with merchantStatus
  // PENDING; the console offered Accept & prepare on it, which the server refuses.
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../app/merchant/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /d\.paymentStatus === "PAID" && d\.merchantStatus === "PENDING" && \(/);
  assert.match(page, /\{waitingForMerchant\(d\) && \(/);
});

test("terminal test receipt rows are not passed to a merchant even if read adapter returns them",async()=>{
 const old=prismaBooking.findMany;
 prismaBooking.findMany=async(q:Query)=>{queries.push(q);return [oldActive,{...oldActive,id:"sim",paymentStatus:"TEST_PAID"},{...oldActive,id:"refund",paymentStatus:"TEST_REFUNDED"}]};
 try{const data=await(await GET(request("merchant"))).json();assert.deepEqual(data.recentDemand.map((x:{id:string})=>x.id),["old"]);}finally{prismaBooking.findMany=old;}
});
