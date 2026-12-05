import assert from "node:assert/strict";
import test from "node:test";
import { redactNoahPrompt, coarseNoahArea } from "../lib/noah/privacy";
import { readNoahRequest, NOAH_REQUEST_BYTES, NoahRequestError } from "../lib/noah/request";

Object.assign(process.env, { NODE_ENV: "test", NOWWW_ALLOW_EXTERNAL_AI: "false", NOAH_PUBLIC_RESEARCH_ENABLED: "false", NOWWW_PILOT_MERCHANT_SCOPE: "pilot" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
let reads = 0;
const branch = (id: string, address: unknown, proposalOnly = true) => ({ id, businessName: "Synthetic pilot branch", proposalOnly, approvalStatus: "APPROVED", user: { address }, products: [{ priceConfirmed: false }] });
Object.assign(globalThis, { prisma: { product: { findMany: async () => [] }, vendor: { findMany: async (args: { select: Record<string, unknown>; where: { approvalStatus: string } }) => {
  reads++;
  assert.equal(args.where.approvalStatus, "APPROVED");
  assert.deepEqual(args.select.user, { select: { address: true } });
  assert.ok(!("phone" in args.select) && !("email" in args.select));
  return [branch("vendor_freshstop_proposal", { city: "Umkomaas", address: "Synthetic pickup, Umkomaas" }), branch("other-town", { city: "Durban" }), branch("unknown-place", {})];
} } } });
const { POST } = await import("../app/api/agent/order/route");
const { answerFromCatalogue } = await import("../lib/noah-answer");
const request = (body: unknown) => new Request("https://nowww.invalid/api/agent/order", { method: "POST", body: JSON.stringify(body) });

test("open-now HTTP endpoint uses persisted branch address, exposes unknown hours and never implies ordering", async () => {
  const before = reads;
  const response = await POST(request({ message: "What's open now in Umkomaas?" }));
  assert.equal(response.status, 200);
  const answer = await response.json();
  assert.equal(reads, before + 1);
  assert.equal(answer.research.cards.length, 1);
  assert.equal(answer.research.cards[0].openingHours.status, "unknown");
  assert.equal(answer.research.cards[0].sourceUrl, null);
  assert.equal(answer.research.cards[0].nextAction.url, "/merchants/vendor_freshstop_proposal");
  assert.equal(answer.research.checked, false);
  assert.equal(answer.bookingId, null);
  assert.deepEqual(answer.actions, []);
  assert.match(answer.reply, /unverified opening hours/);
  assert.match(answer.reply, /do not confirm NOWWW ordering/);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("missing location asks one question, and the next town reply follows the same research path", async () => {
  const before = reads;
  const missing = await (await POST(request({ message: "What's open now?" }))).json();
  assert.equal(missing.research.status, "needs_location");
  assert.equal(reads, before);
  const resumed = await answerFromCatalogue({ message: "Umkomaas", history: ["What's open now?"] });
  assert.equal(resumed.research?.kind, "open_now");
  assert.equal(resumed.research?.cards.length, 1);
  assert.equal(resumed.research?.cards[0].area, "Umkomaas");
  assert.equal(resumed.bookingId, null);
});

test("coarse location rejects addresses, coordinates and credentials", () => {
  for (const area of ["12 Main Street", "-30.2, 30.7", "password abcdef", "x@example.invalid", "Umkomaas\nDurban"]) assert.equal(coarseNoahArea(area), undefined, area);
  assert.equal(coarseNoahArea("Cape Town"), "Cape Town");
});

test("chat redaction removes spaced, adjacent and labelled payment data while typed SKU values remain outside prose", () => {
  for (const secret of ["card number is 4242 4242 4242 4242", "SKU4111111111111111", '"token":"abcdefghi"', "cvv=123", "password is synthetic-secret", "Bearer synthetic-key", "a@example.invalid", "+27821234567"]) {
    const redacted = redactNoahPrompt(secret);
    assert.notEqual(redacted, secret);
    assert.doesNotMatch(redacted, /4242|4111111111111111|abcdefghi|synthetic-secret|synthetic-key|example.invalid|27821234567/);
  }
  assert.equal(redactNoahPrompt("six people, budget R600, product 12345"), "six people, budget R600, product 12345");
});

test("HTTP request rejects task, role and provider adapters instead of trusting client authority", async () => {
  for (const extra of [{ role: "ADMIN" }, { taskState: { status: "confirmed" } }, { researchDependencies: { providerState: "ready" } }, { confirmed: true }]) {
    assert.equal((await POST(request({ message: "Hello", ...extra }))).status, 400);
  }
});

test("byte bound applies to declared and chunked bodies before JSON parsing", async () => {
  await assert.rejects(readNoahRequest(new Request("https://nowww.invalid", { method: "POST", headers: { "content-length": String(NOAH_REQUEST_BYTES + 1) }, body: "{}" })), (error: unknown) => error instanceof NoahRequestError && error.status === 413);
  const streamed = new Request("https://nowww.invalid", { method: "POST", body: JSON.stringify({ message: "Hello", history: ["x".repeat(NOAH_REQUEST_BYTES)] }) });
  await assert.rejects(readNoahRequest(streamed), (error: unknown) => error instanceof NoahRequestError && error.status === 413);
  assert.equal((await POST(request([]))).status, 400);
});

test("declining transport keeps the curry plan without a new ride draft", async () => {
  const history = ["Plan chicken curry for 33 in Umkomaas and a ride to Scottburgh."];
  const active = await answerFromCatalogue({ message: history[0], history: [] });
  assert.ok(active.actions.some(action => action.type === "RIDE" && action.createBooking === false));
  const corrected = await answerFromCatalogue({
    message: "Keep chicken curry for 33 in Umkomaas, but no ride please.",
    history,
  });
  assert.equal(corrected.plan?.people, 33);
  assert.equal(corrected.bookingId, null);
  assert.ok(!corrected.actions.some(action => action.type === "RIDE"));
  assert.ok(!corrected.taskState.draftActions.some(action => action.kind === "ride"));
});

test("HTTP picks only the requested pack or verified, separately labelled alternatives", async () => {
  const prior=process.env.NOWWW_PILOT_MERCHANT_SCOPE;
  process.env.NOWWW_PILOT_MERCHANT_SCOPE="all";
  const globalPrisma=(globalThis as typeof globalThis & { prisma: {product:{findMany:()=>Promise<unknown[]>}} }).prisma;
  const original=globalPrisma.product.findMany;
  const item=(id:string,name:string,priceConfirmed=true)=>({id,name,price:29,category:"Grocery",vendorId:"vendor_freshstop_umkomaas",priceConfirmed,
    vendor:{id:"vendor_freshstop_umkomaas",businessName:"FreshStop Umkomaas",services:["GROCERY"],proposalOnly:false}});
  globalPrisma.product.findMany=async()=>[
    item("coke-zero-2l","Coca-Cola Zero 2000 mL"),
    item("coke-zero-small","Coke Zero 500 mL"),
    item("unconfirmed-fanta","Fanta 2 L",false),
  ];
  try {
    const exact=await (await POST(request({message:"Find Coke Zero 2 L"}))).json();
    assert.deepEqual(exact.products.map((p:{id:string})=>p.id),["coke-zero-2l"]);
    assert.equal(exact.bookingId,null);
    const missing=await (await POST(request({message:"Find Coke Zero 750 mL"}))).json();
    assert.deepEqual(missing.products,[]);
    const related=await (await POST(request({message:"Cold drinks"}))).json();
    assert.deepEqual(related.products.map((p:{id:string})=>p.id),["coke-zero-2l","coke-zero-small"]);
    assert.match(related.reply,/related catalogue options, not exact matches/);
    assert.equal(related.bookingId,null);
  } finally {
    globalPrisma.product.findMany=original;
    process.env.NOWWW_PILOT_MERCHANT_SCOPE=prior;
  }
});

test("web takeaway brief keeps meal, missing items and extras separate across a revision", async () => {
  const p=(globalThis as typeof globalThis & {prisma:{product:{findMany:()=>Promise<unknown[]>}; $queryRaw?:()=>Promise<unknown[]>}}).prisma;
  const before=p.product.findMany, originalRaw=p.$queryRaw;
  p.product.findMany=async()=>[
    {id:"verified-family",name:"Full chicken combo with chips and rolls",price:99.99,category:"Grocery",vendorId:"vendor_freshstop_umkomaas",priceConfirmed:true,servedHot:true,
      vendor:{id:"vendor_freshstop_umkomaas",businessName:"FreshStop Umkomaas",services:["GROCERY"],proposalOnly:false}},
    {id:"test-cold-drink",name:"Coke Zero 2 L",price:28,category:"Grocery",vendorId:"vendor_freshstop_umkomaas",priceConfirmed:true,servedHot:false,
      vendor:{id:"vendor_freshstop_umkomaas",businessName:"FreshStop Umkomaas",services:["GROCERY"],proposalOnly:false}}
  ];
  p.$queryRaw=async()=>[{id:"verified-family",stockRemaining:1},{id:"test-cold-drink",stockRemaining:5}];
  const message="I need takeaway for four from FreshStop, under R200 delivered, drinks optional.";
  try{
    const first=await (await POST(request({message}))).json();
    assert.equal(first.model,"freshstop-family-brief");
    assert.deepEqual(first.plan.stores[0].items.map((x:{productId:string})=>x.productId),["verified-family"]);
    assert.equal(first.plan.takeaway.drinkChoices.length,1);
    const revised=await (await POST(request({message:"Skip drinks",history:[{role:"user",content:message}]}))).json();
    assert.equal(revised.plan.people,4);
    assert.equal(revised.plan.takeaway.budgetCents,20000);
    assert.deepEqual(revised.plan.takeaway.drinkChoices,[]);
    assert.equal(revised.bookingId,null);
    const unavailable=async()=>[];
    p.$queryRaw=unavailable;
    const missing=await (await POST(request({message}))).json();
    assert.equal(missing.plan.stores.length,0);
    assert.equal(missing.plan.missing[0].optional,false);
    assert.equal(missing.bookingId,null);
  }finally{p.product.findMany=before;p.$queryRaw=originalRaw;}
});
