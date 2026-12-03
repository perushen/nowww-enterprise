import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { base, launchFixtures, fixtureContext, json, screenshot, checkThemeLayout } from './browser-fixtures.mjs';

// Identity and HTTP are controlled on a loopback host. These screenshots never
// establish hosted sign-in, commercial approval, actual hours or live ordering.
const fixtures = await launchFixtures('merchant-operating-browser');
const results = [];
const baselineOnly = process.env.MERCHANT_OPERATING_BASELINE_ONLY === '1';
const buildId = readFileSync('.next/BUILD_ID', 'utf8').trim();
const compiledOnly=process.env.MERCHANT_OPERATING_COMPILED_ONLY==='1';
const sourceManifest=Object.fromEntries(['app/merchant/page.tsx','components/merchant/operating-controls.tsx','app/admin/merchant-operations/page.tsx','lib/merchant-operating-policy.ts','scripts/verify-merchant-operating-browser.mjs'].map(path=>[path,createHash('sha256').update(readFileSync(path)).digest('hex')]));
const place = { address: 'Synthetic store pickup, Umkomaas', lat: -30.2, lng: 30.8 };
const product = { id: 'synthetic-rice', name: 'Synthetic rice pack', price: 40, category: 'GROCERY', available: true, priceConfirmed: true };
const order = { id: 'synthetic-paid-order', type: 'GROCERY', total: 40, status: 'PENDING', paymentStatus: 'PAID', merchantStatus: 'PENDING', fulfillment: 'collection', createdAt: new Date().toISOString(), aiAgentLog: { items: [{ name: product.name, quantity: 1 }] } };
async function merchantBaseline(width, theme) {
  const { context, page, errors } = await fixtureContext(fixtures.browser, width, theme, 'VENDOR');
  try {
    await page.route('**/api/vendors/me', route => json(route, { vendor: { id: 'synthetic-store', businessName: 'Synthetic intended pilot merchant', approvalStatus: 'APPROVED', proposalOnly: false, services: ['GROCERY'], products: [product], user: { address: place } }, recentDemand: [order], metrics: { productCount: 1, weekDemand: 1, weekGmvPaid: 40 } }));
    await page.route('**/api/vendors/payouts', route => json(route, { balance: { owedCents: 0, unsettledCents: 0, inFlightCents: 0, readyCents: 0, paidCents: 0, currency: 'zar' }, recent: [] }));
    await page.goto(new URL('/merchant', base).href);
    await page.getByRole('button', { name: 'Accept & prepare', exact: true }).first().waitFor();
    await checkThemeLayout(page, theme);
    await screenshot(page, `${fixtures.output}/baseline-merchant-${width}-${theme}.png`);
    const acceptTop = await page.getByRole('button', { name: 'Accept & prepare', exact: true }).first().evaluate(e => Math.round(e.getBoundingClientRect().top + scrollY));
    assert.deepEqual(errors, []); results.push({ screen: 'baseline-merchant', width, theme, acceptTop, passed: true, evidence: 'compiled local merchant UI; controlled persisted identity and HTTP' });
  } finally { await context.close(); }
}

