import assert from "node:assert/strict";
import { prisma } from "../lib/prisma";
import { readMealRequest, readMealFollowUp, buildMealPlan, type PlanProduct } from "../lib/meal-plans";
import { POST } from "../app/api/agent/order/route";
import { answerFromCatalogue } from "../lib/noah-answer";

assert.equal(process.env.DATABASE_URL,"postgresql://postgres@127.0.0.1:59445/nowww_christmas_disposable");
process.env.NOWWW_ALLOW_EXTERNAL_AI="false";
globalThis.fetch=()=>{throw new Error("Christmas fixture may not reach external services");};
let passed=0;
const pass=(s:string)=>{passed++;console.log("PASS "+s);};
const initial="Plan mutton curry for 33 people in Umkomaas.";
const holiday="Make it a Christmas lunch for 33.";
const first=readMealFollowUp(holiday,[initial]);
assert.equal(first?.occasion,"Christmas lunch");
assert.equal(first?.people,33);
assert.equal(first?.dishes[0].protein,"mutton");
assert.equal(first?.area,"Umkomaas");
assert.equal(readMealRequest("Christmas lunch for 33 in Umkomaas")?.mainAssumed,true);
assert.equal(readMealFollowUp("Keep it a Christmas lunch for 33 or 40.",[initial])?.servingIssue!==undefined,true);
pass("Christmas framing preserves chosen curry, 33 diners and Umkomaas; an ambiguous count is not guessed");

const owner="christmas-fixture-owner";
const vendorId="vendor_freshstop_umkomaas";
const otherId="vendor_foodlovers_proposal";
function fixture(id:string,name:string,priceCents:number,stockRemaining?:number):PlanProduct{
  return {id,name,priceCents,stockRemaining,vendorId,merchant:"FreshStop Umkomaas",category:"Grocery",proposalOnly:false,priceConfirmed:true};
}
const pol:PlanProduct[]=[
 fixture("curry-mutton","Mutton Curry Pieces 1 kg",11999,20),
 fixture("curry-potatoes","Potatoes 2 kg",4500,16),
 fixture("curry-rice","White Rice 1 kg",3600,18),
 fixture("curry-onion","Onions 1 kg",2899,12),
 fixture("curry-tomatoes","Tomatoes 1 kg",2499,3),
 fixture("curry-paste","Ginger and Garlic 250 g",1899,10),
 fixture("curry-masala","Curry Masala 200 g",2900,12),
 fixture("curry-oil","Sunflower Oil 1 L",4100,12),
 fixture("curry-salt","Table Salt 1 kg",1800,12),
 fixture("curry-rough","Tomatoes",500,100),
 {...fixture("curry-unsafe","Mutton Curry 2 kg Halaal",999,99),priceConfirmed:false},
 fixture("curry-stock-unknown","Dhania",1200),
 {...fixture("curry-proposal","Tomatoes 5 kg",1,99),proposalOnly:true},
];
const p=buildMealPlan(first!,pol);
assert.equal(p.brief?.occasion,"Christmas lunch");
assert.equal(p.stores[0].items.find(i=>i.productId==="curry-mutton")?.quantity,9);
assert.ok(p.stores[0].items.find(i=>i.productId==="curry-rice")?.coverage?.includes("3 kg"));
assert.ok(p.stores[0].items.find(i=>i.productId==="curry-potatoes")?.coverage?.includes("extra"));
assert.ok(p.missing.some(m=>m.item==="Tomatoes"&&!m.optional&&m.reason==="quantity_unavailable"));
assert.ok(!p.stores.flatMap(s=>s.items).some(i=>["curry-proposal","curry-unsafe","curry-stock-unknown","curry-rough"].includes(i.productId)));
pass("whole packs show coverage and overage; unknown size, price, counted stock and proposal rows are excluded, shortage remains visible");

