import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", NOAH_QUOTE_SECRET: "isolated-test-secret-never-used-outside-tests" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
let price = 220;
let available = true;
let writes = 0;
const saved = new Map<string, { id: string; userId: string; status: string }>();
type Line = { id: string; bookingId: string; unitCents: number; quantity: number; lineTotalCents: number; nameSnapshot: string };
const lines = new Map<string, Line>();
let proposalOnly = false;
let priceConfirmed = true;
const product = () => ({ id: "veg", name: "Weekly veg box", price, category: "Grocery", available, priceConfirmed, stockRemaining: null, vendorId: "merchant", vendor: { id: "merchant", businessName: "Test Market", services: ["GROCERY"], proposalOnly } });
Object.assign(globalThis, { prisma: {
  $queryRaw: async () => [],
  inventoryHold: { findUnique: async () => null },
  vendor: { findUnique: async () => ({ id: "merchant", services: ["GROCERY"], proposalOnly, approvalStatus: "APPROVED" }) },
  product: { findMany: async () => available ? [product()] : [], findUnique: async () => available ? product() : null },
  user: { findUnique: async ({where}: {where:{id:string}}) => where.id === "owner" ? {id:"owner",email:"owner@test.invalid",name:"Owner",phone:"1",role:"USER"} : null },
  booking: {
    findUnique: async ({where}: {where:{id:string}}) => saved.get(where.id) || null,
    upsert: async ({where,create}: {where:{id:string};create:{id:string;userId:string}}) => { if (!saved.has(where.id)) { writes++; saved.set(where.id,{...create,status:"PENDING"}); } return saved.get(where.id); },
  },
  orderLine: {
    createMany: async ({data,skipDuplicates}: {data:Line[];skipDuplicates?:boolean}) => {
      let count=0;
      for (const row of data) { if (lines.has(row.id)) { if (skipDuplicates) continue; throw new Error("Unique constraint failed"); } lines.set(row.id,row); count++; }
      return { count };
    },
  },
}});
// The audit trail and ledger are written on real lifecycle moves. These suites
// are not asserting them, so they get inert stubs: without them the resilient
// catch in the production code would fill the output with misleading errors.
Object.assign((globalThis as unknown as { prisma: Record<string, unknown> }).prisma, {
  bookingEvent: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.bookingEvent ?? { create: async () => null },
  ledgerEntry: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.ledgerEntry ?? { createMany: async () => ({ count: 0 }), findMany: async () => [] },
});
let failLineWrite = false;
const testDb = (globalThis as unknown as { prisma: {
  $transaction?: unknown;
  orderLine: { createMany: (args: {data: Line[]; skipDuplicates?: boolean}) => Promise<{count: number}> };
}}).prisma;
const originalLineWrite = testDb.orderLine.createMany;
testDb.orderLine.createMany = async args => {
  if (failLineWrite) throw new Error("Snapshot write failed");
  return originalLineWrite(args);
};
testDb.$transaction = async (fn: (tx: typeof testDb) => Promise<unknown>) => {
  const beforeBookings = new Map(saved);
  const beforeLines = new Map(lines);
  try { return await fn(testDb); }
  catch (error) {
    saved.clear(); for (const [key, row] of beforeBookings) saved.set(key,row);
    lines.clear(); for (const [key, row] of beforeLines) lines.set(key,row);
    throw error;
  }
};
const commerce = await import("../lib/agent-commerce");
const quoteRoute = await import("../app/api/agent/quote/route");
const confirmRoute = await import("../app/api/agent/confirm/route");
const agent = await import("../app/api/agent/order/route");
const request = (body: unknown, actor?: string) => new Request("http://localhost/api/agent/test", {method:"POST",headers:{"content-type":"application/json",...(actor ? {"x-nowww-user-id":actor} : {})},body:JSON.stringify(body)});
test("anonymous users cannot quote or confirm orders",async()=>{
  assert.equal((await quoteRoute.POST(request({items:[{productId:"veg",quantity:1}]}))).status,401);
  assert.equal((await confirmRoute.POST(request({confirmed:true}))).status,401);
  assert.equal(writes,0);
});
test("rejects malformed quantities and duplicate products",()=>{
  for(const quantity of [0,-1,1.5,21,"2",null]) assert.throws(()=>commerce.validateBasket([{productId:"veg",quantity}]));
  assert.throws(()=>commerce.validateBasket([{productId:"veg",quantity:1},{productId:"veg",quantity:1}]));
});
test("prices and names are loaded from catalogue, never client totals",async()=>{
  const q=await commerce.prepareQuote("owner",[{productId:"veg",quantity:2,unitCents:1,total:0}]);
  assert.equal(q.totalCents,44000); assert.equal(q.items[0].name,"Weekly veg box"); assert.equal(writes,0);
});
test("signed quotes reject tampering, wrong owner and expiration",async()=>{
  const q=await commerce.prepareQuote("owner",[{productId:"veg",quantity:1}]);
  const token=commerce.signQuote(q);
  assert.equal(commerce.verifyQuote(token,"owner").totalCents,22000);
  assert.throws(()=>commerce.verifyQuote(token,"other"));
  assert.throws(()=>commerce.verifyQuote(token.slice(0,-5)+"aaaaa","owner"));
  assert.throws(()=>commerce.verifyQuote(commerce.signQuote({...q,expiresAt:0}),"owner"));
});
test("confirmation rejects price changes and unavailable products",async()=>{
  const q=await commerce.prepareQuote("owner",[{productId:"veg",quantity:1}]);
  price=230; await assert.rejects(commerce.confirmQuote(q),/Catalogue changed/);
  price=220; available=false; await assert.rejects(commerce.confirmQuote(q),/no longer available/);
  available=true; assert.equal(writes,0);
});
test("explicit confirmation and configured payments are required",async()=>{
  assert.equal((await confirmRoute.POST(request({},"owner"))).status,400);
  delete process.env.STRIPE_SECRET_KEY;
  assert.equal((await confirmRoute.POST(request({confirmed:true},"owner"))).status,503);
  assert.equal(writes,0);
});
test("duplicate and concurrent confirmation create only one order",async()=>{
  const q=await commerce.prepareQuote("owner",[{productId:"veg",quantity:1}]);
  const results=await Promise.all([commerce.confirmQuote(q),commerce.confirmQuote(q)]);
  assert.equal(results[0]!.id,results[1]!.id); assert.equal(writes,1);
  // The immutable line snapshot is written once, not once per attempt.
  const snapshot=[...lines.values()];
  assert.equal(snapshot.length,1);
  assert.equal(snapshot[0].bookingId,results[0]!.id);
  assert.equal(snapshot[0].unitCents,22000);
  assert.equal(snapshot[0].lineTotalCents,22000);
});
test("Noah returns real catalogue products without creating an order",async()=>{
  const before=writes;
  const response=await agent.POST(request({message:"groceries under R250"}));
  const data=await response.json();
  assert.equal(data.products[0].id,"veg"); assert.equal(data.products[0].priceCents,22000);
  assert.equal(writes,before);
});
test("budget and dietary constraints are respected",async()=>{
  const budget=await (await agent.POST(request({message:"groceries under R100"}))).json();
  assert.equal(budget.products.length,0);
  const dietary=await (await agent.POST(request({message:"gluten-free dinner"}))).json();
  assert.equal(dietary.products.length,0);
});

