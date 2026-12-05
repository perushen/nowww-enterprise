import { retiredWorker } from "@/lib/legacy-worker";
export const dynamic = "force-dynamic";
export function GET() { return retiredWorker(); }
