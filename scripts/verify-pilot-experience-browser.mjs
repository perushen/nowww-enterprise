import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { base, launchFixtures, fixtureContext, json, screenshot, checkThemeLayout } from './browser-fixtures.mjs';

// Fresh screenshots of the exact compiled local application. Identity, HTTP and
// provider failures are controlled; these are never hosted authentication proof.
const fixtures = await launchFixtures(process.env.PILOT_EXPERIENCE_OUTPUT === 'candidate' ? 'pilot-experience-candidate-browser' : 'pilot-experience-browser');
let complete = false;
const results = [];
const operationsOnly = process.env.PILOT_EXPERIENCE_OPERATIONS_ONLY === '1';
const recoveryOnly = process.env.PILOT_EXPERIENCE_RECOVERY_ONLY === '1';
const polishOnly = process.env.PILOT_EXPERIENCE_POLISH_ONLY === '1';
const merchantActiveOnly = process.env.PILOT_EXPERIENCE_MERCHANT_ACTIVE_ONLY === '1';
const checkoutOnly = process.env.PILOT_EXPERIENCE_CHECKOUT_ONLY === '1';
const compiledOrderOnly = process.env.PILOT_EXPERIENCE_COMPILED_ORDER_ONLY === '1';
const reportMode = compiledOrderOnly ? 'order-compiled-recovery' : merchantActiveOnly ? 'merchant-active' : polishOnly ? 'polish' : recoveryOnly ? 'order-recovery' : operationsOnly ? 'operations' : checkoutOnly ? 'checkout' : 'baseline';
const expectedChecks = ({ 'order-compiled-recovery': 4, 'merchant-active': 2, polish: 8, 'order-recovery': 6, operations: 12, checkout: 16, baseline: 84 })[reportMode];
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const buildId = readFileSync('.next/BUILD_ID', 'utf8').trim();
const sourceManifest=Object.fromEntries(['app/order/page.tsx','components/ride/transport-request.tsx','app/admin/operations/page.tsx','components/admin/system-health-strip.tsx','app/globals.css','lib/store.ts','scripts/verify-pilot-experience-browser.mjs'].map(path=>[path,createHash('sha256').update(readFileSync(path)).digest('hex')]));
const place = { address: 'Synthetic Umkomaas pickup', lat: -30.2, lng: 30.8 };
const destination = { address: 'Synthetic Umkomaas destination', lat: -30.25, lng: 30.85 };
const cart = [{ id: 'synthetic-rice', name: 'Synthetic rice pack', price: 40, qty: 1, vendor: 'Synthetic FreshStop pilot fixture', vendorId: 'synthetic-store', category: 'GROCERY' }];
async function capture(page, name, width, theme, evidence = 'controlled identity and HTTP on compiled Next UI') {
  await screenshot(page, `${fixtures.output}/${name}-${width}-${theme}.png`);
  const measurements = await page.evaluate(() => ({
    pageWidth: innerWidth, documentWidth: document.documentElement.scrollWidth,
    fields: [...document.querySelectorAll('input,select,textarea')].filter(e => e.getClientRects().length).map(e => ({ name: e.getAttribute('aria-label') || e.labels?.[0]?.textContent?.trim() || e.getAttribute('placeholder') || e.name, type: e.type, required: e.required })),
    buttons: [...document.querySelectorAll('button')].filter(e => e.getClientRects().length).map(e => ({ text: e.getAttribute('aria-label') || e.textContent.trim(), disabled: e.disabled, width: Math.round(e.getBoundingClientRect().width), height: Math.round(e.getBoundingClientRect().height) })),
    headings: [...document.querySelectorAll('h1,h2')].map(e => e.textContent.trim()),
    status: [...document.querySelectorAll('[role=status],[role=alert]')].map(e => e.textContent.trim()),
  }));
  results.push({ screen: name, width, theme, evidence, measurements });
  console.log(`CAPTURE ${name} ${width} ${theme}`);
}
async function checkout(width, theme) {
  const { context, page } = await fixtureContext(fixtures.browser, width, theme, 'USER');
  let confirms = 0, attempts = 0;
  try {
    await context.addInitScript(({cart}) => { const data = JSON.parse(localStorage.getItem('nowww-session-v2')); data.state.cart = cart; localStorage.setItem('nowww-session-v2', JSON.stringify(data)); }, {cart});
    await page.route('**/api/agent/quote', route => json(route, { token: 'synthetic-quote-token', quote: { kind: 'commerce', id: 'synthetic-quote', merchant: 'Synthetic FreshStop pilot fixture', items: [{ productId: cart[0].id, name: cart[0].name, quantity: 1, unitCents: 4000 }], totalCents: 4000, deliveryCents: 0, fulfillment: 'collection', testMode: true, expiresAt: Date.now() + 600000 } }));
    await page.route('**/api/agent/confirm', route => { confirms++; return json(route, { bookingId: 'synthetic-order', paymentStatus: 'UNPAID' }); });
    await page.route('**/api/checkout', route => { attempts++; return json(route, { error: 'Synthetic provider unavailable; payment status must be checked.' }, 503); });
    await page.goto(new URL('/order?fulfillment=collection', base).href);
    await page.getByRole('button', { name: 'Review the price', exact: true }).click();
    await page.getByRole('button', { name: /Continue to test checkout/ }).waitFor();
    await capture(page, 'checkout-review', width, theme);
    await page.getByRole('button', { name: /Continue to test checkout/ }).click();
    await page.getByRole('alert').filter({hasText:'Synthetic provider unavailable'}).waitFor();
    await capture(page, 'checkout-provider-error', width, theme);
    // Baseline observation only: no additional consequential click is sent.
    results.at(-1).observedConfirmCalls = confirms; results.at(-1).observedCheckoutCalls = attempts;
  } finally { await context.close(); }
}
async function publicScreen(path, name, width, theme) {
  const { context, page } = await fixtureContext(fixtures.browser, width, theme);
  try {
    await page.goto(new URL(path, base).href);
    await page.locator('main').first().waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await capture(page, name, width, theme, 'public compiled local UI; external requests blocked, no authenticated account');
  } finally { await context.close(); }
}
async function customer(width, theme, state) {
  const {context,page} = await fixtureContext(fixtures.browser,width,theme,'USER');
  let release;
  try {
    await page.route('**/api/customer/bookings', async route => {
      if(state==='loading') await new Promise(resolve => { release=resolve; });
      return json(route, state==='error'?{error:'Synthetic connection interrupted'}:{bookings:[]},state==='error'?503:200).catch(()=>{});
    });
    await page.goto(new URL('/customer',base).href);
    if(state==='empty') await page.getByText(/No bookings yet|Nothing active|No active|Your next/i).first().waitFor().catch(()=>{});
    if(state==='error') await page.getByText(/Connection interrupted/).first().waitFor();
    if(state==='loading') await page.getByText(/Loading/).first().waitFor();
    await capture(page,`customer-${state}`,width,theme);
  } finally {release?.();await context.close();}
}
async function merchant(width,theme,state) {
  const {context,page} = await fixtureContext(fixtures.browser,width,theme,'VENDOR'); let release;
  try {
    await page.route('**/api/vendors/me', async route => {
      if(state==='loading') await new Promise(resolve=>{release=resolve;});
      return json(route,state==='error'?{error:'Synthetic store updates interrupted'}:{vendor:{id:'synthetic-store',businessName:'Synthetic FreshStop pilot fixture',approvalStatus:'APPROVED',services:['GROCERY'],products:[],user:{address:place}},recentDemand:state==='active'?[{id:'synthetic-paid-order',type:'GROCERY',total:40,status:'PENDING',paymentStatus:'PAID',merchantStatus:'PENDING',fulfillment:'collection',createdAt:new Date().toISOString(),aiAgentLog:{items:[{name:cart[0].name,quantity:1}]}}]:[],metrics:{productCount:0,weekDemand:state==='active'?1:0,weekGmvPaid:state==='active'?40:0}},state==='error'?503:200).catch(()=>{});
    });
    await page.route('**/api/vendors/payouts', route=>json(route,{balance:{owedCents:0,unsettledCents:0,inFlightCents:0,readyCents:0,paidCents:0,currency:'zar'},recent:[]}));
    await page.goto(new URL('/merchant',base).href);
    await page.getByText(state==='error'?'Synthetic store updates interrupted':state==='loading'?/Loading/:/Synthetic FreshStop pilot fixture/).first().waitFor();
    if(state==='active')await page.getByRole('button',{name:'Accept & prepare',exact:true}).first().waitFor();
    await capture(page,`merchant-${state}`,width,theme);
    if(state==='active')results.at(-1).primaryActionDocumentTop=await page.getByRole('button',{name:'Accept & prepare',exact:true}).first().evaluate(e=>Math.round(e.getBoundingClientRect().top+scrollY));
  } finally {release?.();await context.close();}
}
async function general(width,theme,state) {
  const {context,page} = await fixtureContext(fixtures.browser,width,theme,'DRIVER');
  try {
    await page.route('**/api/drivers/me', route=>json(route,{documentExpiry:{state:'MISSING',canReceiveNewJobs:true,reason:'Synthetic legacy expiry dates unverified.',documents:[],nextExpiryDate:null,verificationRequired:false},driver:{id:'synthetic-driver',vehicle:'Synthetic vehicle',status:'OFFLINE',approvalStatus:'APPROVED',bookings:[]},dispatch:{visible:false,reason:'offline',message:'Synthetic offline General'}}));
    await page.route('**/api/drivers/jobs',route=>json(route,state==='error'?{error:'Synthetic nearby requests interrupted'}:{jobs:[]},state==='error'?503:200));
    await page.route('**/api/drivers/earnings',route=>json(route,{earnings:{today:{trips:0,gross:0,net:0},week:{trips:0,gross:0,net:0},allTime:{trips:0,gross:0,net:0},keepRate:.8}}));
    await page.goto(new URL('/driver',base).href);await page.getByRole('button',{name:'Go online',exact:true}).waitFor();
    if(state==='permission-denied') {
      await page.evaluate(()=>{navigator.geolocation.getCurrentPosition=(_ok,fail)=>fail({code:1,message:'Synthetic permission denied'});});
      await page.getByRole('button',{name:'Go online',exact:true}).click();
      await page.getByText(/permission|location access|Enable location/i).first().waitFor();
    }
    if(state==='error') await page.getByText('Synthetic nearby requests interrupted',{exact:true}).waitFor();
    await capture(page,`general-${state}`,width,theme);
  }finally{await context.close();}
}
async function operationsBlocked(width,theme){
 const {context,page}=await fixtureContext(fixtures.browser,width,theme,'ADMIN');
 try{await page.goto(new URL('/admin/operations',base).href);await page.locator('body').waitFor();await capture(page,'operations-protected-route',width,theme,'local compiled admin route; cookie authentication not supplied; protected outcome recorded, not an authorized operator audit');}finally{await context.close();}
}

