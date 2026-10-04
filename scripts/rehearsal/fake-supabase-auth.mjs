// LOCAL REHEARSAL ONLY -- never point a deployment at this.
//
// A stand-in for Supabase Auth (GoTrue) so signed-in journeys can be driven
// end to end on a laptop or in CI without a Supabase project: the website's
// password sign-in, the app's (Expo web) sign-in, and the server's bearer and
// cookie checks all talk to it exactly as they talk to Supabase.
//
// Usage (see docs/LAUNCH_MASTERPROMPT.md, "Signed-in rehearsal"):
//   FAKE_USERS='{"owner@example.test":"<uuid>"}' node scripts/rehearsal/fake-supabase-auth.mjs
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=local npx next dev
// Each email must belong to a local User whose supabaseId is that uuid. The
// password for every account is "rehearsal". Tokens are unsigned and only this
// process believes them; it listens on localhost only.
import http from "node:http";
const USERS = JSON.parse(process.env.FAKE_USERS); // { email: supabaseId }
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const tokens = new Map();
function issue(email) {
  const id = USERS[email]; const exp = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: id, email, role: "authenticated", aud: "authenticated", exp, iat: exp - 3600 })}.rehearsal`;
  const refresh_token = "r_" + Math.random().toString(36).slice(2);
  tokens.set(access_token, email); tokens.set(refresh_token, email);
  return { access_token, refresh_token, token_type: "bearer", expires_in: 3600, expires_at: exp, user: user(email) };
}
const user = (email) => ({ id: USERS[email], aud: "authenticated", role: "authenticated", email, email_confirmed_at: "2026-10-01T00:00:00Z", confirmed_at: "2026-10-01T00:00:00Z", app_metadata: { provider: "email" }, user_metadata: {}, identities: [], created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z" });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS" };
http.createServer(async (req, res) => {
  const send = (s, b) => { res.writeHead(s, { "Content-Type": "application/json", ...cors }); res.end(b === undefined ? "" : JSON.stringify(b)); };
  if (req.method === "OPTIONS") return send(204);
  let raw = ""; for await (const c of req) raw += c;
  const body = raw ? JSON.parse(raw) : {};
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/auth/v1/token") {
    const grant = u.searchParams.get("grant_type");
    if (grant === "password") {
      const email = String(body.email || "").toLowerCase();
      if (!USERS[email] || body.password !== "rehearsal") return send(400, { error: "invalid_grant", error_description: "Invalid login credentials", msg: "Invalid login credentials", code: "invalid_credentials" });
      return send(200, issue(email));
    }
    if (grant === "refresh_token" && tokens.has(body.refresh_token)) return send(200, issue(tokens.get(body.refresh_token)));
    return send(400, { error: "invalid_grant", msg: "Invalid Refresh Token" });
  }
  if (u.pathname === "/auth/v1/user") {
    const t = (req.headers.authorization || "").slice(7);
    return tokens.has(t) ? send(200, user(tokens.get(t))) : send(401, { msg: "invalid JWT", code: "bad_jwt" });
  }
  if (u.pathname === "/auth/v1/logout") return send(204);
  console.log("unhandled", req.method, u.pathname);
  send(404, { msg: "not in the rehearsal stand-in" });
}).listen(54321, "127.0.0.1", () => console.log("rehearsal auth stand-in on http://127.0.0.1:54321"));
