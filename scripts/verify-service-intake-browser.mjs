import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { base, launchFixtures, fixtureContext, json, screenshot, checkThemeLayout } from './browser-fixtures.mjs';

// Actual admin source/store/theme; identity, HTTP and Next navigation are controlled.
// No hosted authentication, real intake decision, database write or device acceptance.
const fixtures = await launchFixtures('service-intake-browser');
const results = [];
const paths = ['app/admin/service-intake/page.tsx','components/admin/sidebar.tsx','lib/service-intake-policy.ts','scripts/verify-service-intake-browser.mjs'];
const sourceManifest = Object.fromEntries(paths.map(path => [path,createHash('sha256').update(readFileSync(path)).digest('hex')]));
const buildId = readFileSync('.next/BUILD_ID','utf8').trim();
const scopes = ['GLOBAL','RIDE','PARCEL','MERCHANT_DELIVERY','MERCHANT_COLLECTION'];
const endpoint = '**/api/admin/service-intake';
const reason = 'Synthetic staffed pilot intake review';
const owner = 'synthetic-browser-admin';
function snapshot(overrides = {}) {
  return { checkedAt:'2026-10-20T10:00:00.000Z', controls:scopes.map(scope => ({scope,accepting:true,revision:0,reviewStatus:'UNREVIEWED',latestDecision:null,...overrides[scope]})) };
}
function changed(row,body,actorId = owner) {
  return {...row,controls:row.controls.map(control => control.scope !== body.scope ? control : {
    scope:control.scope, accepting:body.accepting, revision:control.revision+1, reviewStatus:'REVIEWED',
    latestDecision:{id:'synthetic-'+body.scope+'-'+(control.revision+1),actorId,reason:body.reason,revision:control.revision+1,previousAccepting:control.accepting,accepting:body.accepting,at:'2026-10-20T10:00:00.000Z'},
  })};
}
let javascript,css;
async function open(width,theme,scope='GLOBAL') {
  const fixture = await fixtureContext(fixtures.browser,width,theme,'ADMIN');
  if(!css) {
    const response = await fixture.page.request.get(new URL('/agent',base).href); assert.equal(response.status(),200);
    css=[...(await response.text()).matchAll(/<link[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(match=>match[0]).join(''); assert.ok(css);
  }
  if(!javascript) {
    const root=process.cwd();
    const compiled=await build({stdin:{resolveDir:root,sourcefile:'service-intake-fixture.tsx',loader:'tsx',contents:`
      import React from'react';import{createRoot}from'react-dom/client';import{ThemeProvider}from'./components/theme/theme-provider';import{useSession}from'./lib/store';import Screen from'./app/admin/service-intake/page';
      window.intakeFixture={account:(userId,role)=>useSession.getState().setProfile({userId,role,name:userId,email:userId+'@example.test'}),navigate:url=>{history.pushState({},'',url);dispatchEvent(new PopStateEvent('popstate'));}};
      createRoot(document.getElementById('fixture-root')).render(<ThemeProvider><main id="main-content" className="mx-auto max-w-5xl p-4"><Screen/></main></ThemeProvider>);`},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',logLevel:'silent',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'controlled-intake-navigation',setup(builder){
        builder.onResolve({filter:/^next\/(link|navigation)$/},args=>({path:args.path,namespace:'fixture'}));
        builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'jsx',resolveDir:root,contents:args.path.endsWith('navigation')?`import{useSyncExternalStore}from'react';const subscribe=fn=>{addEventListener('popstate',fn);return()=>removeEventListener('popstate',fn)};export function useSearchParams(){return new URLSearchParams(useSyncExternalStore(subscribe,()=>location.search,()=>''))}export const useRouter=()=>({push:url=>{history.pushState({},'',url);dispatchEvent(new PopStateEvent('popstate'))}});`:`import React from'react';export default function Link({href,...props}){return<a href={href} {...props}/>} `}));
      }}]});javascript=compiled.outputFiles[0].text;
  }
  await fixture.page.route('**/__service-intake.js',route=>route.fulfill({contentType:'text/javascript',body:javascript}));
  await fixture.page.route('**/__service-intake?*',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="en" data-theme="${theme}"><head>${css}</head><body><div id="fixture-root"></div><script src="/__service-intake.js"></script></body></html>`}));
  return {...fixture,go:()=>fixture.page.goto(new URL('/__service-intake?scope='+scope,base).href)};
}
const settled=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function held(read) { for(let i=0;!read()&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,10));assert.ok(read(),'Controlled request reached its response boundary'); }
const action=page=>page.getByRole('button',{name:/^(Stop all new intake|Pause new intake|Enable global switch|Enable intake switch)$/});
async function record(page,test,width,theme,details={}) {
  await checkThemeLayout(page,theme);await screenshot(page,`${fixtures.output}/${test}-${width}-${theme}.png`);
  results.push({test,width,theme,passed:true,...details});console.log(`PASS ${test} ${width} ${theme}`);
}
async function layout(width,theme) {
  const {context,page,errors,go}=await open(width,theme,'RIDE');let row=snapshot();
  try {
    await page.route(endpoint,route=>json(route,row));await go();await page.getByRole('region',{name:'Saved intake switches',exact:true}).waitFor();
    assert.equal(await page.getByText('Unreviewed compatibility default',{exact:false}).count(),5);
    assert.equal(await page.getByText(/not a recorded operator review or a founder-approved pilot policy/).count(),1);
    await page.getByLabel('Reason for this decision',{exact:true}).focus();assert.equal(await page.getByLabel('Reason for this decision',{exact:true}).evaluate(e=>e===document.activeElement),true);
    const sizes=await page.locator('#intake-scope,#intake-decision-reason,button').evaluateAll(es=>es.map(e=>({tag:e.tagName,height:e.getBoundingClientRect().height})));assert.ok(sizes.every(s=>s.height>=44),JSON.stringify(sizes));
    await checkThemeLayout(page,theme);await screenshot(page,`${fixtures.output}/intake-unreviewed-${width}-${theme}.png`);
    row=changed(row,{scope:'GLOBAL',accepting:false,reason});await page.getByRole('button',{name:'Read saved switches',exact:true}).click();
    await page.getByText(/Global stop is in force/).waitFor();assert.equal(await page.locator('[data-intake-effective=PAUSED]').count(),1);assert.equal(await page.locator('[data-intake-scope=RIDE]').getAttribute('data-accepting'),'true');
    assert.deepEqual(errors,[]);await record(page,'intake-layout-global-stop',width,theme,{touchTargets:sizes,states:2});
  } finally {await context.close();}
}
async function decision(theme,mode) {
  const {context,page,errors,go}=await open(390,theme);let row=snapshot(),patches=0,reads=0,release;
  try {
    await page.route(endpoint,async route=>{
      assert.equal(route.request().headers()['x-nowww-user-id'],owner);
      if(route.request().method()==='GET'){reads++;return json(route,row);}
      patches++;const body=route.request().postDataJSON();assert.deepEqual(Object.keys(body).sort(),['accepting','expectedRevision','reason','scope']);assert.equal(body.scope,'GLOBAL');assert.equal(body.expectedRevision,0);assert.equal(body.accepting,false);row=changed(row,body);
      if(mode==='known')await new Promise(resolve=>{release=resolve;});
      if(mode==='unknown')return route.abort('failed');
      if(mode==='conflict')return json(route,{error:'Synthetic newer decision'},409);
      return json(route,row);
    });
    await go();await page.getByLabel('Reason for this decision',{exact:true}).fill(reason);await action(page).click();
    if(mode==='known') {await held(()=>release);assert.equal(await page.locator('[data-intake-scope=GLOBAL]').getAttribute('data-accepting'),'true');assert.equal(await action(page).isDisabled(),true);release();release=undefined;await page.getByText(/Intake decision saved/).waitFor();}
    else if(mode==='unknown') {await page.getByText(/The change outcome is unverified/).waitFor();assert.equal(await action(page).isDisabled(),true);assert.equal(await page.locator('[data-intake-effective=UNVERIFIED]').count(),1);assert.equal(patches,1);await screenshot(page,`${fixtures.output}/intake-unknown-mutation-390-${theme}.png`);await page.getByRole('button',{name:'Read saved switches',exact:true}).click();await page.getByText(/Saved switches reloaded/).waitFor();}
    else await page.getByText(/A newer decision exists/).waitFor();
    assert.equal(patches,1);assert.equal(reads,mode==='known'?1:2);assert.equal(await page.locator('[data-intake-effective=PAUSED]').count(),1);assert.equal(await page.getByLabel('Reason for this decision',{exact:true}).isEnabled(),true);assert.equal(await action(page).isDisabled(),mode==='known','A successful save clears its reason; a recovered read retains the reviewed draft reason');
    assert.deepEqual(errors,[]);await record(page,'intake-'+mode,390,theme,{patches,reads});
  } catch(error) { await screenshot(page,`${fixtures.output}/failed-${mode}-${theme}.png`); console.log('FAILED_CONTROLLED_STATE',await page.locator('body').innerText(),await page.locator('#intake-decision-reason').evaluateAll(es=>es.map(e=>e.outerHTML))); throw error; } finally {release?.();await context.close();}
}
async function malformed(theme) {
  const {context,page,errors,go}=await open(390,theme);let state='bad-read',row=snapshot(),patches=0;
  try {
    await page.route(endpoint,route=>{
      if(route.request().method()==='PATCH'){patches++;return json(route,{...changed(row,route.request().postDataJSON()),checkedAt:'invalid'});}
      if(state==='denied')return route.fulfill({status:403,contentType:'text/html',body:'Synthetic non-JSON forbidden'});
      return json(route,state==='bad-read'?{...row,controls:row.controls.slice(1)}:row);
    });
    await go();await page.getByText(/saved intake controls could not be verified/).waitFor();assert.equal(await action(page).count(),0);
    state='good';await page.getByRole('button',{name:'Read saved switches',exact:true}).click();await page.getByLabel('Reason for this decision',{exact:true}).fill(reason);await action(page).click();
    await page.getByText(/The change outcome is unverified/).waitFor();assert.equal(await action(page).isDisabled(),true);assert.equal(patches,1);
    state='denied';await page.getByRole('button',{name:'Read saved switches',exact:true}).click();await page.getByText(/operator access could not be verified/).waitFor();assert.equal(await page.getByRole('region',{name:'Saved intake switches',exact:true}).count(),0);
    assert.deepEqual(errors,[]);await record(page,'intake-malformed-and-denied',390,theme,{patches});
  } finally {await context.close();}
}
async function wrongAcknowledgement(theme) {
  const {context,page,errors,go}=await open(390,theme);let row=snapshot(),patches=0;
  try {
    await page.route(endpoint,route=>{if(route.request().method()==='GET')return json(route,row);patches++;const body=route.request().postDataJSON();row=changed(changed(row,body),{...body,accepting:true,reason:'Synthetic unrelated later decision'});return json(route,row);});
    await go();await page.getByLabel('Reason for this decision',{exact:true}).fill(reason);await action(page).click();await page.getByText(/The change outcome is unverified/).waitFor();assert.equal(await action(page).isDisabled(),true);assert.equal(patches,1);
    assert.deepEqual(errors,[]);await record(page,'intake-wrong-acknowledgement',390,theme,{patches});
  } finally {await context.close();}
}
async function accountPrivacy(theme) {
  const {context,page,errors,go}=await open(390,theme);let hold=false,release,reads=0,denied=false;
  try {
    await page.route(endpoint,async route=>{reads++;if(denied)return route.fulfill({status:403,contentType:'text/html',body:'Synthetic non-JSON server role denial'});const actor=route.request().headers()['x-nowww-user-id'];if(hold&&actor===owner){hold=false;await new Promise(resolve=>{release=resolve;});}return json(route,changed(snapshot(),{scope:'GLOBAL',accepting:true,reason:actor+' private intake decision'},actor)).catch(()=>{});});
    await go();await page.getByText(owner+' private intake decision',{exact:true}).waitFor();hold=true;await page.getByRole('button',{name:'Read saved switches',exact:true}).click();await held(()=>release);
    await page.evaluate(()=>window.intakeFixture.account('synthetic-second-admin','ADMIN'));await page.getByText('synthetic-second-admin private intake decision',{exact:true}).waitFor();release();release=undefined;await settled(page);assert.equal(await page.getByText(owner+' private intake decision',{exact:true}).count(),0);
    const beforeRole=reads;denied=true;await page.evaluate(()=>window.intakeFixture.account('synthetic-second-admin','USER'));await page.getByText(/operator access could not be verified/).waitFor();assert.equal(await page.getByText('synthetic-second-admin private intake decision',{exact:true}).count(),0);assert.equal(await action(page).count(),0);assert.equal(reads,beforeRole+1,'Role changes retire prior private state and require a new server-authorized read');denied=false;await page.getByRole('button',{name:'Read saved switches',exact:true}).click();await page.getByText('synthetic-second-admin private intake decision',{exact:true}).waitFor();assert.equal(await page.getByLabel('Reason for this decision',{exact:true}).isEnabled(),true,'A server-authorized allowlisted cookie administrator can use controls even with a USER profile role');
    assert.deepEqual(errors,[]);await record(page,'intake-account-role-privacy',390,theme,{reads});
  } finally {release?.();await context.close();}
}
async function scopePrivacy(theme) {
  const {context,page,errors,go}=await open(390,theme,'RIDE');let hold=false,release,reads=0,patches=0,row=changed(changed(snapshot(),{scope:'RIDE',accepting:true,reason:'Synthetic RIDE private decision'}),{scope:'PARCEL',accepting:true,reason:'Synthetic PARCEL private decision'});
  try {
    await page.route(endpoint,async route=>{if(route.request().method()==='PATCH'){patches++;return json(route,changed(row,route.request().postDataJSON()));}reads++;const captured=structuredClone(row);if(hold){hold=false;await new Promise(resolve=>{release=resolve;});}return json(route,captured).catch(()=>{});});
    await go();await page.getByText('Synthetic RIDE private decision',{exact:true}).waitFor();hold=true;await page.getByRole('button',{name:'Read saved switches',exact:true}).click();await held(()=>release);
    await page.getByLabel('Service to review',{exact:true}).selectOption('PARCEL');await page.getByText('Synthetic PARCEL private decision',{exact:true}).waitFor();release();release=undefined;await settled(page);assert.equal(await page.getByText('Synthetic RIDE private decision',{exact:true}).count(),0);
    await page.getByLabel('Reason for this decision',{exact:true}).fill(reason);await action(page).click();await page.getByText(/Intake decision saved/).waitFor();assert.equal(patches,1);
    assert.deepEqual(errors,[]);await record(page,'intake-scope-late-read',390,theme,{reads,patches});
  } finally {release?.();await context.close();}
}
async function validation(theme) {
  const {context,page,errors,go}=await open(390,theme);let patches=0;
  try {
    await page.route(endpoint,route=>{if(route.request().method()==='PATCH')patches++;return json(route,snapshot());});
    await go();const field=page.getByLabel('Reason for this decision',{exact:true});await field.fill('short');assert.equal(await action(page).isDisabled(),true);await field.fill('😀'.repeat(1000));assert.equal(await action(page).isDisabled(),false);await field.fill('x'.repeat(1001));assert.equal(await action(page).isDisabled(),true);assert.equal(patches,0);
    await page.evaluate(()=>window.intakeFixture.navigate('/admin/service-intake?scope=UNSUPPORTED'));await page.getByText(/service scope is not supported/).waitFor();assert.equal(await action(page).count(),0);
    assert.deepEqual(errors,[]);await record(page,'intake-reason-and-invalid-scope',390,theme,{patches});
  } finally {await context.close();}
}
let complete=false;
const expectedChecks=24;
try {
  for(const width of [320,390,430,1280])for(const theme of ['light','dark'])await layout(width,theme);
  for(const theme of ['light','dark']) {
    for(const mode of ['known','unknown','conflict'])await decision(theme,mode);
    await malformed(theme);await wrongAcknowledgement(theme);await accountPrivacy(theme);await scopePrivacy(theme);await validation(theme);
  }
  assert.equal(results.length,expectedChecks);complete=true;
} finally {
  await fixtures.browser.close();writeFileSync(`${fixtures.output}/report.json`,JSON.stringify({complete,expectedChecks,buildId,capturedAt:new Date().toISOString(),sourceManifest,synthetic:true,hostedAuthenticationVerified:false,evidence:'Actual service-intake source page/store/shared controls and theme, controlled Next navigation/identity/HTTP, current compiled CSS. No provider or DB writes.',results},null,2));
}
