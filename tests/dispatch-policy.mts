import assert from "node:assert/strict";
import test from "node:test";
import {freshLocation,nearPickup} from "../lib/dispatch";
const point={lat:-33.92,lng:18.42};
const valid={currentLat:point.lat,currentLng:point.lng,locationUpdatedAt:new Date(),locationAccuracy:10,user:{documents:[]}};
let booking={id:"job",type:"RIDE",status:"PENDING",paymentStatus:"PAID",dispatchReady:true,driverId:null,fulfillment:"delivery",pickup:point,aiAgentLog:{productId:"go",testMode:true}};
const sent:string[]=[];let calls=0;
Object.assign(globalThis,{prisma:{booking:{findUnique:async()=>booking},driver:{findMany:async({where}:{where:{status:string;rideProduct:string;bookings:unknown}})=>{calls++;assert.equal(where.status,"ONLINE");assert.equal(where.rideProduct,"go");assert.ok(where.bookings);return [{userId:"near",...valid},{userId:"stale",...valid,locationUpdatedAt:new Date(Date.now()-100000)},{userId:"far",...valid,currentLat:-26},{userId:"inaccurate",...valid,locationAccuracy:999}];}},notification:{createMany:async({data}:{data:{userId:string}[]})=>{sent.push(...data.map(d=>d.userId));return{count:data.length};}}}});
const {notifyOnlineDrivers}=await import("../lib/notifications");
test("GPS rejects stale, future, inaccurate, negative and invalid coordinates",()=>{assert.equal(freshLocation(valid),true);for(const change of [{locationUpdatedAt:new Date(Date.now()-100000)},{locationUpdatedAt:new Date(Date.now()+100000)},{locationAccuracy:-1},{locationAccuracy:201},{currentLat:NaN},{currentLng:181}])assert.equal(freshLocation({...valid,...change}),false);assert.equal(nearPickup({...valid,currentLat:-26},point),false);});
test("dispatch fan-out includes only nearby fresh eligible drivers",async()=>{await notifyOnlineDrivers({bookingId:"job",type:"RIDE",total:100});assert.deepEqual(sent,["near"]);});
test("unpaid, unready, closed and assigned orders never fan out",async()=>{const before=calls;const original={...booking};for(const change of [{paymentStatus:"UNPAID"},{dispatchReady:false},{status:"COMPLETED"},{fulfillment:"collection"}]){booking={...original,...change};await notifyOnlineDrivers({bookingId:"job",type:"RIDE",total:100});}assert.equal(calls,before);});


test("configured GPS policy and pickup radius control eligibility", () => {
 const old = {...process.env};
 try {
  process.env.NOWWW_LOCATION_FRESHNESS_SECONDS="30";
  process.env.NOWWW_LOCATION_ACCURACY_METRES="50";
  process.env.NOWWW_DISPATCH_RADIUS_KM="2";
  assert.equal(freshLocation({...valid,locationUpdatedAt:new Date(Date.now()-45000)}),false);
  assert.equal(freshLocation({...valid,locationAccuracy:75}),false);
  assert.equal(nearPickup({...valid,currentLat:point.lat+0.05},point),false);
  assert.equal(nearPickup({...valid,currentLat:point.lat+0.05},point,10),true);
 } finally {
  for(const key of ["NOWWW_LOCATION_FRESHNESS_SECONDS","NOWWW_LOCATION_ACCURACY_METRES","NOWWW_DISPATCH_RADIUS_KM"]){
   if(old[key]===undefined)delete process.env[key];else process.env[key]=old[key];
  }
 }
});