try{
 for(const id of [owner,owner+"-other"])await prisma.user.create({data:{id,email:id+"@example.invalid",phone:"fixture:"+id,name:"Synthetic store owner",role:"VENDOR"}});
 await prisma.vendor.create({data:{id:vendorId,userId:owner,businessName:"FreshStop Umkomaas",services:["GROCERY"],approvalStatus:"APPROVED",proposalOnly:true}});
 await prisma.vendor.create({data:{id:otherId,userId:owner+"-other",businessName:"Another Synthetic Store",services:["GROCERY"],approvalStatus:"APPROVED",proposalOnly:false}});
 for(const item of pol){
   await prisma.product.create({data:{id:item.id,vendorId:item.proposalOnly?otherId:vendorId,name:item.name,category:item.category,
     available:true,priceConfirmed:item.priceConfirmed,price:item.priceCents/100}});
   if(item.stockRemaining!==undefined)await prisma.$executeRaw`UPDATE "Product" SET "stockRemaining"=${item.stockRemaining} WHERE id=${item.id}`;
 }
 const call=(message:string,earlier:string[]=[])=>
   POST(new Request("http://127.0.0.1/api/agent/order",{method:"POST",headers:{"content-type":"application/json"},
     body:JSON.stringify({message,area:"Umkomaas",history:earlier.map(s=>({role:"user",content:s}))})}));
 async function ask(text:string,history:string[]=[]){
   const r=await call(text,history);assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"no-store");return r.json();
 }
 const early=await ask(holiday,[initial]);
 assert.equal(early.plan?.brief?.people,33);
 assert.equal(early.plan?.brief?.merchant,"FreshStop Umkomaas");
 assert.deepEqual(early.plan.stores,[]);
 assert.deepEqual(early.taskState.draftActions,[]);
 assert.equal(early.bookingId,null);
 assert.ok(early.reply.includes("verified stock"));
 pass("actual Noah web handler renders a useful Christmas plan with no basket when FreshStop is still a proposal");
 await prisma.vendor.update({where:{id:vendorId},data:{proposalOnly:false}});
 const stocked=await ask(holiday,[initial]);
 assert.equal(stocked.plan.stores[0].vendorId,vendorId);
 assert.equal(stocked.plan.brief.people,33);
 assert.equal(stocked.plan.stores[0].items.find((i:{productId:string})=>i.productId==="curry-mutton").quantity,9);
 assert.ok(stocked.plan.missing.some((m:{item:string})=>m.item==="Tomatoes"));
 assert.equal(stocked.taskState.servings,33);
 const edit=await ask("Update this meal plan for 33 people. Occasion: Christmas lunch. In Umkomaas. With bread. My budget is R3000. No substitutions.",[initial,holiday]);
 assert.equal(edit.plan.brief.people,33);
 assert.equal(edit.plan.brief.side,"bread");
 assert.equal(edit.plan.brief.budgetCents,300000);
 assert.equal(edit.plan.brief.substitutions,"no");
 assert.ok(edit.plan.recipes[0].title.includes("Mutton"));
 assert.equal(edit.plan.brief.area,"Umkomaas");
 const tighter=await ask("My budget is R100.",[initial,holiday]);
 assert.equal(tighter.plan.brief.people,33);
 assert.ok(tighter.plan.constraintIssue);
 assert.equal(tighter.taskState.draftActions.every((a:{status:string})=>a.status==="blocked"),true);
 const allergen=await ask("No peanuts, please.",[initial,holiday]);
 assert.equal(allergen.plan.brief.people,33);
 assert.deepEqual(allergen.plan.stores,[]);
 assert.ok(allergen.plan.missing.some((m:{reason:string})=>m.reason==="dietary_unverified"));
 assert.equal(await prisma.booking.count(),0);
 assert.equal(await prisma.paymentEvent.count(),0);
 pass("Noah handler preserves 33 through edits, never auto-switches outlets, blocks an over-budget draft, and requires dietary evidence");
 console.log(passed+" Christmas concierge acceptance groups passed; no live catalogue or checkout used.");
}finally{await prisma.$disconnect();}
