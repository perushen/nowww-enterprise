import {useEffect,useState} from "react";
import {currentSession,supabase} from "./session";
import {awaitWithSignal,requestSignal} from "./request-signal";

/** Retire private customer UI on account change, including a rapid A→B→A.
 * The session event wins over a slower initialization read. No credentials are persisted here.
 */
export function usePrivateOrderAccount() {
  const [account,setAccount]=useState<{id:string|null;generation:number}|null>(null);
  useEffect(()=>{
    let active=true, revision=0;
    const update=(id:string|null)=>{
      if(active)setAccount(previous=>previous?.id===id?previous:{id,generation:(previous?.generation??0)+1});
    };
    const initial=requestSignal();
    const requested=revision;
    const subscription=supabase?.auth.onAuthStateChange((_event,session)=>{
      revision++;
      update(session?.user.id??null);
    });
    void awaitWithSignal(currentSession(),initial.signal).then(session=>{
      if(active&&revision===requested)update(session?.user.id??null);
    }).catch(()=>{
      if(active&&revision===requested)update(null);
    }).finally(()=>initial.dispose());
    return()=>{active=false;initial.cancel();initial.dispose();subscription?.data.subscription.unsubscribe();};
  },[]);
  return account;
}
