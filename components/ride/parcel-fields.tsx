"use client";
import type { ParcelDetails, ParcelPolicy } from "@/lib/parcel";

export type ParcelDraft=Omit<ParcelDetails,"policyAccepted"|"policyVersion">&{policyAccepted:boolean};
export const emptyParcelDraft:ParcelDraft={version:1,senderName:"",recipientName:"",pickupInstructions:"",dropoffInstructions:"",description:"",size:"small",handlingInstructions:"",contactDisclosureConsent:false,policyAccepted:false};

export function ParcelFields({value,policy,disabled,onChange}:{value:ParcelDraft;policy:ParcelPolicy|null;disabled:boolean;onChange:(next:ParcelDraft)=>void}){
 const update=(patch:Partial<ParcelDraft>)=>onChange({...value,...patch});
 const text=(key:"senderName"|"recipientName"|"description"|"pickupInstructions"|"dropoffInstructions"|"handlingInstructions",label:string,max:number)=><label className="block text-sm text-muted">{label}<input className="input-field mt-2" maxLength={max} disabled={disabled} value={value[key]} onChange={e=>update({[key]:e.target.value})}/></label>;
 return <fieldset disabled={disabled} className="space-y-4"><legend className="mb-3 text-lg font-semibold">Parcel details</legend>
 {!policy?.enabled&&<p role="status" className="text-sm text-muted">Parcel booking is unavailable until the service policy and supported sizes are approved and configured. No parcel request will be created.</p>}
 {text("senderName","Sender name",100)}{text("recipientName","Recipient name",100)}
 {text("description","What is in the parcel?",500)}
 <label className="block text-sm text-muted">Parcel size<select className="input-field mt-2" value={value.size} onChange={e=>update({size:e.target.value as ParcelDraft["size"]})}>{(policy?.supportedSizes.length?policy.supportedSizes:["small","medium","large"]).map(size=><option key={size} value={size}>{size}</option>)}</select></label>
 {text("pickupInstructions","Pickup landmark and collection instructions",500)}{text("dropoffInstructions","Drop-off landmark and recipient instructions",500)}{text("handlingInstructions","Handling instructions (enter “ordinary handling” if none)",500)}
 <p className="text-xs text-muted">Use these fields for directions. Put phone numbers only in the optional contact fields below.</p>
 <label className="noah-confirm"><input type="checkbox" checked={value.contactDisclosureConsent} onChange={e=>update({contactDisclosureConsent:e.target.checked,...(!e.target.checked?{contacts:undefined}:{})})}/>I have permission to share these contact numbers with the assigned General for this delivery.</label>
 {value.contactDisclosureConsent&&<div className="space-y-3">{(["sender","recipient"] as const).map(key=><label key={key} className="block text-sm text-muted">{key==="sender"?"Sender":"Recipient"} phone (optional)<input className="input-field mt-2" type="tel" maxLength={16} placeholder="+27…" value={value.contacts?.[key]||""} onChange={e=>update({contacts:{...value.contacts,[key]:e.target.value||undefined}})}/></label>)}</div>}
 {policy?.enabled&&<><p className="text-sm whitespace-pre-line">{policy.servicePolicy}</p><label className="noah-confirm"><input type="checkbox" checked={value.policyAccepted} onChange={e=>update({policyAccepted:e.target.checked})}/>I confirm the parcel details and accept this service policy ({policy.version}).</label></>}
 </fieldset>;
}
