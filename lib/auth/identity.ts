import { prisma } from "@/lib/prisma";
import { hasSupabase } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export type AppRole = "USER" | "VENDOR" | "DRIVER" | "ADMIN";

export type Identity = {
  userId: string;
  email: string;
  name: string;
  phone: string;
  role: AppRole;
  mode: "supabase" | "demo";
};

/**
 * Resolve the current actor from Supabase session or demo headers.
 * Demo headers (set by client portals when Supabase is off):
 *   X-Nowww-User-Id | X-Nowww-Email
 */
export async function resolveIdentity(req: Request): Promise<Identity | null> {
  // 1) Supabase session
  if (hasSupabase()) {
    try {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user?.email) {
        const record = await prisma.user.findFirst({
          where: {
            OR: [{ supabaseId: user.id }, { email: user.email.toLowerCase() }],
          },
        });
        if (record) {
          return {
            userId: record.id,
            email: record.email,
            name: record.name,
            phone: record.phone,
            role: record.role as AppRole,
            mode: "supabase",
          };
        }
      }
    } catch {
      /* fall through to demo */
    }
  }

  // 2) Demo identity headers
  const userId = req.headers.get("x-nowww-user-id")?.trim();
  const email = req.headers.get("x-nowww-email")?.trim().toLowerCase();

  if (userId) {
    const record = await prisma.user.findUnique({ where: { id: userId } });
    if (record) {
      return {
        userId: record.id,
        email: record.email,
        name: record.name,
        phone: record.phone,
        role: record.role as AppRole,
        mode: "demo",
      };
    }
  }

  if (email) {
    const record = await prisma.user.findUnique({ where: { email } });
    if (record) {
      return {
        userId: record.id,
        email: record.email,
        name: record.name,
        phone: record.phone,
        role: record.role as AppRole,
        mode: "demo",
      };
    }
  }

  return null;
}

export function requireRole(identity: Identity, roles: AppRole[]) {
  if (!roles.includes(identity.role) && identity.role !== "ADMIN") {
    return false;
  }
  return true;
}

export async function registerUser(input: {
  email: string;
  name: string;
  phone?: string;
  role: AppRole;
  password?: string;
  supabaseId?: string;
  address?: object;
}) {
  const email = input.email.trim().toLowerCase();
  const phone =
    input.phone?.trim() ||
    `+27${String(Date.now()).slice(-9)}${Math.floor(Math.random() * 90 + 10)}`.slice(
      0,
      13,
    );
  const name = input.name.trim() || email.split("@")[0];
  const role = (input.role || "USER") as AppRole;

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      name,
      phone,
      role: role as "USER" | "VENDOR" | "DRIVER" | "ADMIN",
      ...(input.supabaseId ? { supabaseId: input.supabaseId } : {}),
      ...(input.address ? { address: input.address } : {}),
    },
    create: {
      email,
      phone,
      name,
      role: role as "USER" | "VENDOR" | "DRIVER" | "ADMIN",
      supabaseId: input.supabaseId,
      address: input.address,
    },
  });

  return user;
}
