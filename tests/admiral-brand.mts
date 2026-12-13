import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { noahAppKnowledge } from "../lib/noah/knowledge";
import { customerOrderLine as web } from "../lib/customer-order-status";
import { customerOrderLine as native } from "../mobile/src/customer-order-status";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
test("Noah understands either role name, replies with Admirals and leaves ordinary general questions alone", () => {
  for (const question of ["What is an Admiral?", "What is a General?", "Who are the Admirals on NOWWW?"]) {
    const reply = noahAppKnowledge(question);
    assert.match(reply ?? "", /An Admiral is NOWWW’s driver or delivery partner/);
    assert.doesNotMatch(reply ?? "", /\bGeneral\b/);
  }
  assert.equal(noahAppKnowledge("What is general education?"), null);
});
test("new activity uses Admirals in web and native while pickup-only copy stays distinct", () => {
  for (const copy of [web, native]) {
    const delivery = { id: "fixture", type: "DELIVERY", status: "ASSIGNED", paymentStatus: "PAID", fulfillment: "delivery" };
    assert.match(copy(delivery), /An Admiral is on the way/);
    assert.doesNotMatch(copy({ ...delivery, status: "ARRIVED", fulfillment: "collection" }), /\b(?:General|Admiral)s?\b/i);
  }
});
test("new names reach onboarding, tracking, merchant, ops and notifications without changing routing keys", () => {
  for (const path of ["app/join/page.tsx","components/onboarding/driver-onboarding.tsx","app/track/[id]/page.tsx","app/merchant/page.tsx","app/admin/operations/page.tsx","mobile/app/driver.tsx","mobile/app/track.tsx","lib/notifications.ts"]) {
    assert.match(read(path), /\bAdmirals?\b/i, path);
  }
  assert.match(read("lib/notifications.ts"), /audience: "GENERAL"/, "Existing push payloads must stay compatible.");
  assert.match(read("app/join/page.tsx"), /href:"\/onboard\/driver"[\s\S]*label:"ADMIRALS"/);
  assert.match(read("app/admin/users/page.tsx"), /DRIVER: "Admiral"/);
  assert.match(read("components/onboarding/driver-onboarding.tsx"), /Drive & deliver as an Admiral/);
});
