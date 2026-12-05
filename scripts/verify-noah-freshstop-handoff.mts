import assert from "node:assert/strict";
import { prisma } from "../lib/prisma";
assert.equal(process.env.DATABASE_URL,"postgresql://postgres@127.0.0.1:59443/nowww_noah_handoff");
assert.equal(process.env.ENTERPRISE_DEMO,"true");
assert.equal(process.env.VERCEL_ENV,undefined);
assert.equal(process.env.NOWWW_LIVE_TRANSPORT??"false","false");
assert.equal(process.env.PAYSTACK_LIVE_ENABLED??"false","false");
assert.equal(process.env.PAYSTACK_SECRET_KEY,"sk_test_fixture_only");
assert.equal(await prisma.user.count(),0,"Use a fresh disposable database");
assert.equal(await prisma.booking.count(),0,"Use a fresh disposable database");
const base="http://127.0.0.1:36843";
const vendorId="vendor_freshstop_umkomaas";
const pickup={address:"Synthetic shop",lat:-30.2061,lng:30.7951};
const drop={address:"Synthetic delivery",lat:-30.2131,lng:30.8042};
const message="I need takeaway for four from FreshStop, under R200 delivered, drinks optional.";
async function req(path:string,data:object,actor?:string,method="POST"){
 const response=await fetch(base+path,{method,headers:{"content-type":"application/json",...(actor?{"x-nowww-user-id":actor}:{})},body:JSON.stringify(data),signal:AbortSignal.timeout(90000)});
 return {status:response.status,body:await response.json()};
}
try{
 await prisma.user.createMany({data:[
  {id:"synthetic-noah-buyer",email:"synthetic-buyer@example.invalid",phone:"+27000008201",name:"Synthetic customer",role:"USER"},
  {id:"synthetic-noah-other",email:"synthetic-other@example.invalid",phone:"+27000008202",name:"Synthetic other",role:"USER"},
  {id:"synthetic-noah-store",email:"synthetic-shop@example.invalid",phone:"+27000008203",name:"Synthetic merchant",role:"VENDOR",address:pickup},
  {id:"synthetic-noah-other-store",email:"synthetic-other-store@example.invalid",phone:"+27000008206",name:"Other synthetic merchant",role:"VENDOR"},
  {id:"synthetic-noah-general",email:"synthetic-general@example.invalid",phone:"+27000008204",name:"Synthetic general",role:"DRIVER"},
 ]});
 await prisma.vendor.create({data:{id:vendorId,userId:"synthetic-noah-store",businessName:"Synthetic FreshStop",services:["GROCERY"],approvalStatus:"APPROVED",pickupVerified:true}});
 await prisma.driver.create({data:{userId:"synthetic-noah-general",vehicle:"Synthetic vehicle",approvalStatus:"APPROVED",status:"ONLINE",currentLat:pickup.lat,currentLng:pickup.lng,locationAccuracy:9,locationUpdatedAt:new Date()}});
 const combo=await prisma.product.create({data:{id:"a-synthetic-combo",vendorId,name:"Full Chicken Combo with Chips and Rolls",price:99.99,category:"Grocery",available:true,priceConfirmed:true,servedHot:true}});
 const drink=await prisma.product.create({data:{vendorId,name:"Coca-Cola Zero 2 L",price:29,category:"Grocery",available:true,priceConfirmed:true}});
 await prisma.vendor.create({data:{id:"synthetic-other-store",userId:"synthetic-noah-other-store",businessName:"Synthetic second outlet",services:["GROCERY"],approvalStatus:"APPROVED"}});
 const other=await prisma.product.create({data:{id:"z-synthetic-other-stock",vendorId:"synthetic-other-store",name:"Control stock",price:25,category:"Grocery",available:true}});
 const updateShelf=(product:{id:string;name:string;price:number}, stockCount:number, expectedStock:number|null) =>
  ({id:product.id,name:product.name,price:product.price,stockCount,expectedStock});
 const change=async(entries:object[],actor="synthetic-noah-store")=>req("/api/vendors/products/confirm",{stockVerified:true,items:entries},actor);
 const buyer="synthetic-noah-buyer";
 const requestQuote=(n=1)=>req("/api/agent/quote",{items:[{productId:combo.id,quantity:n}],fulfillment:"delivery",destination:drop},buyer);
 const uncounted=await requestQuote();
 assert.equal(uncounted.status,400);assert.match(uncounted.body.error,/has not confirmed the stock count/);
 assert.equal((await change([updateShelf(combo,5,null)],buyer)).status,403);
 const badCount=await change([updateShelf(combo,-1,null)]);assert.equal(badCount.status,400);
 const cross=await change([updateShelf(combo,5,null),updateShelf(other,9,null)]);
 assert.equal(cross.status,409);
 const before=await prisma.$queryRaw<Array<{stockRemaining:number|null}>>`SELECT "stockRemaining" FROM "Product" WHERE id IN (${combo.id},${other.id})`;
 assert.equal(before.length,2);assert.ok(before.every(p=>p.stockRemaining===null));
 assert.equal((await change([updateShelf(combo,0,null),updateShelf(drink,5,null)])).status,200);
 assert.equal((await prisma.product.findUniqueOrThrow({where:{id:combo.id}})).available,false);
 const bypass=await req("/api/vendors/products",{id:combo.id,available:true},"synthetic-noah-store","PATCH");
 assert.equal(bypass.status,409);assert.match(bypass.body.error,/Record the current quantity/);

 const missing=await req("/api/agent/order",{message});assert.equal(missing.status,200);
 assert.deepEqual(missing.body.plan.stores,[]);assert.equal(missing.body.plan.missing[0].optional,false);
 assert.equal((await change([updateShelf(combo,5,0)])).status,200);
 assert.equal((await change([updateShelf(combo,9,0)])).status,409);
 assert.equal((await prisma.product.findUniqueOrThrow({where:{id:combo.id}})).available,true);
 const tooMany=await requestQuote(6);assert.equal(tooMany.status,400);assert.match(tooMany.body.error,/no longer has the requested quantity/);
 const first=await req("/api/agent/order",{message});assert.equal(first.status,200);
 assert.equal(first.body.plan.people,4);assert.equal(first.body.plan.takeaway.drinkChoices.length,1);
 const revised=await req("/api/agent/order",{message:"Skip drinks",history:[{role:"user",content:message}]});
 assert.equal(revised.status,200);assert.equal(revised.body.plan.people,4);
 assert.equal(revised.body.plan.takeaway.budgetCents,20000);assert.deepEqual(revised.body.plan.takeaway.drinkChoices,[]);
 const items=revised.body.plan.stores[0].items.map((i:{productId:string;quantity:number})=>({productId:i.productId,quantity:i.quantity}));
 assert.deepEqual(items,[{productId:combo.id,quantity:1}]);
 assert.equal(await prisma.booking.count(),0);

 const withLimit=(maximumCents:number,inclusive:boolean,scope:"delivered"|"goods"="delivered")=>
   req("/api/agent/quote",{items,fulfillment:"delivery",destination:drop,spendLimit:{maximumCents,inclusive,scope}},buyer);
 const strict=await withLimit(13499,false);assert.equal(strict.status,400);assert.match(strict.body.error,/under R134.99/);assert.equal(strict.body.token,undefined);
 const over=await withLimit(12900,true);assert.equal(over.status,400);assert.match(over.body.error,/R134.99.*R129.00/);assert.equal(over.body.token,undefined);
 const goods=await withLimit(10000,true,"goods");assert.equal(goods.status,200);assert.equal(goods.body.quote.totalCents,13499);
 assert.equal(await prisma.booking.count(),0);
 const quote=await withLimit(13499,true);
 assert.equal(quote.status,200,JSON.stringify(quote.body));assert.equal(quote.body.quote.items[0].unitCents,9999);
 assert.equal(quote.body.quote.deliveryCents,3500);assert.equal(quote.body.quote.totalCents,13499);assert.equal(quote.body.quote.testMode,true);
 assert.equal(await prisma.booking.count(),0);
 const wrong=await req("/api/agent/confirm",{token:quote.body.token,confirmed:true},"synthetic-noah-other");
 assert.ok(wrong.status>=400);assert.equal(await prisma.booking.count(),0);
 const notConfirmed=await req("/api/agent/confirm",{token:quote.body.token,confirmed:false},"synthetic-noah-buyer");
 assert.ok(notConfirmed.status>=400);assert.equal(await prisma.booking.count(),0);
 // Reproduce a shelf count changing before the legacy available flag catches up.
 await prisma.$executeRaw`UPDATE "Product" SET "stockRemaining"=0 WHERE id=${combo.id}`;
 const stockChanged=await req("/api/agent/confirm",{token:quote.body.token,confirmed:true},buyer);
 assert.equal(stockChanged.status,409);assert.match(stockChanged.body.error,/no longer has the requested quantity/);
 assert.equal(await prisma.booking.count(),0);assert.equal(await prisma.orderLine.count(),0);
 assert.equal((await change([updateShelf(combo,5,0)])).status,200);
 await prisma.product.update({where:{id:combo.id},data:{price:104.99}});
 const stale=await req("/api/agent/confirm",{token:quote.body.token,confirmed:true},"synthetic-noah-buyer");assert.ok(stale.status>=400);assert.equal(await prisma.booking.count(),0);
 await prisma.product.update({where:{id:combo.id},data:{price:99.99}});
 const renewed=await req("/api/agent/quote",{items,fulfillment:"delivery",destination:drop},"synthetic-noah-buyer");assert.equal(renewed.status,200);
 const confirmed=await req("/api/agent/confirm",{token:renewed.body.token,confirmed:true},"synthetic-noah-buyer");
 assert.equal(confirmed.status,200,JSON.stringify(confirmed.body));
 const retry=await req("/api/agent/confirm",{token:renewed.body.token,confirmed:true},"synthetic-noah-buyer");
 assert.equal(retry.status,200);assert.equal(retry.body.bookingId,confirmed.body.bookingId);
 assert.equal(await prisma.booking.count(),1);
 assert.equal(await prisma.orderLine.count(),1);assert.equal(await prisma.paymentEvent.count(),0);
 const order=await prisma.booking.findFirstOrThrow();assert.equal(order.totalCents,13499);assert.equal(order.dispatchReady,false);
 console.log("PASS: actual local web API and migrated PostgreSQL; Noah revision held headcount and budget; R99.99 + R35.00 = R134.99 via synthetic routing; quote created no order; merchant count owned, zero sold out, stale or cross-outlet batch refused; uncounted, insufficient and stale stock refused; wrong account, no consent and stale price refused; explicit approval persisted one order and one line on retry; zero payment events or dispatch");
} finally {await prisma.$disconnect()}
