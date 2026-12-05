import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * A General releasing a job must not cost the customer their order.
 *
 * Found in the payments and dispatch review: release kept the original
 * dispatchOpenedAt, so a job opened 11 minutes earlier (budget 10) was
 * auto-cancelled and refunded by the next sweep the moment it was released,
 * without being offered to anyone again.
 */
const route = readFileSync(new URL("../app/api/drivers/jobs/route.ts", import.meta.url), "utf8");
const release = route.slice(route.indexOf('if(action==="cancel")'), route.indexOf("return jsonOk({ok:true});", route.indexOf('if(action==="cancel")')));

test("releasing a job starts a fresh dispatch window", () => {
  assert.match(release, /status:"PENDING",driverId:null,[^}]*dispatchOpenedAt:new Date\(\)/);
});

test("a released job is offered again at once, not at the next sweep", () => {
  assert.match(release, /await openWave\(booking\.id\)/);
});
