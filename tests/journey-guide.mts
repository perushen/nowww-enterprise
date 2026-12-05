import assert from "node:assert/strict";
import {test} from "node:test";
import {addGuideStop,guideStopForPath,meterCount,readGuideProgress} from "../lib/journey-guide";

test("only the intended service visits count, not payments, tracking or lookalike paths",()=>{
 assert.deepEqual(["/","/ride","/rides","/agent","/explore/freshstop","/explorer","/checkout","/track/id"].map(guideStopForPath),
  [null,"ride",null,"noah","market",null,null,null]);
});
test("completion is unique, bounded and canonical on repeat visits",()=>{
 assert.deepEqual(readGuideProgress("ride,ride,invalid,market"),["market","ride"]);
 assert.equal(addGuideStop("market,ride","noah"),"noah,market,ride");
 assert.equal(addGuideStop("noah,market,ride","market"),"noah,market,ride");
});
test("progress never spills the track when a value is missing or outside range",()=>{
 assert.deepEqual(meterCount(9,3),{current:3,total:3,percent:100});
 assert.deepEqual(meterCount(-1,4),{current:0,total:4,percent:0});
 assert.deepEqual(meterCount(NaN,0),{current:0,total:1,percent:0});
});
