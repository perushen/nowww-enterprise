import test from "node:test";
import assert from "node:assert/strict";
import { reconcileNowwwTreasuryLedger } from "../lib/x402-mainnet-merchant-report";
const transaction = "0x" + "ab".repeat(32);
const base = {
 bookingId:"book1", status:"COMPLETED", paymentStatus:"PAID", provider:"x402-mainnet",
 totalCents: 25_000, creditCents: 0, merchantId:"vendor1",
 intent:{status:"PAID",amountCents:25_000,amountAtomic:"13950000",receiver:"0x1111111111111111111111111111111111111111",transaction,receiptVerified:true},
 ledger:[
  {account:"CUSTOMER",amountCents:25_000,currency:"zar",reference:"book1:charge"},
  {account:"MERCHANT",amountCents:-21_000,currency:"zar",reference:"book1:merchandise"},
  {account:"PLATFORM",amountCents:-4_000,currency:"zar",reference:"book1:transport-hold"},
  {account:"PLATFORM",amountCents:4_000,currency:"zar",reference:"book1:transport-release"},
  {account:"DRIVER",amountCents:-3_000,currency:"zar",reference:"book1:driver-earning"},
  {account:"PLATFORM",amountCents:-1_000,currency:"zar",reference:"book1:platform-fee"},
 ],
 providerEvents:[{providerEventId:"x402-mainnet:settled:"+transaction,amountCents:25_000,bookingId:"book1"}],
};
test("balanced real USDC settlement books ZAR merchant, driver, platform and holds payout",()=>{
 const r=reconcileNowwwTreasuryLedger(base);
 assert.equal(r.reconciled,true,JSON.stringify(r.discrepancies));
 assert.equal(r.merchantLiabilityCents,21_000);
 assert.equal(r.driverLiabilityCents,3_000);
 assert.equal(r.transportHeldCents,0);
 assert.equal(r.ledgerNetCents,0);
 assert.equal(r.payoutReleaseAuthorized,false);
});
test("before delivery, transport stays held and merchant is not yet disbursable",()=>{
 const r=reconcileNowwwTreasuryLedger({...base,status:"IN_PROGRESS",ledger:base.ledger.slice(0,3)});
 assert.equal(r.reconciled,true,JSON.stringify(r.discrepancies));
 assert.equal(r.transportHeldCents,4_000);
 assert.equal(r.awaitingCompletion,true);
 assert.equal(r.payoutReleaseAuthorized,false);
});
test("missing onchain verification or charge, duplicate charge and currency imbalance are rejected",()=>{
 assert.equal(reconcileNowwwTreasuryLedger({...base,intent:{...base.intent,receiptVerified:false}}).reconciled,false);
 assert.equal(reconcileNowwwTreasuryLedger({...base,ledger:base.ledger.filter(e=>e.account!=="CUSTOMER")}).reconciled,false);
 assert.equal(reconcileNowwwTreasuryLedger({...base,providerEvents:[]}).reconciled,false);
 assert.equal(reconcileNowwwTreasuryLedger({...base,ledger:[...base.ledger,{account:"CUSTOMER",amountCents:25_000,currency:"zar",reference:"book1:charge"}]}).reconciled,false);
 assert.equal(reconcileNowwwTreasuryLedger({...base,ledger:base.ledger.map(e=>({...e,currency:"usd"}))}).reconciled,false);
});
