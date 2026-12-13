import assert from "node:assert/strict";
import test from "node:test";
import { projectRoadSketch, ROUTE_SKETCH_HEIGHT, ROUTE_SKETCH_WIDTH } from "../lib/ride/route-sketch";

test("projects the measured bend and preserves start/end in a bounded diagram", () => {
  const result = projectRoadSketch([[30.8, -30.2], [30.82, -30.21], [30.83, -30.23]]);
  assert.ok(result);
  assert.deepEqual(result.start, result.line[0]);
  assert.deepEqual(result.end, result.line.at(-1));
  assert.ok(result.line.every(([x,y])=>x>=17.99 && x<=ROUTE_SKETCH_WIDTH-17.99 && y>=17.99 && y<=ROUTE_SKETCH_HEIGHT-17.99));
  const [[x0,y0],[x1,y1],[x2,y2]]=result.line;
  assert.notEqual((x1-x0)*(y2-y0), (x2-x0)*(y1-y0), "the measured bend must not become a straight line");
});
test("does not draw missing, invalid, degenerate or world-spanning geometry", () => {
  for(const input of [null, [], [[30, -30]], [[30,-30],[30,-30]], [[30,-30],[31,NaN]], [[30,-30],["31",-29]], [[0,-91],[1,-89]], [[179,-30],[-179,-31]]]){
    assert.equal(projectRoadSketch(input),null);
  }
});
test("bounds rendering work on a dense route and preserves both ends", () => {
  const points=Array.from({length:8001},(_,i)=>[30.8+i/400000,-30.23-i/500000]);
  const result=projectRoadSketch(points);
  assert.ok(result);
  assert.ok(result.line.length<=241);
  assert.deepEqual(result.line[0],result.start);
  assert.deepEqual(result.line.at(-1),result.end);
});
