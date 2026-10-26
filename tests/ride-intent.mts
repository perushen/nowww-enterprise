import test from "node:test";
import assert from "node:assert/strict";
import {parseRideIntent,promptHref,rideIntentHref} from "../lib/ride/intent";
test("ride prompts carry destination and optional pickup",()=>{assert.deepEqual(parseRideIntent("Get me a ride to King Shaka Airport"),{pickup:"",destination:"King Shaka Airport"});assert.deepEqual(parseRideIntent("Book a taxi from 12 Long Street, Cape Town to V&A Waterfront please"),{pickup:"12 Long Street, Cape Town",destination:"V&A Waterfront"});});
test("address-only and airport prompts start ride setup without inventing coordinates",()=>{assert.deepEqual(parseRideIntent("123 Main Road, Johannesburg"),{pickup:"",destination:"123 Main Road, Johannesburg"});assert.deepEqual(parseRideIntent("King Shaka Airport"),{pickup:"",destination:"King Shaka Airport"});assert.deepEqual(parseRideIntent("Help me plan an airport ride"),{pickup:"",destination:""});});
test("shopping, cancellation and unrelated prompts stay out of ride creation",()=>{for(const text of ["Order sushi for two","Buy a taxi toy","cancel my ride","I don't want a ride"]){assert.equal(parseRideIntent(text),null);}assert.match(promptHref("Plan dinner"),/^\/agent\?prompt=/);});
test("destination is safely encoded, with no booking or approval parameter",()=>{const href=rideIntentHref({pickup:"",destination:"V&A Waterfront?x=1#gate"});const url=new URL(href,"https://nowww.invalid");assert.equal(url.pathname,"/ride");assert.equal(url.searchParams.get("destination"),"V&A Waterfront?x=1#gate");assert.equal(url.searchParams.has("confirmed"),false);});

test("Afrikaans and isiZulu ride requests identify routes without creating a booking",()=>{assert.deepEqual(parseRideIntent("Neem my van Durban na Umkomaas"),{pickup:"Durban",destination:"Umkomaas"});assert.deepEqual(parseRideIntent("Ngicela itekisi kusuka eDurban kuya eUmkomaas"),{pickup:"eDurban",destination:"eUmkomaas"});const href=promptHref("Neem my van Durban na Umkomaas");assert.match(href,/^\/ride\?/);assert.equal(new URL(href,"https://nowww.invalid").searchParams.has("confirmed"),false);});

test("spoken isiZulu ride requests retain endpoints for review without booking", () => {
  assert.deepEqual(parseRideIntent("Ngicela itekisi eya eScottburgh"), { pickup: "", destination: "eScottburgh" });
  assert.deepEqual(parseRideIntent("Ngifuna itekisi esuka eDurban iya eScottburgh"), { pickup: "eDurban", destination: "eScottburgh" });
  assert.deepEqual(parseRideIntent("Ngicela itekisi esuka eUmkomaas"), { pickup: "eUmkomaas", destination: "" });
  const url = new URL(promptHref("Ngicela itekisi eya eScottburgh"), "https://nowww.invalid");
  assert.equal(url.pathname, "/ride");
  assert.equal(url.searchParams.get("destination"), "eScottburgh");
  assert.equal(url.searchParams.has("confirmed"), false);
  assert.equal(url.searchParams.has("fare"), false);
  assert.equal(url.searchParams.has("payment"), false);
});
