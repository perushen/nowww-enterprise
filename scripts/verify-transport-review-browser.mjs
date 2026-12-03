import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { base, launchFixtures, fixtureContext, json, screenshot, checkThemeLayout } from './browser-fixtures.mjs';

// Actual operator page/store/theme with controlled identity, HTTP and Next Link.
// This proves browser interaction/privacy, not hosted authorization or a DB fence.
const buildId = readFileSync('.next/BUILD_ID','utf8').trim();
const fixtures = await launchFixtures('transport-review-browser');
const results = [];
const paths = ['app/admin/transport-recovery/page.tsx','lib/store.ts','scripts/verify-transport-review-browser.mjs'];
const sourceManifest = Object.fromEntries(paths.map(path => [path,createHash('sha256').update(readFileSync(path)).digest('hex')]));
const owner = 'synthetic-browser-admin';
const quoteId = 'synthetic-original-quote';
const requestId = 'synthetic-review-request';
const checkedAt = '2026-10-25T12:00:00.000Z';
const reason = 'Synthetic customer requested original confirmation review';
const endpoint = '**/api/admin/transport-recovery*';
const row = (name = 'Synthetic customer') => ({ id:requestId,quoteId,requestedAt:checkedAt,customer:{name} });
const queue = (items = [row()]) => ({ items,nextCursor:null,checkedAt });
const decision = state => ({ requestId,quoteId,checkedAt,state,...(state === 'BOOKED' ? {booking:{id:`trip_${quoteId}`,type:'RIDE',status:'COMPLETED',paymentStatus:'PAID'}} : {resolutionId:'synthetic-audit-decision',resolvedAt:checkedAt}) });
let javascript,css;
async function open(width,theme) {
  const fixture = await fixtureContext(fixtures.browser,width,theme,'ADMIN');
  if (!css) {
    const response = await fixture.page.request.get(new URL('/agent',base).href); assert.equal(response.status(),200);
    css = [...(await response.text()).matchAll(/<link[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(match=>match[0]).join(''); assert.ok(css);
  }
  if (!javascript) {
    const root = process.cwd();
    const compiled = await build({stdin:{resolveDir:root,sourcefile:'transport-review-fixture.tsx',loader:'tsx',contents:`
      import React from'react';import{createRoot}from'react-dom/client';import{ThemeProvider}from'./components/theme/theme-provider';import{useSession}from'./lib/store';import Screen from'./app/admin/transport-recovery/page';
      window.reviewFixture={account:(userId,role)=>useSession.getState().setProfile({userId,role,name:userId,email:userId+'@example.test'})};
      createRoot(document.getElementById('fixture-root')).render(<ThemeProvider><main id="main-content" className="mx-auto max-w-5xl p-4"><Screen/></main></ThemeProvider>);`},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',logLevel:'silent',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'controlled-review-link',setup(builder){
        builder.onResolve({filter:/^next\/link$/},args=>({path:args.path,namespace:'fixture'}));
        builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'jsx',resolveDir:root,contents:`import React from'react';export default function Link({href,...props}){return<a href={href} {...props}/>} `}));
      }}]}); javascript = compiled.outputFiles[0].text;
  }
  await fixture.page.route('**/__transport-review.js',route=>route.fulfill({contentType:'text/javascript',body:javascript}));
  await fixture.page.route('**/__transport-review',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="en" data-theme="${theme}"><head>${css}</head><body><div id="fixture-root"></div><script src="/__transport-review.js"></script></body></html>`}));
  return {...fixture,go:()=>fixture.page.goto(new URL('/__transport-review',base).href)};
}
const action = page => page.getByRole('button',{name:'Check and close if uncreated',exact:true});
const refresh = page => page.getByRole('button',{name:'Refresh queue',exact:true});
const approved = page => page.getByRole('checkbox',{name:/I have reviewed this request/});
async function select(page) {
  await page.getByRole('button',{name:'Review request',exact:true}).click();
  await page.getByLabel('Reason for this decision',{exact:true}).fill(reason);
  await approved(page).check();
}
const settled = page => page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function held(read) { for(let i=0;!read()&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,10));assert.ok(read(),'Request reached controlled response boundary'); }
async function record(page,errors,test,width,theme,details={}) {
  assert.deepEqual(errors,[]); await checkThemeLayout(page,theme);
  await screenshot(page,`${fixtures.output}/${test}-${width}-${theme}.png`);
  results.push({test,width,theme,passed:true,...details}); console.log(`PASS ${test} ${width} ${theme}`);
}
async function layout(width,theme) {
  const {context,page,errors,go}=await open(width,theme);let reads=0;
  try {
    await page.route(endpoint,route=>{reads++;return json(route,{...queue(),nextCursor:'synthetic-next-cursor'});});
    await go(); await page.getByRole('button',{name:'Review request',exact:true}).click();
    assert.equal(await action(page).isDisabled(),true);
    await approved(page).check(); assert.equal(await action(page).isDisabled(),true,'Explicit approval cannot replace a reason');
    await page.getByLabel('Reason for this decision',{exact:true}).fill(reason);
    assert.equal(await approved(page).isChecked(),false,'Editing a reason requires fresh explicit approval');
    assert.equal(await action(page).isDisabled(),true); await approved(page).check();assert.equal(await action(page).isEnabled(),true);
    const heights=await page.locator('button,textarea').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().height)); assert.ok(heights.every(h=>h>=44),JSON.stringify(heights));
    const back=await page.getByRole('link',{name:'Back to live operations',exact:true}).boundingBox();
    const next=await page.getByRole('button',{name:'Next requests',exact:true}).boundingBox();
    assert.ok(back && next && back.height>=44 && back.y>=next.y+next.height+8,'Operations return link must have its own separated touch target');
    await record(page,errors,'operator-review-layout',width,theme,{touchTargetHeights:heights,operationsReturnTarget:back});
    await page.getByRole('button',{name:'Next requests',exact:true}).click();await refresh(page).waitFor({state:'visible'});
    await page.waitForFunction(()=>!document.querySelector('textarea'));assert.equal(reads,2);
  } finally {await context.close();}
}
async function resolution(theme,state) {
  const {context,page,errors,go}=await open(390,theme);let posts=0,reads=0,complete=false,release;
  try {
    await page.route(endpoint,async route=>{
      assert.equal(route.request().headers()['x-nowww-user-id'],owner);
      if(route.request().method()==='GET'){reads++;return json(route,queue(complete?[]:[row()]));}
      posts++;assert.deepEqual(route.request().postDataJSON(),{requestId,reason,confirmed:true});
      await new Promise(resolve=>{release=resolve;}); complete=true;return json(route,decision(state));
    });
    await go();await select(page);await action(page).click();await held(()=>release);
    assert.equal(await refresh(page).isDisabled(),true);assert.equal(await page.getByRole('button',{name:'Checking and recording…',exact:true}).isDisabled(),true);
    assert.equal(await approved(page).isDisabled(),true);release();release=undefined;
    await page.getByText('No interrupted confirmations are waiting for review.',{exact:true}).waitFor();
    if(state==='BOOKED') {
      await page.getByText(/original trip exists.*kept unchanged/).waitFor();
      assert.equal(await page.getByRole('link',{name:'Open the original trip',exact:true}).getAttribute('href'),`/track/trip_${quoteId}`);
    } else {await page.getByText(/original confirmation is closed/).waitFor();assert.equal(await page.getByRole('link',{name:'Open the original trip',exact:true}).count(),0);}
    assert.equal(posts,1);assert.equal(reads,2);assert.equal(await page.locator('textarea').count(),0);
    await record(page,errors,'operator-review-'+state.toLowerCase(),390,theme,{posts,reads});
  } finally {release?.();await context.close();}
}
async function uncertain(theme,mode) {
  const {context,page,errors,go}=await open(390,theme);let posts=0,reads=0;
  try {
    await page.route(endpoint,route=>{
      if(route.request().method()==='GET'){reads++;return json(route,queue());}posts++;
      if(mode==='lost-response')return route.abort('failed');
      if(mode==='wrong-original')return json(route,{...decision('DEFINITIVELY_NOT_CREATED'),quoteId:'unrelated-original'});
      if(mode==='missing-audit')return json(route,{...decision('DEFINITIVELY_NOT_CREATED'),resolutionId:null});
      return route.fulfill({status:403,contentType:'text/html',body:'Synthetic operator authorization changed'});
    });
    await go();await select(page);await action(page).click();await page.getByRole('alert').waitFor();
    assert.equal(await page.locator('textarea').count(),0);assert.equal(await page.getByText('Synthetic customer',{exact:true}).count(),0);
    assert.equal(posts,1);assert.equal(reads,1,'Unknown mutation must not retry itself');
    await refresh(page).click();await page.getByRole('button',{name:'Review request',exact:true}).waitFor();
    assert.equal(posts,1);assert.equal(reads,2);assert.equal(await page.locator('textarea').count(),0,'Refreshed queue requires another explicit review');
    await record(page,errors,'operator-review-'+mode,390,theme,{posts,reads});
  } finally {await context.close();}
}
async function readPrivacy(theme) {
  const {context,page,errors,go}=await open(390,theme);let hold=false,release,denied=false,reads=0;
  try {
    await page.route(endpoint,async route=>{
      reads++;const actor=route.request().headers()['x-nowww-user-id'];
      if(denied)return route.fulfill({status:401,contentType:'text/html',body:'Synthetic expired session'});
      if(hold&&actor===owner){hold=false;await new Promise(resolve=>{release=resolve;});}
      return json(route,queue([row(actor+' private customer')])).catch(()=>{});
    });
    await go();await page.getByText(owner+' private customer',{exact:true}).waitFor();hold=true;await refresh(page).click();await held(()=>release);
    await page.evaluate(()=>window.reviewFixture.account('synthetic-second-admin','ADMIN'));await page.getByText('synthetic-second-admin private customer',{exact:true}).waitFor();release();release=undefined;await settled(page);
    assert.equal(await page.getByText(owner+' private customer',{exact:true}).count(),0);
    denied=true;await page.evaluate(()=>window.reviewFixture.account('synthetic-second-admin','USER'));await page.getByText(/operator access could not be verified/).waitFor();assert.equal(await page.getByText('synthetic-second-admin private customer',{exact:true}).count(),0);
    denied=false;await refresh(page).click();await page.getByText('synthetic-second-admin private customer',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Review request',exact:true}).click();assert.equal(await page.locator('textarea').isEnabled(),true,'Server-authorized allowlisted cookie USER operator is not client-blocked');
    await record(page,errors,'operator-review-read-account-role-privacy',390,theme,{reads});
  } finally {release?.();await context.close();}
}
async function malformedQueue(theme) {
  const {context,page,errors,go}=await open(390,theme);let valid=false,reads=0;
  try {
    await page.route(endpoint,route=>{reads++;return json(route,valid?queue():{...queue(),checkedAt:'not-a-date'});});
    await go();await page.getByText('The review queue could not be verified.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Review request',exact:true}).count(),0);
    assert.equal(await page.getByText('Synthetic customer',{exact:true}).count(),0);
    valid=true;await refresh(page).click();await page.getByText('Synthetic customer',{exact:true}).waitFor();
    valid=false;await refresh(page).click();await page.getByText('The review queue could not be verified.',{exact:true}).waitFor();
    assert.equal(await page.getByText('Synthetic customer',{exact:true}).count(),0,'Malformed refresh must retire stale private rows');
    assert.equal(reads,3);await record(page,errors,'operator-review-malformed-queue',390,theme,{reads});
  } finally {await context.close();}
}
async function mutationPrivacy(theme) {
  const {context,page,errors,go}=await open(390,theme);let release,posts=0;
  try {
    await page.route(endpoint,async route=>{
      const actor=route.request().headers()['x-nowww-user-id'];
      if(route.request().method()==='GET')return json(route,queue(actor===owner?[row()]:[]));
      posts++;await new Promise(resolve=>{release=resolve;});return json(route,decision('BOOKED')).catch(()=>{});
    });
    await go();await select(page);await action(page).click();await held(()=>release);
    await page.evaluate(()=>window.reviewFixture.account('synthetic-second-admin','ADMIN'));await page.getByText('No interrupted confirmations are waiting for review.',{exact:true}).waitFor();release();release=undefined;await settled(page);
    assert.equal(await page.getByRole('link',{name:'Open the original trip',exact:true}).count(),0);assert.equal(await page.getByText(/original trip exists.*kept unchanged/).count(),0);assert.equal(posts,1);
    await record(page,errors,'operator-review-mutation-account-privacy',390,theme,{posts});
  } finally {release?.();await context.close();}
}
const expectedChecks=22;
try {
  for(const theme of ['light','dark']) {
    for(const width of [390,1280])await layout(width,theme);
    for(const state of ['BOOKED','DEFINITIVELY_NOT_CREATED'])await resolution(theme,state);
    for(const mode of ['lost-response','wrong-original','missing-audit','denied'])await uncertain(theme,mode);
    await readPrivacy(theme);await mutationPrivacy(theme);await malformedQueue(theme);
  }
  assert.equal(results.length,expectedChecks);
} finally {
  await fixtures.browser.close();writeFileSync(`${fixtures.output}/report.json`,JSON.stringify({synthetic:true,liveProvidersVerified:false,hostedAuthenticationVerified:false,sourceManifest,buildId,expectedChecks,complete:results.length===expectedChecks,results},null,2));
}
