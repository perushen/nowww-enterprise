// LOCAL-ONLY auth fixture. No provider emails, production database or real keys.
import http from "node:http";
import { createHash, randomUUID } from "node:crypto";
const users = new Map([["owner@example.test", "c9e97b63-a5a0-4b21-836e-5d8f84ced837"], ["other@example.test", "a9e97b63-a5a0-4b21-836e-5d8f84ced837"]]);
const tokens = new Map(), links = new Map(), codes = new Map();
const calls = [];
const user = email => ({ id: users.get(email), aud: "authenticated", role: "authenticated", email,
  email_confirmed_at: "2026-10-06T00:00:00Z", app_metadata: { provider: "email" }, user_metadata: {}, identities: [],
  created_at: "2026-10-06T00:00:00Z", updated_at: "2026-10-06T00:00:00Z" });
const b64 = value => Buffer.from(JSON.stringify(value)).toString("base64url");
function issue(email) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${b64({alg:"HS256",typ:"JWT"})}.${b64({sub:users.get(email),email,role:"authenticated",aud:"authenticated",exp})}.${Buffer.from("local-rehearsal-signature").toString("base64url")}`;
  const refresh_token = "r_" + randomUUID();
  tokens.set(access_token,email); tokens.set(refresh_token,email);
  return {access_token,refresh_token,token_type:"bearer",expires_in:3600,expires_at:exp,user:user(email)};
}
http.createServer(async (req,res) => {
  const send = (status,body) => { res.writeHead(status,{"Content-Type":"application/json"}); res.end(JSON.stringify(body)); };
  const url = new URL(req.url,"http://127.0.0.1:54322");
  let raw=""; for await(const chunk of req) raw+=chunk;
  const body=raw?JSON.parse(raw):{};
  calls.push({method:req.method,path:url.pathname,grant:url.searchParams.get("grant_type"),body});
  if(url.pathname==="/__rehearsal/state") return send(200,{calls,links:[...links.values()]});
  if(url.pathname==="/__rehearsal/issue") return send(200,issue(body.email||"owner@example.test"));
  if(url.pathname==="/auth/v1/settings") return send(200,{external:{email:true,google:true,apple:false,twitter:false},disable_signup:false});
  if(url.pathname==="/auth/v1/otp" || url.pathname==="/auth/v1/signup") {
    const email=body.email;
    if(!users.has(email)) users.set(email,randomUUID());
    const hash=randomUUID(); links.set(hash,{hash,email,redirect:url.searchParams.get("redirect_to"),challenge:body.code_challenge});
    return send(200,{id:users.get(email),email});
  }
  if(url.pathname==="/auth/v1/verify") {
    const link=body.token_hash?links.get(body.token_hash):[...links.values()].find(l=>l.email===body.email);
    if(!link || (body.token && body.token!=="123456")) return send(403,{msg:"Token has expired",code:"otp_expired"});
    links.delete(link.hash); return send(200,issue(link.email));
  }
  if(url.pathname==="/auth/v1/authorize") {
    const code=randomUUID(); codes.set(code,{email:"owner@example.test",challenge:url.searchParams.get("code_challenge")});
    const target=new URL(url.searchParams.get("redirect_to")); target.searchParams.set("code",code);
    res.writeHead(302,{Location:target.href}); return res.end();
  }
  if(url.pathname==="/auth/v1/token") {
    const grant=url.searchParams.get("grant_type");
    if(grant==="password") return body.password==="rehearsal" && users.has(body.email)?send(200,issue(body.email)):send(400,{msg:"Invalid login credentials",code:"invalid_credentials"});
    if(grant==="refresh_token") return tokens.has(body.refresh_token)?send(200,issue(tokens.get(body.refresh_token))):send(401,{msg:"Invalid refresh token",code:"refresh_token_not_found"});
    if(grant==="pkce") {
      const code=codes.get(body.auth_code); const proof=createHash("sha256").update(body.code_verifier||"").digest("base64url");
      if(!code || proof!==code.challenge) return send(400,{msg:"Code verifier invalid",code:"bad_code_verifier"});
      codes.delete(body.auth_code); return send(200,issue(code.email));
    }
  }
  if(url.pathname==="/auth/v1/user") { const token=(req.headers.authorization||"").slice(7); return tokens.has(token)?send(200,user(tokens.get(token))):send(401,{msg:"Invalid token",code:"bad_jwt"}); }
  if(url.pathname==="/auth/v1/logout") { res.writeHead(204); return res.end(); }
  send(404,{msg:"Not in local rehearsal"});
}).listen(54322,"127.0.0.1",()=>console.log("Local auth rehearsal on port 54322"));
