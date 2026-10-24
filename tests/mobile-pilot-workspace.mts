import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, readdir, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { preparePilotWorkspace, PILOT_SHARED_CLIENT_SOURCES } from "../mobile/scripts/pilot-workspace";

async function fixture() {
  const parent = await mkdtemp(path.join(tmpdir(), "nowww-pilot-workspace-test-"));
  const repository = path.join(parent, "repo");
  const mobile = path.join(repository, "mobile");
  await mkdir(path.join(mobile, "src"), { recursive: true });
  await mkdir(path.join(repository, "lib", "noah"), { recursive: true });
  const dependencies = fileURLToPath(new URL("../mobile/node_modules", import.meta.url));
  await symlink(dependencies, path.join(mobile, "node_modules"), "dir");
  await writeFile(path.join(mobile, "package.json"), '{"name":"synthetic-pilot-client"}');
  await writeFile(path.join(mobile, "src", "consumer.ts"), 'import {describe} from "../../lib/noah-context";export {describe};');
  for (const name of PILOT_SHARED_CLIENT_SOURCES) await writeFile(path.join(repository, "lib", name), 'export const fixture = true;');
  await writeFile(path.join(repository, "lib", "noah-context.ts"), 'import {redact} from "./noah/privacy";export function describe(){return redact("value");}');
  await writeFile(path.join(repository, "lib", "noah", "privacy.ts"), 'export const redact=(value:string)=>"redacted:"+value;');
  return { parent, repository, mobile, clean: () => rm(parent, { recursive: true, force: true }) };
}

test("isolated pilot layout actually resolves a copied mobile consumer and transitive sibling library", async () => {
  const source = await fixture();
  try {
    const before = await readFile(path.join(source.mobile, "src", "consumer.ts"), "utf8");
    const copy = await preparePilotWorkspace(source.repository, source.parent);
    assert.equal(path.dirname(copy.directory), copy.workspace);
    const result = execFileSync(process.execPath, ["--import", import.meta.resolve("tsx"), "--eval", `process.stdout.write(require(${JSON.stringify(path.join(copy.directory, "src", "consumer.ts"))}).describe());`], { cwd: copy.workspace, encoding: "utf8" });
    assert.equal(result, "redacted:value");
    assert.equal(await readFile(path.join(source.mobile, "src", "consumer.ts"), "utf8"), before);
    assert.equal(await realpath(path.join(copy.directory, "node_modules")), await realpath(path.join(source.mobile, "node_modules")));
    assert.deepEqual((await readdir(path.join(copy.workspace, "lib"))).sort(), ["checkout-url.ts", "noah", "noah-context.ts", "payment-refund-copy.ts"]);
  } finally { await source.clean(); }
});

test("pilot preparation omits environment, credentials, signing material and generated native trees", async () => {
  const source = await fixture();
  try {
    const excluded = [".env", ".env.production", "google-services.json", "google-service-account.json", "GOOGLE_SERVICE_ACCOUNT.JSON", "service_account.json", "firebase-service-account-test.json", "identity.pfx", ".npmrc", "credentials.json", "secrets.json", "key.jks", "test.keystore", "cert.pem", "push.p8", "profile.mobileprovision"];
    for (const name of excluded) await writeFile(path.join(source.mobile, name), "synthetic-private-material-must-not-copy");
    for (const name of ["android", "ios", ".expo", ".git", "coverage", "dist"]) { await mkdir(path.join(source.mobile, name)); await writeFile(path.join(source.mobile, name, "private.txt"), "synthetic excluded material"); }
    await writeFile(path.join(source.repository, "lib", "server-only.ts"), 'export const privateServerMarker="must-not-copy";');
    const copy = await preparePilotWorkspace(source.repository, source.parent);
    const names = await readdir(copy.directory);
    for (const name of [...excluded, "android", "ios", ".expo", ".git", "coverage", "dist"]) assert.equal(names.includes(name), false, name);
    assert.equal((await readdir(path.join(copy.workspace, "lib"))).includes("server-only.ts"), false);
    for (const name of excluded) assert.equal(await readFile(path.join(source.mobile, name), "utf8"), "synthetic-private-material-must-not-copy");
  } finally { await source.clean(); }
});

test("a shared-client symlink cannot copy material outside the allowed source and partial workspace is removed", async () => {
  const source = await fixture();
  try {
    const original = path.join(source.repository, "lib", "noah-context.ts");
    await rm(original);
    const outside = path.join(source.parent, "outside.ts"); await writeFile(outside, "synthetic unrelated private source");
    await symlink(outside, original);
    await assert.rejects(preparePilotWorkspace(source.repository, source.parent), /symlink/);
    assert.equal((await readdir(source.parent)).filter(name => name.startsWith("nowww-pilot-android-")).length, 0);
    assert.equal(await readFile(outside, "utf8"), "synthetic unrelated private source");
  } finally { await source.clean(); }
});

test("mobile source symlinks are rejected rather than silently escaping the isolated copy", async () => {
  const source = await fixture();
  try {
    await symlink(path.join(source.repository, "lib", "checkout-url.ts"), path.join(source.mobile, "src", "escape.ts"));
    await assert.rejects(preparePilotWorkspace(source.repository, source.parent), /symlinks/);
    assert.equal((await readdir(source.parent)).filter(name => name.startsWith("nowww-pilot-android-")).length, 0);
    assert.equal(await readFile(path.join(source.repository, "lib", "checkout-url.ts"), "utf8"), 'export const fixture = true;');
  } finally { await source.clean(); }
});
