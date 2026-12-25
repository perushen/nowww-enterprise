import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Product = { id: string; vendorId: string; price: number; priceConfirmed: boolean; available: boolean };
let products: Product[];
let writes: number;
function reset() {
  products = [
    { id: "p1", vendorId: "v1", price: 149.99, priceConfirmed: false, available: false },
    { id: "p2", vendorId: "v1", price: 10, priceConfirmed: false, available: false },
    { id: "other", vendorId: "v2", price: 10, priceConfirmed: false, available: false },
  ];
  writes = 0;
}
Object.assign(globalThis, { prisma: {
  user: { findUnique: async ({where}: {where:{id:string}}) => ["owner","customer","other-owner"].includes(where.id)
    ? {id:where.id,email:where.id+"@example.invalid",name:"Synthetic",phone:"",role:where.id==="customer"?"USER":"VENDOR",supabaseId:null} : null },
  vendor: { findUnique: async ({where}: {where: {userId:string}}) => where.userId === "owner" ? {id:"v1"} : null },
  product: { updateMany: async ({where,data}: {where: {vendorId:string;priceConfirmed:boolean;OR?:{id:string;price:number}[];id?:{in:string[]}};data:Partial<Product>}) => {
    writes++;
    const rows = products.filter(p => p.vendorId === where.vendorId && p.priceConfirmed === where.priceConfirmed &&
      (where.OR ? where.OR.some(s => p.id === s.id && p.price === s.price) : where.id?.in.includes(p.id)));
    rows.forEach(p => Object.assign(p,data));
    return {count:rows.length};
  }},
}});
const { POST } = await import("../app/api/vendors/products/confirm/route");
const post = (body: unknown, user="owner") => POST(new Request("https://nowww.invalid/api/vendors/products/confirm", {
  method:"POST", headers:{"content-type":"application/json","x-nowww-user-id":user}, body: JSON.stringify(body)
}));
test("an old installed client cannot confirm a changed price using just the product ID", async () => {
  reset();
  const result = await post({ids:["p1"]});
  assert.equal(result.status, 400);
  assert.equal(writes,0);
  assert.equal(products[0].priceConfirmed,false);
  assert.equal((await post({items:[{id:"p1",price:149.99}],ids:["p1"]})).status,400);
  assert.equal(writes,0);
});
test("reject non-whole-cent, out-of-range or contradictory duplicate snapshots before any write", async () => {
  for (const items of [
    [{id:"p1",price:0}], [{id:"p1",price:0.49}], [{id:"p1",price:100000.01}],
    [{id:"p1",price:1.005}], [{id:"p1",price:149.99},{id:"p1",price:139.99}],
    [{id:"p1",price:149.99},{id:"p1",price:149.99}],
  ]) {
    reset();
    assert.equal((await post({items})).status,400,JSON.stringify(items));
    assert.equal(writes,0);
    assert.equal(products[0].priceConfirmed,false);
  }
});
test("only matching current owner prices become available; retry never changes the count", async () => {
  reset();
  const payload = {items:[{id:"p1",price:139.99},{id:"p2",price:10},{id:"other",price:10}]};
  const r1 = await post(payload);
  assert.equal(r1.status,200);
  assert.deepEqual(await r1.json(),{confirmed:1});
  assert.deepEqual(products.map(p=>[p.priceConfirmed,p.available]),[[false,false],[true,true],[false,false]]);
  assert.deepEqual(await (await post(payload)).json(),{confirmed:0});
});
test("missing identity, wrong role and wrong owner cannot write",async()=>{
  reset();
  const body={items:[{id:"p1",price:149.99}]};
  assert.equal((await post(body,"none")).status,401);
  assert.equal((await post(body,"customer")).status,403);
  assert.equal((await post(body,"other-owner")).status,404);
  assert.equal(writes,0);
});
