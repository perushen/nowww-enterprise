import assert from "node:assert/strict";
import test from "node:test";
import { welcomeLanguageFromMessage } from "../lib/messaging/whatsapp-welcome-language";
import { whatsappIntroduction } from "../lib/messaging/whatsapp-noah";

test("explicit language choice is constrained to first contact only", () => {
  assert.equal(welcomeLanguageFromMessage("Sawubona Noah!"), "zu");
  assert.equal(welcomeLanguageFromMessage("language: isiZulu"), "zu");
  assert.equal(welcomeLanguageFromMessage("Hallo"), "af");
  assert.equal(welcomeLanguageFromMessage("Afrikaans"), "af");
  assert.equal(welcomeLanguageFromMessage("hi"), "en");
  assert.equal(welcomeLanguageFromMessage("Please buy milk in Afrikaans"), "en",
    "shopping request cannot be consumed as an introduction");
});
test("isiZulu and Afrikaans greetings never claim payment without confirmation", () => {
  const url = "https://nowww.co.za/";
  const zulu = whatsappIntroduction(url, { language: "zu" });
  const afrikaans = whatsappIntroduction(url, { language: "af", controlRoom: true });
  assert.match(zulu, /Sawubona/);
  assert.match(zulu, /BASKET/);
  assert.match(zulu, /CHECKOUT/);
  assert.match(zulu, /ngaphandle kwemvume yakho/);
  assert.match(afrikaans, /Hallo/);
  assert.match(afrikaans, /uitdruklike toestemming/);
  assert.match(afrikaans, /SOS/);
  assert.match(afrikaans, /CHECKOUT/);
  assert.equal(zulu.includes("\\n"), false);
  assert.equal(afrikaans.includes("\\n"), false);
  assert.match(whatsappIntroduction(url), /Hi, I'm Noah from NOWWW/);
});