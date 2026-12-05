import { createHash, createPrivateKey, createSign, generateKeyPairSync } from "node:crypto";

/**
 * VAPID authentication for Web Push.
 *
 * This deliberately sends a push with **no payload**. Encrypting a payload
 * correctly means ECDH, HKDF and AES-128-GCM exactly to RFC 8291, and getting
 * any of it subtly wrong is the kind of mistake that is invisible in testing
 * and fatal in production. A push with no body still wakes the service worker,
 * which then fetches the notification over the authenticated session it already
 * has — so the content travels the same path as the in-app inbox, and no push
 * service ever holds it.
 *
 * Keys are generated once with:
 *   openssl ecparam -name prime256v1 -genkey -noout -out vapid.pem
 * and configured as VAPID_PRIVATE_KEY (PEM) and NEXT_PUBLIC_VAPID_PUBLIC_KEY
 * (base64url of the uncompressed public point).
 */

function base64url(input: Buffer | string) {
  return Buffer.from(input).toString("base64url");
}

export function vapidConfigured() {
  return Boolean(process.env.VAPID_PRIVATE_KEY?.trim() && vapidPublicKey() && vapidSubject());
}

export function vapidPublicKey() {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || "";
}

/** Push services require a contact for the sender. */
 function vapidSubject() {
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (!subject) return "";
  return subject.startsWith("mailto:") || subject.startsWith("https://") ? subject : `mailto:${subject}`;
}

/** DER-encoded ECDSA signatures have to be unpacked into the raw r||s JWS form. */
function derToJoseSignature(der: Buffer) {
  if (der[0] !== 0x30) throw new Error("Unexpected signature encoding");
  let offset = 2;
  // Long-form length byte, present when the sequence exceeds 127 bytes.
  if (der[1] & 0x80) offset += der[1] & 0x7f;

  const readInteger = () => {
    if (der[offset] !== 0x02) throw new Error("Unexpected signature encoding");
    const length = der[offset + 1];
    let value = der.subarray(offset + 2, offset + 2 + length);
    offset += 2 + length;
    // Strip the sign byte DER adds, then pad to the fixed 32-byte field size.
    while (value.length > 32 && value[0] === 0x00) value = value.subarray(1);
    if (value.length > 32) throw new Error("Unexpected signature component length");
    return Buffer.concat([Buffer.alloc(32 - value.length), value]);
  };

  const r = readInteger();
  const s = readInteger();
  return Buffer.concat([r, s]);
}

/**
 * A short-lived ES256 token proving this server sent the push.
 *
 * The audience is the push service's own origin, so a token issued for one
 * service cannot be replayed against another.
 */
export function vapidToken(endpoint: string, now = Date.now()) {
  const privateKeyPem = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = vapidSubject();
  if (!privateKeyPem || !subject) throw new Error("Web push is not configured");

  const audience = new URL(endpoint).origin;
  const header = base64url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = base64url(JSON.stringify({
    aud: audience,
    // Twelve hours. The spec allows up to 24; shorter limits the blast radius
    // of a leaked token without needing to re-sign on every send.
    exp: Math.floor(now / 1000) + 12 * 60 * 60,
    sub: subject,
  }));

  const signer = createSign("SHA256");
  signer.update(`${header}.${claims}`);
  signer.end();
  const der = signer.sign(createPrivateKey(privateKeyPem.replace(/\\n/g, "\n")));
  return `${header}.${claims}.${base64url(derToJoseSignature(der))}`;
}

/** A stable, non-reversible label for an endpoint, safe to log. */
export function endpointFingerprint(endpoint: string) {
  return createHash("sha256").update(endpoint).digest("base64url").slice(0, 12);
}

/**
 * A fresh VAPID key pair in the form this module reads: the private key as a
 * one-line PEM (newlines written as \n, which a dashboard field keeps), and
 * the public key as base64url of the uncompressed point. `npx web-push
 * generate-vapid-keys` prints a raw private key this module cannot read.
 * Used by scripts/generate-vapid-keys.mts.
 */
export function generateVapidKeys() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const point = Buffer.concat([Buffer.from([0x04]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  const pem = privateKey.export({ format: "pem", type: "pkcs8" }).toString().trim();
  return { privateKeyPem: pem.replace(/\n/g, "\\n"), publicKey: base64url(point) };
}
