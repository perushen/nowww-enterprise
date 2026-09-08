import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hasSupabase } from "@/lib/env";
import { syncVerifiedUser, profileComplete } from "@/lib/auth/profile";
export async function POST() {
  if (!hasSupabase()) return NextResponse.json({error:"Authentication unavailable"},{status:503});
  try {
    const supabase=await createClient(); const {data:{user},error}=await supabase.auth.getUser();
    if(error || !user?.email_confirmed_at) return NextResponse.json({error:"Not authenticated"},{status:401});
    const record=await syncVerifiedUser(user);
    return NextResponse.json({ok:true,user:record,onboarded:profileComplete(record)});
  } catch { return NextResponse.json({error:"Could not load your profile. Use your original sign-in method or contact support."},{status:409}); }
}