async function operations(width,theme,state='empty') {
  const root = process.cwd();
  const compiled = await build({stdin:{resolveDir:root,sourcefile:'pilot-operations-fixture.tsx',loader:'tsx',contents:`
    import React from 'react';import{createRoot}from'react-dom/client';import Operations from './app/admin/operations/page';
    import{ThemeProvider}from'./components/theme/theme-provider';import{useSession}from'./lib/store';
    useSession.getState().setProfile({userId:'synthetic-operator',role:'ADMIN',name:'Synthetic operator',email:'operator@example.test'});
    createRoot(document.getElementById('fixture-root')).render(<ThemeProvider><main id="main-content" className="mx-auto max-w-7xl p-4"><Operations/></main></ThemeProvider>);
  `},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',logLevel:'silent',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'fixture-next-links',setup(builder){builder.onResolve({filter:/^next\/link$/},args=>({path:args.path,namespace:'fixture'}));builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'jsx',resolveDir:root,contents:`import React from'react';export default function Link({href,...props}){return<a href={href} {...props}/>} `}));}}]});
  const {context,page}=await fixtureContext(fixtures.browser,width,theme);let release;
  try {
    const html=await (await page.request.get(new URL('/agent',base).href)).text();
    const css=[...html.matchAll(/<link[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(m=>m[0]).join('');assert.ok(css);
    await page.route('**/__pilot-operations.js',route=>route.fulfill({contentType:'text/javascript',body:compiled.outputFiles[0].text}));
    await page.route('**/__pilot-operations',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="en" data-theme="${theme}"><head>${css}</head><body><div id="fixture-root"></div><script src="/__pilot-operations.js"></script></body></html>`}));
    await page.route('**/api/admin/operations',async route=>{
      if(state==='loading')await new Promise(resolve=>{release=resolve;});
      return json(route,state==='error'?{error:'Synthetic operations read unavailable'}:{active:[],awaitingMerchant:[],awaitingDispatch:[],preparing:[],readyToCollect:[],paymentPending:{items:[],total:0,olderThanSeconds:900},fleet:{drivers:[],online:0,busy:0,freshGps:0,staleGps:0},attention:{staleGpsOnActiveTrips:0,merchantsOverdue:0,dispatchExhausted:0,awaitingDispatch:0,activeTrips:0,preparing:0,readyToCollect:0,paymentPending:0,unconfirmedPickupStores:0},documentExpiry:{checkedAt:new Date().toISOString(),totalApproved:0,totalAttention:0,limit:100,truncated:false,reminderDays:7,counts:{current:0,expiring:0,expired:0,rejected:0,unknown:0},items:[]},health:{sweep:{configured:true,lastRanAt:null,minutesAgo:null,stalled:true,unreadable:false},push:{pending:0,failed:0,abandoned:0,oldestDueAgeSeconds:null,workerStalled:true,webPushConfigured:false,activeDevices:0},webhook:{provider:'paystack',lastAt:null,measured:false}},recentEvents:[],checkedAt:new Date().toISOString(),config:{offerTtlSeconds:45,dispatchMaxSeconds:300,merchantResponseSeconds:120,locationFreshnessSeconds:90,locationAccuracyMetres:200}},state==='error'?503:200).catch(()=>{});
    });
    await page.goto(new URL('/__pilot-operations',base).href);
    if(state==='empty')await page.getByText('No approved General is online.',{exact:true}).waitFor();
    if(state==='error')await page.getByText('Synthetic operations read unavailable',{exact:true}).waitFor();
    if(state==='loading')await page.locator('.animate-spin').first().waitFor();
    await capture(page,`operations-controlled-${state}`,width,theme,'actual operations source component bundled with controlled Next links, synthetic operator, HTTP; current production-build CSS; no route auth proof');
  }finally{release?.();await context.close();}
}

async function orderRecovery(theme, scenario, compiledRoute=false) {
  const root=process.cwd(), owner='synthetic-browser-user', quoteId='synthetic-order-review', expected='noah_'+quoteId;
  const compiled=compiledRoute?null:await build({stdin:{resolveDir:root,sourcefile:'order-experience-fixture.tsx',loader:'tsx',contents:`
    import React from'react';import{createRoot}from'react-dom/client';import OrderPage from './app/order/page';
    import{ThemeProvider}from'./components/theme/theme-provider';import{useSession}from'./lib/store';
    window.orderFixture={account:(userId,role='USER')=>useSession.getState().setProfile({userId,role,name:userId,email:userId+'@example.test'}),changeCart:()=>useSession.setState({cart:[{id:'other',name:'Other synthetic item',vendorId:'synthetic-store',price:40,qty:1}]})};
    createRoot(document.getElementById('fixture-root')).render(<ThemeProvider><OrderPage/></ThemeProvider>);
  `},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',logLevel:'silent',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'order-controlled-shell',setup(builder){
    builder.onResolve({filter:/^next\/(link|navigation)$/},args=>({path:args.path,namespace:'fixture'}));
    builder.onResolve({filter:/components\/site\/app-shell$/},args=>({path:args.path,namespace:'fixture'}));
    builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'jsx',resolveDir:root,contents:args.path.endsWith('navigation')?`export const useSearchParams=()=>new URLSearchParams(location.search);export const usePathname=()=>location.pathname;export const useRouter=()=>({push:url=>location.assign(url)});`:args.path.endsWith('app-shell')?`export function AppShell({children}){return children}`:`import React from'react';export default function Link({href,...props}){return<a href={href} {...props}/>} `}));
  }}]});
  const {context,page,errors}=await fixtureContext(fixtures.browser,390,theme,'USER');let confirms=0,checkouts=0,quotes=0,reads=0,found=false,otherOwner=false,release;
  try{
    await context.addInitScript(({cart})=>{const data=JSON.parse(localStorage.getItem('nowww-session-v2'));data.state.cart=cart;localStorage.setItem('nowww-session-v2',JSON.stringify(data));},{cart});
    if(!compiledRoute){
    const html=await(await page.request.get(new URL('/agent',base).href)).text();const css=[...html.matchAll(/<link[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(m=>m[0]).join('');assert.ok(css);
    await page.route('**/__order-experience.js',route=>route.fulfill({contentType:'text/javascript',body:compiled.outputFiles[0].text}));
    await page.route('**/__order-experience?*',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="en" data-theme="${theme}"><head>${css}</head><body><div id="fixture-root"></div><script src="/__order-experience.js"></script></body></html>`}));
    }
    await page.route('**/api/agent/quote',route=>{quotes++;assert.equal(route.request().headers()['x-nowww-user-id'],owner);return json(route,{token:'synthetic-not-a-real-signed-token',quote:{id:quoteId,merchant:'Synthetic FreshStop pilot fixture',items:[{productId:cart[0].id,name:cart[0].name,quantity:1,unitCents:4000}],totalCents:4000,fulfillment:'collection',testMode:true,expiresAt:Date.now()+600000}});});
    await page.route('**/api/agent/confirm',async route=>{confirms++;assert.equal(route.request().headers()['x-nowww-user-id'],owner);if(scenario==='unknown')return route.abort('failed');if(scenario==='switch')await new Promise(resolve=>{release=resolve;});return json(route,{bookingId:expected,paymentStatus:'UNPAID'}).catch(()=>{});});
    await page.route('**/api/checkout',route=>{checkouts++;assert.equal(route.request().headers()['x-nowww-user-id'],owner);assert.equal(route.request().postDataJSON().bookingId,expected);if(scenario==='known'&&checkouts===1)return route.abort('failed');if(scenario==='known'&&checkouts===2)return route.fulfill({status:502,contentType:'text/html',body:'<html>Synthetic gateway interruption</html>'});return json(route,{error:'Synthetic provider unavailable; payment state is unverified.'},503);});
    await page.route(`**/api/bookings/${expected}`,route=>{reads++;assert.equal(route.request().headers()['x-nowww-user-id'],owner);return json(route,found?{booking:{id:expected,userId:otherOwner?'synthetic-other':owner,status:'PENDING',paymentStatus:'UNPAID'}}:{error:'Original order not visible'},found?200:404);});
    await page.goto(new URL(compiledRoute?'/order?fulfillment=collection':'/__order-experience?fulfillment=collection',base).href);
    await page.getByRole('button',{name:'Review the price',exact:true}).click();await page.getByRole('button',{name:/Continue to test checkout/}).click();
    if(scenario==='switch'){
      await page.waitForFunction(()=>!!localStorage.getItem('noah-order-recovery:synthetic-browser-user'));
      while(!release)await new Promise(resolve=>setTimeout(resolve,10));
      await page.evaluate(()=>window.orderFixture.account('synthetic-second-user'));release();release=undefined;
      await page.getByText('Your basket is empty.',{exact:true}).waitFor();
      assert.equal(checkouts,0,'Late former-owner confirmation cannot open checkout');assert.equal(await page.getByRole('link',{name:'View your request and payment status',exact:true}).count(),0);
      assert.ok(await page.evaluate(()=>localStorage.getItem('noah-order-recovery:synthetic-browser-user')),'Original owner reference remains recoverable');
      await page.evaluate(()=>window.orderFixture.account('synthetic-browser-user','DRIVER'));
      await page.getByRole('button',{name:'Check original order',exact:true}).waitFor();
      assert.equal(confirms,1);assert.equal(checkouts,0);
    }else{
      if(scenario==='known'){
        await page.getByRole('alert').filter({hasText:'Checkout was interrupted.'}).waitFor();
        await page.getByRole('button',{name:'Retry payment',exact:true}).click();
        await page.getByRole('alert').filter({hasText:'Checkout was interrupted.'}).waitFor();
        await page.getByRole('button',{name:'Retry payment',exact:true}).click();
        await page.getByRole('alert').filter({hasText:'Synthetic provider unavailable'}).waitFor();
        assert.equal(confirms,1);assert.equal(checkouts,3,'Network/HTML/503 retries open checkout for the same original booking');
        await screenshot(page,`${fixtures.output}/order-${compiledRoute?'compiled-':''}checkout-retry-390-${theme}.png`);
        assert.equal(await page.getByRole('link',{name:'View your request and payment status',exact:true}).getAttribute('href'),'/track/'+expected);
      }else{
        await page.getByText('We couldn’t verify whether the order was created. Check the original order before trying again.',{exact:true}).waitFor();
        assert.equal(checkouts,0);assert.equal(await page.getByRole('button',{name:'Change something',exact:true}).isDisabled(),true);
        if(compiledRoute){assert.equal(await page.getByRole('button',{name:'Delivery',exact:true}).isDisabled(),true);assert.equal(await page.getByRole('button',{name:'Clear basket',exact:true}).isDisabled(),true);await screenshot(page,`${fixtures.output}/order-compiled-unknown-before-reload-390-${theme}.png`);}
        else await page.evaluate(()=>window.orderFixture.changeCart());
      }
      await page.reload();await page.getByRole('button',{name:'Check original order',exact:true}).click();
      await page.getByText('The original order could not be verified yet. Check Orders or try this check again. No new confirmation was sent.',{exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Review the price',exact:true}).isDisabled(),true);
      assert.equal(confirms,1);assert.equal(quotes,1);assert.equal(reads,1);
      assert.deepEqual(JSON.parse(await page.evaluate(()=>localStorage.getItem('noah-order-recovery:synthetic-browser-user'))),{quoteId});
      if(compiledRoute)await screenshot(page,`${fixtures.output}/order-compiled-${scenario}-404-lock-390-${theme}.png`);
      found=true;otherOwner=true;await page.getByRole('button',{name:'Check original order',exact:true}).click();
      await page.getByRole('alert').filter({hasText:'original order could not be verified yet'}).waitFor();
      assert.ok(await page.evaluate(()=>localStorage.getItem('noah-order-recovery:synthetic-browser-user')),'Other owner response cannot clear marker');
      otherOwner=false;await page.getByRole('button',{name:'Check original order',exact:true}).click();
      await page.getByText(/Your original order was found. No new payment has been started./).waitFor();
      assert.equal(await page.evaluate(()=>localStorage.getItem('noah-order-recovery:synthetic-browser-user')),null);
      assert.equal(await page.getByRole('link',{name:'View your request and payment status',exact:true}).getAttribute('href'),'/track/'+expected);
      assert.equal(await page.getByRole('button',{name:'Review the price',exact:true}).isDisabled(),true);
      assert.equal(confirms,1);assert.equal(checkouts,scenario==='known'?3:0);
    }
    assert.deepEqual(errors,[]);
    if(compiledRoute)await checkThemeLayout(page,theme);
    await capture(page,`order-${compiledRoute?'compiled-':''}recovery-${scenario}`,390,theme,compiledRoute?'actual production compiled Next /order route and hydration; synthetic persisted identity and controlled HTTP, no hosted authentication or actual payment':'actual order source+store/theme component harness; controlled AppShell/Next navigation and HTTP, current build CSS');
    Object.assign(results.at(-1),{passed:true,quotes,confirms,checkouts,reads});
  }finally{release?.();await context.close();}
}

async function enabledContrast(locator) {
  const sample=await locator.evaluate(element=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const luminance=values=>values.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const layers=[];for(let node=element;node;node=node.parentElement)layers.push(getComputedStyle(node).backgroundColor);
    ctx.fillStyle='white';ctx.fillRect(0,0,1,1);for(const color of layers.reverse()){ctx.fillStyle=color;ctx.fillRect(0,0,1,1);}
    const bg=luminance([...ctx.getImageData(0,0,1,1).data]);ctx.fillStyle=getComputedStyle(element).color;ctx.fillRect(0,0,1,1);const fg=luminance([...ctx.getImageData(0,0,1,1).data]);
    return{text:element.textContent.trim(),ratio:(Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05)};
  });assert.ok(sample.ratio>=4.5,`Enabled CTA contrast ${sample.ratio}: ${sample.text}`);return sample;
}
async function polishedRide(width,theme) {
  const {context,page,errors}=await fixtureContext(fixtures.browser,width,theme,'USER');
  try {
    await context.addInitScript(({place,destination})=>sessionStorage.setItem('nowww-route-RIDE:synthetic-browser-user',JSON.stringify({from:place,to:destination,product:'go',savedAt:Date.now()})),{place,destination});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.route('**/api/transport/quote',route=>json(route,{quote:{kind:'transport',id:'synthetic-pilot-polish',userId:'synthetic-browser-user',expiresAt:Date.now()+600000,service:'RIDE',productId:'go',pickup:place,dropoff:destination,route:{distanceKm:5,durationMin:10,geometry:{type:'LineString',coordinates:[[place.lng,place.lat],[destination.lng,destination.lat]]}},totalCents:5000,testMode:true,availableDrivers:1},token:'synthetic-not-a-real-token',options:[]}));
    await page.goto(new URL('/ride',base).href);
    const disclosure=page.locator('summary').filter({hasText:'Destination directions (optional)'});await disclosure.waitFor();
    assert.equal(await page.getByLabel('Destination directions (optional)',{exact:true}).isVisible(),false);
    await disclosure.focus();await page.keyboard.press('Enter');await page.getByLabel('Destination directions (optional)',{exact:true}).waitFor();
    await page.getByLabel('Destination directions (optional)',{exact:true}).fill('Synthetic landmark');
    await disclosure.focus();await page.keyboard.press('Enter');assert.equal(await page.getByLabel('Destination directions (optional)',{exact:true}).isVisible(),false);
    const fare=page.getByRole('button',{name:'Get route & fare',exact:true});await fare.waitFor();
    assert.equal(await fare.isDisabled(),false);assert.equal(await page.locator('[role=group][aria-label="Ride options"] button').count(),5);
    const contrast=await enabledContrast(fare);
    await fare.focus();
    const focus=await fare.evaluate(element=>{const box=element.getBoundingClientRect(),nav=document.querySelector('.dock-float')?.getBoundingClientRect();return{top:box.top,bottom:box.bottom,viewportHeight:innerHeight,navTop:nav?.top??null,visibleAtCenter:document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)===element||element.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2))};});
    await checkThemeLayout(page,theme);await capture(page,'ride-polished',width,theme);Object.assign(results.at(-1),{passed:true,keyboardDisclosure:true,reducedMotion:true,contrast,focus});
    await fare.click();await page.getByRole('heading',{name:/Test fare/}).waitFor();
    const confirm=page.getByRole('button',{name:'Confirm & continue to payment',exact:true});assert.equal(await confirm.isDisabled(),true);
    await page.getByRole('checkbox',{name:/I approve this route and fare/}).check();assert.equal(await confirm.isDisabled(),false);
    await enabledContrast(confirm);assert.deepEqual(errors,[]);
  }finally{await context.close();}
}

