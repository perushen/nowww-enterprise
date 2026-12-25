/** A private reward summary is not proof if it is partial, from another
 * user, or mis-shaped. Shared by the web and native presentation boundaries. */
export type RewardSummaryReceipt={
  scope:"self";ownerId:string;authSubject:string|null;enabled:boolean;historyReviewRequired:boolean;
  balance:{availableCents:number;pendingCents:number;reservedCents:number;reviewCents:number;reviewReservedCents:number;reviewLotCount:number};
  tier:{label:string;ordersInWindow:number;windowDays:number};
  referral:{code:string|null;note:string};
  terms:{version:string;enabled:boolean;lines:string[]};
};
const record=(v:unknown):Record<string,unknown>|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const cents=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
export function matchesRewardSummary(value:unknown,expected:{ownerId?:string;authSubject?:string}):value is RewardSummaryReceipt {
  const v=record(value),balance=record(v?.balance),tier=record(v?.tier),referral=record(v?.referral),terms=record(v?.terms);
  if(!v||!balance||!tier||!referral||!terms)return false;
  if(v.scope!=="self"||typeof v.ownerId!=="string"||!v.ownerId||
    !(v.authSubject===null||typeof v.authSubject==="string")||
    (!expected.ownerId&&!expected.authSubject)||
    (expected.ownerId!==undefined&&v.ownerId!==expected.ownerId)||
    (expected.authSubject!==undefined&&v.authSubject!==expected.authSubject))return false;
  return typeof v.enabled==="boolean"&&typeof v.historyReviewRequired==="boolean"&&
    cents(balance.availableCents)&&cents(balance.pendingCents)&&cents(balance.reservedCents)&&cents(balance.reviewCents)&&
    cents(balance.reviewReservedCents)&&cents(balance.reviewLotCount)&&Number(balance.reviewReservedCents)<=Number(balance.reservedCents)&&
    typeof tier.label==="string"&&!!tier.label&&cents(tier.ordersInWindow)&&cents(tier.windowDays)&&Number(tier.windowDays)>0&&
    (referral.code===null||typeof referral.code==="string")&&typeof referral.note==="string"&&
    typeof terms.version==="string"&&terms.enabled===v.enabled&&Array.isArray(terms.lines)&&terms.lines.every(line=>typeof line==="string");
}
