import { ValidationError, only } from "./validate";
import { fitsNoahBudget } from "./noah-constraints";

export type CheckoutSpendLimit = { maximumCents:number; inclusive:boolean; scope:"goods"|"delivered" };

export function checkoutSpendLimit(value:unknown):CheckoutSpendLimit|undefined {
  if(value===undefined)return undefined;
  if(!value||typeof value!=="object"||Array.isArray(value))throw new ValidationError("Review your shopping budget.");
  const v=value as Record<string,unknown>;
  only(v,["maximumCents","inclusive","scope"]);
  if(typeof v.maximumCents!=="number"||!Number.isSafeInteger(v.maximumCents)||v.maximumCents<0||v.maximumCents>1_000_000_000||
    typeof v.inclusive!=="boolean"||(v.scope!=="goods"&&v.scope!=="delivered"))throw new ValidationError("Review your shopping budget.");
  return {maximumCents:v.maximumCents,inclusive:v.inclusive,scope:v.scope};
}

export function verifyCheckoutSpend(limit:CheckoutSpendLimit|undefined,goodsCents:number,totalCents:number) {
  if(!limit)return;
  if(!Number.isSafeInteger(goodsCents)||goodsCents<0||!Number.isSafeInteger(totalCents)||totalCents<goodsCents)
    throw new ValidationError("The quote total could not be verified. Request a new quote.");
  const value=limit.scope==="goods"?goodsCents:totalCents;
  if(fitsNoahBudget(value,{maximumCents:limit.maximumCents,inclusive:limit.inclusive,currency:"ZAR"}))return;
  const amount=(cents:number)=>"R"+(cents/100).toFixed(2);
  throw new ValidationError((limit.scope==="goods"?"Goods subtotal ":"Total including any delivery fee ")+amount(value)+
    " doesn’t fit your "+(limit.inclusive?"at-most ":"under ")+amount(limit.maximumCents)+" budget. Edit the basket or revise the limit before requesting another quote.");
}