const owner='synthetic-browser-vendor';
const approvedPolicy=()=>({version:1,timeZone:'Africa/Johannesburg',weekly:Object.fromEntries(Array.from({length:7},(_,i)=>[String(i),[{open:'00:00',close:'24:00'}]])),overrides:{},maxActiveOrders:3,maxOrderCents:10000});
function snapshot(options={}) {
  const policy=options.policy===undefined?approvedPolicy():options.policy,activeOrders=options.activeOrders??2,acceptingOrders=options.acceptingOrders??true,status=options.status??(acceptingOrders?(policy?'OPEN':'POLICY_REQUIRED'):'PAUSED');
  return {vendorId:options.vendorId??'synthetic-store',businessName:options.name??'Synthetic intended pilot merchant',approvalStatus:options.approvalStatus??'APPROVED',proposalOnly:options.proposalOnly??false,services:['GROCERY'],revision:options.revision??3,acceptingOrders,policy,activeOrders,evaluation:{status,reason:options.reason??`Synthetic ${status.toLowerCase()} operating check.`,canAcceptNewOrders:status==='OPEN',evaluatedAt:'2026-10-19T10:00:00.000Z',localDate:'2026-10-19',localTime:'12:00',policyRequired:true,policyConfigured:options.policyConfigured??policy!==null,policyValid:policy!==null,activeOrders,maxActiveOrders:policy?.maxActiveOrders??null,maxOrderCents:policy?.maxOrderCents??null}};
}
function changed(row,body) {
 const options={...row,revision:row.revision+1,acceptingOrders:body.acceptingOrders??row.acceptingOrders,policy:Object.hasOwn(body,'policy')?body.policy:row.policy};
 return snapshot(options);
}
const javascript={};let css='';
async function open(role,width,theme,admin=false,target='synthetic-store') {
 const fixture=await fixtureContext(fixtures.browser,width,theme,role);
 if(!css){const html=await(await fixture.page.request.get(new URL('/agent',base).href)).text();css=[...html.matchAll(/<link[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(m=>m[0]).join('');assert.ok(css);}
 const key=admin?'admin':'merchant';
 if(!javascript[key]){
 const root=process.cwd();const result=await build({stdin:{resolveDir:root,sourcefile:'merchant-operating-fixture.tsx',loader:'tsx',contents:`
 import React from'react';import{createRoot}from'react-dom/client';import{ThemeProvider}from'./components/theme/theme-provider';import{useSession}from'./lib/store';
 ${admin?"import Screen from './app/admin/merchant-operations/page';":"import {MerchantOperatingControls as Screen} from './components/merchant/operating-controls';"}
 window.operatingFixture={account:(userId,role)=>useSession.getState().setProfile({userId,role,name:userId,email:userId+'@example.test'}),navigate:url=>{history.pushState({},'',url);dispatchEvent(new PopStateEvent('popstate'));}};
 createRoot(document.getElementById('fixture-root')).render(<ThemeProvider><main id="main-content" className="mx-auto max-w-5xl p-4"><Screen/></main></ThemeProvider>);`},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',logLevel:'silent',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'operating-next-fixture',setup(builder){builder.onResolve({filter:/^next\/(link|navigation)$/},args=>({path:args.path,namespace:'fixture'}));builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'jsx',resolveDir:root,contents:args.path.endsWith('navigation')?`import{useSyncExternalStore}from'react';const subscribe=fn=>{addEventListener('popstate',fn);return()=>removeEventListener('popstate',fn)};export function useSearchParams(){return new URLSearchParams(useSyncExternalStore(subscribe,()=>location.search,()=>''))}export const useRouter=()=>({push:url=>{history.pushState({},'',url);dispatchEvent(new PopStateEvent('popstate'))}});`:"import React from'react';export default function Link({href,...props}){return<a href={href} {...props}/>}"}));}}]});javascript[key]=result.outputFiles[0].text;
 }
 await fixture.page.route('**/__merchant-operating.js',route=>route.fulfill({contentType:'text/javascript',body:javascript[key]}));
 await fixture.page.route('**/__merchant-operating?*',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="en" data-theme="${theme}"><head>${css}</head><body><div id="fixture-root"></div><script src="/__merchant-operating.js"></script></body></html>`}));
 return {...fixture,go:()=>fixture.page.goto(new URL('/__merchant-operating?mode='+key+(admin?'&vendorId='+encodeURIComponent(target):''),base).href)};
}
const settled=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function record(page,name,width,theme,details={}){
 await checkThemeLayout(page,theme);await screenshot(page,`${fixtures.output}/${name}-${width}-${theme}.png`);results.push({test:name,width,theme,passed:true,evidence:'actual source component, store and theme with controlled Next navigation and HTTP; current production-build CSS',...details});console.log(`PASS ${name} ${width} ${theme}`);
}
async function layout(width,theme){
 const {context,page,errors,go}=await open('VENDOR',width,theme);let row;
 try{
  await page.route('**/api/vendors/operations',route=>json(route,row));
  for(const state of ['PAUSED','AT_CAPACITY','UNKNOWN']){
   row=snapshot({status:state,acceptingOrders:state!=='PAUSED',activeOrders:state==='AT_CAPACITY'?3:2,policy:state==='UNKNOWN'?null:approvedPolicy()});
   if(state==='PAUSED')await go();else await page.getByRole('button',{name:'Reload persisted settings',exact:true}).click();
   await page.locator(`[data-operating-status="${state}"]`).waitFor();
   await checkThemeLayout(page,theme);await screenshot(page,`${fixtures.output}/merchant-${state.toLowerCase()}-${width}-${theme}.png`);
   assert.equal(await page.getByText(/All unfinished orders, including unpaid orders/).count(),1);
   assert.equal(await page.getByRole('button',{name:/Save approved operating policy/}).count(),0,'Merchant cannot self-approve a policy');
  }
  assert.deepEqual(errors,[]);results.push({test:'merchant-paused-capacity-unknown-layout',width,theme,passed:true,states:3});
 }finally{await context.close();}
}
async function merchantFlow(theme,scenario){
 const {context,page,errors,go}=await open('VENDOR',390,theme);let row=snapshot(),patches=0,reads=0,release;
 try{
  await page.route('**/api/vendors/operations',async route=>{
   assert.equal(route.request().headers()['x-nowww-user-id'],owner);
   if(route.request().method()==='GET'){reads++;return json(route,row);}
   patches++;const body=route.request().postDataJSON();assert.deepEqual(Object.keys(body).sort(),['acceptingOrders','expectedRevision','reason']);assert.equal(body.expectedRevision,3);assert.equal(body.acceptingOrders,false);
   row=changed(row,body);
   if(scenario==='known')await new Promise(resolve=>{release=resolve;});
   if(scenario==='unknown')return route.abort('failed');
   return json(route,scenario==='conflict'?{error:'Synthetic revision changed'}:row,scenario==='conflict'?409:200);
  });
  await go();await page.getByRole('button',{name:'Pause new orders',exact:true}).waitFor();
  await page.getByLabel('Reason for pausing new orders',{exact:true}).fill('Synthetic short staffed shift');
  await page.getByRole('button',{name:'Pause new orders',exact:true}).click();
  if(scenario==='known'){
   while(!release)await new Promise(resolve=>setTimeout(resolve,10));
   assert.equal(await page.locator('[data-operating-status=OPEN]').count(),1,'Pending update is not optimistic');
   assert.equal(await page.getByRole('button',{name:'Pause new orders',exact:true}).isDisabled(),true);release();release=undefined;
  }else if(scenario==='unknown'){
   await page.getByText(/The update outcome is unverified/).waitFor();
   assert.equal(await page.locator('[data-operating-status=OPEN]').count(),1,'Ambiguous update keeps last verified status');
   assert.equal(await page.getByRole('button',{name:'Pause new orders',exact:true}).isDisabled(),true);assert.equal(patches,1);
   await screenshot(page,`${fixtures.output}/merchant-unknown-mutation-390-${theme}.png`);
   await page.getByRole('button',{name:'Reload persisted settings',exact:true}).click();
  }
  await page.locator('[data-operating-status=PAUSED]').waitFor();await page.getByRole('button',{name:'Resume new orders',exact:true}).waitFor();
  assert.equal(patches,1);assert.equal(reads,scenario==='known'?1:2);assert.equal(await page.getByText(/Existing confirmed orders still need/).count(),1);
  if(scenario==='conflict')await page.getByText(/Settings changed elsewhere/).waitFor();
  assert.deepEqual(errors,[]);await record(page,'merchant-'+scenario,390,theme,{patches,reads});
 }finally{release?.();await context.close();}
}
async function merchantPrivacy(theme){
 const {context,page,errors,go}=await open('VENDOR',390,theme);let hold=false,release,deny=false;
 try{
 await page.route('**/api/vendors/operations',async route=>{const actor=route.request().headers()['x-nowww-user-id'];if(deny)return route.fulfill({status:403,contentType:'text/html',body:'Synthetic denial body is not JSON'});if(hold&&actor===owner){hold=false;await new Promise(resolve=>{release=resolve;});}return json(route,snapshot({reason:actor+' private operating facts'})).catch(()=>{});});
 await go();await page.getByText(owner+' private operating facts',{exact:true}).waitFor();hold=true;await page.getByRole('button',{name:'Reload persisted settings',exact:true}).click();while(!release)await new Promise(resolve=>setTimeout(resolve,10));
 await page.evaluate(()=>window.operatingFixture.account('synthetic-second-merchant','VENDOR'));await page.getByText('synthetic-second-merchant private operating facts',{exact:true}).waitFor();release();release=undefined;await settled(page);
 assert.equal(await page.getByText(owner+' private operating facts',{exact:true}).count(),0);
 deny=true;await page.evaluate(()=>window.operatingFixture.account('synthetic-second-merchant','USER'));await page.getByText(/Your access could not be verified/).waitFor();assert.equal(await page.getByText('synthetic-second-merchant private operating facts',{exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'Pause new orders',exact:true}).count(),0);
 assert.deepEqual(errors,[]);await record(page,'merchant-owner-role-privacy',390,theme);
 }finally{release?.();await context.close();}
}
async function malformed(theme){
 const {context,page,errors,go}=await open('VENDOR',390,theme);let state='malformed',patches=0;
 try{
 await page.route('**/api/vendors/operations',route=>{
  if(route.request().method()==='PATCH'){patches++;state='valid';return json(route,{...snapshot(),revision:'unverified'});}
  if(state==='denied')return route.fulfill({status:401,contentType:'text/html',body:'Synthetic non-JSON denial'});
  return json(route,state==='malformed'?{vendorId:'synthetic-store'}:snapshot());
 });
 await go();await page.getByText(/persisted operating settings could not be verified/).waitFor();assert.equal(await page.getByRole('button',{name:'Pause new orders',exact:true}).count(),0);
 state='valid';await page.getByRole('button',{name:'Reload persisted settings',exact:true}).click();await page.getByLabel('Reason for pausing new orders',{exact:true}).fill('Synthetic recoverability test');await page.getByRole('button',{name:'Pause new orders',exact:true}).click();
 await page.getByText(/The update outcome is unverified/).waitFor();assert.equal(await page.getByRole('button',{name:'Pause new orders',exact:true}).isDisabled(),true);assert.equal(patches,1);
 state='denied';await page.getByRole('button',{name:'Reload persisted settings',exact:true}).click();await page.getByText(/Your access could not be verified/).waitFor();assert.equal(await page.locator('[data-operating-status]').count(),0);
 assert.deepEqual(errors,[]);await record(page,'merchant-malformed-authorization',390,theme);
 }finally{await context.close();}
}
function withAudit(row,reason='Synthetic approved staffing review'){
 return {...row,recentDecisions:[{id:'synthetic-decision-'+row.revision,actorId:'synthetic-operator',actorRole:'ADMIN',reason,revision:row.revision,at:'2026-10-19T10:00:00.000Z',changes:{policyChanged:true}}]};
}
async function adminForm(theme){
 const {context,page,errors,go}=await open('ADMIN',390,theme,true);let row=snapshot({policy:null,approvalStatus:'PENDING',proposalOnly:true}),patches=[];
 try{
 await page.route('**/api/admin/merchant-operations?*',route=>json(route,{merchants:[withAudit(row)],targetedVendorId:row.vendorId,truncated:false}));
 await page.route('**/api/admin/merchant-operations',route=>{const body=route.request().postDataJSON();assert.equal(body.vendorId,row.vendorId);assert.equal(body.expectedRevision,row.revision);patches.push(body);row=changed(row,body);return json(route,row);});
 await go();await page.getByRole('button',{name:'Save approved operating policy',exact:true}).waitFor();
 assert.equal(await page.getByLabel('Maximum active orders',{exact:true}).inputValue(),'');assert.equal(await page.getByLabel('Maximum order total (ZAR cents)',{exact:true}).inputValue(),'');
 assert.equal(await page.getByRole('checkbox',{name:'Closed',exact:true}).count(),7);for(const box of await page.getByRole('checkbox',{name:'Closed',exact:true}).all())assert.equal(await box.isChecked(),true);
 await page.getByRole('group',{name:'Monday',exact:true}).getByRole('checkbox',{name:'Closed',exact:true}).uncheck();assert.equal(await page.getByLabel('Monday opening 1',{exact:true}).inputValue(),'');
 await page.getByLabel('Monday opening 1',{exact:true}).fill('09:00');await page.getByLabel('Monday closing 1',{exact:true}).fill('17:00');await page.getByLabel('Maximum active orders',{exact:true}).fill('2');await page.getByLabel('Maximum order total (ZAR cents)',{exact:true}).fill('10000');await page.getByLabel('Reason and approval reference',{exact:true}).fill('Synthetic reviewed staffing plan');
 await page.getByRole('button',{name:'Save approved operating policy',exact:true}).click();await page.getByText(/Current settings and recent decisions reloaded/).waitFor();
 assert.equal(patches.length,1);assert.deepEqual(patches[0].policy.weekly['1'],[{open:'09:00',close:'17:00'}]);assert.equal(Object.keys(patches[0].policy.weekly).length,7);assert.equal(row.approvalStatus,'PENDING');assert.equal(row.proposalOnly,true);
 await page.getByLabel('Reason for switch or policy removal',{exact:true}).fill('Synthetic approved policy withdrawal');await page.getByRole('button',{name:'Clear operating policy',exact:true}).click();await page.getByText(/Current settings and recent decisions reloaded/).waitFor();await page.locator('[data-operating-status=POLICY_REQUIRED]').waitFor();assert.equal(patches.length,2);assert.equal(patches[1].policy,null);
 assert.equal(await page.getByRole('region',{name:'Recent operating decisions',exact:true}).getByText('Operating policy changed.',{exact:true}).count(),1);
 assert.deepEqual(errors,[]);await record(page,'admin-policy-review-and-clear',390,theme,{patches:patches.length});
 }finally{await context.close();}
}
async function adminPrivacy(theme){
 const {context,page,errors,go}=await open('ADMIN',390,theme,true);let hold=false,release,deny=false;
 try{
 await page.route('**/api/admin/merchant-operations?*',async route=>{const target=new URL(route.request().url()).searchParams.get('vendorId');if(deny)return route.fulfill({status:403,contentType:'text/html',body:'Synthetic non-JSON scope denial'});if(hold&&target==='synthetic-store'){hold=false;await new Promise(resolve=>{release=resolve;});}return json(route,{merchants:[withAudit(snapshot({vendorId:target,name:target+' private store'}),target+' private decision')],targetedVendorId:target,truncated:false}).catch(()=>{});});
 await go();await page.getByText('synthetic-store private decision',{exact:true}).waitFor();hold=true;await page.getByRole('button',{name:'Reload persisted settings',exact:true}).click();while(!release)await new Promise(resolve=>setTimeout(resolve,10));
 await page.evaluate(()=>window.operatingFixture.navigate('/__merchant-operating?mode=admin&vendorId=synthetic-second-store'));await page.getByText('synthetic-second-store private decision',{exact:true}).waitFor();release();release=undefined;await settled(page);
 assert.equal(await page.getByText('synthetic-store private decision',{exact:true}).count(),0);assert.equal(await page.getByText('synthetic-store private store',{exact:true}).count(),0);
 deny=true;await page.evaluate(()=>window.operatingFixture.account('synthetic-browser-admin','USER'));await page.getByText(/Your access could not be verified/).waitFor();assert.equal(await page.getByText('synthetic-second-store private decision',{exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'Save approved operating policy',exact:true}).count(),0);
 assert.deepEqual(errors,[]);await record(page,'admin-target-role-privacy',390,theme);
 }finally{release?.();await context.close();}
}
async function adminRecovery(theme){
 const {context,page,errors,go}=await open('ADMIN',390,theme,true);let row=snapshot(),mode='unknown',patches=0,reads=0;
 try{
 await page.route('**/api/admin/merchant-operations?*',route=>{reads++;return json(route,{merchants:[withAudit(row)],targetedVendorId:row.vendorId,truncated:false});});
 await page.route('**/api/admin/merchant-operations',route=>{patches++;const body=route.request().postDataJSON();assert.equal(body.expectedRevision,row.revision);row=changed(row,body);return mode==='unknown'?route.abort('failed'):json(route,{error:'Synthetic concurrent decision'},409);});
 await go();await page.getByLabel('Reason for switch or policy removal',{exact:true}).fill('Synthetic pause after capacity incident');await page.getByRole('button',{name:'Pause new orders',exact:true}).click();await page.getByText(/The update outcome is unverified/).waitFor();assert.equal(await page.locator('[data-operating-status=OPEN]').count(),1);assert.equal(patches,1);
 await page.getByRole('button',{name:'Reload persisted settings',exact:true}).click();await page.locator('[data-operating-status=PAUSED]').waitFor();mode='conflict';await page.getByRole('button',{name:'Resume new orders',exact:true}).click();await page.getByText(/Settings changed elsewhere/).waitFor();assert.equal(patches,2);assert.equal(reads,3);assert.equal(await page.locator('[data-operating-status=OPEN]').count(),1);
 assert.deepEqual(errors,[]);await record(page,'admin-unknown-and-stale-revision',390,theme,{patches,reads});
 }finally{await context.close();}
}


async function adminLayout(width,theme){
 const {context,page,errors,go}=await open('ADMIN',width,theme,true);
 try{
  const row=withAudit(snapshot());
  await page.route('**/api/admin/merchant-operations?*',route=>json(route,{merchants:[row],targetedVendorId:row.vendorId,truncated:false}));
  await go();await page.getByRole('button',{name:'Save approved operating policy',exact:true}).waitFor();
  for(const day of ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']){
   assert.equal(await page.getByLabel(day+' opening 1',{exact:true}).inputValue(),'00:00');
   assert.equal(await page.getByLabel(day+' closing 1',{exact:true}).inputValue(),'24:00');
  }
  const reason=page.getByLabel('Reason and approval reference',{exact:true});await reason.focus();assert.equal(await reason.evaluate(e=>e===document.activeElement),true);
  await checkThemeLayout(page,theme);await screenshot(page,`${fixtures.output}/admin-layout-${width}-${theme}.png`);assert.deepEqual(errors,[]);
  results.push({test:'admin-policy-layout-and-labelled-fields',width,theme,passed:true,days:7,keyboardFocus:true,evidence:'actual source admin page, shared controls/store/theme; controlled Next navigation and HTTP with current production-build CSS; no hosted operator authentication'});console.log(`PASS admin layout ${width} ${theme}`);
 }finally{await context.close();}
}

async function compiledMerchant(width,theme) {
 const {context,page,errors}=await fixtureContext(fixtures.browser,width,theme,'VENDOR');let row=snapshot(),patches=0,reads=0;const decisions=[];
 try{
  await page.route('**/api/vendors/me',route=>json(route,{vendor:{id:'synthetic-store',businessName:'Synthetic intended pilot merchant',approvalStatus:'APPROVED',proposalOnly:false,services:['GROCERY'],products:[product],user:{address:place}},recentDemand:[order],metrics:{productCount:1,weekDemand:1,weekGmvPaid:40}}));
  await page.route('**/api/vendors/payouts',route=>json(route,{balance:{owedCents:0,unsettledCents:0,inFlightCents:0,readyCents:0,paidCents:0,currency:'zar'},recent:[]}));
  await page.route('**/api/vendors/operations',route=>{
   assert.equal(route.request().headers()['x-nowww-user-id'],owner);
   if(route.request().method()==='GET'){reads++;return json(route,row);}
   patches++;const body=route.request().postDataJSON();decisions.push(body);assert.equal(body.expectedRevision,row.revision);assert.deepEqual(Object.keys(body).sort(),['acceptingOrders','expectedRevision','reason']);row=changed(row,body);return patches===1?route.abort('failed'):json(route,row);
  });
  await page.goto(new URL('/merchant',base).href);const card=page.getByRole('region',{name:'Store operating controls',exact:true});await card.locator('[data-operating-status=OPEN]').waitFor();
  const orderAction=page.getByRole('button',{name:'Accept & prepare',exact:true}).first();await orderAction.waitFor();
  const positions={paidAction:await orderAction.evaluate(e=>Math.round(e.getBoundingClientRect().top+scrollY)),controls:await card.evaluate(e=>Math.round(e.getBoundingClientRect().top+scrollY)),metrics:await page.getByText('Products',{exact:true}).first().evaluate(e=>Math.round(e.getBoundingClientRect().top+scrollY))};
  assert.ok(positions.paidAction<positions.controls&&positions.controls<positions.metrics,'Paid order action stays above operating controls, before metrics');
  await card.getByLabel('Reason for pausing new orders',{exact:true}).fill('Synthetic short staffed shift');await card.getByRole('button',{name:'Pause new orders',exact:true}).click();
  await card.getByText(/The update outcome is unverified/).waitFor();assert.equal(await card.locator('[data-operating-status=OPEN]').count(),1);assert.equal(await card.getByRole('button',{name:'Pause new orders',exact:true}).isDisabled(),true);assert.equal(patches,1);assert.equal(reads,1);
  await screenshot(page,`${fixtures.output}/compiled-merchant-unknown-update-${width}-${theme}.png`);
  await card.getByRole('button',{name:'Reload persisted settings',exact:true}).click();await card.locator('[data-operating-status=PAUSED]').waitFor();assert.equal(patches,1);assert.equal(await orderAction.isEnabled(),true,'Pausing does not disable existing paid-order preparation');
  await card.getByLabel('Reason for resuming new orders',{exact:true}).fill('Synthetic staffing restored after review');await card.getByRole('button',{name:'Resume new orders',exact:true}).click();await card.locator('[data-operating-status=OPEN]').waitFor();assert.equal(patches,2);assert.equal(decisions[1].expectedRevision,4);assert.equal(decisions[1].acceptingOrders,true);
  row=snapshot({revision:5,status:'AT_CAPACITY',activeOrders:3});await card.getByRole('button',{name:'Reload persisted settings',exact:true}).click();await card.locator('[data-operating-status=AT_CAPACITY]').waitFor();
  row=snapshot({revision:5,status:'UNKNOWN',policy:null});await card.getByRole('button',{name:'Reload persisted settings',exact:true}).click();await card.locator('[data-operating-status=UNKNOWN]').waitFor();
  await checkThemeLayout(page,theme);await screenshot(page,`${fixtures.output}/compiled-merchant-operating-${width}-${theme}.png`);assert.deepEqual(errors,[]);
  results.push({test:'compiled-merchant-controls-recovery',width,theme,passed:true,positions,patches,reads,evidence:'actual production compiled Next merchant route, synthetic persisted identity and controlled HTTP; no hosted account, real store policy or live-order proof'});console.log(`PASS compiled merchant ${width} ${theme}`);
 }finally{await context.close();}
}

let complete = false;
const expectedChecks=baselineOnly?8:compiledOnly?8:32;
try {
 if(baselineOnly){for(const width of [320,390,430,1280])for(const theme of ['light','dark'])await merchantBaseline(width,theme);}
 else if(compiledOnly){
  for(const width of [320,390,430,1280])for(const theme of ['light','dark'])await compiledMerchant(width,theme);
  const protectedResponse=await fixtures.browser.newContext();try{const response=await protectedResponse.request.get(new URL('/admin/merchant-operations',base).href);writeFileSync(`${fixtures.output}/protected-admin-observation.json`,JSON.stringify({status:response.status(),authenticatedSession:false,evidence:'actual protected local route response only; operator role acceptance remains unverified'},null,2));}finally{await protectedResponse.close();}
 }else{
  for(const width of [320,390,430,1280])for(const theme of ['light','dark'])await layout(width,theme);
  for(const width of [320,390,430,1280])for(const theme of ['light','dark'])await adminLayout(width,theme);
  for(const theme of ['light','dark']){
   for(const scenario of ['known','unknown','conflict'])await merchantFlow(theme,scenario);
   await merchantPrivacy(theme);await malformed(theme);await adminForm(theme);await adminPrivacy(theme);await adminRecovery(theme);
  }
 }
 assert.equal(results.length,expectedChecks);complete=true;
} finally {
 await fixtures.browser.close();
 writeFileSync(`${fixtures.output}/${baselineOnly?'baseline':compiledOnly?'compiled':'component'}-report.json`,JSON.stringify({complete,expectedChecks,buildId,sourceManifest,capturedAt:new Date().toISOString(),synthetic:true,hostedAuthenticationVerified:false,sourceHash:createHash('sha256').update(readFileSync('scripts/verify-merchant-operating-browser.mjs')).digest('hex'),results},null,2));
}
