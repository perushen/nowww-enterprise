import assert from "node:assert/strict";
import test from "node:test";
import { fareForDistance } from "../lib/ride/tariffs";
import { calculateFare } from "../lib/ride/pricing";
import { RIDE_PRODUCTS } from "../lib/ride/products";
test("interim tiers charge road distance with minimums and no simulated surge",()=>{
 for(const product of RIDE_PRODUCTS){
  const fare=fareForDistance(10,product.id);
  assert.equal(fare.totalCents,Math.max(product.pricing.minimum*100,product.pricing.base*100+product.pricing.perKm*1000));
  assert.equal(calculateFare(product,{distanceKm:10,tripMin:180,surgeMultiplier:5}).total,fare.totalCents/100);
  assert.equal(fareForDistance(0.1,product.id).totalCents,product.pricing.minimum*100);
 }
});
test("deliveries use their own tariff and amounts reconcile to cents",()=>{
 const fare=fareForDistance(10,"go","DELIVERY");assert.equal(fare.totalCents,7700);
 const short=fareForDistance(0.123,"go","DELIVERY");assert.equal(short.totalCents,2500);
 assert.equal(short.baseCents+short.distanceCents+short.minimumAdjustmentCents,short.totalCents);
 for(const distance of [NaN,Infinity,-1,0,1001])assert.throws(()=>fareForDistance(distance,"go"));
 assert.throws(()=>fareForDistance(5,"unknown"));
});
