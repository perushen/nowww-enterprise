import { customerAppLinkPaths } from "./mobile-app-link-paths";

/** Public Play app-signing certificate metadata, never a debug or upload key. */
export function androidAppLinks(raw: string | undefined, allowed: string | undefined, nativeFiltersVerified = false) {
  // Android <=14 ignores dynamic rules. Do not activate until the released
  // manifest was independently verified to contain only the same narrow paths.
  if (!nativeFiltersVerified) return null;
  const paths = customerAppLinkPaths(allowed);
  const fingerprints = raw?.split(",").map(value => value.trim().toUpperCase());
  if (!paths || !fingerprints?.length || fingerprints.length > 4 ||
    fingerprints.some(value => !/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(value))) return null;
  const relation = "delegate_permission/common.handle_all_urls";
  return [{
    relation: [relation],
    target: {
      namespace: "android_app",
      package_name: "co.za.nowww.app",
      sha256_cert_fingerprints: [...new Set(fingerprints)],
    },
    relation_extensions: {
      [relation]: {
        dynamic_app_link_components: [
          ...paths.map(path => ({ "/": path })),
          { "/": "*", exclude: true },
        ],
      },
    },
  }];
}
