// Positive provider-boundary control: an explicit synthetic operator award and
// exactly one persisted reservation. This fixture never infers evidence from a
// provider response or the mutable reviewed amount being tested.
type Row=Record<string,unknown>;
function matches(row:Row,where:Row):boolean{
 return Object.entries(where).every(([k,v])=>{
  if(v===undefined)return true;
  if(k==="OR")return (v as Row[]).some(clause=>matches(row,clause));
  if(v===null)return row[k]===null;
  if(v&&typeof v==="object"&&!(v instanceof Date)){
   const op=v as Row;
   if("in" in op)return (op.in as unknown[]).includes(row[k]);
   if("gt" in op)return typeof row[k]==="number"&&typeof op.gt==="number"&&Number(row[k])>op.gt;
   if("lt" in op)return typeof row[k]==="number"&&typeof op.lt==="number"&&Number(row[k])<op.lt;
  }
  return row[k]===v;
 });
}
export function syntheticReservedRewardRows(where:Row,ownerId:string,bookingId:string,amountCents:number){
 const reference="operator:fixture@example.invalid:1760000000000:"+ownerId;
 const root={id:"synthetic-valid-lot",userId:ownerId,kind:"OPERATOR_GRANT",status:"POSTED",lotId:null,amountCents,
  currency:"zar",bookingId:null,referralId:null,reference,createdAt:new Date(0),expiresAt:null,ruleId:"fixture",
  reason:"Synthetic operator award",detail:{awardProof:{version:"reward-award-v1",source:"OPERATOR_AUTHORIZED",actor:"fixture@example.invalid",
    userId:ownerId,amountCents,kind:"OPERATOR_GRANT",reference,bookingId:null}}};
 const reservation={id:"synthetic-reservation",userId:ownerId,kind:"REDEMPTION",status:"RESERVED",lotId:root.id,
  amountCents:-amountCents,currency:"zar",bookingId,referralId:null,reference:`redeem:${bookingId}:${root.id}`,
  createdAt:new Date(),expiresAt:null,ruleId:"fixture",reason:"Synthetic reservation",detail:null};
 return [root,reservation].filter(row=>matches(row,where));
}
