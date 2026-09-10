import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { syncVerifiedUser } from "@/lib/auth/profile";
import { safeNext } from "@/lib/auth/profile-validation";
export async function GET(request: Request) {
  const {searchParams,origin}=new URL(request.url);
  const next=safeNext(searchParams.get("next"));
  const code=searchParams.get("code");
  if(code) try {
    const supabase=await createClient(); const {data,error}=await supabase.auth.exchangeCodeForSession(code);
    if(!error && data.user?.email_confirmed_at){
      await syncVerifiedUser(data.user);
      const destination="/auth/complete?next="+encodeURIComponent(next);
      return NextResponse.redirect(new URL(destination,origin));
    }
  } catch { /* No provider or personal data in public errors. */ }
  return NextResponse.redirect(new URL("/auth/sign-in?error=auth&next="+encodeURIComponent(next),origin));
}