test("a number after a word ending in r is not a rand budget",async()=>{
  // "for 10" read as R10 once answered "No matching product fits that budget".
  for (const message of ["groceries for 10","veg box after 6","groceries for 300 people"]) {
    const data=await (await agent.POST(request({message}))).json();
    assert.equal(data.products[0]?.id,"veg",message);
  }
  const budget=await (await agent.POST(request({message:"groceries for 10, under R100"}))).json();
  assert.equal(budget.products.length,0,"a real budget stopped counting");
});

test("a ride asked for after groceries is a ride, not the groceries again",async()=>{
  const data=await (await agent.POST(request({message:"I need a ride to the airport",history:[{role:"user",content:"a weekly veg box"}]}))).json();
  assert.equal(data.products.length,0,"the earlier groceries were offered for a ride");
  assert.equal(data.actions[0].type,"RIDE");
  // A follow-up that is not a service still reads the conversation.
  const more=await (await agent.POST(request({message:"the box please",history:[{role:"user",content:"a weekly veg box"}]}))).json();
  assert.equal(more.products[0]?.id,"veg");
});

test("the legacy booking endpoint no longer creates orders at any price",async()=>{
  const legacy=await import("../app/api/bookings/route");
  const before=writes;
  // It used to take `total` from the body, so a customer priced their own order.
  const response=await legacy.POST();
  assert.equal(response.status,405);
  assert.match((await response.json()).error,/reviewed quote/i);
  assert.equal(writes,before,"nothing is written, whatever the caller sends");
});

test("an order snapshot failure rolls back the booking and permits a complete retry", async () => {
  price=220;available=true;
  const q=await commerce.prepareQuote("owner",[{productId:"veg",quantity:2}]);
  failLineWrite=true;
  try { await assert.rejects(commerce.confirmQuote(q), /Snapshot write failed/); }
  finally { failLineWrite=false; }
  assert.equal(saved.has("noah_"+q.id), false);
  const booking=await commerce.confirmQuote(q);
  assert.equal(lines.get(booking.id+":line:0")?.lineTotalCents,44000);
});

