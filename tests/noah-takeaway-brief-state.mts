import assert from "node:assert/strict";
import test from "node:test";
import { takeawayBriefIndex as index,takeawayReferenceAnchor as reference } from "../lib/noah/takeaway-brief-state";
const brief = {role:"agent",plan:{takeaway:{people:4}}} as const;
const unrelated = {role:"agent",plan:null} as const;
const following = {role:"user"} as const;

test("only the latest matching agent brief owns the editor", () => {
  assert.equal(index([], false), -1);
  assert.equal(index([brief], false), 0);
  assert.equal(index([brief, following, brief], false), 2);
  assert.equal(index([brief, following, unrelated], false), -1);
  assert.equal(index([{...brief,safety:{level:"emergency"}}], false), -1);
});

test("an outstanding revision keeps the previous brief visible only while pending", () => {
  assert.equal(index([brief, following], true), 0);
  assert.equal(index([brief, following], false), -1);
  assert.equal(index([brief, following, unrelated, following], true), -1);
});

test("reference is retained only for recognized revisions of the same brief",()=>{
 const open={role:"user",content:"Takeaway for four from FreshStop"} as const;
 const edit={role:"user",content:"Skip drinks"} as const;
 const next={role:"user",content:"Takeaway for two from FreshStop"} as const;
 const away={role:"user",content:"Find a lift to Durban"} as const;
 assert.equal(reference([open,brief],false),1);
 assert.equal(reference([open,brief,edit],true),1);
 assert.equal(reference([open,brief,edit,brief,edit,brief],false),1);
 assert.equal(reference([open,brief,next],true),-1);
 assert.equal(reference([open,brief,next,brief],false),3);
 assert.equal(reference([open,brief,away,unrelated],false),-1);
 assert.equal(reference([open,brief,edit],false),-1);
});

import { takeawayBudgetRevision } from "../lib/noah/takeaway-brief-state";
test("budget edits keep the photo reference in the same brief",()=>{
 const open={role:"user",content:"Takeaway for four from FreshStop"} as const;
 const edit={role:"user",content:takeawayBudgetRevision("128.99",false,true)!.text} as const;
 assert.equal(reference([open,brief,edit],true),1);
 assert.equal(reference([open,brief,edit,brief],false),1);
});
