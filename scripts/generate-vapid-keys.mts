import { generateVapidKeys } from "../lib/push/vapid";

/**
 * Prints a VAPID key pair for browser push, in the form the server reads.
 *
 *   npx tsx scripts/generate-vapid-keys.mts
 *
 * Paste the three lines into Vercel's environment variables. The private key
 * is a secret: it is printed here once and stored nowhere; keep it out of git
 * and out of chat. Generating a new pair later signs every subscribed browser
 * out of push until it turns alerts on again.
 */
const { privateKeyPem, publicKey } = generateVapidKeys();
console.log("NEXT_PUBLIC_VAPID_PUBLIC_KEY=" + publicKey);
console.log("VAPID_PRIVATE_KEY=" + privateKeyPem);
console.log("VAPID_SUBJECT=mailto:you@your-domain (an address push services can reach you at)");
