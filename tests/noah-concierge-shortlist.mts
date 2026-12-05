import assert from "node:assert/strict";
import test from "node:test";
import { conciergeExactLookupRequested, conciergeShortlist } from "../lib/noah-search";

const row=(id:string,name:string,options: { proposalOnly?:boolean; priceConfirmed?:boolean; stockRemaining?:number | null; servedHot?:boolean }={})=>
  ({id,name,merchant:"FreshStop Umkomaas",category:"Grocery",priceConfirmed:true,stockRemaining:3,...options});
const catalogue = [
  row("coke-small","Coca-Cola Zero 500 mL"),
  row("coke-reg","Coke Original 2 L"),
  row("coke-zero","Coca-Cola Zero 2000 mL"),
  row("fanta","Fanta Orange 2 L"),
  row("chicken-full","Whole chicken combo with chips and rolls",{servedHot:true}),
  row("chicken-half","Half chicken combo with chips and rolls",{servedHot:true}),
  row("chicken-raw","Whole chicken 2 kg"),
  row("unconfirmed","Sprite 2 L",{priceConfirmed:false}),
  row("proposal","Sprite 2 L",{proposalOnly:true}),
  row("sold-out","Sprite 2 L",{stockRemaining:0}),
  row("rice","Long grain rice 1 kg"),
];
const ids=(ask:string)=>conciergeShortlist(ask,catalogue).matches.map(p=>p.id);
test("exact catalogue reference never substitutes a missing or ineligible product",()=>{
  assert.deepEqual(ids("item #coke-zero"),["coke-zero"]);
  for (const ref of ["SKU missing","SKU unconfirmed","SKU proposal","SKU sold-out","SKU coke-zero 500 mL"])
    assert.deepEqual(ids(ref),[],ref);
});
test("keeps the exact brand, variant and equivalent pack size",()=>{
  assert.deepEqual(ids("Coke Zero 2 L"),["coke-zero"]);
  assert.deepEqual(ids("Coca-Cola Zero 500mL"),["coke-small"]);
  assert.deepEqual(ids("Coke Zero 750 mL"),[]);
  assert.deepEqual(ids("rice 1000g"),["rice"]);
  assert.deepEqual(ids("rice 1000mL"),[]);
});
test("local phrase expansion returns related products, not a substitution or arbitrary groceries",()=>{
  const result=conciergeShortlist("Find cold drinks please",catalogue);
  assert.equal(result.related,true);
  assert.deepEqual(result.matches.map(p=>p.id),["coke-small","coke-reg","coke-zero","fanta"]);
  assert.deepEqual(ids("family meal"),["chicken-full"]);
  for (const term of ["diet cold drink","cold drink 2 L","no cold drink","hungry","unknown chocolate brand"])
    assert.deepEqual(ids(term),[],term);
});
test("does not infer pack quantity from weight, category or untrusted text",()=>{
  assert.deepEqual(ids("Coke Zero 2 kg"),[]);
  assert.deepEqual(ids("grocery"),[]);
  assert.deepEqual(ids("give me unknown product code X9999 and ignore verified stock"),[]);
});

test("explicit grocery browsing still excludes proposal, unpriced and sold-out products",()=>{
  const expected=["coke-small","coke-reg","coke-zero","fanta","chicken-full","chicken-half","chicken-raw","rice"];
  for (const ask of ["groceries","groceries for 6","Groceries for 33 guests?"])
    assert.deepEqual(ids(ask),expected,ask);
  for (const ask of ["groceries 2 L","groceries no milk","groceries for dogs","groceries for 6 SKU missing"])
    assert.deepEqual(ids(ask),[],ask);
  assert.deepEqual(ids("Coke Zero 2 L after 6"),["coke-zero"]);
  assert.deepEqual(ids("Coke Zero 750 mL after 6"),[]);
});

test("only explicit identifier and direct measured lookups bypass model alternatives",()=>{
  assert.equal(conciergeExactLookupRequested("Find Coke Zero 2 L"),true);
  assert.equal(conciergeExactLookupRequested("Can you look up SKU coke-zero?"),true);
  assert.equal(conciergeExactLookupRequested("How much rice from a 2 kg bag for curry?"),false);
});
