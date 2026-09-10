"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useSession } from "@/lib/store";
import { safeNext } from "@/lib/auth/profile-validation";
function Complete(){const router=useRouter(),params=useSearchParams(),setProfile=useSession(s=>s.setProfile);const [error,setError]=useState(false);const next=safeNext(params.get("next"));
useEffect(()=>{let active=true;void (async()=>{try{const r=await fetch("/api/auth/sync",{method:"POST"});const d=await r.json();if(!r.ok)throw Error();if(!active)return;setProfile({userId:d.user.id,email:d.user.email,name:d.user.name,phone:d.user.phone.startsWith("pending:")?"":d.user.phone,role:d.user.role,city:d.user.address?.city||"",onboarded:d.onboarded});router.replace(d.onboarded?next:"/profile?next="+encodeURIComponent(next));router.refresh();}catch{if(active)setError(true);}})();return()=>{active=false;};},[next,router,setProfile]);
return <main className="mx-auto max-w-lg px-6 py-32" role="status">{error?<><h1>We could not load your profile.</h1><Link href={"/auth/sign-in?next="+encodeURIComponent(next)}>Return to sign in</Link></>:<h1>Getting your account ready…</h1>}</main>;}
export default function CompletePage(){return <Suspense fallback={<p>Loading…</p>}><Complete/></Suspense>;}
