// LOCAL ONLY: exercise the app against a disposable auth provider, never production.
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const origin='http://127.0.0.1:3001';
const fixture='http://127.0.0.1:54322';
const children=[];
function start(args,env={}) { const child=spawn(process.execPath,args,{env:{...process.env,...env},stdio:['ignore','pipe','pipe']}); children.push(child); child.stdout.on('data',()=>{}); child.stderr.on('data',b=>process.stderr.write(b)); return child; }
let sequence=0;
async function post(path,body,headers={}) {
 const response=await fetch(origin+path,{method:'POST',headers:{origin,'content-type':'application/json','x-forwarded-for':`192.0.2.${++sequence}`,...headers},body:JSON.stringify(body)});
 const data=await response.json(); return {response,data,cookies:response.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ')};
}
async function wait(url) { const until=Date.now()+60_000; while(Date.now()<until) { try { const r=await fetch(url); if(r.ok)return; } catch {} await new Promise(r=>setTimeout(r,300)); } throw new Error('Local server did not start'); }
async function state() { return (await fetch(fixture+'/__rehearsal/state')).json(); }
async function issue(email) { return (await fetch(fixture+'/__rehearsal/issue',{method:'POST',body:JSON.stringify({email})})).json(); }
try {
 start(['scripts/rehearsal/auth-repair.mjs']);
 start(['node_modules/next/dist/bin/next','dev','--hostname','0.0.0.0','--port','3001'],{NEXT_PUBLIC_SUPABASE_URL:fixture,NEXT_PUBLIC_SUPABASE_ANON_KEY:'local-only-public-key',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'',DATABASE_URL:'',SUPABASE_SERVICE_ROLE_KEY:'',NEXT_TELEMETRY_DISABLED:'1'});
 await wait(fixture+'/auth/v1/settings'); await wait(origin+'/api/auth/config');
 assert.deepEqual((await (await fetch(origin+'/api/auth/config')).json()).providers,['google']);
 console.log('PASS configured providers only');
 for(const body of [null,[],7,'invalid']) { const r=await post('/api/auth/email',body); assert.equal(r.response.status,400); }
 assert.equal((await post('/api/auth/email',{action:'magic',email:'owner@example.test'},{origin:'https://evil.invalid'})).response.status,403);
 assert.equal((await post('/api/auth/oauth',{provider:'apple'})).response.status,503);
 console.log('PASS malformed bodies, cross-origin requests and disabled SSO refused');
 const sent=await post('/api/auth/email',{action:'magic',email:'owner@example.test',next:'/orders'}); assert.equal(sent.response.status,200);
 let link=(await state()).links.at(-1); assert.equal(link.challenge == null,true); assert.equal(new URL(link.redirect).origin,origin);
 const callback=await fetch(origin+`/api/auth/callback?token_hash=${link.hash}&type=magiclink&next=/orders`,{redirect:'manual'});
 assert.equal(callback.status,307); assert.equal((await state()).links.some(l=>l.hash===link.hash),true);
 const confirmed=await post('/api/auth/email-return',{kind:'hash',action:'confirm',tokenHash:link.hash,type:'magiclink',next:'/orders'});
 assert.equal(confirmed.response.status,200,JSON.stringify(confirmed.data)); assert.ok(confirmed.cookies.includes('auth-token')); assert.equal(confirmed.data.destination,'/auth/complete?next=%2Forders');
 assert.equal((await post('/api/auth/email-return',{kind:'hash',action:'confirm',tokenHash:link.hash,type:'magiclink'})).response.status,400);
 console.log('PASS cross-browser magic link, scanner-safe GET, cookies and token reuse rejection');
 assert.equal((await post('/api/auth/email',{action:'password',email:'owner@example.test',password:'bad'})).response.status,400);
 assert.ok((await post('/api/auth/email',{action:'password',email:'owner@example.test',password:'rehearsal'})).cookies.includes('auth-token'));
 await post('/api/auth/email',{action:'magic',email:'owner@example.test'});
 assert.equal((await post('/api/auth/email',{action:'verify',email:'owner@example.test',token:'000000'})).response.status,400);
 assert.ok((await post('/api/auth/email',{action:'verify',email:'owner@example.test',token:'123456'})).cookies.includes('auth-token'));
 const signup=await post('/api/auth/email',{action:'signup',email:'new@example.test',name:'New customer',password:'rehearsal'}); assert.equal(signup.response.status,200); assert.equal(signup.data.sent,true); const newLink=(await state()).links.at(-1); assert.equal(newLink.challenge == null,true); const newConfirm=await post('/api/auth/email-return',{kind:'hash',action:'confirm',tokenHash:newLink.hash,type:'signup'}); assert.equal(newConfirm.response.status,200); assert.ok(newConfirm.cookies.includes('auth-token'));
 console.log('PASS password, email-code verification and new-account confirmation');
 const own=await issue('owner@example.test'),other=await issue('other@example.test');
 const inspect=await post('/api/auth/email-return',{kind:'session',action:'inspect',accessToken:own.access_token,refreshToken:own.refresh_token});
 assert.equal(inspect.response.status,200); assert.equal(inspect.data.email,'owner@example.test'); assert.equal(inspect.cookies,'');
 const mixed=await post('/api/auth/email-return',{kind:'session',action:'confirm',accessToken:own.access_token,refreshToken:other.refresh_token});
 assert.equal(mixed.response.status,401); assert.equal(mixed.cookies,'');
 const session=await post('/api/auth/email-return',{kind:'session',action:'confirm',accessToken:own.access_token,refreshToken:own.refresh_token});
 assert.equal(session.response.status,200); assert.ok(session.cookies.includes('auth-token'));
 console.log('PASS default-template session confirmation and refresh-token owner binding');
 const oauth=await post('/api/auth/oauth',{provider:'google',next:'/orders'});
 assert.equal(oauth.response.status,200); assert.ok(oauth.cookies.includes('code-verifier')); assert.equal(new URL(oauth.data.url).searchParams.get('code_challenge_method'),'s256');
 const authorize=await fetch(oauth.data.url,{redirect:'manual'}); const url=authorize.headers.get('location');
 const missing=await fetch(url,{redirect:'manual'}); assert.ok(missing.headers.get('location').includes('/auth/sign-in?error=')); assert.equal(missing.headers.getSetCookie().some(s=>s.includes('auth-token=')),false);
 const success=await fetch(url,{redirect:'manual',headers:{cookie:oauth.cookies}});
 assert.ok(success.headers.get('location').includes('/auth/complete?next=%2Forders')); assert.ok(success.headers.getSetCookie().some(s=>s.includes('auth-token')));
 console.log('PASS OAuth PKCE verifier required and valid callback persists cookies');
 const page=await fetch(origin+'/auth/sign-in'); assert.equal(page.status,200); assert.equal(page.headers.get('referrer-policy'),'no-referrer');
 console.log('PASS auth page and no-referrer headers');
} finally { for(const child of children)child.kill('SIGTERM'); }
