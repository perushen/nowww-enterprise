import assert from "node:assert/strict";
import test from "node:test";
import { createPublicKey, createVerify } from "node:crypto";

/**
 * The generated keys are the ones the server can sign with, and a push
 * service can verify against the public key it is given.
 */
const { generateVapidKeys, vapidToken } = await import("../lib/push/vapid");

test("a generated key pair signs a token the public key verifies", () => {
  const { privateKeyPem, publicKey } = generateVapidKeys();
  assert.doesNotMatch(privateKeyPem, /\n/, "the private key must paste as one line");
  const point = Buffer.from(publicKey, "base64url");
  assert.equal(point.length, 65);
  assert.equal(point[0], 0x04, "the public key is the uncompressed point browsers expect");

  Object.assign(process.env, { VAPID_PRIVATE_KEY: privateKeyPem, NEXT_PUBLIC_VAPID_PUBLIC_KEY: publicKey, VAPID_SUBJECT: "ops@nowww.test" });
  try {
    const token = vapidToken("https://fcm.googleapis.com/fcm/send/abc");
    const [header, claims, signature] = token.split(".");
    const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") }, format: "jwk" });
    const verifier = createVerify("SHA256");
    verifier.update(`${header}.${claims}`);
    assert.ok(verifier.verify({ key, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")), "the signature did not verify");
    assert.equal(JSON.parse(Buffer.from(claims, "base64url").toString()).sub, "mailto:ops@nowww.test");
  } finally {
    delete process.env.VAPID_PRIVATE_KEY; delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY; delete process.env.VAPID_SUBJECT;
  }
});