try {
  if(compiledOrderOnly){for(const theme of ['light','dark'])for(const scenario of ['known','unknown'])await orderRecovery(theme,scenario,true);}
  else if(merchantActiveOnly){for(const theme of ["light","dark"])await merchant(390,theme,"active");}
  else if(polishOnly){for(const width of [320,390,430,1280])for(const theme of ["light","dark"])await polishedRide(width,theme);}
  else if(recoveryOnly){for(const theme of ["light","dark"])for(const scenario of ["known","unknown","switch"])await orderRecovery(theme,scenario);}
  else if(operationsOnly){
    for(const width of [320,390,430,1280])for(const theme of ["light","dark"])await operations(width,theme);
    for(const theme of ["light","dark"])for(const state of ["loading","error"])await operations(390,theme,state);
  }else{
  // Must precede any payment implementation changes; these are retained baseline images.
  for(const width of [320,390,430,1280])for(const theme of ['light','dark'])await checkout(width,theme);
  console.log('CHECKOUT_BASELINE_CAPTURED');
  if(process.env.PILOT_EXPERIENCE_CHECKOUT_ONLY!=='1') {
    for(const width of [320,390,430,1280])for(const theme of ['light','dark']){
      await publicScreen('/','home',width,theme);await publicScreen('/ride','ride-entry',width,theme);await publicScreen('/order','checkout-empty',width,theme);
      await customer(width,theme,'empty');await merchant(width,theme,'empty');await general(width,theme,'empty');await operationsBlocked(width,theme);
    }
    for(const theme of ['light','dark'])for(const state of ['loading','error']){await customer(390,theme,state);await merchant(390,theme,state);}
    for(const theme of ['light','dark'])for(const state of ['permission-denied','error'])await general(390,theme,state);
  }
  }
  assert.equal(results.length,expectedChecks,`Exact ${reportMode} evidence count`);
  complete=true;
}finally{
  await fixtures.browser.close();
  writeFileSync(`${fixtures.output}/${compiledOrderOnly ? "order-compiled-recovery-report" : merchantActiveOnly ? "merchant-active-report" : polishOnly ? "polish-report" : recoveryOnly ? "order-recovery-report" : operationsOnly ? "operations-report" : "report"}.json`,JSON.stringify({complete,expectedChecks,reportMode,sourceCommit,buildId,sourceManifest,capturedAt:new Date().toISOString(),hostedVerified:false,actualAuthenticationVerified:false,paymentProviderVerified:false,synthetic:true,sourceHash:createHash('sha256').update(readFileSync('scripts/verify-pilot-experience-browser.mjs')).digest('hex'),results},null,2));
}
