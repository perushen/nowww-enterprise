import assert from "node:assert/strict";
import { test } from "node:test";
import { passengerIntakeAllowed } from "../lib/ride/passenger-release";
import { passengerPickupState } from "../lib/ride/passenger-pickup";
import { passengerRoadProof } from "../lib/ride/road-proof";
import { PassengerRidesPaused, testTransportMode } from "../lib/transport";

test("live delivery cannot open passenger intake and malformed booking metadata is not a test permit", () => {
  assert.equal(passengerIntakeAllowed(null,{NOWWW_LIVE_TRANSPORT:"true"}),false);
  assert.equal(passengerIntakeAllowed({testMode:"true"},{NOWWW_LIVE_TRANSPORT:"true"}),false);
  assert.equal(passengerIntakeAllowed({testMode:true},{}),true);
  assert.equal(passengerIntakeAllowed({testMode:false},{NOWWW_LIVE_TRANSPORT:"true",NOWWW_LIVE_PASSENGER_RIDES:"true"}),true);
  const names=["PAYMENT_PROVIDER","PAYSTACK_SECRET_KEY","PAYSTACK_LIVE_ENABLED","NOWWW_LIVE_TRANSPORT","NOWWW_LIVE_PASSENGER_RIDES"];
  const saved=names.map(k=>[k,process.env[k]] as const);
  try{
    Object.assign(process.env,{PAYMENT_PROVIDER:"paystack",PAYSTACK_SECRET_KEY:"sk_live_placeholder_never_called",NOWWW_LIVE_TRANSPORT:"true",PAYSTACK_LIVE_ENABLED:"true"});
    delete process.env.NOWWW_LIVE_PASSENGER_RIDES;
    assert.equal(testTransportMode("DELIVERY"),false);
    assert.throws(()=>testTransportMode("RIDE"),PassengerRidesPaused);
    process.env.PAYSTACK_SECRET_KEY="sk_test_placeholder_never_called";
    assert.equal(testTransportMode("RIDE"),true);
  } finally { for(const [k,v] of saved) if(v===undefined)delete process.env[k];else process.env[k]=v; }
});

const pickup={lat:-30.2061,lng:30.7951},dropoff={lat:-30.2131,lng:30.8042};
test("ride fare and ETA require finite, connected provider geometry",()=>{
  const route={distanceKm:2.1,durationMin:7,geometry:{type:"LineString",coordinates:[[pickup.lng,pickup.lat],[dropoff.lng,dropoff.lat]]}};
  assert.ok(passengerRoadProof(route,pickup,dropoff));
  assert.ok(!passengerRoadProof({...route,distanceKm:.2},pickup,dropoff));
  assert.ok(!passengerRoadProof({...route,durationMin:NaN},pickup,dropoff));
  assert.ok(!passengerRoadProof({...route,geometry:{...route.geometry,coordinates:[[pickup.lng,pickup.lat],[pickup.lng,pickup.lat]]}},pickup,dropoff));
  assert.ok(!passengerRoadProof({...route,geometry:{...route.geometry,coordinates:[[pickup.lng,pickup.lat],[181,91],[dropoff.lng,dropoff.lat]]}},pickup,dropoff));
});
test("pickup readiness requires assignment, paid status, approved listed vehicle and usable near-pickup GPS",()=>{
  const now=Date.now();
  const driver={plate:"TESTONLY",approvalStatus:"APPROVED",currentLat:pickup.lat,currentLng:pickup.lng,locationAccuracy:8,locationUpdatedAt:new Date(now-1000)};
  const ride={status:"ASSIGNED",paymentStatus:"PAID",pickup,otpVerified:false,pickupVerified:false,driver};
  assert.equal(passengerPickupState(ride,now),"near_pickup");
  assert.equal(passengerPickupState({...ride,driver:{...driver,plate:null}},now),"vehicle_unverified");
  assert.equal(passengerPickupState({...ride,driver:{...driver,approvalStatus:"SUSPENDED"}},now),"vehicle_unverified");
  assert.equal(passengerPickupState({...ride,driver:{...driver,locationAccuracy:800}},now),"location_unverified");
  assert.equal(passengerPickupState({...ride,driver:{...driver,locationUpdatedAt:new Date(now+2000)}},now),"location_unverified");
  assert.equal(passengerPickupState({...ride,driver:{...driver,currentLat:dropoff.lat,currentLng:dropoff.lng}},now),"on_the_way");
  assert.equal(passengerPickupState({...ride,status:"IN_PROGRESS"},now),"unavailable");
  assert.equal(passengerPickupState({...ride,paymentStatus:"UNPAID"},now),"unavailable");
});
