import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env,{NODE_ENV:"test"});
delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON;
delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED;
const pickup={address:"Synthetic store entrance",lat:-30.2,lng:30.8};
let reads=0;
Object.assign(globalThis,{prisma:{driver:{findMany:async()=>{reads++;return [{id:"approved-online-driver",currentLat:pickup.lat,currentLng:pickup.lng,locationAccuracy:10,locationUpdatedAt:new Date(),user:{documents:[]}}];}}}});
const {nearbyDrivers,prepareTransport}=await import("../lib/transport");
test("transport coverage gates do not silently disable the existing merchant delivery driver check",async()=>{
 assert.equal((await nearbyDrivers(pickup)).length,1,"Commerce caller does not opt into transport service area policy");
 assert.equal((await nearbyDrivers(pickup,"go",false)).length,0,"Live transport must fail closed until approved coverage exists");
 assert.equal((await nearbyDrivers(pickup,"go",true)).length,1,"An explicit rehearsal remains isolated from live coverage policy");
});
test("an unknown ride vehicle is rejected before any routing or driver query",async()=>{
 const before=reads;
 await assert.rejects(prepareTransport("customer",{service:"RIDE",productId:"unapproved-spaceship",pickup,dropoff:{address:"Synthetic destination",lat:-30.25,lng:30.85}}),/available vehicle category/);
 assert.equal(reads,before);
});
