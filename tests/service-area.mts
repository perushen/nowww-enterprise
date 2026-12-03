import assert from "node:assert/strict";
import test from "node:test";
import { assertTransportServiceArea, transportServiceAreaStatus, withinTransportServiceArea } from "../lib/service-area";

// Mathematical fixtures only; these shapes are not proposed operational geography.
const original = { geometry: process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON, approval: process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED };
test.after(() => {
  if (original.geometry === undefined) delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON; else process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON = original.geometry;
  if (original.approval === undefined) delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED; else process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = original.approval;
});
const outer = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
const hole = [[2, 2], [4, 2], [4, 4], [2, 4], [2, 2]];
function configure(coordinates: unknown, approved = "true") {
  process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON = JSON.stringify({ type: "Polygon", coordinates });
  process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = approved;
}

test("live transport fails closed without explicit approval and a valid supplied polygon; explicit rehearsal bypasses coverage", () => {
  delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON; delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED;
  assert.deepEqual(transportServiceAreaStatus(), { configured: false, approved: false, valid: false });
  assert.equal(withinTransportServiceArea({ lat: 1, lng: 1 }, false), false);
  assert.throws(() => assertTransportServiceArea({ pickup: { lat: 1, lng: 1 }, dropoff: { lat: 2, lng: 2 }, testMode: false }), /approves the service area/);
  assert.doesNotThrow(() => assertTransportServiceArea({ pickup: null, dropoff: null, testMode: true }));
  configure([outer], "false"); assert.equal(withinTransportServiceArea({ lat: 1, lng: 1 }, false), false);
  configure([outer], "TRUE"); assert.equal(transportServiceAreaStatus().approved, false);
});

test("both endpoints and an eligible driver's position must be covered, with inclusive polygon boundaries", () => {
  configure([outer, hole]);
  for (const coordinate of [{ lat: 0, lng: 0 }, { lat: 0, lng: 5 }, { lat: 10, lng: 10 }, { lat: 3, lng: 2 }, { lat: 8, lng: 8 }]) assert.equal(withinTransportServiceArea(coordinate, false), true);
  for (const coordinate of [{ lat: 3, lng: 3 }, { lat: 11, lng: 5 }, { lat: NaN, lng: 5 }, { lat: 0, lng: 181 }]) assert.equal(withinTransportServiceArea(coordinate, false), false);
  assert.throws(() => assertTransportServiceArea({ pickup: { lat: 1, lng: 1 }, dropoff: { lat: 20, lng: 20 }, testMode: false }), /Pickup and destination/);
  assert.throws(() => assertTransportServiceArea({ pickup: { lat: 1, lng: 1 }, dropoff: { lat: 8, lng: 8 }, driver: { lat: 11, lng: 1 }, testMode: false }), /Your location/);
});

test("concave and reversed rings retain their actual coverage", () => {
  const concave = [[0, 0], [8, 0], [8, 2], [2, 2], [2, 8], [0, 8], [0, 0]];
  for (const ring of [concave, [...concave].reverse()]) {
    configure([ring]); assert.equal(transportServiceAreaStatus().valid, true);
    assert.equal(withinTransportServiceArea({ lat: 1, lng: 7 }, false), true);
    assert.equal(withinTransportServiceArea({ lat: 7, lng: 7 }, false), false);
  }
});

test("malformed, self-crossing, degenerate, open, dateline and invalid-hole shapes fail closed", () => {
  const invalid = [
    [], [outer.slice(0, -1)], [[[0, 0], [10, 10], [0, 10], [10, 0], [0, 0]]],
    [[[0, 0], [1, 0], [2, 0], [0, 0]]], [[[0, 0], [0, 0], [10, 10], [0, 10], [0, 0]]],
    [[[170, 0], [-170, 0], [-170, 10], [170, 10], [170, 0]]],
    [outer, [[9, 9], [11, 9], [11, 11], [9, 11], [9, 9]]],
    [outer, hole, [[3, 3], [5, 3], [5, 5], [3, 5], [3, 3]]],
    [outer, hole, [[2.5, 2.5], [3, 2.5], [3, 3], [2.5, 3], [2.5, 2.5]]],
  ];
  for (const coordinates of invalid) { configure(coordinates); assert.equal(transportServiceAreaStatus().valid, false); assert.equal(withinTransportServiceArea({ lat: 1, lng: 1 }, false), false); }
  process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON = "broken"; assert.equal(transportServiceAreaStatus().valid, false);
  process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON = JSON.stringify({ type: "MultiPolygon", coordinates: [[outer]] }); assert.equal(transportServiceAreaStatus().valid, false);
  configure([Array.from({ length: 1001 }, () => [0, 0])]); assert.equal(transportServiceAreaStatus().valid, false);
});
