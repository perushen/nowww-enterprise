import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { base, launchFixtures, fixtureContext, json, checkThemeLayout, screenshot } from "./browser-fixtures.mjs";

// Production web UI with isolated, stateful HTTP/session fixtures. These checks
// establish recovery behaviour, not hosted auth, paid routing, or real payments.
const fixtures=await launchFixtures("transport-recovery-browser");
const results=[];
const owner="synthetic-browser-user",quoteId="synthetic-recovery-quote",expected=`trip_${quoteId}`;
const markerKey=`nowww-transport-confirmation:${owner}`;
const pickup={address:"Synthetic pickup, Umkomaas",lat:-30.2,lng:30.8};
const dropoff={address:"Synthetic destination, Umkomaas",lat:-30.25,lng:30.85};
const paths=["components/ride/transport-request.tsx","lib/ride/confirmation-recovery.ts","app/api/transport/confirm/route.ts","scripts/verify-transport-recovery-browser.mjs"];
const sourceManifest=Object.fromEntries(paths.map(path=>[path,createHash("sha256").update(readFileSync(new URL(`../${path}`,import.meta.url))).digest("hex")]));
try{
 for(const theme of ["light","dark"]) for(const rejection of [503,409,401,403]){
  const {context,page,errors}=await fixtureContext(fixtures.browser,390,theme,"USER");
  let confirms=0,quotes=0,reads=0,checkouts=0,found=false;
  try{
   await context.addInitScript(({owner,pickup,dropoff})=>{
    const key=`nowww-route-RIDE:${owner}`;
    if(!sessionStorage.getItem(key))sessionStorage.setItem(key,JSON.stringify({from:pickup,to:dropoff,product:"go",savedAt:Date.now()}));
   },{owner,pickup,dropoff});
   await page.route("**/api/transport/quote",route=>{quotes++;return json(route,{quote:{kind:"transport",id:quoteId,userId:owner,expiresAt:Date.now()+600000,service:"RIDE",productId:"go",pickup,dropoff,route:{distanceKm:5,durationMin:10,geometry:{type:"LineString",coordinates:[[30.8,-30.2],[30.85,-30.25]]}},totalCents:5000,testMode:true,availableDrivers:1},token:"synthetic-not-a-real-token",options:[]});});
   await page.route("**/api/transport/confirm",route=>{confirms++;return json(route,{error:"Synthetic lost commit acknowledgement",code:rejection===503?"confirmation_unknown":"confirmation_rejected"},rejection);});
   await page.route("**/api/checkout",route=>{checkouts++;return json(route,{error:"Unexpected checkout"},503);});
   await page.route(`**/api/bookings/${expected}`,route=>{reads++;return json(route,found?{booking:{id:expected,paymentStatus:"UNPAID",status:"PENDING"}}:{error:"Original request not visible yet"},found?200:404);});
   await page.goto(new URL("/ride",base).href);
   await page.getByRole("button",{name:"Get route & fare",exact:true}).click();
   await page.getByRole("heading",{name:/Test fare/}).waitFor();
   await page.getByRole("checkbox",{name:/I approve this route and fare/}).check();
   await page.getByRole("button",{name:"Confirm & continue to payment",exact:true}).click();
   await page.getByText("The response was interrupted. Check the original request before confirming another trip.",{exact:true}).waitFor();
   assert.equal(confirms,1);assert.equal(checkouts,0);
   assert.equal(await page.evaluate(key=>localStorage.getItem(key),markerKey),JSON.stringify({quoteId}));
   assert.equal(await page.getByRole("button",{name:"Confirm & continue to payment",exact:true}).isDisabled(),true);
   await page.reload();
   await page.getByRole("button",{name:"Check original request",exact:true}).click();
   await page.getByText(/original request cannot be verified yet/).waitFor();
   assert.equal(reads,1);assert.equal(confirms,1);assert.equal(quotes,1,"Reload and read recovery must never requote or re-confirm");
   assert.equal(await page.getByRole("button",{name:"Get route & fare",exact:true}).isDisabled(),true);
   found=true;
   await page.getByRole("button",{name:"Check original request",exact:true}).click();
   await page.getByText(/Your original request was found/).waitFor();
   assert.equal(await page.getByRole("link",{name:"View your request and payment status",exact:true}).getAttribute("href"),`/track/${expected}`);
   assert.equal(await page.evaluate(key=>localStorage.getItem(key),markerKey),null);
   assert.equal(confirms,1);assert.equal(checkouts,0,"Read recovery is not approval to start payment");
   await checkThemeLayout(page,theme);await screenshot(page,`${fixtures.output}/recovered-${rejection}-${theme}.png`);assert.deepEqual(errors,[]);
   results.push({test:"ambiguous transport confirmation survives reload, blocks duplicate creation and recovers by exact authenticated GET",theme,rejection,passed:true,quotes,confirms,reads,checkouts});
  }finally{await context.close();}
 }
 for(const theme of ["light","dark"]) for(const mode of ["fenced","booked","wrong-reference","missing-audit","denied","storage-failure"]){
  const {context,page,errors}=await fixtureContext(fixtures.browser,390,theme,"USER");
  let writes=0,reads=0,consequences=0,state="NOT_REQUESTED";
  try{
   await context.addInitScript(({markerKey,quoteId,owner,pickup,dropoff,mode})=>{
    localStorage.setItem(markerKey,JSON.stringify({quoteId}));
    sessionStorage.setItem(`nowww-route-RIDE:${owner}`,JSON.stringify({from:pickup,to:dropoff,product:"go",savedAt:Date.now()}));
    if(mode==="storage-failure"){
     const original=Storage.prototype.removeItem;
     Storage.prototype.removeItem=function(key){if(key===markerKey)throw new Error("Synthetic recovery storage unavailable");return original.call(this,key);};
    }
   },{markerKey,quoteId,owner,pickup,dropoff,mode});
   await page.route("**/api/transport/quote",route=>{consequences++;return json(route,{},503);});
   await page.route("**/api/transport/confirm",route=>{consequences++;return json(route,{},503);});
   await page.route("**/api/checkout",route=>{consequences++;return json(route,{},503);});
   await page.route(`**/api/bookings/${expected}`,route=>json(route,{error:"Not visible"},404));
   await page.route("**/api/transport/recovery**",route=>{
    if(route.request().method()==="POST"){
     writes++;assert.deepEqual(route.request().postDataJSON(),{quoteId});state="PENDING_REVIEW";
    }else reads++;
    const data={quoteId,state,checkedAt:new Date().toISOString(),requestId:"synthetic-request",requestedAt:new Date().toISOString()};
    if(state==="DEFINITIVELY_NOT_CREATED"){
     Object.assign(data,{resolutionId:"synthetic-audit",resolvedAt:new Date().toISOString()});
     if(mode==="missing-audit")delete data.resolutionId;
     if(mode==="wrong-reference")data.quoteId="some-other-original";
     if(mode==="denied")return json(route,{error:"Session expired"},401);
    }
    if(state==="BOOKED")data.booking={id:expected,type:"RIDE",status:"COMPLETED",paymentStatus:"PAID"};
    return json(route,data);
   });
   await page.goto(new URL("/ride",base).href);
   const check=page.getByRole("button",{name:"Check original request",exact:true});
   const fare=page.getByRole("button",{name:"Get route & fare",exact:true});
   await check.click();await page.getByText(/original request cannot be verified yet/).waitFor();
   assert.equal(await fare.isDisabled(),true);assert.equal(writes,0);
   await page.getByRole("button",{name:"Ask the team to review",exact:true}).click();
   await page.getByText(/Your request is waiting for review/).waitFor();
   assert.equal(writes,1);assert.equal(await fare.isDisabled(),true);
   state=mode==="booked"?"BOOKED":"DEFINITIVELY_NOT_CREATED";
   await check.click();
   if(mode==="fenced"||mode==="booked"){
    await page.getByText(mode==="fenced"?/team closed the original confirmation/:/Your original request was found/).waitFor();
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),markerKey),null);
    if(mode==="fenced")assert.equal(await fare.isEnabled(),true);
    else assert.equal(await page.getByRole("link",{name:"View your request and payment status",exact:true}).getAttribute("href"),`/track/${expected}`);
   }else{
    await page.getByText(mode==="storage-failure"?/Synthetic recovery storage unavailable/:mode==="denied"?/original request cannot be verified yet/:/could not be verified.*original reference is still saved/).waitFor();
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),markerKey),JSON.stringify({quoteId}));
    assert.equal(await fare.isDisabled(),true);
   }
   assert.equal(consequences,0,"Review and read-only resolution cannot create a trip, quote or payment");
   assert.equal(writes,1);assert.equal(reads,2);assert.deepEqual(errors,[]);
   await checkThemeLayout(page,theme);await screenshot(page,`${fixtures.output}/review-${mode}-${theme}.png`);
   results.push({test:"operator review "+mode,theme,passed:true,writes,reads,consequences});
  }finally{await context.close();}
 }
}finally{
 await fixtures.browser.close();
 writeFileSync(`${fixtures.output}/report.json`,JSON.stringify({synthetic:true,liveProvidersVerified:false,sourceManifest,expectedChecks:20,complete:results.length===20,results},null,2));
}
