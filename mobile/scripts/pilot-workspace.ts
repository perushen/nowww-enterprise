/// <reference types="node" />
import assert from "node:assert/strict";
import { cp, lstat, mkdir, mkdtemp, realpath, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/** Pure client imports only. Never copy the server lib tree, dotenv files,
 * Firebase/signing material or generated native projects. */
export const PILOT_SHARED_CLIENT_SOURCES = [
  "noah-context.ts",
  "noah/privacy.ts",
  "payment-refund-copy.ts",
  "checkout-url.ts",
] as const;
const excluded = new Set(["node_modules", "android", "ios", ".expo", ".git", "dist", "coverage", "google-services.json", ".npmrc", ".yarnrc", ".yarnrc.yml", "credentials.json", "secrets.json"]);
const serviceAccount = /^(?:(?:google|firebase)[-_])?service[-_]?account(?:[-_].*)?\.json$/i;
const privateMaterial = /\.(?:keystore|jks|p12|p8|pem|key|pfx|mobileprovision)$/i;

/** A fresh temporary parent retains the mobile/../lib import boundary.
 * Installed mobile dependencies are referenced, not reinstalled or selected
 * from the server package. The returned workspace is entirely caller-owned. */
export async function preparePilotWorkspace(repositoryRoot: string, temporaryParent = tmpdir()) {
  const repository = await realpath(repositoryRoot);
  const source = path.join(repository, "mobile");
  assert.ok((await lstat(source)).isDirectory(), "The mobile source directory is required");
  const dependencies = await realpath(path.join(source, "node_modules"));
  assert.ok((await lstat(dependencies)).isDirectory(), "Install the locked mobile dependencies first");
  const workspace = await mkdtemp(path.join(temporaryParent, "nowww-pilot-android-"));
  const directory = path.join(workspace, "mobile");
  try {
    await cp(source, directory, {
      recursive: true,
      filter: async entry => {
        const parts = path.relative(source, entry).split(path.sep);
        if (parts.some(part => excluded.has(part) || part.startsWith(".env") || privateMaterial.test(part) || serviceAccount.test(part))) return false;
        assert.ok(!(await lstat(entry)).isSymbolicLink(), "Mobile source symlinks are not copied into an isolated pilot workspace");
        return true;
      },
    });
    for (const relative of PILOT_SHARED_CLIENT_SOURCES) {
      const original = path.join(repository, "lib", relative);
      const resolved = await realpath(original);
      assert.equal(resolved, original, "Shared client source must not escape through a symlink");
      assert.ok((await lstat(original)).isFile(), "A required shared client module is missing");
      const destination = path.join(workspace, "lib", relative);
      await mkdir(path.dirname(destination), { recursive: true });
      await cp(original, destination, { errorOnExist: true, force: false });
    }
    await symlink(dependencies, path.join(directory, "node_modules"), "dir");
    return { workspace, directory, sharedClientSources: [...PILOT_SHARED_CLIENT_SOURCES] };
  } catch (error) {
    // Only this invocation's fresh temporary tree is eligible for removal.
    const { rm } = await import("node:fs/promises");
    await rm(workspace, { recursive: true, force: true });
    throw error;
  }
}
