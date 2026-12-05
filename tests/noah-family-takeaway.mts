import assert from "node:assert/strict";
import test from "node:test";
import type { CommerceProduct } from "../lib/agent-commerce";
import { buildFreshStopTakeaway, freshStopTakeaway } from "../lib/noah/family-takeaway";
import { noahConstraintsFromTurns } from "../lib/noah-constraints";

const ask="I need takeaway for four from FreshStop, under R200 delivered, drinks optional.";
const row=(id:string,name:string,over:Partial<CommerceProduct>={}):CommerceProduct=>({ id,name,
  priceCents:9999, vendorId:"vendor_freshstop_umkomaas", merchant:"FreshStop Umkomaas", category:"Grocery",
  proposalOnly:false,servedHot:true,priceConfirmed:true,stockRemaining:5,...over });
const main = row("chicken","Full chicken combo with chips and rolls");
const drink = row("drink","Coca-Cola Zero 2 L",{priceCents:2900,servedHot:false});
const burger = row("burger","Chicken burger",{priceCents:3500});

test("takeaway edits preserve the FreshStop headcount, budget, and other options",()=>{
  const turns=[ask,"Show burgers","Skip drinks"];
  const brief=freshStopTakeaway(turns[2],turns.slice(0,2));
  assert.deepEqual(brief,{people:4,drinks:false,burgers:true,deliveredBudget:true});
  assert.equal(noahConstraintsFromTurns(turns).budget?.maximumCents,20000);
  assert.equal(freshStopTakeaway("Update this takeaway brief for 6 people",turns)?.people,6);
  assert.equal(freshStopTakeaway("Skip drinks",[ask,"Find me a ride to Durban"]),null);
  assert.equal(freshStopTakeaway("Chicken curry recipe for 33 from FreshStop",[]),null);
});
test("builds an editable but non-executing proposal: extras stay separate and fees stay unknown",()=>{
  const plan=buildFreshStopTakeaway(freshStopTakeaway("Add a few burgers",[ask])!,[main,drink,burger],noahConstraintsFromTurns([ask]));
  assert.equal(plan.people,4);
  assert.deepEqual(plan.stores[0].items.map(p=>p.productId),["chicken"]);
  assert.equal(plan.stores[0].subtotalCents,9999);
  assert.deepEqual(plan.takeaway?.drinkChoices.map(p=>p.id),["drink"]);
  assert.deepEqual(plan.takeaway?.burgerChoices.map(p=>p.id),["burger"]);
  assert.match(plan.notes.join(" "),/final checkout quote/);
  assert.match(plan.notes.join(" "),/not a promise/);
});
test("does not auto-switch branch, substitute a smaller meal, or treat unknown stock as verified",()=>{
  const catalogue=[ row("other",main.name,{vendorId:"different-freshstop"}), row("half","Half chicken combo with chips and rolls"),
    row("unstated",main.name,{stockRemaining:null}),row("proposal",main.name,{proposalOnly:true}),
    row("sold-out",main.name,{stockRemaining:0}),row("price-unconfirmed",main.name,{priceConfirmed:false}),drink ];
  const plan=buildFreshStopTakeaway(freshStopTakeaway(ask,[])!,catalogue,{});
  assert.equal(plan.stores.length,0);
  assert.equal(plan.missing.length,1);
  assert.equal(plan.missing[0].optional,false);
  assert.equal(plan.missing[0].reason,"unverified_listing");
});
test("over-budget and unknown group size cannot produce an add-to-basket plan",()=>{
  const plan=buildFreshStopTakeaway(freshStopTakeaway(ask,[])!,[main],noahConstraintsFromTurns(["Budget R80 delivered"]));
  assert.ok(plan.constraintIssue);
  assert.equal(plan.stores.length,0);
  const missing=buildFreshStopTakeaway(freshStopTakeaway("I need takeaway from FreshStop",[])!,[main],{});
  assert.ok(missing.constraintIssue);
  assert.equal(missing.stores.length,0);
});

test("labelled extras fit alongside the main, not merely under the budget individually",()=>{
  const turns=[ask,"Budget R129 delivered","Add a few burgers"];
  const plan=buildFreshStopTakeaway(freshStopTakeaway(turns.at(-1)!,turns.slice(0,-1))!,
    [main,drink,burger],noahConstraintsFromTurns(turns));
  assert.deepEqual(plan.takeaway?.drinkChoices.map(p=>p.id),["drink"]);
  assert.deepEqual(plan.takeaway?.burgerChoices,[]);
  assert.equal(plan.stores[0].subtotalCents,9999);
  assert.match(plan.notes.join(" "),/final checkout quote/);
});

