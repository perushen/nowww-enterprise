import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TakeawayMatchDetails, takeawayExtraStatus } from "../components/agent/takeaway-match-details";

test("the detail preserves separate match, catalogue and unknowns sections without asserting a sale",()=>{
  const html=renderToStaticMarkup(createElement(TakeawayMatchDetails,{currentPlan:true}));
  assert.match(html,/<details/);
  assert.match(html,/<summary>Why this matches<\/summary>/);
  assert.match(html,/requested outlet/);
  assert.match(html,/Stock is not reserved here/);
  assert.match(html,/serving size of one combo hasn/);
  assert.match(html,/Review the current price, stock and delivery fee at checkout/);
  assert.match(renderToStaticMarkup(createElement(TakeawayMatchDetails,{currentPlan:false})),/when that plan was prepared/);
});

test("a budget-hidden option is not reported as unverified stock",()=>{
  assert.match(takeawayExtraStatus("over_budget",true,0),/before delivery/);
  assert.match(takeawayExtraStatus("no_eligible_match",true,0),/no verified match/);
  assert.equal(takeawayExtraStatus(undefined,true,0),"no options shown for this brief");
});
