import type { Identity } from "@/lib/auth/identity";
import { only, readJsonObject, requireId, requireString, ValidationError } from "@/lib/validate";
import { LiveCashError } from "./policy";
import { cashFulfilmentRoles, type CashFulfilmentAction, type liveCashService } from "./service";

type Dependencies = {
  release: boolean;
  requireTerms: () => unknown;
  identify: (req: Request) => Promise<Identity | null>;
  limit: (key: string) => Promise<{allowed:boolean;shared:boolean;retryAfterSeconds:number}>;
  service: Pick<ReturnType<typeof liveCashService>, "fulfilment">;
};
const json = (body: unknown,status = 200,extra?:Record<string,string>) =>
  Response.json(body,{status,headers:{"Cache-Control":"private, no-store",...extra}});
const missing = () => json({error:"Cash order not found."},404);
const unavailable = () => json({error:"Cash fulfilment could not be verified. Refresh or contact Ops."},503);

export function cashFulfilmentHandler(d:Dependencies) {
  return async (req:Request) => {
    if(!d.release)return missing();
    try {
      d.requireTerms();
      if(req.headers.get("origin")!=="https://nowww.co.za" ||
         req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")
        return json({error:"Open your NOWWW portal to continue."},403);
      const actor=await d.identify(req);
      if(!actor||actor.mode!=="supabase"||!actor.supabaseId)return json({error:"Sign in to NOWWW."},401);
      const raw=await readJsonObject(req);
      const action=raw.action;
      if(typeof action!=="string"||!Object.prototype.hasOwnProperty.call(cashFulfilmentRoles,action))
        throw new ValidationError("Choose a cash fulfilment action.");
      const key=action as CashFulfilmentAction["action"];
      if(actor.role!==cashFulfilmentRoles[key])return missing();
      const bookingId=requireId(raw,"bookingId","Order");
      const common=["bookingId","action"];
      let input: CashFulfilmentAction;
      if(key==="merchant-accept"||key==="merchant-ready"){
        only(raw,[...common,"reviewId","packed"]);
        const reviewId=requireString(raw,"reviewId",{min:64,max:64});
        if(raw.packed!==true||!/^[a-f0-9]{64}$/.test(reviewId))throw new ValidationError("Confirm the reviewed stock.");
        input={action:key,reviewId,packed:true};
      } else if(key==="merchant-reject"){
        only(raw,[...common,"reason"]);
        if(raw.reason!=="STOCK_UNAVAILABLE"&&raw.reason!=="STORE_UNAVAILABLE")throw new ValidationError("Choose a reason.");
        input={action:key,reason:raw.reason};
      } else if(key==="offer"){
        only(raw,[...common,"driverId"]);
        input={action:key,driverId:requireId(raw,"driverId","General")};
      } else if(key==="pickup"){
        only(raw,[...common,"pin"]);
        if(typeof raw.pin!=="string"||!/^[0-9]{6}$/.test(raw.pin))throw new ValidationError("Enter the store’s six-digit handover PIN.");
        input={action:key,pin:raw.pin};
      } else if(key==="ops-cancel"){
        only(raw,[...common,"confirmed"]);
        if(raw.confirmed!==true)throw new ValidationError("Confirm no goods or cash changed hands.");
        input={action:key};
      } else {
        only(raw,common); input={action:key};
      }
      const rate=await d.limit("live-cash:fulfilment:"+actor.userId);
      if(!rate.shared)return unavailable();
      if(!rate.allowed)return json({error:"Too many attempts. Try again shortly."},429,{"Retry-After":String(rate.retryAfterSeconds)});
      const answer=await d.service.fulfilment(actor,bookingId,input);
      if(!answer.ok)return json({error:"The store handover PIN did not match.",code:"PIN"},409);
      return json(answer);
    } catch (e) {
      if(e instanceof ValidationError)return json({error:"Check the required cash fulfilment fields."},400);
      if(e instanceof LiveCashError){
        if(["DISABLED","TERMS","ROLE","ORDER"].includes(e.code))return missing();
        return json({error:e.message,code:e.code},409);
      }
      return unavailable();
    }
  };
}
