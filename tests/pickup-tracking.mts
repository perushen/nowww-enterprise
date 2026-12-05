import {test} from "node:test";
import assert from "node:assert/strict";
import {pickupHeadline,pickupFixIsCurrent,type TrackingSnapshot} from "../lib/ride/pickup-tracking";
const fresh={kind:"data",data:{simulated:true,etaMin:4,etaFresh:true,etaAgeSeconds:1,ageSeconds:3,freshness:"fresh",drivers:[{id:"d",currentLat:-30.2,currentLng:30.8}]}} satisfies TrackingSnapshot;
const headline=(snapshot:TrackingSnapshot|null)=>pickupHeadline({snapshot,state:"on_the_way",offline:false,hasPlate:true,driverId:"d"});
test("only current pickup estimates display minutes; simulation is labelled",()=>{
 assert.equal(headline(fresh).title,"About 4 min");
 assert.equal(headline(fresh).detail,"Simulated pickup estimate");
 for(const overrides of [{etaFresh:false},{etaMin:4.8},{etaMin:500},{etaAgeSeconds:99},{etaMin:null}]){
  assert.equal(headline({kind:"data",data:{...fresh.data,...overrides}}).title,"ETA updating");
 }
});
test("stale, offline, paused and missing vehicle states take priority over a numeric ETA",()=>{
 assert.equal(headline({kind:"data",data:{...fresh.data,freshness:"stale"}}).title,"Location delayed");
 assert.equal(headline({kind:"offline"}).title,"Can’t refresh ETA");
 assert.equal(headline({kind:"unavailable"}).title,"ETA unavailable");
 const p={snapshot:fresh,state:"near_pickup",offline:false,hasPlate:true,driverId:"d"} as const;
 assert.equal(pickupHeadline(p).title,"General nearby");
 assert.equal(pickupHeadline({...p,offline:true}).title,"Can’t refresh ETA");
 assert.equal(pickupHeadline({...p,state:"paused"}).title,"Pickup paused");
 assert.equal(pickupHeadline({...p,hasPlate:false}).title,"Check vehicle details");
});

test("a pickup PIN requires current GPS from the same assigned General",()=>{
 assert.ok(pickupFixIsCurrent(fresh,"d"));
 assert.equal(pickupFixIsCurrent(fresh,"different-general"),false);
 assert.equal(pickupFixIsCurrent({kind:"offline"},"d"),false);
 assert.equal(pickupFixIsCurrent({kind:"data",data:{...fresh.data,freshness:"stale"}},"d"),false);
 assert.equal(pickupFixIsCurrent({kind:"data",data:{...fresh.data,ageSeconds:-8}},"d"),false);
 const p={state:"near_pickup",offline:false,hasPlate:true,driverId:"d"} as const;
 assert.equal(pickupHeadline({...p,snapshot:{kind:"offline"}}).title,"Can’t refresh ETA");
 assert.equal(pickupHeadline({...p,snapshot:{kind:"data",data:{...fresh.data,freshness:"stale"}}}).title,"Location delayed");
});
