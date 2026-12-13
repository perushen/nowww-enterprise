import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * One phone, several people: a General's job carries a customer's name and
 * number, a store's orders carry pickup codes, and a signed-in device gets that
 * person's alerts. Found in the app sweep, signing out and in as different
 * roles in one browser context.
 */
const read = (path: string) => readFileSync(new URL(`../mobile/${path}`, import.meta.url), "utf8");

test("the Admiral's screen drops the last Admiral's jobs when the account is not an Admiral's", () => {
  const driver = read("app/driver.tsx");
  const handler = driver.slice(driver.indexOf("e.status === 401 || e.status === 403"));
  assert.ok(handler.length > 0, "a 403 (not an Admiral) is not handled");
  const cleared = handler.slice(0, handler.indexOf("return;"));
  for (const reset of ["setDriver(null)", "setJobs([])", "setEarnings(null)", "setDispatch(null)"]) {
    assert.ok(cleared.includes(reset), `${reset} missing: the previous Admiral's data stays on screen`);
  }
  assert.match(driver, /Jobs are for Admirals/);
  assert.match(driver, /useFocusEffect\(useCallback\(\(\) => \{\s*let cancelled/, "the screen only checks who is signed in on first mount");
});

test("the store screen drops the last store's orders and codes for anyone else", () => {
  const merchant = read("app/merchant.tsx");
  const handler = merchant.slice(merchant.indexOf("e.status === 401 || e.status === 403"));
  const cleared = handler.slice(0, handler.indexOf("return;"));
  for (const reset of ["setShop(null)", "setOrders([])", "setAlerts([])", "setPayouts(null)"]) {
    assert.ok(cleared.includes(reset), `${reset} missing`);
  }
});

test("signing out stops location and retires this phone's push token, whichever launch registered it", () => {
  assert.match(read("app/account.tsx"), /await stopTracking\(\)/);
  const push = read("src/push.ts");
  assert.match(push, /token = token \?\? \(await thisDevicesToken\(\)\)/);
  assert.match(read("app/driver.tsx"), /await unregisterPush\(pushToken\.current \?\? undefined\)/);
});

test("no screen prints R NaN, raw case states, or tells a background refresh it was not sent", () => {
  assert.doesNotMatch(read("app/track.tsx"), /Number\(booking\.total\)\.toFixed/);
  assert.doesNotMatch(read("app/support.tsx"), /c\.status\.toLowerCase\(\)/);
  assert.doesNotMatch(read("src/request.ts"), /"No connection\. Your last action was not sent\."/);
});

test("request.ts and api.ts no longer import each other", () => {
  assert.doesNotMatch(read("src/request.ts"), /from "\.\/api"/);
});