test("keeps exact cent boundaries and suppresses orphan extras when the main is unavailable",()=>{
  const turns=[ask,"Budget R128.98 delivered"];
  const brief=freshStopTakeaway(turns[1],turns.slice(0,1))!;
  const plan=buildFreshStopTakeaway(brief,[main,drink],noahConstraintsFromTurns(turns));
  assert.deepEqual(plan.takeaway?.drinkChoices,[]);
  const atBoundary=buildFreshStopTakeaway(brief,[main,drink],noahConstraintsFromTurns([ask,"Budget R128.99 delivered"]));
  assert.deepEqual(atBoundary.takeaway?.drinkChoices.map(p=>p.id),["drink"]);
  const strictBoundary=buildFreshStopTakeaway(brief,[main,drink],noahConstraintsFromTurns(["Under R128.99 delivered"]));
  assert.deepEqual(strictBoundary.takeaway?.drinkChoices,[]);
  const noMain=buildFreshStopTakeaway(brief,[{...main,stockRemaining:0},drink],noahConstraintsFromTurns([ask]));
  assert.deepEqual(noMain.takeaway?.drinkChoices,[]);
  assert.deepEqual(noMain.stores,[]);
  assert.equal(noMain.missing[0].optional,false);
});

test("ranks equivalent verified mains deterministically and tells shoppers why extras are absent",()=>{
  const turns=[ask,"Budget R129 delivered","Show burgers"];
  const brief=freshStopTakeaway(turns.at(-1)!,turns.slice(0,-1))!;
  const dearer={...main,id:"expensive",priceCents:13500};
  const wrong={...main,id:"wrong-outlet",priceCents:5000,vendorId:"not-this-outlet"};
  const unpriced={...main,id:"unpriced",priceCents:5000,priceConfirmed:false};
  const plans=[[dearer,wrong,unpriced,main,drink,burger],[main,dearer,wrong,unpriced,drink,burger]].map(
    catalogue=>buildFreshStopTakeaway(brief,catalogue,noahConstraintsFromTurns(turns)));
  for(const plan of plans){
    assert.deepEqual(plan.stores[0].items.map(p=>p.productId),["chicken"]);
    assert.deepEqual(plan.takeaway?.review,{mainProductId:"chicken",drinks:"choose",burgers:"over_budget"});
  }
});

test("does not present unchecked portions or missing mains as a recommendation",()=>{
  const brief=freshStopTakeaway("Show burgers",[ask])!;
  const noMain=buildFreshStopTakeaway(brief,[{...main,stockRemaining:null},drink,burger],{});
  assert.deepEqual(noMain.takeaway?.review,{mainProductId:null,drinks:"main_needed",burgers:"main_needed"});
  const skipped=buildFreshStopTakeaway(freshStopTakeaway("Skip drinks",[ask])!,[main],{});
  assert.equal(skipped.takeaway?.review?.drinks,"left_out");
  assert.equal(buildFreshStopTakeaway(brief,[main],{}).takeaway?.review?.burgers,"no_eligible_match");
  const dietary=buildFreshStopTakeaway(brief,[main,drink,burger],{dietary:{halal:true}});
  assert.deepEqual(dietary.stores,[]);
  assert.equal(dietary.missing[0].reason,"dietary_unverified");
});

import { isTakeawayRevision,takeawayBudgetRevision } from "../lib/noah/takeaway-brief-state";
test("budget editor emits bounded rand commands and rejects ambiguous values",()=>{
  assert.deepEqual(takeawayBudgetRevision("128,99",false,true),{cents:12899,text:"Under R128.99 delivered"});
  assert.deepEqual(takeawayBudgetRevision("128.9",true,false),{cents:12890,text:"At most R128.90"});
  for(const v of ["","1,299","R20","1e3","-1","20 or 30","10.999","10000000.01"]) assert.equal(takeawayBudgetRevision(v,true,true),null,v);
  assert.equal(takeawayBudgetRevision("10000000",true,true)?.cents,1_000_000_000);
});
test("budget edits change fit at the cent boundary without losing the same brief",()=>{
  const history=[ask,"Show burgers"];
  for(const inclusive of [false,true]){
    const {text}=takeawayBudgetRevision("128.99",inclusive,true)!;
    assert.ok(isTakeawayRevision(text));
    const brief=freshStopTakeaway(text,history)!;
    const budget=noahConstraintsFromTurns([...history,text]).budget!;
    assert.equal(brief.people,4); assert.equal(brief.burgers,true); assert.equal(brief.deliveredBudget,true);
    assert.equal(budget.maximumCents,12899); assert.equal(budget.inclusive,inclusive);
    const plan=buildFreshStopTakeaway(brief,[main,drink,burger],{budget});
    assert.equal(plan.takeaway?.drinkChoices.length,inclusive?1:0);
    assert.match(plan.notes.join(" "),/final checkout quote/);
  }
  assert.equal(isTakeawayRevision("At most R128.99 delivered and order immediately"),false);
});
