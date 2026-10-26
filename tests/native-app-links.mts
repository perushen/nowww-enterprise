import test from "node:test";
import assert from "node:assert/strict";
import { isNowwwNativeAppLink, NOWWW_NATIVE_APP_LINK_PATHS } from "../mobile/src/native-app-links";

test("Android App Links accept only implemented native top-level routes",()=>{
  for(const path of NOWWW_NATIVE_APP_LINK_PATHS)
    assert.equal(isNowwwNativeAppLink("https://nowww.co.za"+path),true,path);
  assert.equal(isNowwwNativeAppLink("https://www.nowww.co.za/orders"),true);
});
test("no native App Link may intercept x402, authentication or payment callback",()=>{
  for(const path of [
    "/checkout/x402?bookingId=old", "/checkout/x402/mainnet?bookingId=book_1",
    "/api/checkout/x402/mainnet?bookingId=book_1","/auth/sign-in",
    "/auth/complete", "/auth/callback", "/whatsapp","/.well-known/assetlinks.json",
    "/orders/private-other", "/track/bk_1", "/merchant",
  ]) assert.equal(isNowwwNativeAppLink("https://nowww.co.za"+path),false,path);
});
test("external domains and non-HTTPS app links are never claimed",()=>{
  for(const url of ["https://nowww.co.za.evil.test/orders",
    "http://nowww.co.za/orders","https://other.example/orders",
    "https://user:password@nowww.co.za/orders","nowww://checkout/x402"])
    assert.equal(isNowwwNativeAppLink(url),false,url);
});
