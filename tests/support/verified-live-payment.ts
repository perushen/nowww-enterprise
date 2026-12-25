// Entirely synthetic historical provider records for local tests. No calls to
// any provider; exact booking, whole-cent amount, session and processed event.
export function syntheticLivePayment(id:string,totalCents:number,status="COMPLETED"){
  const sessionId=`cs_live_${id.replaceAll("-","_")}`,intent=`pi_${id.replaceAll("-","_")}`;
  return {id,status,paymentStatus:"PAID",paymentProvider:"stripe",total:totalCents/100,totalCents,creditAppliedCents:0,currency:"zar",
    stripeSessionId:sessionId,stripePaymentIntentId:intent,aiAgentLog:{payment:{receiptMode:"live",provider:"stripe"}},paystackAttempt:null,
    paymentEvents:[{bookingId:id,provider:"stripe",providerEventId:`evt_${id}`,type:"checkout.session.completed",status:"PROCESSED",sessionId,paymentIntentId:intent,amountCents:totalCents,currency:"zar"}]};
}
