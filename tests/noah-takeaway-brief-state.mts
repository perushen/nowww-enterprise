import assert from "node:assert/strict";
import test from "node:test";
import { takeawayBriefIndex as index } from "../lib/noah/takeaway-brief-state";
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
