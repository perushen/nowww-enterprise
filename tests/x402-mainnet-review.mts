import assert from "node:assert/strict";
import test from "node:test";
import { assertMainnetCheckoutSnapshot } from "../lib/x402-mainnet-review";
const id="bk_order_1", origin="https://nowww.co.za";
const receiver="0x1111111111111111111111111111111111111111";
const req={
  scheme:"exact",network:"eip155:8453",asset:"0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  amount:"17000000",payTo:receiver,maxTimeoutSeconds:40,
  extra:{name:"USD Coin",version:"2",assetTransferMethod:"eip3009",paymentFlow:"upfront"},
};
const review=()=>({
  bookingId:id,bookingStatus:"PENDING",available:true,provider:"x402-mainnet",
  attempt:{
    id:"intent_01",status:"PREPARED",amountCents:12500,amountAtomic:"17000000",
    nonce:"0x"+"ab".repeat(32),receiver,network:"eip155:8453",
    asset:"0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    expiresAt:"2026-10-26T14:00:00Z",transaction:null,requirements:req,
    required:{
      x402Version:2,
      resource:{url:origin+"/api/checkout/x402/mainnet?bookingId="+id,
        description:"NOWWW merchant payment",mimeType:"application/json"},
      accepts:[req],
    },
  },
});
test("valid exact Base-mainnet terms pass through unchanged",()=>{
  const r=review();
  assert.equal(assertMainnetCheckoutSnapshot(r,id,origin),r);
  assert.deepEqual(assertMainnetCheckoutSnapshot({bookingId:id,bookingStatus:"UNPAID",provider:null,available:false,attempt:null},id,origin).attempt,null);
});
test("no swapped order, provider or unexpected x402 challenge",()=>{
  assert.throws(()=>assertMainnetCheckoutSnapshot(review(),"different",origin));
  assert.throws(()=>assertMainnetCheckoutSnapshot({...review(),provider:"paystack"},id,origin));
  assert.throws(()=>assertMainnetCheckoutSnapshot({...review(),attempt:{...review().attempt,
    required:{...review().attempt.required,resource:{...review().attempt.required.resource,
      url:"https://nowww.co.za.evil.test/api/checkout/x402/mainnet?bookingId="+id}}}},id,origin));
});
test("a mismatched accepts array never reaches wallet signing",()=>{
  const r=review();
  const altered=(accept: unknown)=>({...r,attempt:{...r.attempt,required:{...r.attempt.required,accepts:[accept]}}});
  assert.throws(()=>assertMainnetCheckoutSnapshot(altered({...req,amount:"1"}),id,origin));
  assert.throws(()=>assertMainnetCheckoutSnapshot(altered({...req,payTo:"0x2222222222222222222222222222222222222222"}),id,origin));
  assert.throws(()=>assertMainnetCheckoutSnapshot(altered({...req,extra:{...req.extra,paymentFlow:"unknown"}}),id,origin));
  assert.throws(()=>assertMainnetCheckoutSnapshot(altered({...req,network:"eip155:84532"}),id,origin));
  assert.throws(()=>assertMainnetCheckoutSnapshot(altered(null),id,origin));
});
test("malformed and ambiguous resource URLs are refused",()=>{
  const r=review();
  for(const suffix of ["&bookingId="+id,"&next=/admin","#hidden","&amount=1"]){
    const resource={...r.attempt.required.resource,url:r.attempt.required.resource.url+suffix};
    assert.throws(()=>assertMainnetCheckoutSnapshot({...r,attempt:{...r.attempt,required:{...r.attempt.required,resource}}},id,origin));
  }
  assert.throws(()=>assertMainnetCheckoutSnapshot(r,id,"https://other.example"));
});
test("wrong token, invalid decimals and unsupported chain are refused",()=>{
  const r=review();
  for(const a of [
    {...r.attempt,asset:"0x2222222222222222222222222222222222222222"},
    {...r.attempt,amountAtomic:"-1"},
    {...r.attempt,nonce:"0xdeadbeef"},
    {...r.attempt,requirements:{...req,maxTimeoutSeconds:0}},
  ]) assert.throws(()=>assertMainnetCheckoutSnapshot({...r,attempt:a},id,origin));
});
