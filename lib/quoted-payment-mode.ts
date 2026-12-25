/** A signed quote fixes the payment lane. It may be retried after a deployment
 * changes payment configuration, but it must never silently switch test/live.
 * Older independently-created bookings without these markers retain their
 * existing reconciliation path; missing mode on a marked quote is not live. */
type QuoteRow={id:string;aiAgentLog:unknown};
export type QuotedPaymentMode="test"|"live"|"unbound"|"invalid";
export function quotedPaymentMode(row:QuoteRow):QuotedPaymentMode{
 const log=row.aiAgentLog&&typeof row.aiAgentLog==="object"&&!Array.isArray(row.aiAgentLog)?row.aiAgentLog as Record<string,unknown>:null;
 const commerce=row.id.startsWith("noah_")||log?.source==="noah-commerce";
 const transport=row.id.startsWith("trip_")||log?.source==="transport";
 if(!commerce&&!transport)return "unbound";
 if(commerce===transport||!log||typeof log.testMode!=="boolean")return "invalid";
 if(commerce&&(log.source!=="noah-commerce"||typeof log.quoteId!=="string"||!log.quoteId||row.id!=="noah_"+log.quoteId))return "invalid";
 if(transport&&(log.source!=="transport"||!row.id.startsWith("trip_")||(log.quoteId!==undefined&&(typeof log.quoteId!=="string"||!log.quoteId||row.id!=="trip_"+log.quoteId))))return "invalid";
 return log.testMode?"test":"live";
}
export function matchesQuotedPaymentMode(row:QuoteRow,mode:unknown):boolean{
 const expected=quotedPaymentMode(row);
 return expected==="unbound"||((expected==="test"||expected==="live")&&expected===mode);
}
export function requireQuotedPaymentMode(row:QuoteRow,mode:unknown){
 if(!matchesQuotedPaymentMode(row,mode))throw new Error("Payment mode changed. Request a new quote or contact support.");
}
export function stripeReceiptMode(session:{livemode?:unknown}):"test"|"live"|"unknown"{
 return session.livemode===true?"live":session.livemode===false?"test":"unknown";
}
