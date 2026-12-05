import { authAvailability } from "@/lib/auth/settings";
import { authJson } from "@/lib/auth/http";
export const dynamic = "force-dynamic";
export async function GET() {
  return authJson(await authAvailability());
}