test("a proposal or pricing-verification change requires renewed customer approval", async () => {
  price=220;available=true;
  const q=await commerce.prepareQuote("owner",[{productId:"veg",quantity:1}]);
  await assert.rejects(commerce.confirmQuote({...q,proposalOnly:!q.proposalOnly}), /Catalogue changed|pilot proposal/);
  await assert.rejects(commerce.confirmQuote({...q,indicativePricing:!q.indicativePricing}), /Catalogue changed|hasn't confirmed/);
  await assert.rejects(commerce.confirmQuote({...q,testMode:!q.testMode}), /Catalogue changed/);
  assert.equal(saved.has("noah_"+q.id),false);
});

test("a pilot proposal, or a price its store never confirmed, never becomes an order", async () => {
  price=220;available=true;
  try {
    proposalOnly=true;
    const proposal=await commerce.prepareQuote("owner",[{productId:"veg",quantity:1}]);
    assert.equal(proposal.proposalOnly,true);
    await assert.rejects(commerce.confirmQuote(proposal), /pilot proposal\. Ordering isn't available yet/);
    assert.equal(saved.has("noah_"+proposal.id),false,"a booking was created against a proposal");

    proposalOnly=false; priceConfirmed=false;
    const guess=await commerce.prepareQuote("owner",[{productId:"veg",quantity:1}]);
    assert.equal(guess.indicativePricing,true);
    await assert.rejects(commerce.confirmQuote(guess), /hasn't confirmed one of these prices/);
    assert.equal(saved.has("noah_"+guess.id),false,"an unconfirmed price was ordered");
  } finally { proposalOnly=false; priceConfirmed=true; }
});

test("delivery quote rejects unverified pin before Mapbox and final legacy no-cart confirmation rechecks under lock", async () => {
  const db = (globalThis as unknown as { prisma: Record<string, unknown> }).prisma;
  const original = { vendor: db.vendor, driver: db.driver, user: db.user, query: db.$queryRaw, transaction: db.$transaction };
  const originalFetch = globalThis.fetch, originalMapbox = process.env.NEXT_PUBLIC_MAPBOX_TOKEN, originalStripe = process.env.STRIPE_SECRET_KEY;
  const pickup = { address: "Synthetic reviewed door", lat: -30.2, lng: 30.8 };
  let verified = false, revokeAtCommit = false, requests = 0; const locks: string[] = [];
  db.vendor = { findUnique: async () => ({ id: "merchant", userId: "merchant-owner", services: ["GROCERY"], pickupVerified: verified, approvalStatus: "APPROVED", proposalOnly: false, user: { address: pickup } }) };
  db.user = { findUnique: async () => ({ address: pickup }) };
  db.driver = { findMany: async () => [{ currentLat: pickup.lat, currentLng: pickup.lng, locationAccuracy: 10, locationUpdatedAt: new Date() }] };
  db.$queryRaw = async (query: { strings: string[] }) => { locks.push(query.strings.join("?")); return []; };
  db.$transaction = async (fn: (tx: typeof testDb) => Promise<unknown>) => {
    if (revokeAtCommit) verified = false;
    return (original.transaction as (value: typeof fn) => Promise<unknown>)(fn);
  };
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_synthetic", NEXT_PUBLIC_MAPBOX_TOKEN: "pk.synthetic" });
  globalThis.fetch = async () => { requests++; return Response.json({ routes: [{ distance: 2000, duration: 600, geometry: { type: "LineString", coordinates: [[30.8, -30.2], [30.81, -30.21]] } }] }); };
  try {
    const destination = { address: "Synthetic buyer door", lat: -30.21, lng: 30.81 };
    await assert.rejects(commerce.prepareQuote("owner", [{ productId: "veg", quantity: 1 }], destination), /needs verification/);
    assert.equal(requests, 0);
    verified = true;
    const quote = await commerce.prepareQuote("owner", [{ productId: "veg", quantity: 1 }], destination);
    assert.equal(quote.inventoryTracked, false); assert.equal(quote.cartVersion, undefined);
    revokeAtCommit = true;
    await assert.rejects(commerce.confirmQuote(quote), /needs verification/);
    assert.equal(saved.has(`noah_${quote.id}`), false);
    assert.ok(locks.some(query => /Vendor.*FOR SHARE/.test(query)));
    revokeAtCommit = false; verified = true;
    assert.equal((await commerce.confirmQuote(quote)).id, `noah_${quote.id}`);
    assert.ok(locks.some(query => /User.*FOR SHARE/.test(query)));
  } finally {
    db.vendor = original.vendor; db.driver = original.driver; db.user = original.user; db.$transaction = original.transaction;
    if (original.query === undefined) delete db.$queryRaw; else db.$queryRaw = original.query;
    globalThis.fetch = originalFetch;
    if (originalMapbox === undefined) delete process.env.NEXT_PUBLIC_MAPBOX_TOKEN; else process.env.NEXT_PUBLIC_MAPBOX_TOKEN = originalMapbox;
    if (originalStripe === undefined) delete process.env.STRIPE_SECRET_KEY; else process.env.STRIPE_SECRET_KEY = originalStripe;
  }
});

test("a clean quote is refused if the store became a proposal or a price became unconfirmed since", async () => {
  price=220;available=true;
  try {
    const clean=await commerce.prepareQuote("owner",[{productId:"veg",quantity:1}]);
    assert.equal(clean.proposalOnly,false); assert.equal(clean.indicativePricing,false);
    proposalOnly=true;
    await assert.rejects(commerce.confirmQuote(clean), /Catalogue changed/, "a store that became a proposal took the order");
    proposalOnly=false; priceConfirmed=false;
    await assert.rejects(commerce.confirmQuote(clean), /Catalogue changed/, "a price that became unconfirmed was charged");
    assert.equal(saved.has("noah_"+clean.id),false);
  } finally { proposalOnly=false; priceConfirmed=true; }
});

