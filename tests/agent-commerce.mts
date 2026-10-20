import { openServiceIntakeFixture } from "./helpers/service-intake-fixture";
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
const product = () => ({ id: "veg", name: "Weekly veg box", price, category: "Grocery", available, priceConfirmed, stockRemaining: null, variantLabel: null, vendorId: "merchant", vendor: { id: "merchant", businessName: "Test Market", approvalStatus: "APPROVED", services: ["GROCERY"], proposalOnly } });
Object.assign(globalThis, { prisma: {
    serviceIntakeControl: openServiceIntakeFixture,
  product: { findMany: async () => available ? [product()] : [] },
  // Explicit legacy operating facts; capacity admission itself is proved against PostgreSQL.
  vendor: { findUnique: async () => ({ ...product().vendor, userId: "merchant-owner", acceptingOrders: true, operatingPolicy: null, operatingRevision: 0 }) },
  $queryRaw: async (sql: TemplateStringsArray, scope?: unknown) => sql.join("").includes('"ServiceIntakeControl"') ? [{ scope }] : [{ id: "merchant-owner" }],
  user: { findUnique: async ({where}: {where:{id:string}}) => where.id === "owner" ? {id:"owner",email:"owner@test.invalid",name:"Owner",phone:"1",role:"USER"} : null },
  booking: {
    count: async () => 0,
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
  bookingEvent: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.bookingEvent ?? { create: async () => null, upsert: async ({create}: {create:Record<string,unknown>}) => create },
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
  await assert.rejects(commerce.confirmQuote({...q,proposalOnly:!q.proposalOnly}), /Catalogue changed|pilot store/);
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
    await assert.rejects(commerce.confirmQuote(proposal), /pilot store\. Ordering isn't available yet/);
    assert.equal(saved.has("noah_"+proposal.id),false,"a booking was created against a proposal");

    proposalOnly=false; priceConfirmed=false;
    const guess=await commerce.prepareQuote("owner",[{productId:"veg",quantity:1}]);
    assert.equal(guess.indicativePricing,true);
    await assert.rejects(commerce.confirmQuote(guess), /hasn't confirmed one of these prices/);
    assert.equal(saved.has("noah_"+guess.id),false,"an unconfirmed price was ordered");
  } finally { proposalOnly=false; priceConfirmed=true; }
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

test("a lost commit acknowledgement stays unknown and the exact quote recovers one original order", async () => {
  price=220; available=true;
  const q=await commerce.prepareQuote("owner",[{productId:"veg",quantity:1}]);
  const originalTransaction=testDb.$transaction as (fn: (tx: typeof testDb) => Promise<unknown>) => Promise<unknown>;
  const previousKey=process.env.STRIPE_SECRET_KEY;
  const previousProvider=process.env.NOWWW_PAYMENT_PROVIDER;
  process.env.STRIPE_SECRET_KEY="sk_test_synthetic_fixture";
  process.env.NOWWW_PAYMENT_PROVIDER="stripe";
  testDb.$transaction=async (fn: (tx: typeof testDb) => Promise<unknown>) => {
    await originalTransaction(fn);
    // Database commit succeeds; transport loses only its acknowledgement.
    throw new Error("Commit acknowledgement lost");
  };
  const before=writes;
  try {
    const response=await confirmRoute.POST(request({token:commerce.signQuote(q),confirmed:true},"owner"));
    const body=await response.json();
    assert.equal(response.status,503);
    assert.equal(body.code,"confirmation_unknown");
    assert.doesNotMatch(body.error,/nothing.*charged|no order.*created/i);
    assert.ok(saved.has("noah_"+q.id));
  } finally {
    testDb.$transaction=originalTransaction;
    if(previousKey===undefined)delete process.env.STRIPE_SECRET_KEY;else process.env.STRIPE_SECRET_KEY=previousKey;
    if(previousProvider===undefined)delete process.env.NOWWW_PAYMENT_PROVIDER;else process.env.NOWWW_PAYMENT_PROVIDER=previousProvider;
  }
  const recovered=await commerce.confirmQuote(q);
  assert.equal(recovered.id,"noah_"+q.id);
  assert.equal(writes,before+1);
  assert.equal([...lines.values()].filter(item=>item.bookingId===recovered.id).length,1);
});

test("a unique-conflict recovery never returns another customer's booking or hides unrelated failures", async () => {
  const q=await commerce.prepareQuote("owner",[{productId:"veg",quantity:1}]);
  const originalTransaction=testDb.$transaction;
  testDb.$transaction=async () => {
    saved.set("noah_"+q.id,{id:"noah_"+q.id,userId:"other",status:"PENDING"});
    throw Object.assign(new Error("Unique conflict"),{code:"P2002"});
  };
  try { await assert.rejects(commerce.confirmQuote(q),/Order unavailable/); }
  finally { testDb.$transaction=originalTransaction; saved.delete("noah_"+q.id); }
  testDb.$transaction=async () => { throw Object.assign(new Error("Unrelated conflict"),{code:"P2002"}); };
  try { await assert.rejects(commerce.confirmQuote(q),/Unrelated conflict/); }
  finally { testDb.$transaction=originalTransaction; }
});
