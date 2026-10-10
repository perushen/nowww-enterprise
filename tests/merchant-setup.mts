import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL; delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const { validateProduct, validateMerchantProfile } = await import("../lib/merchant-validation");
const owner = { id: "merchant", role: "VENDOR", name: "Merchant", email: "merchant@test.invalid", phone: "+27821111111", address: { city: "Umkomaas", profileCompletedAt: "2026-09-08", onboarding: { declarations: { accepted: true } } } };
let writes = 0;
const products = [{ id: "own", vendorId: "store", name: "Milk", price: 20, category: "Grocery", available: false }, { id: "other", vendorId: "other-store", name: "Bread", price: 15, category: "Grocery", available: true }];
const db = {
 $queryRaw: async () => [],
 user: { findUnique: async ({where}: {where: {id:string}}) => where.id === owner.id ? owner : null, update: async ({data}: {data: object}) => { writes++; Object.assign(owner, data); return owner; } },
 vendor: { findUnique: async () => ({ id: "store", services: ["GROCERY"], user: owner }), update: async () => { writes++; return {id:"store"}; } },
 product: { findFirst: async ({where}: {where: {id:string;vendorId:string}}) => products.find(p => p.id === where.id && p.vendorId === where.vendorId) ?? null, updateMany: async ({where,data}: {where: {id:string;vendorId:string};data:object}) => {const row = products.find(p => p.id === where.id && p.vendorId === where.vendorId); if (!row) return {count:0}; writes++; Object.assign(row,data); return {count:1};}, create: async ({data}: {data:object}) => {writes++; return data;} }
};
Object.assign(globalThis,{prisma:{...db,$transaction:async(fn:(tx:typeof db)=>Promise<unknown>)=>fn(db)}});
const api = await import("../app/api/vendors/products/route");
const profile = await import("../app/api/vendors/me/route");
const req = (body: unknown, actor = "merchant") => new Request("https://nowww.invalid/api/vendors/products", {method:"PATCH",headers:{"content-type":"application/json",...(actor?{"x-nowww-user-id":actor}:{})},body:JSON.stringify(body)});
test("catalogue validates prices, categories and hidden-by-default products",()=>{
 assert.equal(validateProduct({name:"Milk",price:19.99,category:"grocery"},["GROCERY"]).available,false);
 for(const price of [-1,0,NaN,Infinity,1.001,"12"]) assert.throws(()=>validateProduct({name:"Milk",price,category:"Grocery"},["GROCERY"]));
 assert.throws(()=>validateProduct({name:"Item",price:12,category:"Liquor"},["GROCERY"]));
 assert.throws(()=>validateProduct({name:"Item",price:12,category:"Beauty"},["GROCERY"]));
 assert.throws(()=>validateProduct({available:"yes"},["GROCERY"],true));
});
test("catalogue API rejects anonymous and cross-merchant edits without writes",async()=>{
 const before=writes;
 assert.equal((await api.PATCH(req({id:"own",price:25},""))).status,401);
 assert.equal((await api.PATCH(req({id:"other",price:25}))).status,404);
 assert.equal((await api.POST(req({name:"Milk",price:-1,category:"Grocery"}))).status,400);
 assert.equal(writes,before);
 assert.equal((await api.PATCH(req({id:"own",price:25}))).status,200);
 assert.equal(products[0].price,25); assert.equal(products[1].price,15);
});
test("merchant pickup preserves onboarding metadata and rejects protected fields",async()=>{
 assert.throws(()=>validateMerchantProfile({approved:true}));
 assert.throws(()=>validateMerchantProfile({services:["NOT_REAL"]}));
 const before=writes;
 assert.equal((await profile.PATCH(req({businessName:42,pickup:{address:"Store",lat:-30,lng:30}}))).status,400);
 assert.equal(writes,before);
 const res=await profile.PATCH(req({pickup:{address:"Store entrance",lat:-30.2,lng:30.8}}));
 assert.equal(res.status,200); assert.equal(owner.address.city,"Umkomaas");
 assert.equal(owner.address.onboarding.declarations.accepted,true);
 assert.equal((owner.address as unknown as {address:string}).address,"Store entrance");
});

