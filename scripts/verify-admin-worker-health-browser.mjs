import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { base, launchFixtures, fixtureContext, json, checkThemeLayout, screenshot } from './browser-fixtures.mjs';

// Actual health-strip component and Zustand session; HTTP/authentication and
// heartbeat facts are controlled. This does not prove hosted cron or devices.
const fixtures = await launchFixtures('admin-worker-health-browser');
const results = [];
const root = fileURLToPath(new URL('../', import.meta.url));
const paths = ['components/admin/system-health-strip.tsx', 'app/api/admin/_lib/system-health.ts', 'lib/store.ts', 'scripts/verify-admin-worker-health-browser.mjs'];
const sourceManifest = Object.fromEntries(paths.map(path => [path, createHash('sha256').update(readFileSync(new URL('../' + path, import.meta.url))).digest('hex')]));
const compiled = await build({ stdin: { resolveDir: root, sourcefile: 'worker-health-fixture.tsx', loader: 'tsx', contents: `
 import React from 'react';import{createRoot}from'react-dom/client';import{SystemHealthStripLoader}from'./components/admin/system-health-strip';import{ThemeProvider}from'./components/theme/theme-provider';import{useSession}from'./lib/store';
 window.fixture={account:(userId,role='ADMIN')=>useSession.getState().setProfile({userId,role}),logout:()=>useSession.getState().clearSession()};window.fixture.account('synthetic-a');
 createRoot(document.getElementById('fixture-root')).render(<ThemeProvider><main id="main-content" className="mx-auto max-w-5xl p-4"><SystemHealthStripLoader refreshMs={150}/></main></ThemeProvider>);` }, bundle: true, write: false, platform: 'browser', format: 'iife', outfile: `${fixtures.output}/fixture.js`, jsx: 'automatic', logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"' }, plugins: [{ name: 'controlled-provider', setup(builder) {
 builder.onResolve({filter:/^(next\/link|@\/lib\/supabase\/client)$/}, args => ({path:args.path, namespace:'fixture'}));
 builder.onLoad({filter:/.*/, namespace:'fixture'}, args => ({loader:'jsx', resolveDir:root, contents:args.path==='next/link'?`import React from'react';export default function Link({href,...props}){return<a href={href} {...props}/>} `:`export function isSupabaseConfigured(){return false}export function createClient(){return{auth:{getSession:async()=>({data:{session:null}})}}}`}));
 }}] });
