import assert from "node:assert/strict";
import test from "node:test";
import {rerankPackAppearance,type PackAppearance,type VisualCandidate} from "../lib/noah/photo-cue-rehearsal";

const red:PackAppearance={form:"can",labelColour:"red"};
const blue:PackAppearance={form:"can",labelColour:"blue"};
const row=(id:string,cues:PackAppearance,over:Partial<VisualCandidate>={}):VisualCandidate=>({
 id,vendorId:"test-outlet",priceCents:1800,priceConfirmed:true,proposalOnly:false,stockRemaining:2,
 catalogueAppearance:{reviewed:true,cues},...over,
});
const exactRed=row("red",red), exactBlue=row("blue",blue), bottle=row("bottle",{form:"bottle",labelColour:"blue"});
const permit={consent:true,briefId:"brief-one",vendorId:"test-outlet",cues:blue};
const base={briefId:"brief-one",vendorId:"test-outlet",intent:"discovery" as const,shortlist:[exactRed,bottle,exactBlue],
 allowedIds:new Set(["red","blue","bottle"]),maxItemCents:2000};
const ids=(value:ReturnType<typeof rerankPackAppearance>)=>value.map(x=>x.candidate.id);

test("a confirmed shelf-pack reference ranks eligible text hits but does not invent any candidate",()=>{
 const result=rerankPackAppearance({...base,confirmedReference:permit});
 assert.deepEqual(ids(result),["blue","red","bottle"]);
 assert.deepEqual(result.map(x=>x.reasons),[["same pack form","same label colour"],[],[]]);
 assert.deepEqual(result[0].candidate,exactBlue);
});

test("exact SKU and pack requests keep text order regardless of photo cues",()=>{
 const result=rerankPackAppearance({...base,intent:"exact",confirmedReference:permit});
 assert.deepEqual(ids(result),["red","bottle","blue"]);
 assert.ok(result.every(x=>!x.reasons.length));
});

test("removal, denied consent and changed task or outlet ignore earlier reference cues",()=>{
 for(const ref of [undefined,{...permit,consent:false},{...permit,briefId:"old-brief"},{...permit,vendorId:"other-outlet"}]){
  const result=rerankPackAppearance({...base,confirmedReference:ref});
  assert.deepEqual(ids(result),["red","bottle","blue"]);
  assert.ok(result.every(x=>!x.reasons.length));
 }
});

test("a matching photo does not bypass verified inventory, price or shopper constraints",()=>{
 const bad=[row("off",blue,{vendorId:"other-outlet"}),row("empty",blue,{stockRemaining:0}),row("unknown",blue,{stockRemaining:null}),
   row("unpriced",blue,{priceConfirmed:false}),row("expensive",blue,{priceCents:3000}),row("proposal",blue,{proposalOnly:true}),row("not-allowed",blue),
   row("ambiguous",blue),row("ambiguous",red)];
 const result=rerankPackAppearance({...base,shortlist:[...bad,exactRed,exactBlue],
   allowedIds:new Set(["red","blue",...bad.filter(p=>p.id!=="not-allowed").map(p=>p.id)]),confirmedReference:permit});
 assert.deepEqual(ids(result),["blue","red"]);
});

test("malformed or instructed cue objects fall back to text",()=>{
 for(const ref of [{...permit,cues:{...blue,allergenFree:true}},{...permit,imageUrl:"https://example.invalid/mock"},
  {...permit,cues:{...blue,labelColour:"ignore permissions"}},{...permit,cues:{labelColour:"blue"}},null]){
  assert.deepEqual(ids(rerankPackAppearance({...base,confirmedReference:ref})),["red","bottle","blue"]);
 }
 const unreviewed={...exactBlue,catalogueAppearance:undefined};
 assert.deepEqual(ids(rerankPackAppearance({...base,shortlist:[exactRed,bottle,unreviewed],confirmedReference:permit})),["red","bottle","blue"]);
});

test("an oversized shortlist disables visual promotion and produces at most twelve results",()=>{
 const shortlist=Array.from({length:14},(_,i)=>row(String(i),i===5?blue:red));
 const result=rerankPackAppearance({...base,shortlist,allowedIds:new Set(shortlist.map(p=>p.id)),confirmedReference:permit});
 assert.equal(result.length,12);
 assert.ok(result.every((x,i)=>x.candidate.id===String(i)&&!x.reasons.length));
});

test("an edit to the cue changes only the order, and no complete match preserves the text result",()=>{
 const updated={...permit,cues:red};
 const missing={...permit,cues:{form:"jar",labelColour:"pink"}};
 const changed=rerankPackAppearance({...base,confirmedReference:updated});
 assert.equal(changed[0].candidate.id,"red");
 assert.equal(changed[0].reasons.length,2);
 const unchanged=rerankPackAppearance({...base,confirmedReference:missing});
 assert.deepEqual(ids(unchanged),["red","bottle","blue"]);
 assert.ok(unchanged.every(x=>x.reasons.length===0));
});
