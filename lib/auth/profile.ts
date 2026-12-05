import type { User as AuthUser } from "@supabase/supabase-js";
import { prisma } from "@/lib/prisma";
import { adminEmails } from "@/lib/auth/admin";

export { profileComplete } from "./profile-validation";
import { validPhone } from "./profile-validation";
/** Authenticated subject is authoritative; login never overwrites a saved profile. */
export async function syncVerifiedUser(user: AuthUser) {
  if (!user.email || !user.email_confirmed_at) throw new Error("Verified email required");
  const email = user.email.toLowerCase();
  const bySubject = await prisma.user.findUnique({where:{supabaseId:user.id}});
  if (bySubject) return bySubject;
  const existing = await prisma.user.findUnique({where:{email}});
  if (existing) {
    // Linking an existing account requires a separate verified recovery flow.
    throw new Error("This email already has a profile. Use the original sign-in method or contact support.");
  }
  const metadataName = user.user_metadata?.full_name || user.user_metadata?.name;
  return prisma.user.upsert({where:{supabaseId:user.id},update:{},create:{
    supabaseId:user.id,email,name:typeof metadataName === "string" ? metadataName.trim().slice(0,100) : email.split("@")[0],
    // The legacy schema requires a unique non-null phone. This sentinel is never a dialable number.
    phone:validPhone(user.phone)?user.phone:"pending:"+user.id,
    role:adminEmails().includes(email)?"ADMIN":"USER",
  }});
}