const javascript = compiled.outputFiles.find(file => file.path.endsWith('.js')).text;
let styles;
async function open(width, theme) {
 const fixture = await fixtureContext(fixtures.browser, width, theme);
 const {page}=fixture;
 if(!styles){const response=await page.request.get(new URL('/agent',base).href);assert.equal(response.status(),200);styles=[...(await response.text()).matchAll(/<link[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(match=>match[0]).join('');assert.ok(styles);}
 await page.route('**/__worker-health.js',route=>route.fulfill({contentType:'text/javascript',body:javascript}));
 await page.route('**/__worker-health',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="en" data-theme="${theme}"><head>${styles}</head><body><div id="fixture-root"></div><script src="/__worker-health.js"></script></body></html>`}));
 return {...fixture,go:()=>page.goto(new URL('/__worker-health',base).href)};
}
function payload(devices=0, state='missing') {
 const at=new Date(); const checkedAt=at.toISOString(); const old=new Date(+at-45*60000).toISOString();
 const receipt={lastRanAt:state==='missing'?null:old,minutesAgo:state==='missing'?null:45,stalled:true,unreadable:false,invalidTimestamp:false,errorCount:0};
 return {checkedAt,health:{operations:{...receipt,paymentRecoveryDeferred:0},pushScheduler:receipt,sweep:{configured:true,lastRanAt:null,minutesAgo:null,stalled:true,unreadable:false},push:{pending:0,failed:0,abandoned:0,oldestDueAgeSeconds:null,workerStalled:false,webPushConfigured:true,activeDevices:devices},webhook:{provider:'paystack',lastAt:null,measured:true}}};
}
try {
 for(const width of [390,1280])for(const theme of ['light','dark']) {
  const {context,page,errors,go}=await open(width,theme);
  try {
   await page.route('**/api/admin/system-health',route=>json(route,payload(0,'stale')));
   await go();await page.getByRole('heading',{name:'System health',exact:true}).waitFor();
   await page.getByText('Scheduler needs attention',{exact:true}).waitFor();
   assert.equal(await page.getByText(/Last ran .*stalled/).count(),2);
   assert.match(await page.locator('main').innerText(),/Queue empty.*Scheduler receipt/s);
   await checkThemeLayout(page,theme);await screenshot(page,`${fixtures.output}/worker-health-${width}-${theme}.png`);assert.deepEqual(errors,[]);
   results.push({test:'empty queue with stale operations and push scheduler, accessible theme layout',width,theme,passed:true});
  } finally {await context.close();}
 }
 const {context,page,errors,go}=await open(390,'light');
 let release;let releaseRole;let aStarted;const started=new Promise(resolve=>{aStarted=resolve});let roleStarted;const roleRequest=new Promise(resolve=>{roleStarted=resolve});let mode='success';let requests=0;
 try {
  await page.route('**/api/admin/system-health',async route=>{
   requests++;const owner=route.request().headers()['x-nowww-user-id'];
   if(owner==='synthetic-a'){aStarted();await new Promise(resolve=>{release=resolve});return json(route,payload(111)).catch(()=>{});}
   if(mode==='role-denied'){roleStarted();await new Promise(resolve=>{releaseRole=resolve});return json(route,{error:'Synthetic changed role rejected by server'},403).catch(()=>{});}
   if(mode==='denied')return json(route,{error:'Synthetic access revoked'},403);
   if(mode==='failure')return json(route,{error:'Synthetic network failure'},503);
   return json(route,payload(owner==='synthetic-b'?222:333));
  });
  await go();await started;
  await page.evaluate(()=>window.fixture.account('synthetic-b'));
  await page.getByText('222 devices registered.',{exact:false}).waitFor();
  release();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.getByText('111 devices registered.',{exact:false}).count(),0);
  mode='failure';await page.getByRole('alert').filter({hasText:'Showing stale results'}).waitFor();
  assert.equal(await page.getByText('222 devices registered.',{exact:false}).count(),1,'Transient failure is visibly stale but owner-scoped');
  mode='denied';await page.getByText('System health could not be read.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'System health',exact:true}).count(),0,'Revoked server access clears privileged report');
  mode='success';await page.getByText('222 devices registered.',{exact:false}).waitFor();
  mode='role-denied';await page.evaluate(()=>window.fixture.account('synthetic-b','USER'));await roleRequest;
  assert.equal(await page.getByText('222 devices registered.',{exact:false}).count(),0,'Same owner role change immediately retires privileged report before authorization response');
  releaseRole();await page.getByText('System health could not be read.',{exact:true}).waitFor();
  mode='success';await page.evaluate(()=>window.fixture.account('synthetic-c','USER'));
  await page.getByText('333 devices registered.',{exact:false}).waitFor();
  assert.equal(await page.getByText('222 devices registered.',{exact:false}).count(),0,'Role/account switch retires prior report');
  await page.evaluate(()=>window.fixture.logout());await page.getByRole('heading',{name:'System health',exact:true}).waitFor({state:'detached'});
  const afterLogout=requests;await page.waitForTimeout(350);assert.equal(requests,afterLogout,'No privileged requests while signed out');
  assert.deepEqual(errors,[]);results.push({test:'held owner response, stale refresh, server revocation, legacy USER authorization and logout privacy',passed:true});
 } finally {release?.();releaseRole?.();await context.close();}
 fixtures.report(results,5);
 writeFileSync(`${fixtures.output}/source-manifest.json`,JSON.stringify({synthetic:true,hostedWorkersVerified:false,sourceManifest},null,2));
 assert.equal(results.length,5);console.log(JSON.stringify({checks:results.length,passed:results.length,report:`${fixtures.output}/report.json`}));
} finally {await fixtures.browser.close();}
