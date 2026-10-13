/** Adapt the website's tracking/message links to native query-based screens.
 * Screens still enforce the existing session and account ownership checks.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const url = new URL(path, "https://nowww.co.za");
    let pathname = url.pathname;
    if (url.protocol === "nowww:" || url.protocol === "nowww-pilot:") {
      pathname = url.hostname ? `/${url.hostname}${url.pathname}` : url.pathname;
    } else if (url.protocol !== "https:" || !["nowww.co.za", "www.nowww.co.za"].includes(url.hostname)) {
      return "/";
    }
    if (url.username || url.password || url.port) return "/";
    pathname = pathname.replace(/\/+$/, "") || "/";
    const detail = pathname.match(/^\/(track|chat)\/([^/]+)$/);
    if (detail) {
      const id = decodeURIComponent(detail[2]);
      // A reference is opaque, but never a path, fragment or query injection.
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return "/";
      return `/${detail[1]}?id=${encodeURIComponent(id)}`;
    }
    if (pathname === "/auth/sign-in") return "/account";
    if (pathname === "/agent") return "/noah";
    const screens = new Set(["/", "/feed", "/ride", "/track", "/orders", "/chat", "/account", "/join",
      "/documents", "/checkout", "/merchant", "/driver", "/messages", "/noah", "/notifications", "/support", "/offers", "/rewards"]);
    if (!screens.has(pathname)) return "/";
    // Preserve native route inputs (e.g. a drafted ride); screens validate them
    // before action. This hook never confirms a booking or supplies a session.
    return `${pathname}${url.search}`;
  } catch {
    return "/";
  }
}
