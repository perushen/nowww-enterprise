import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Words a customer, store owner or General reads.
 *
 * The pre-launch sweep found the customer portal listing every order as
 * "GROCERY" with "PAID · app_canc…" under it and "Synced live · poll 3" at the
 * foot of the list; the General's job card printed the same raw service type;
 * the tracking page's "Updated" time and the live map's "last fix" time used the
 * browser's locale, so an en-US browser showed "05:08 AM" where every other
 * screen shows South African 24-hour time.
 */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the customer portal names the service and payment in words", () => {
  const source = read("../app/customer/page.tsx");
  assert.doesNotMatch(source, /\{b\.type\}/, "raw service type printed");
  assert.match(source, /typeLabel\(b\.type\)/);
  assert.doesNotMatch(source, /\{b\.paymentStatus \|\| "UNPAID"\}/, "raw payment status printed");
  assert.match(source, /statusLabel\(b\.paymentStatus \|\| "UNPAID"\)/);
  assert.doesNotMatch(source, /poll \{liveTick\}/, "debug poll counter shown to customers");
});

test("the General's job card names the service in words", () => {
  const source = read("../app/driver/page.tsx");
  assert.doesNotMatch(source, /\{j\.type\}/);
  assert.match(source, /typeLabel\(j\.type\)/);
  assert.doesNotMatch(source, /\{driver\?\.status \|\| "…"\}/, "raw ONLINE / OFFLINE printed under the heading");
  assert.match(source, /DRIVER_STATUS_LABEL\[driver\.status\]/);
  assert.match(source, /ONLINE: "Online", OFFLINE: "Offline", BUSY: "On a job"/);
});

test("the store owner's dashboard names their services in words", () => {
  const source = read("../app/merchant/page.tsx");
  assert.doesNotMatch(source, /\(vendor\?\.services \|\| \[\]\)\.join\(/, "raw GROCERY, DELIVERY printed");
  assert.match(source, /\(vendor\?\.services \|\| \[\]\)\.map\(typeLabel\)\.join\(/);
});

test("a help request that cannot be loaded does not say Loading… forever", () => {
  // Signed out, /help/<id> showed "Loading…" above "Sign in to see this request."
  // for as long as the page was open, with no way to sign in from there.
  const source = read("../components/control-room/help-status.tsx");
  assert.doesNotMatch(source, /^\s*<span className="help-reference">\{c\?\.reference \?\? "Loading…"\}<\/span>/m);
  assert.match(source, /\{\(c \|\| !error\) && <span className="help-reference">/);
  assert.match(source, /setSignedOut\(res\.status === 401\)/);
  assert.match(source, /href=\{`\/auth\/sign-in\?next=\$\{encodeURIComponent\(`\/help\/\$\{id\}`\)\}`\}>Sign in<\/Link>/);
});

test("statusLabel and typeLabel turn enums into words", async () => {
  const { statusLabel } = await import("../components/ui/status-badge.js");
  const { typeLabel } = await import("../components/admin/labels.js");
  assert.equal(statusLabel("PAID"), "Paid");
  assert.equal(statusLabel("UNPAID"), "Unpaid");
  assert.equal(typeLabel("GROCERY"), "Groceries");
});

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      if (path.endsWith(join("app", "api"))) continue;
      out.push(...tsxFiles(path));
    } else if (entry.endsWith(".tsx")) out.push(path);
  }
  return out;
}

test("every date and time on the website is formatted for South Africa", () => {
  const files = [
    ...tsxFiles(new URL("../app", import.meta.url).pathname),
    ...tsxFiles(new URL("../components", import.meta.url).pathname),
  ];
  const browserLocale: string[] = [];
  for (const file of files) {
    const lines = readFileSync(file, "utf8").split("\n");
    for (const [index, line] of lines.entries()) {
      for (const call of line.matchAll(/toLocale(?:Date|Time)?String\(([^)]*)/g)) {
        if (!call[1].trim().startsWith('"en-ZA"')) {
          browserLocale.push(`${file.replace(/.*\/(app|components)\//, "$1/")}:${index + 1}`);
        }
      }
    }
  }
  assert.deepEqual(browserLocale, [], `formatted in the browser's locale:\n  ${browserLocale.join("\n  ")}`);
});

test("the portal header does not squeeze its title to one letter on a phone", () => {
  const source = read("../components/portals/portal-shell.tsx");
  const chip = source.match(/<span\s+className="([^"]*)"\s+style=\{\{ background: "var\(--intent\)"/)?.[1] ?? "";
  assert.match(chip, /(^| )hidden( |$)/, "title chip hidden at phone width");
  assert.match(chip, /(^| )sm:block( |$)/, "title chip shown from sm up");
  assert.match(source, /className="whitespace-nowrap" onClick=\{signOut\}/, "Sign out stays on one line");
});

test("the operator desk names services and roles in words", () => {
  // /admin/approvals printed "GROCERY, DELIVERY", /admin/vendors a "LIQUOR" chip,
  // /admin/users a "VENDOR" badge — the enum, where the rest of the desk says
  // "Groceries" and "General" (components/admin/labels.ts).
  const approvals = read("../app/admin/approvals/page.tsx");
  assert.doesNotMatch(approvals, /m\.services\.join\(/);
  assert.match(approvals, /m\.services\.map\(typeLabel\)\.join\(/);
  const vendors = read("../app/admin/vendors/page.tsx");
  assert.match(vendors, /\{typeLabel\(s\)\}/);
  assert.doesNotMatch(vendors, /^\s*\{s\}\s*$/m);
  const users = read("../app/admin/users/page.tsx");
  assert.doesNotMatch(users, /^\s*\{u\.role\}\s*$/m);
  assert.match(users, /\{ROLE_LABEL\[u\.role\] \?\? u\.role\}/);
  assert.match(users, /VENDOR: "Store owner",\s*DRIVER: "General",\s*ADMIN: "Operator"/);
});
