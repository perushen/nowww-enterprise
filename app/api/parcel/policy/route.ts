import { jsonOk } from "@/lib/api";
import { parcelPolicy } from "@/lib/parcel";
import { enforce } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(req: Request) {
  const limited = enforce(req, "publicRead");
  return limited ?? jsonOk(parcelPolicy());
}
