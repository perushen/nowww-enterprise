import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { base, launchFixtures, fixtureContext, json, checkThemeLayout, screenshot } from './browser-fixtures.mjs';

// Actual storefront, basket and Zustand session. Catalogues/authentication are
// controlled; no real merchant participation, inventory or provider is asserted.
const fixtures=await launchFixtures('merchant-operating-storefront-browser');
const root=fileURLToPath(new URL('../',import.meta.url));const results=[];
const paths=['app/api/vendors/catalog/route.ts','components/marketplace/storefront.tsx','components/marketplace/catalogue.tsx','lib/merchant-operating-policy.ts','lib/merchant-operating-store.ts','lib/store.ts','scripts/verify-merchant-operating-storefront-browser.mjs'];
const sourceManifest=Object.fromEntries(paths.map(path=>[path,createHash('sha256').update(readFileSync(new URL('../'+path,import.meta.url))).digest('hex')]));
const compiled=await build({stdin:{resolveDir:root,sourcefile:'merchant-operating-fixture.tsx',loader:'tsx',contents:`
 import React from'react';import{createRoot}from'react-dom/client';import{Storefront}from'./components/marketplace/storefront';import{ThemeProvider}from'./components/theme/theme-provider';import{useSession}from'./lib/store';
 const merchantId=new URLSearchParams(location.search).get('merchant');useSession.getState().setProfile({userId:'synthetic-shopper',role:'USER'});useSession.setState({cart:[{id:'rice',name:'Synthetic rice',price:30,qty:1,vendor:'Synthetic store',vendorId:merchantId,category:'GROCERY'}]});window.fixture={cart:()=>useSession.getState().cart};createRoot(document.getElementById('fixture-root')).render(<ThemeProvider><Storefront merchantId={merchantId}/></ThemeProvider>);`},bundle:true,write:false,platform:'browser',format:'iife',outfile:`${fixtures.output}/fixture.js`,jsx:'automatic',logLevel:'silent',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'controlled-routing-and-auth',setup(builder){builder.onResolve({filter:/^(next\/navigation|next\/link|next\/image|@\/lib\/supabase\/client)$/},args=>({path:args.path,namespace:'fixture'}));builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'jsx',resolveDir:root,contents:args.path==='next/navigation'?`export function usePathname(){return'/merchants/vendor_freshstop_umkomaas'}export function useRouter(){return{push:href=>window.fixture.navigation=href,refresh:()=>{}}}`:args.path==='next/link'?`import React from'react';export default function Link({href,...props}){return<a href={href} {...props}/>} `:args.path==='next/image'?`import React from'react';export default function Image({priority,...props}){return<img {...props}/>} `:`export function isSupabaseConfigured(){return false}export function createClient(){return{auth:{getSession:async()=>({data:{session:null}})}}}`}));}}]});
