import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const packageId = "co.za.nowww.app";
const minimumTarget = 36; // Google Play handheld submissions since 2026-08-31.
const signerCheck = fileURLToPath(new URL("./VerifyPlayUploadSigner.java", import.meta.url));

const run = (args) => execFileSync("java", args, {
  encoding: "utf8", timeout: 180_000, maxBuffer: 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
}).trim();

export async function verifyPlayBundle(file, bundletool, pinnedFingerprint, { java = run } = {}) {
  const certificateSha256 = pinnedFingerprint?.replaceAll(":", "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(certificateSha256 ?? "")) throw new Error("Supply the approved Google Play upload certificate SHA-256.");
  if (!file?.endsWith(".aab") || !bundletool?.endsWith(".jar")) throw new Error("Supply an .aab and a trusted official bundletool .jar.");
  const bundle = resolve(file);
  const digest = async () => {
    const hash = createHash("sha256");
    for await (const bytes of createReadStream(bundle)) hash.update(bytes);
    return hash.digest("hex");
  };
  const sha256 = await digest();
  const tool = ["-jar", resolve(bundletool)];
  const input = `--bundle=${bundle}`;
  const inspect = (args, failure) => {
    try { return java(args); } catch { throw new Error(failure); }
  };
  inspect([...tool, "validate", input], "Official bundletool did not validate the Android App Bundle.");
  const manifest = (xpath) => inspect([...tool, "dump", "manifest", input, `--xpath=${xpath}`], "The base manifest could not be read.");
  if (manifest("/manifest/@package") !== packageId) throw new Error("Wrong Android package. The internal pilot APK is not Play-ready.");
  const target = manifest("/manifest/uses-sdk/@android:targetSdkVersion");
  if (!/^\d{2,3}$/.test(target) || Number(target) < minimumTarget) throw new Error(`The AAB must target API ${minimumTarget} or newer.`);
  const version = manifest("/manifest/@android:versionCode");
  if (!/^\d{1,10}$/.test(version) || Number(version) < 1 || Number(version) > 2_100_000_000) throw new Error("Invalid Play version code.");
  inspect([signerCheck, bundle, certificateSha256], "The bundle payload is unsigned, invalid, missing embedded JS, or not signed by the pinned upload key.");
  if (await digest() !== sha256) throw new Error("The AAB changed during verification. Use an immutable copy.");
  return {
    file: basename(bundle), sha256, packageId, targetSdk: Number(target), versionCode: Number(version), uploadCertificateSha256: certificateSha256,
    bundletoolValidated: true, uploadSignerVerified: true, embeddedJsVerified: true,
    playConsoleAccepted: false, deviceVerified: false,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , file, bundletool, ...extra] = process.argv;
  try {
    if (extra.length) throw new Error("Usage: verify-play-bundle.mjs app.aab /path/to/bundletool.jar");
    const result = await verifyPlayBundle(file, bundletool, process.env.NOWWW_PLAY_UPLOAD_CERT_SHA256);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error("Play bundle blocked:", error?.code ? "Unable to read the AAB." : error.message);
    process.exitCode = 1;
  }
}
