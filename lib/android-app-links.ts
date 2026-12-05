/** Public production certificate metadata, never an internal pilot certificate. */
export function androidAppLinks(raw: string | undefined) {
  const fingerprints = raw?.split(",").map(value => value.trim().toUpperCase()).filter(Boolean);
  if (!fingerprints?.length || fingerprints.some(value => !/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(value))) return null;
  return [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: {
      namespace: "android_app",
      package_name: "co.za.nowww.app",
      sha256_cert_fingerprints: [...new Set(fingerprints)],
    },
  }];
}
