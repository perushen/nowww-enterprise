import assert from "node:assert/strict";
import test from "node:test";
import {checkoutSpendLimit,verifyCheckoutSpend} from "../lib/checkout-spend-limit";
const cap=(maximumCents:number,inclusive=true,scope:"goods"|"delivered"="delivered")=>({maximumCents,inclusive,scope});
test("goods budget does not include delivery; delivered budget does",()=>{
  assert.doesNotThrow(()=>verifyCheckoutSpend(cap(10000,true,"goods"),9999,13499));
  assert.throws(()=>verifyCheckoutSpend(cap(10000),9999,13499),/R134.99.*R100.00/);
});
test("strict and inclusive exact-cent budgets are not interchangeable",()=>{
  assert.doesNotThrow(()=>verifyCheckoutSpend(cap(13499),9999,13499));
  assert.throws(()=>verifyCheckoutSpend(cap(13499,false),9999,13499),/under R134.99/);
  assert.doesNotThrow(()=>verifyCheckoutSpend(cap(13500,false),9999,13499));
});
test("absent budget preserves existing checkout; malformed caps and totals fail closed",()=>{
  assert.equal(checkoutSpendLimit(undefined),undefined);
  assert.doesNotThrow(()=>verifyCheckoutSpend(undefined,9999,13499));
  assert.deepEqual(checkoutSpendLimit(cap(9999)),cap(9999));
  for(const value of [null,[],{},cap(-1),cap(1.01),cap(1e10),{...cap(1),scope:"both"},{...cap(1),inclusive:"true"},{...cap(1),price:100}]) assert.throws(()=>checkoutSpendLimit(value));
  for(const total of [NaN,Infinity,9998,13499.5]) assert.throws(()=>verifyCheckoutSpend(cap(14000),9999,total),/could not be verified/);
});
