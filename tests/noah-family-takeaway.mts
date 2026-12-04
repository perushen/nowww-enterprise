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