test("public merchant discovery excludes unapproved stores and hidden drafts",async()=>{
 let query: Record<string,unknown> = {};
 Object.assign(db.vendor,{findMany:async(args:Record<string,unknown>)=>{query=args;return [];}});
 const {GET}=await import("../app/api/vendors/catalog/route");
 const result=await GET(new Request("https://nowww.invalid/api/vendors/catalog?service=GROCERY"));
 assert.equal(result.status,200);
 assert.deepEqual(query.where,{approvalStatus:"APPROVED",services:{has:"GROCERY"},products:{some:{available:true}}});
});
test("a merchant can say what an item is and where it sits",()=>{
 const v=validateProduct({name:"Rice",price:49.99,category:"Grocery",description:"  Long grain  ",aisle:"PANTRY"},["GROCERY"]);
 assert.equal(v.description,"Long grain");
 assert.equal(v.aisle,"Pantry");
 // Clearing, on an edit.
 const cleared=validateProduct({description:"",aisle:null},["GROCERY"],true);
 assert.equal(cleared.description,null); assert.equal(cleared.aisle,null);
 assert.throws(()=>validateProduct({aisle:"Dairy fridge"},["GROCERY"],true),/aisle from the list/);
 assert.throws(()=>validateProduct({description:"x".repeat(501)},["GROCERY"],true),/under 500/);
 assert.throws(()=>validateProduct({description:42},["GROCERY"],true));
 // Still refused: anything that is not a product detail.
 assert.throws(()=>validateProduct({imageUrl:"https://example.invalid/x.png"},["GROCERY"],true),/Only product details/);
});
test("a new product keeps its description and aisle through the API",async()=>{
 const res=await api.POST(req({name:"Rice",price:49.99,category:"Grocery",description:"Long grain",aisle:"Pantry"}));
 assert.equal(res.status,201);
 const {product}=await res.json() as {product:{description:string;aisle:string;vendorId:string}};
 assert.equal(product.description,"Long grain");
 assert.equal(product.aisle,"Pantry");
 assert.equal(product.vendorId,"store");
});

test("a live store that moves its checked pickup loses the check and the operators are told; a proposal's move is quiet", async () => {
  const sent: Array<{ userId: string; title: string; type: string }> = [];
  const vendorBefore = db.vendor.findUnique;
  const vendorUpdate = db.vendor.update;
  const extra = db as unknown as Record<string, unknown>;
  const updates: Array<Record<string, unknown>> = [];
  extra.notification = { createMany: async ({ data }: { data: typeof sent }) => { sent.push(...data); return { count: data.length }; } };
  (db.user as unknown as Record<string, unknown>).findMany = async () => [{ id: "operator" }];
  try {
    for (const proposalOnly of [false, true]) {
      sent.length = 0; updates.length = 0;
      Object.assign(db.vendor, {
        // A snapshot, as Prisma returns: the route compares the old pin with the new.
        findUnique: async () => ({ id: "store", services: ["GROCERY"], pickupVerified: true, proposalOnly, user: { ...owner, address: { ...owner.address } } }),
        update: async ({ data }: { data: Record<string, unknown> }) => { updates.push(data); return { id: "store", businessName: "Corner Shop" }; },
      });
      const moved = { pickup: { address: "Across the road", lat: -30.21 + (proposalOnly ? 0.001 : 0), lng: 30.81 } };
      assert.equal((await profile.PATCH(req(moved))).status, 200);
      assert.equal(updates[0]?.pickupVerified, false, "a moved pin kept its door check");
      if (proposalOnly) assert.equal(sent.length, 0, "a proposal moving its pin is not an operator's problem yet");
      else {
        assert.equal(sent.length, 1, "nobody was told a live store's pin moved");
        assert.equal(sent[0].userId, "operator");
        assert.equal(sent[0].type, "PICKUP_MOVED");
        assert.match(sent[0].title, /moved its pickup point/);
        assert.doesNotMatch(JSON.stringify(sent[0]), /Across the road/, "the address is not copied into the alert");
      }
    }
  } finally {
    Object.assign(db.vendor, { findUnique: vendorBefore, update: vendorUpdate });
    delete extra.notification;
  }
});

