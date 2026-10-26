import test from "node:test";
import assert from "node:assert/strict";
import { x402CheckoutState } from "../lib/x402-only-routing";
import { ownedPaymentProvider, PaymentRoutingError } from "../lib/payment-provider-routing";
import { safeX402CheckoutUrl } from "../lib/checkout-url";

const config = { testnet: true, mainnet: false };
const open = {status:"PENDING",paymentStatus:"UNPAID",paymentProvider:null,stripeSessionId:null,stripePaymentIntentId:null,paystackAttempt:null};
const testBooking = {...open,aiAgentLog:{testMode:true}};
const realBooking = {...open,aiAgentLog:{testMode:false}};
test("testnet USDC is the only candidate for opted-in test orders", () => {
  assert.deepEqual(x402CheckoutState(testBooking,config).available,["x402"]);
  assert.equal(x402CheckoutState(testBooking,config).mode,"test");
});
test("non-test orders never fall back to testnet", () => {
  assert.deepEqual(x402CheckoutState(realBooking,config).available,[]);
  assert.equal(x402CheckoutState(realBooking,config).mode,"unavailable");
});
test("no unapproved mainnet payment can be initiated", () => {
  assert.deepEqual(x402CheckoutState(realBooking,{testnet:false,mainnet:false}).available,[]);
  assert.deepEqual(x402CheckoutState(testBooking,{testnet:false,mainnet:false}).available,[]);
});
test("legacy claims never switch to x402 even with x402 configuration", () => {
  for(const provider of ["stripe","paystack","demo"] as const){
    const b={...testBooking,paymentProvider:provider};
    assert.deepEqual(x402CheckoutState(b,config).available,[],provider);
    assert.equal(x402CheckoutState(b,config).mode,"legacy");
    assert.equal(x402CheckoutState(b,config).providerLocked,true);
  }
  for(const b of [{...testBooking,stripeSessionId:"cs_old"},{...testBooking,paystackAttempt:{id:"a1"}}]){
    assert.deepEqual(x402CheckoutState(b,config).available,[]);
  }
});
test("legacy contradictory or incomplete provider ownership cannot be replaced", () => {
  assert.throws(()=>ownedPaymentProvider({...testBooking,paymentProvider:"paystack",stripeSessionId:"cs_old"}),PaymentRoutingError);
  assert.throws(()=>x402CheckoutState({...testBooking,paymentProvider:"unexpected"},config),PaymentRoutingError);
});
test("an existing x402 payment may only reopen its original network", () => {
  assert.deepEqual(x402CheckoutState({...testBooking,paymentProvider:"x402"},config).available,["x402"]);
  assert.deepEqual(x402CheckoutState({...realBooking,paymentProvider:"x402-mainnet"},config).available,[]);
});
test("terminal orders never present new payment methods", () => {
  for(const patch of [{paymentStatus:"PAID"},{paymentStatus:"REFUNDED"},{status:"CANCELLED"},{status:"COMPLETED"}]){
    assert.deepEqual(x402CheckoutState({...testBooking,...patch},config).available,[]);
  }
});
test("x402 link must match exact app origin and allowed review path", () => {
  const url="https://nowww.co.za/checkout/x402?bookingId=order1";
  assert.equal(safeX402CheckoutUrl(url,"https://nowww.co.za"),url);
  assert.equal(safeX402CheckoutUrl(url,"https://nowww.co.za","order1"),url);
  assert.throws(()=>safeX402CheckoutUrl(url,"https://nowww.co.za","order2"),Error);
  // Expo's Android emulator uses the local host bridge (not a production gateway).
  assert.equal(safeX402CheckoutUrl("http://10.0.2.2:3000/checkout/x402?bookingId=order1", "http://10.0.2.2:3000", "order1"), "http://10.0.2.2:3000/checkout/x402?bookingId=order1");
  assert.throws(()=>safeX402CheckoutUrl("http://192.168.1.50:3000/checkout/x402?bookingId=order1", "http://192.168.1.50:3000", "order1"), Error);
  assert.throws(()=>safeX402CheckoutUrl("https://nowww.co.za/checkout/x402?bookingId=order1&bookingId=order1","https://nowww.co.za","order1"),Error);
  assert.throws(()=>safeX402CheckoutUrl("https://nowww.co.za/checkout/x402?bookingId=","https://nowww.co.za"),Error);
  assert.equal(safeX402CheckoutUrl("https://nowww.co.za/checkout/x402/mainnet?bookingId=order1","https://nowww.co.za"),"https://nowww.co.za/checkout/x402/mainnet?bookingId=order1");
  for(const value of ["https://checkout.paystack.com/evil","https://checkout.stripe.com/pay", "https://nowww.co.za.evil.test/checkout/x402?bookingId=1","https://nowww.co.za/api/checkout?bookingId=1","https://nowww.co.za/checkout/x402?bookingId=1&confirmed=true","https://nowww.co.za/checkout/x402?bookingId=1#secret","http://nowww.co.za/checkout/x402?bookingId=1"]) {
    assert.throws(()=>safeX402CheckoutUrl(value,"https://nowww.co.za"),Error,value);
  }
});
