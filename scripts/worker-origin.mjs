import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** A credential destination must be a public HTTPS origin, never an arbitrary URL. */
export function workerOrigin(value) {
  if (typeof value !== "string" || /[\u0000-\u0020\u007f]/.test(value)) throw Error("Use a public HTTPS origin without whitespace.");
  let url;
  try { url = new URL(value); } catch { throw Error("Use a valid HTTPS origin."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/" || (url.port && url.port !== "443")) {
    throw Error("Use an HTTPS origin only, without credentials, paths, query, fragment or a custom port.");
  }
  const host = url.hostname;
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(host) || !host.includes(".") || /^\d+(?:\.\d+){3}$/.test(host) || /\.(?:localhost|local)$/i.test(host)) {
    throw Error("Use the application's public hostname.");
  }
  return url.origin;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try { console.log(workerOrigin(process.env.APP_URL)); }
  catch { console.error("::error::NOWWW_APP_URL must be a public HTTPS origin only; no workers ran."); process.exitCode = 1; }
}
