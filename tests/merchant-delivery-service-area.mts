import assert from "node:assert/strict";
import { after, test } from "node:test";
import { assertDeliveryServiceArea, deliveryWithinServiceArea, requiresDeliveryServiceArea } from "../lib/delivery-service-area";

// Mathematical coverage only. These are not proposed pilot operating limits.
const original = { area: process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON, approved: process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED };
after(() => {
  for (const [key, value] of Object.entries({ NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON: original.area, NOWWW_TRANSPORT_SERVICE_AREA_APPROVED: original.approved })) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});
const inside = { lat: 1, lng: 1 }, outside = { lat: 3, lng: 3 };
function configure() {
  process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON = JSON.stringify({ type: "Polygon", coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]] });
  process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = "true";
}
const booking = (type = "GROCERY", fulfillment = "delivery", aiAgentLog: unknown = null) => ({ type, fulfillment, pickup: inside, dropoff: inside, aiAgentLog });

for (const type of ["GROCERY", "BEAUTY", "FASHION", "RIDE", "DELIVERY"]) test(`${type} physical journey requires coverage, including commerce delivery types`, () => {
  configure(); const job = booking(type);
  assert.equal(requiresDeliveryServiceArea(job), true);
  assert.equal(deliveryWithinServiceArea(job, inside), true);
  assert.equal(deliveryWithinServiceArea({ ...job, dropoff: outside }), false);
  assert.throws(() => assertDeliveryServiceArea({ ...job, dropoff: outside }), /Pickup and destination/);
  assert.equal(deliveryWithinServiceArea(job, outside), false);
  assert.throws(() => assertDeliveryServiceArea(job, outside), /Your location/);
});
test("merchant collection remains available independently of transport coverage", () => {
  delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON; delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED;
  for (const type of ["GROCERY", "BEAUTY", "FASHION", "DELIVERY"]) {
    const job = { ...booking(type, "collection"), pickup: null, dropoff: null };
    assert.equal(requiresDeliveryServiceArea(job), false);
    assert.equal(deliveryWithinServiceArea(job), true);
    assert.doesNotThrow(() => assertDeliveryServiceArea(job));
  }
});
test("an invalid collection label cannot exempt a ride from physical-journey coverage", () => {
  delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON; delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED;
  const ride = { ...booking("RIDE", "collection"), pickup: null, dropoff: null };
  assert.equal(requiresDeliveryServiceArea(ride), true);
  assert.equal(deliveryWithinServiceArea(ride), false);
  assert.throws(() => assertDeliveryServiceArea(ride), /approves the service area/);
});
test("only explicit boolean test metadata bypasses missing coverage", () => {
  delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON; delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED;
  for (const meta of [null, {}, [], { testMode: false }, { testMode: "true" }]) {
    assert.equal(deliveryWithinServiceArea(booking("GROCERY", "delivery", meta)), false);
    assert.throws(() => assertDeliveryServiceArea(booking("GROCERY", "delivery", meta)), /approves the service area/);
  }
  assert.equal(deliveryWithinServiceArea(booking("GROCERY", "delivery", { testMode: true }), outside), true);
});
test("missing, invalid and unapproved polygons never admit a live merchant delivery", () => {
  for (const [area, approval] of [[undefined, "true"], ["{}", "true"], [undefined, undefined], [JSON.stringify({ type: "Polygon", coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]] }), "false"]]) {
    if (area === undefined) delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON; else process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON = area;
    if (approval === undefined) delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED; else process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = approval;
    assert.equal(deliveryWithinServiceArea(booking()), false);
  }
});