const javascript=compiled.outputFiles.find(file=>file.path.endsWith('.js')).text;const bundledCss=compiled.outputFiles.find(file=>file.path.endsWith('.css'))?.text||'';let styles;
const products=[{id:'rice',name:'Synthetic rice',price:30,category:'GROCERY',aisle:'Pantry',priceConfirmed:true},{id:'milk',name:'Synthetic milk',price:20,category:'GROCERY',aisle:'Dairy & eggs',priceConfirmed:true}];
function payload(status='OPEN',allowed=true,merchantId='vendor_freshstop_umkomaas',proposal=false,legacy=false){return{merchants:[{id:merchantId,businessName:proposal?'Synthetic branch':'Synthetic FreshStop fixture',city:'Synthetic town',services:['GROCERY'],proposalOnly:proposal,products,productCount:products.length,...(legacy?{}:{operating:{status,reason:status==='UNKNOWN'?'Opening hours and order limits are unverified. Availability is checked again at review.':`Synthetic controlled ${status.toLowerCase()} availability.`,checkedAt:new Date().toISOString(),canRequestNewOrder:allowed}})}]};}
async function open(width,theme,merchant='vendor_freshstop_umkomaas'){
 const fixture=await fixtureContext(fixtures.browser,width,theme);const{page}=fixture;
 if(!styles){const response=await page.request.get(new URL('/agent',base).href);assert.equal(response.status(),200);styles=[...(await response.text()).matchAll(/<link[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(m=>m[0]).join('');assert.ok(styles);}
 await page.route('**/__merchant-operating.js',route=>route.fulfill({contentType:'text/javascript',body:javascript}));
 await page.route('**/__merchant-operating?*',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="en" data-theme="${theme}"><head>${styles}<style>${bundledCss}</style></head><body><div id="fixture-root"></div><script src="/__merchant-operating.js"></script></body></html>`}));
 return{...fixture,go:()=>page.goto(new URL(`/__merchant-operating?merchant=${merchant}`,base).href)};
}
async function checkActions(page,allowed){const adds=page.locator('.sf-add');assert.equal(await adds.count(),2);for(const add of await adds.all())assert.equal(await add.isEnabled(),allowed);assert.equal(await page.getByRole('link',{name:'Review request',exact:true}).count(),allowed?1:0);assert.equal(await page.getByRole('button',{name:'Add one Synthetic rice',exact:true}).isEnabled(),allowed);}
try{
 for(const theme of['light','dark']){
  for(const[state,allowed]of[['PAUSED',false],['CLOSED',false],['AT_CAPACITY',false],['UNKNOWN',false],['UNKNOWN',true]]){
   const{context,page,errors,go}=await open(320,theme);try{
    await page.route('**/api/vendors/catalog?*',route=>json(route,payload(state,allowed)));await go();await page.getByRole('heading',{name:'Synthetic FreshStop fixture',exact:true}).waitFor();
    await checkActions(page,allowed);await page.getByText('These controls apply to new orders. Existing confirmed orders continue.',{exact:true}).waitFor();
    await page.getByRole('searchbox',{name:'Search Synthetic FreshStop fixture',exact:true}).fill('rice');assert.equal(await page.locator('.sf-card').count(),1);await page.getByRole('button',{name:'Clear search',exact:true}).click();assert.equal(await page.locator('.sf-card').count(),2);
    if(allowed){await page.getByRole('button',{name:'Add Synthetic milk to basket',exact:true}).click();assert.equal(await page.evaluate(()=>window.fixture.cart().find(item=>item.id==='milk')?.qty),1);}
    await checkThemeLayout(page,theme);await screenshot(page,`${fixtures.output}/${state.toLowerCase()}-${allowed?'drafts':'blocked'}-320-${theme}.png`);assert.deepEqual(errors,[]);results.push({test:'current availability, browse/search and draft/new-order controls',state,allowed,width:320,theme,passed:true});
   }finally{await context.close();}
  }
  for(const legacy of[false,true]){
   const{context,page,errors,go}=await open(1280,theme);try{await page.route('**/api/vendors/catalog?*',route=>json(route,payload('OPEN',true,'vendor_freshstop_umkomaas',false,legacy)));await go();await page.getByRole('heading',{name:'Synthetic FreshStop fixture',exact:true}).waitFor();await checkActions(page,true);await page.getByText(legacy?'Ordering availability unverified':'Taking new order requests',{exact:true}).waitFor();await checkThemeLayout(page,theme);await screenshot(page,`${fixtures.output}/${legacy?'legacy':'open'}-1280-${theme}.png`);assert.deepEqual(errors,[]);results.push({test:'open or older DTO retains legitimate draft basket with honest status',legacy,theme,width:1280,passed:true});}finally{await context.close();}
  }
  {
   const{context,page,errors,go}=await open(390,theme);let failing=false;try{await page.route('**/api/vendors/catalog?*',route=>json(route,failing?{error:'Synthetic unavailable'}:payload(),failing?503:200));await go();await page.getByText('Taking new order requests',{exact:true}).waitFor();failing=true;await page.getByRole('button',{name:'Check ordering availability',exact:true}).click();await page.getByText(/We could not refresh ordering availability/).waitFor();assert.equal(await page.locator('.sf-card').count(),2);await checkActions(page,false);await checkThemeLayout(page,theme);await screenshot(page,`${fixtures.output}/refresh-failure-390-${theme}.png`);failing=false;await page.getByRole('button',{name:'Check ordering availability',exact:true}).click();await page.getByText('Taking new order requests',{exact:true}).waitFor();await checkActions(page,true);assert.deepEqual(errors,[]);results.push({test:'freshness failure retains browsing, disables actions, and recovers on explicit recheck',theme,width:390,passed:true});}finally{await context.close();}
  }
  for(const merchant of['vendor_freshstop_umkomaas','vendor_foodlovers_proposal']){
   const{context,page,errors,go}=await open(390,theme,merchant);try{await page.route('**/api/vendors/catalog?*',route=>json(route,payload('UNKNOWN',false,merchant,true)));await go();await page.getByRole('heading',{name:merchant.includes('freshstop')?'FreshStop':"Food Lover's Market",exact:true}).waitFor();assert.equal(await page.locator('.sf-card').count(),2);assert.equal(await page.locator('.sf-add').count(),0);assert.equal(await page.getByRole('region',{name:'Store ordering availability'}).count(),0);await page.getByText('Pilot · ordering unavailable',{exact:true}).waitFor();await checkThemeLayout(page,theme);assert.deepEqual(errors,[]);results.push({test:'proposal inventory, brand and original ordering-unavailable copy preserved',merchant,theme,width:390,passed:true});}finally{await context.close();}
  }
 }
 fixtures.report(results,20);writeFileSync(`${fixtures.output}/source-manifest.json`,JSON.stringify({synthetic:true,liveMerchantVerified:false,sourceManifest},null,2));assert.equal(results.length,20);console.log(JSON.stringify({checks:results.length,passed:results.length,report:`${fixtures.output}/report.json`}));
}finally{await fixtures.browser.close();}
