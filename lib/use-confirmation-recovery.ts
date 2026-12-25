"use client";
import {useEffect,useState} from "react";
import {confirmationRecoveryKey,readConfirmation,reserveConfirmation,recoverConfirmation,releaseRejectedConfirmation,type ConfirmationKind,type ConfirmationContext} from "./confirmation-recovery";
import {apiFetch,useSession} from "./store";

/** Storage contains only a reference; server self-read is required to retire it.
 * Web Locks serialize cart/Noah or ride/parcel across tabs. No unsafe fallback. */
export function useConfirmationRecovery(owner:string,kind:ConfirmationKind){
 const [state,setState]=useState<{ready:boolean;quoteId:string|null}>({ready:false,quoteId:null});
 const context=(isCurrent=()=>true):ConfirmationContext=>{
  const key=confirmationRecoveryKey(owner,kind);
  if(!navigator.locks)throw new Error("This browser cannot safely recover a request. Check Orders.");
  return {key,owner,kind,origin:window.location.origin,storage:localStorage,
   exclusive:async <T,>(key:string,action:()=>T|Promise<T>):Promise<T>=>await navigator.locks.request(key,action),
   isCurrent:()=>isCurrent()&&useSession.getState().userId===owner};
 };
 function refresh(){
  if(!owner){setState({ready:true,quoteId:null});return;}
  try{setState({ready:true,quoteId:readConfirmation(context())});}
  catch{setState({ready:false,quoteId:null});}
 }
 function changed(){refresh();window.dispatchEvent(new Event("nowww-confirmation-changed"));}
 useEffect(()=>{
  const restore=()=>refresh();
  const storage=(event:StorageEvent)=>{if(event.key===null||(owner&&event.key===confirmationRecoveryKey(owner,kind)))restore();};
  refresh();window.addEventListener("storage",storage);window.addEventListener("focus",restore);window.addEventListener("nowww-confirmation-changed",restore);
  return()=>{window.removeEventListener("storage",storage);window.removeEventListener("focus",restore);window.removeEventListener("nowww-confirmation-changed",restore);};
 },[owner,kind]); // Each consumer is also keyed by the signed-in owner.
 async function reserve(quoteId:string,current:()=>boolean){
  try{await reserveConfirmation(context(current),quoteId);}
  catch(error){if(current()){changed();setState(previous=>previous.quoteId?previous:{ready:false,quoteId:null});}throw error;}
  if(current())changed();
 }
 async function recover(quoteId:string,current:()=>boolean){
  try{return await recoverConfirmation(context(current),quoteId,apiFetch);}
  finally{if(current())changed();}
 }
 async function reject(quoteId:string,current:()=>boolean){
  try{await releaseRejectedConfirmation(context(current),quoteId);}
  finally{if(current())changed();}
 }
 return {...state,blocked:!state.ready||state.quoteId!==null,reserve,recover,reject};
}
