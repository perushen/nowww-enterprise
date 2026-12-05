import { customerAppLinkPaths } from "./mobile-app-link-paths";

const releaseBundleId = "co.za.nowww.app";

export function appleAppLinks(
  teamId: string | undefined,
  bundleId: string | undefined,
  allowed: string | undefined,
  nativeEntitlementVerified = false,
) {
  const paths = customerAppLinkPaths(allowed);
  // The signed application's application-identifier must use this same team
  // prefix and bundle, and its entitlement must cover both public hosts.
  if (!nativeEntitlementVerified || !paths || !teamId || !/^[A-Z0-9]{10}$/.test(teamId) ||
    bundleId !== releaseBundleId) return null;
  return {
    applinks: {
      details: [{ appIDs: [`${teamId}.${releaseBundleId}`], components: paths.map(path => ({ "/": path })) }],
    },
  };
}
