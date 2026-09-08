export const dynamic = "force-dynamic";
export function GET() {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Refresh NOWWW</title></head><body><main><h1>Loading the latest NOWWW</h1><p id="recovery-status">Refreshing saved app files. Your sign-in and profile are kept.</p><a href="/?updated=20260908">Continue to NOWWW</a></main><script src="/legacy-app-recovery.js?v=20260908" defer></script></body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, max-age=0','Clear-Site-Data':'"cache"','X-Robots-Tag':'noindex'}});
}
