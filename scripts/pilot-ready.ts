/**
 * Isolated fixture rehearsal — exercises engineering gates, not release readiness.
 *
 * Usage:
 *   SMOKE_BASE_URL=https://nowww-enterprise.vercel.app npx tsx scripts/pilot-ready.ts
 *
 * Exit 0 = runnable fixture checks passed; operational UAT remains mandatory
 * Exit 1 = fixture checks have blocking failures
 */
import "dotenv/config";
// Fixture writers must be explicitly enabled against an isolated test environment.
if (process.env.ALLOW_MOCK_DATA !== "true" || process.env.NODE_ENV === "production") {
  throw new Error("Mock data is disabled. Use an isolated test environment with ALLOW_MOCK_DATA=true.");
}

import { fixtureBaseUrl, assertFixtureDatabase } from "./fixture-target";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

// The destination is vetted separately from the intent: ALLOW_MOCK_DATA says
// fabricated data is wanted, these say where it is allowed to go.
const base = fixtureBaseUrl();
assertFixtureDatabase();

type Gate = {
  id: string;
  /**
   * `skipped` is not a pass and not a failure: it is a gate this environment
   * cannot answer, such as a fare that needs a Mapbox token. Counting it either
   * way lies -- as a failure it reads as a broken product, and as a pass it
   * claims something nobody checked.
   */
  category: "blocker" | "pilot" | "nice" | "skipped";
  title: string;
  ok: boolean;
  detail: string;
};

const gates: Gate[] = [];

function gate(
  id: string,
  category: Gate["category"],
  title: string,
  ok: boolean,
  detail: string,
) {
  gates.push({ id, category, title, ok, detail });
  const mark = category === "skipped" ? "— SKIP" : ok ? "✓" : category === "blocker" ? "✗ BLOCK" : "○";
  console.log(`  ${mark} [${category}] ${title} — ${detail}`);
}

async function json(path: string, init?: RequestInit) {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers as Record<string, string>),
    },
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    /* empty */
  }
  return { res, data };
}

async function main() {
  const stamp = Date.now();
  console.log(`\n═══ nowww PILOT READINESS ═══`);
  console.log(`base: ${base}`);
  console.log(`time: ${new Date().toISOString()}\n`);

  // ── Health / enterprise ──────────────────────────────────
  console.log("1) Production health & enterprise lock");
  const { res: hRes, data: health } = await json("/api/health");
  const ent = (health.enterprise || {}) as Record<string, unknown>;
  const flags = (health.integrations || {}) as Record<string, boolean>;
  const live = (ent.liveNotifications || {}) as Record<string, unknown>;
  const gaps = (ent.gaps as string[]) || [];
  gate(
    "health.http",
    "blocker",
    "Health endpoint reachable",
    hRes.ok,
    `status ${hRes.status}`,
  );
  gate(
    "health.db",
    "blocker",
    "Postgres reachable",
    health.db === "up",
    String(health.db),
  );
  // Derived from blocking configuration, not hardcoded. It used to be a
  // constant false, which made this blocker permanently red and therefore
  // something a person learns to scroll past.
  const blocking: string[] = Array.isArray(ent.blocking) ? ent.blocking : [];
  gate(
    "health.ready",
    "blocker",
    "Nothing blocking is misconfigured",
    ent.ready === true,
    blocking.join(" | ") || `ready=${ent.ready}`,
  );
  // Said separately, because a clean configuration is not a verified release and
  // this tool must not be read as claiming it is.
  /**
   * Skipped, not failed, because nothing here can answer it. It compared
   * `readinessStatus` to "VERIFIED", a value health never emits -- its only
   * states are BLOCKED and CONFIG_CLEAN_UNVERIFIED -- so the gate was red on
   * every deployment that will ever exist. A gate that cannot pass is the
   * mirror of one that cannot fail: it is learned, and then scrolled past.
   * Whether the journeys were walked is answered by verify:onboarding and
   * verify:lifecycle, and by Gate A in docs/PILOT.md, not by this endpoint.
   */
  gate(
    "health.verified",
    "skipped",
    "The release has been verified, not merely configured",
    false,
    `readinessStatus=${String(ent.readinessStatus)} — health cannot answer this; run verify:onboarding and verify:lifecycle against a real database`,
  );
  gate(
    "health.admin_lock",
    "blocker",
    "Admin locked in production",
    ent.adminLocked === true,
    `adminLocked=${ent.adminLocked}`,
  );
  gate(
    "health.payments",
    "blocker",
    "Selected payments configured",
    ent.paymentsConfigured === true && ent.paymentWebhookConfigured === true,
    `provider=${ent.paymentProvider} configured=${ent.paymentsConfigured} webhook=${ent.paymentWebhookConfigured}`,
  );
  gate(
    "health.supabase",
    "pilot",
    "Supabase auth configured",
    flags.supabase === true,
    `supabase=${flags.supabase}`,
  );
  gate(
    "health.mapbox",
    "pilot",
    "Mapbox live maps",
    flags.mapbox === true,
    `mapbox=${flags.mapbox}`,
  );
  gate(
    "health.ai",
    "pilot",
    "Vertex AI suggestions",
    flags.ai === true,
    `ai=${flags.ai}`,
  );
  /**
   * This gate used to read four booleans that were hardcoded `true` in the
   * health endpoint, under the label "declared". It could not fail, which made
   * it worse than absent: it reported the notification stack as verified on a
   * deployment that had never notified anybody.
   *
   * It now reads rows. It fails until something has actually been sent, and it
   * clears on the first real order — the same moment Gate A in docs/PILOT.md
   * clears, because that order is what notifies the customer, the merchant and
   * nearby Generals.
   */
  gate(
    "health.live_notify",
    "blocker",
    "A notification has actually been sent",
    live.proven === true,
    live.proven === true
      ? `last at ${live.lastAt}`
      : "nothing has been sent from this deployment yet",
  );
  gate(
    "health.payment_alerts",
    "pilot",
    "A customer has been told about a payment",
    live.paymentAlertLastAt !== null,
    live.paymentAlertLastAt
      ? `last at ${live.paymentAlertLastAt}`
      : "no payment notification has been sent yet",
  );
  /**
   * Asked of the routes, not of health. This read `ent.ozowConfigured`, a
   * field health has never published, and scanned gaps for a word nothing
   * writes -- so it passed by absence and would have gone on passing with
   * every Ozow route restored. A route that answers is the thing that would
   * actually matter, so that is what is probed.
   */
  {
    const retired = ["/checkout/ozow", "/api/webhooks/ozow", "/api/checkout/ozow/confirm"];
    const answered: string[] = [];
    for (const path of retired) {
      const res = await fetch(`${base}${path}`, {
        method: path.startsWith("/api") ? "POST" : "GET",
        redirect: "manual",
      });
      if (res.status !== 404 && res.status !== 405) answered.push(`${path} → ${res.status}`);
    }
    gate(
      "health.no_ozow",
      "pilot",
      "Ozow fully retired",
      answered.length === 0,
      answered.join(" | ") || `${retired.length} retired routes are gone`,
    );
  }
  gate(
    "health.gaps",
    "nice",
    "Nothing even advisory is outstanding",
    gaps.length === 0,
    gaps.join(" | ") || "none",
  );

  // ── Critical pages ───────────────────────────────────────
  console.log("\n2) Pilot entry surfaces");
  const surfaces = [
    ["/", "Home"],
    ["/join", "Join portals"],
    ["/onboard/customer", "Customer onboard"],
    ["/onboard/driver", "General onboard"],
    ["/onboard/merchant", "Merchant onboard"],
    ["/ride", "Ride"],
    ["/order", "Order"],
    ["/agent", "Noah"],
    ["/tech-brief", "Tech brief"],
    ["/auth/sign-in", "Sign in"],
  ] as const;

  for (const [path, label] of surfaces) {
    const res = await fetch(`${base}${path}`, { redirect: "manual" });
    gate(
      `page${path}`,
      path === "/join" || path.startsWith("/onboard") ? "blocker" : "pilot",
      label,
      res.status === 200 || res.status === 307 || res.status === 302,
      String(res.status),
    );
  }

  // ── Auth isolation ───────────────────────────────────────
  console.log("\n3) Security gates");
  {
    const { res } = await json("/api/stats");
    gate(
      "sec.stats",
      "blocker",
      "Admin stats require auth",
      res.status === 401 || res.status === 403,
      String(res.status),
    );
  }
  {
    const { res } = await json("/api/users");
    gate(
      "sec.users",
      "blocker",
      "Admin users require auth",
      res.status === 401 || res.status === 403,
      String(res.status),
    );
  }
  {
    const { res, data } = await json("/api/bookings?take=3");
    const bookings = (data.bookings as unknown[]) || [];
    const leaked = bookings.some(
      (b) => b && typeof b === "object" && "otpCode" in (b as object) && (b as { otpCode?: string }).otpCode,
    );
    gate(
      "sec.anon_bookings",
      "blocker",
      "Anonymous bookings isolated",
      res.ok && (data.scope === "anonymous" ? bookings.length === 0 : true) && !leaked,
      `scope=${data.scope} n=${bookings.length} otpLeak=${leaked}`,
    );
  }
  {
    const { res, data } = await json("/api/checkout");
    const available = (data.available as string[]) || [];
    gate(
      "pay.providers",
      "blocker",
      "Checkout provider configured",
      res.ok && (available.includes("paystack") || available.includes("stripe")) && !available.includes("ozow"),
      available.join(","),
    );
  }

  // ── Live happy path (mini) ───────────────────────────────
  console.log("\n4) Mini happy path (register → book → pay → claim → OTP)");
  const email = `pilot.verify+${stamp}@nowww.local`;
  const driverEmail = `pilot.general+${stamp}@nowww.local`;
  /**
   * The operator this script acts as when approving. It has to be an address
   * ADMIN_EMAILS already allows, so it is read rather than invented -- a made-up
   * operator would be refused and the refusal would read as a product fault.
   */
  const adminEmail = (process.env.ADMIN_EMAILS || "").split(",")[0]?.trim() || "";
  let customerId = "";
  let driverId = "";
  /** The General's own record, which is what an operator approves -- not the login. */
  let generalId = "";
  let bookingId = "";
  let otp = "";

  {
    const { res, data } = await json("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Pilot Customer",
        email,
        phone: `+2781${String(stamp).slice(-7)}`,
        role: "USER",
        city: "Durban",
      }),
    });
    customerId = (data.user as { id?: string })?.id || "";
    gate(
      "flow.register_customer",
      "blocker",
      "Register customer",
      res.ok && Boolean(customerId),
      res.ok ? customerId.slice(0, 10) : String(data.error || res.status),
    );
  }

  {
    const { res, data } = await json("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Pilot General",
        email: driverEmail,
        phone: `+2782${String(stamp).slice(-7)}`,
        role: "DRIVER",
        city: "Durban",
        vehicle: "Pilot Verify ND 1",
      }),
    });
    driverId = (data.user as { id?: string })?.id || "";
    generalId = (data.driver as { id?: string } | null)?.id || "";
    gate(
      "flow.register_general",
      "blocker",
      "Register General",
      res.ok && Boolean(driverId),
      res.ok ? driverId.slice(0, 10) : String(data.error || res.status),
    );
  }

  if (driverId) {
    /**
     * Approval first. A General cannot go online unapproved, and that is the
     * point of the onboarding built for this launch -- the API refuses, which
     * is correct. This script used to skip straight to ONLINE and record the
     * refusal as a blocking product failure.
     */
    /**
     * The request the approvals API actually reads. This sent `decision` and
     * `reason`, where the API reads `action` and `note`; it sent the login's
     * id where the API looks up the General's record; and it sent no
     * documents without the override an operator must give for that. Any one
     * of the three is refused.
     *
     * And every refusal was filed as "operator auth unavailable" and skipped,
     * so this gate could neither pass nor fail. Only an auth refusal is an
     * environment fact now; anything else is the product saying no, and is a
     * blocker.
     *
     * The override is the honest path, not a shortcut: this General is a
     * fixture with no documents by construction, and the reason recorded on
     * it says so. The document gates in section 7 exclude this check's own
     * accounts for the same reason.
     */
    const approved = await json("/api/admin/approvals", {
      method: "POST",
      headers: { "X-Nowww-User-Id": "pilot-operator", "X-Nowww-Email": adminEmail },
      body: JSON.stringify({
        actor: "DRIVER",
        id: generalId,
        action: "approve",
        override: true,
        note: "Pilot readiness check: a fixture General, created with no documents",
      }),
    });
    const operatorUnavailable = approved.res.status === 401 || approved.res.status === 403;
    gate(
      "flow.approve_general",
      operatorUnavailable ? "skipped" : "blocker",
      "General is approved before going online",
      approved.res.ok,
      approved.res.ok
        ? "approved"
        : operatorUnavailable
          ? `${approved.res.status} — operator auth unavailable in this environment`
          : String((approved.data as { error?: string }).error || approved.res.status),
    );

    const { res, data } = await json("/api/drivers/me", {
      method: "PATCH",
      headers: {
        "X-Nowww-User-Id": driverId,
        "X-Nowww-Email": driverEmail,
      },
      body: JSON.stringify({
        status: "ONLINE",
        currentLat: -29.73,
        currentLng: 31.06,
        // Required, and it was never sent: the API refuses a fix with no
        // accuracy, so this gate failed on a malformed request rather than on
        // anything about the product.
        accuracy: 12,
      }),
    });
    /**
     * A gate whose precondition was skipped cannot be evaluated either. An
     * unapproved General is correctly refused, so reporting that refusal as a
     * blocking product failure would be reporting the approval gate twice and
     * calling the second one a bug.
     */
    gate(
      "flow.online",
      approved.res.ok ? "blocker" : "skipped",
      "General can go ONLINE",
      res.ok,
      res.ok ? "online" : approved.res.ok
        ? String(data.error || res.status)
        : "not evaluated: the approval step above could not run",
    );
  }

  {
    /**
     * A ride is created from a reviewed quote, not by posting a booking.
     * POST /api/bookings refuses on purpose and names the two-step flow; this
     * script posted to it anyway and recorded the refusal as a blocking
     * failure, along with the three notification gates downstream of a booking
     * that was never created. Five blockers, one stale call.
     *
     * The fare is a real Mapbox route and there is deliberately no fallback --
     * the platform will not invent a price. Without a token there is no quote
     * to confirm, and that is an environment fact, not a product fault, so it
     * is reported as skipped rather than failed.
     */
    const quote = await json("/api/transport/quote", {
      method: "POST",
      headers: { "X-Nowww-User-Id": customerId, "X-Nowww-Email": email },
      body: JSON.stringify({
        service: "RIDE",
        productId: "go",
        pickup: { address: "Pilot pickup", lat: -29.72, lng: 31.07 },
        dropoff: { address: "Pilot dropoff", lat: -29.78, lng: 31.03 },
      }),
    });
    const token = (quote.data as { token?: string }).token || "";
    /**
     * Asked of health, not of the error text. The message a caller gets is
     * deliberately generic -- "We could not price that trip" -- because it is
     * written for a customer, so matching on it would make this gate depend on
     * copy. `integrations.mapbox` is the same fact stated for a machine.
     */
    const routingUnavailable = !quote.res.ok && !flags.mapbox;

    if (routingUnavailable) {
      gate(
        "flow.ride",
        "skipped",
        "Create ride from a reviewed quote",
        false,
        "no Mapbox token in this environment, so no fare can be issued",
      );
    } else {
      gate(
        "flow.quote",
        "blocker",
        "Ride fare is quoted and signed",
        quote.res.ok && Boolean(token),
        quote.res.ok ? "quoted" : String((quote.data as { error?: string }).error || quote.res.status),
      );

      if (token) {
        const { res, data } = await json("/api/transport/confirm", {
          method: "POST",
          headers: { "X-Nowww-User-Id": customerId, "X-Nowww-Email": email },
          body: JSON.stringify({ token, confirmed: true }),
        });
        bookingId = (data as { bookingId?: string }).bookingId || "";
        gate(
          "flow.ride",
          "blocker",
          "Create ride from a reviewed quote",
          res.ok && Boolean(bookingId),
          res.ok ? bookingId.slice(0, 10) : String((data as { error?: string }).error || res.status),
        );

        if (bookingId) {
          /**
           * The handover code, read as the customer -- which is the only party
           * that may see it. A driver reading their own job never gets it, and
           * a tripwire test keeps it that way.
           *
           * Six digits. This script asserted four, which is what the schema
           * comment still describes and not what any code has generated for
           * some time, so the gate would have failed on a correct OTP.
           */
          const own = await json(`/api/bookings/${bookingId}`, {
            headers: { "X-Nowww-User-Id": customerId, "X-Nowww-Email": email },
          });
          const booking = (own.data as { booking?: { otpCode?: string } }).booking;
          otp = booking?.otpCode || "";
          gate(
            "flow.otp_issued",
            "blocker",
            "Ride carries a handover code its customer can read",
            otp.length === 6,
            otp ? `${otp.length} digits` : "no code returned to the customer",
          );
        }
      }
    }
  }

  /**
   * Paid and read back as the customer. Both calls were anonymous, and both
   * routes refuse an anonymous caller -- so on any environment that could
   * price a ride, `flow.pay` was a blocker that could not pass, and the read
   * after it came back as a 401 with no booking, which crashed the script on
   * `booking.status` before it could print a verdict. Reproduced against a
   * local server: 401 and 401 as written; 200 "demo", then PENDING/PAID with
   * no General, as the customer.
   */
  const asCustomer = { "X-Nowww-User-Id": customerId, "X-Nowww-Email": email };

  if (bookingId) {
    const { res, data } = await json("/api/checkout", {
      method: "POST",
      headers: asCustomer,
      body: JSON.stringify({ bookingId, provider: "demo" }),
    });
    gate(
      "flow.pay",
      "blocker",
      "Demo payment settles",
      res.ok && data.mode === "demo",
      String(data.mode || data.error || res.status),
    );

    const { res: br, data: bd } = await json(`/api/bookings/${bookingId}`, { headers: asCustomer });
    const booking = bd.booking as {
      status?: string;
      paymentStatus?: string;
      driverId?: string | null;
    } | undefined;
    gate(
      "flow.pay_claimable",
      "blocker",
      "Paid ride stays claimable (PENDING)",
      br.ok &&
        booking?.paymentStatus === "PAID" &&
        booking.status === "PENDING" &&
        !booking.driverId,
      booking ? `${booking.status}/${booking.paymentStatus}` : String(bd.error || br.status),
    );
  }

  if (bookingId && driverId) {
    const headers = {
      "X-Nowww-User-Id": driverId,
      "X-Nowww-Email": driverEmail,
    };
    const accept = await json("/api/drivers/jobs", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "accept", bookingId }),
    });
    gate(
      "flow.accept",
      "blocker",
      "General accepts job",
      accept.res.ok,
      String(
        (accept.data.booking as { status?: string })?.status ||
          accept.data.error ||
          accept.res.status,
      ),
    );

    await json("/api/drivers/jobs", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "start", bookingId }),
    });
    await json("/api/drivers/jobs", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "arrive", bookingId }),
    });

    const bad = await json("/api/drivers/jobs", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "complete", bookingId }),
    });
    gate(
      "flow.otp_gate",
      "blocker",
      "OTP required to complete",
      bad.res.status === 400,
      String(bad.res.status),
    );

    const ok = await json("/api/drivers/jobs", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "complete", bookingId, otp }),
    });
    gate(
      "flow.complete",
      "blocker",
      "OTP complete → COMPLETED",
      ok.res.ok &&
        (ok.data.booking as { status?: string })?.status === "COMPLETED",
      String(
        (ok.data.booking as { status?: string })?.status ||
          ok.data.error ||
          ok.res.status,
      ),
    );
  }

  // ── Merchant commerce path ───────────────────────────────
  console.log("\n5) Merchant commerce path");
  const merchEmail = `pilot.store+${stamp}@nowww.local`;
  let merchId = "";
  /** The store record an operator approves, as distinct from the login. */
  let merchVendorId = "";
  const asMerchant = () => ({ "X-Nowww-User-Id": merchId, "X-Nowww-Email": merchEmail });
  {
    const { res, data } = await json("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Pilot Store",
        email: merchEmail,
        phone: `+2783${String(stamp).slice(-7)}`,
        role: "VENDOR",
        businessName: `Pilot Liquor ${stamp}`,
        services: ["LIQUOR", "GROCERY"],
        city: "Port Shepstone",
      }),
    });
    merchId = (data.user as { id?: string })?.id || "";
    merchVendorId = (data.vendor as { id?: string } | null)?.id || "";
    gate(
      "merch.register",
      "blocker",
      "Register merchant",
      res.ok && Boolean(merchId),
      res.ok ? merchId.slice(0, 10) : String(data.error || res.status),
    );
  }

  /**
   * The merchant chain -- approve, stock, order, pay, accept -- is Gate A in
   * docs/PILOT.md, and until now this script could not reach any of it. It
   * looked for products at `/api/vendors/<id>/products`, a route that does not
   * exist, so it always found none and skipped the order; and a merchant it
   * had never approved could not have sold anything anyway.
   *
   * Now it does what an operator and a merchant do. The operator approves the
   * store, with the documents override, because this merchant is a fixture
   * with no documents by construction -- the reason recorded on it says so,
   * and the document gates in section 7 exclude this check's own accounts.
   * The merchant then loads one product through the catalogue import, named
   * so that nobody could take it for real stock.
   */
  let merchApproved = false;
  if (merchVendorId) {
    const approved = await json("/api/admin/approvals", {
      method: "POST",
      headers: { "X-Nowww-User-Id": "pilot-operator", "X-Nowww-Email": adminEmail },
      body: JSON.stringify({
        actor: "MERCHANT",
        id: merchVendorId,
        action: "approve",
        override: true,
        note: "Pilot readiness check: a fixture merchant, created with no documents",
      }),
    });
    const operatorUnavailable = approved.res.status === 401 || approved.res.status === 403;
    merchApproved = approved.res.ok;
    gate(
      "merch.approve",
      operatorUnavailable ? "skipped" : "blocker",
      "Merchant is approved before selling",
      approved.res.ok,
      approved.res.ok
        ? "approved"
        : operatorUnavailable
          ? `${approved.res.status} — operator auth unavailable in this environment`
          : String((approved.data as { error?: string }).error || approved.res.status),
    );
  }

  let productId = "";
  if (merchApproved) {
    const imported = await fetch(`${base}/api/vendors/products/import`, {
      method: "POST",
      headers: { ...asMerchant(), "Content-Type": "text/csv" },
      body: "name,price,category,available,description\n"
        + "Pilot readiness fixture - not for sale,25.00,Grocery,true,Created by scripts/pilot-ready.ts\n",
    });
    const own = await json("/api/vendors/products", { headers: asMerchant() });
    const products = ((own.data as { products?: Array<{ id?: string; name?: string }> }).products) || [];
    productId = products.find((p) => p.name?.startsWith("Pilot readiness fixture"))?.id || "";
    gate(
      "merch.catalogue",
      "blocker",
      "Merchant can load a catalogue",
      imported.ok && Boolean(productId),
      productId ? "1 product imported" : `import ${imported.status}, ${products.length} products listed`,
    );
  }

  /**
   * The order itself cannot be placed from here, and that is the storefront
   * working. lib/agent-commerce.ts hides every store whose name begins
   * "e2e", "smoke" or "pilot", so that a fixture created by a script can never
   * be sold to a real customer -- and this script's store is "Pilot ...".
   * Renaming it to get past the rule would defeat the rule on exactly the
   * occasion it matters, since this script can be pointed at a real
   * environment with E2E_ALLOW_REMOTE. Measured: approved, stocked, quoted,
   * and refused with "A product is no longer available".
   *
   * The journey from paid order to delivered is exercised against a real
   * database by `npm run verify:lifecycle`, and the collection path by
   * tests/collection-flow.mts. The first real order in docs/PILOT.md is the
   * check that no script can stand in for.
   */
  const orderId = "";
  gate(
    "merch.order",
    "skipped",
    "Catalogue order from a reviewed quote",
    false,
    productId
      ? "fixture stores are hidden from the storefront by design; run verify:lifecycle, then the first real order"
      : merchApproved
        ? "the fixture product was not created"
        : "not evaluated: the merchant could not be approved here",
  );

  /**
   * Gated, and paid as the customer. This call was anonymous and its result
   * was never read, so it was refused in silence -- and a merchant can only
   * accept a paid order, so `merch.ack` below then failed as though the
   * merchant portal were broken.
   */
  if (orderId) {
    const { res, data } = await json("/api/checkout", {
      method: "POST",
      headers: asCustomer,
      body: JSON.stringify({ bookingId: orderId, provider: "demo" }),
    });
    gate(
      "merch.pay",
      "blocker",
      "Demo payment settles for a catalogue order",
      res.ok && data.mode === "demo",
      String(data.mode || data.error || res.status),
    );
  }

  if (orderId && merchId) {
    const { res, data } = await json("/api/vendors/orders/ack", {
      method: "POST",
      headers: {
        "X-Nowww-User-Id": merchId,
        "X-Nowww-Email": merchEmail,
      },
      body: JSON.stringify({ bookingId: orderId }),
    });
    gate(
      "merch.ack",
      "blocker",
      "Merchant Accept & prepare",
      res.ok,
      String(data.message || data.error || res.status),
    );
  }

  // ── Notifications ────────────────────────────────────────
  console.log("\n6) Live notifications fanout");
  /**
   * Nothing was ordered, so there is nothing to have been notified about.
   * These three gates read n=0 and called it a broken fanout, when the truth
   * was that the two gates above them had never created anything -- one stale
   * call showing up three more times as somebody else's fault.
   */
  const anythingHappened = Boolean(bookingId || orderId);
  if (customerId) {
    const { res, data } = await json("/api/notifications?take=15", {
      headers: { "X-Nowww-User-Id": customerId, "X-Nowww-Email": email },
    });
    const list = (data.notifications as Array<{ type: string }>) || [];
    const types = new Set(list.map((n) => n.type));
    gate(
      "notify.customer",
      anythingHappened ? "blocker" : "skipped",
      "Customer receives live alerts",
      res.ok && list.length > 0,
      `n=${list.length} types=${[...types].slice(0, 6).join(",")}`,
    );
  }
  if (driverId) {
    const { res, data } = await json("/api/notifications?take=15", {
      headers: {
        "X-Nowww-User-Id": driverId,
        "X-Nowww-Email": driverEmail,
      },
    });
    const list = (data.notifications as Array<{ type: string }>) || [];
    const jobish = list.some((n) =>
      ["JOB_REQUEST", "JOB_PAID", "JOB_ACCEPTED", "JOB_COMPLETED"].includes(
        n.type,
      ),
    );
    gate(
      "notify.general",
      anythingHappened ? "blocker" : "skipped",
      "General receives job alerts",
      res.ok && jobish,
      `n=${list.length} jobish=${jobish}`,
    );
  }
  if (merchId) {
    const { res, data } = await json("/api/notifications?take=15", {
      headers: {
        "X-Nowww-User-Id": merchId,
        "X-Nowww-Email": merchEmail,
      },
    });
    const list = (data.notifications as Array<{ type: string }>) || [];
    const orderish = list.some(
      (n) =>
        n.type === "ORDER_PLACED" ||
        n.type === "ORDER_PAID" ||
        n.type.startsWith("MERCHANT_"),
    );
    gate(
      "notify.merchant",
      anythingHappened ? "blocker" : "skipped",
      "Merchant receives order alerts",
      res.ok && orderish,
      `n=${list.length} orderish=${orderish}`,
    );
  }

  // ── DB optional ──────────────────────────────────────────
  /**
   * Gated on a database, not on a ride. This section was guarded by
   * `bookingId` as well, so wherever the ride step was skipped -- every
   * environment without a Mapbox token -- the stuck-payout blocker and both
   * identity-document gates silently disappeared, none of which involve a
   * ride, and the log blamed a missing DATABASE_URL that was in fact set.
   */
  if (process.env.DATABASE_URL) {
    console.log("\n7) Database integrity");
    const adapter = new PrismaPg({
      connectionString: process.env.DATABASE_URL,
    });
    const prisma = new PrismaClient({ adapter });
    try {
      const b = bookingId ? await prisma.booking.findUnique({ where: { id: bookingId } }) : null;
      gate(
        "db.ride",
        bookingId ? "blocker" : "skipped",
        "DB ride COMPLETED + PAID + OTP verified",
        Boolean(
          b &&
            b.status === "COMPLETED" &&
            b.paymentStatus === "PAID" &&
            b.otpVerified,
        ),
        b
          ? `${b.status}/${b.paymentStatus}/otp=${b.otpVerified}`
          : bookingId ? "missing" : "no ride was created above, so there is none to read",
      );
      if (orderId) {
        const o = await prisma.booking.findUnique({ where: { id: orderId } });
        gate(
          "db.order",
          "pilot",
          "DB liquor order paid",
          Boolean(o && o.paymentStatus === "PAID"),
          o ? `${o.status}/${o.paymentStatus}` : "missing",
        );
      }
      /**
       * Approved, and not made by this script. The gate read
       * `onlineDrivers >= 0`, which no count can fail, and `vendors >= 1`,
       * which the merchant this script registers in section 5 satisfies on
       * its own -- so it passed on an empty network. The accounts this tool
       * creates are all `pilot.*@nowww.local`, and they are what is excluded.
       */
      const notThisCheck = { user: { NOT: { email: { startsWith: "pilot.", endsWith: "@nowww.local" } } } };
      const approvedGenerals = await prisma.driver.count({
        where: { approvalStatus: "APPROVED", ...notThisCheck },
      });
      const approvedMerchants = await prisma.vendor.count({
        where: { approvalStatus: "APPROVED", ...notThisCheck },
      });
      gate(
        "db.network",
        "pilot",
        "Network has approved Generals and merchants",
        approvedGenerals >= 1 && approvedMerchants >= 1,
        `approved Generals=${approvedGenerals} merchants=${approvedMerchants}, excluding this check's own accounts`,
      );

      /**
       * Onboarding and payouts, which this gate did not know existed.
       *
       * It had 33 gates covering the customer, driver and merchant journeys,
       * payments, notifications and security -- and none about documents or
       * money going out. Passing it therefore said nothing about the thing
       * being launched.
       */
      const approvedNeedingDocuments = await prisma.driver.count({
        where: {
          approvalStatus: "APPROVED",
          user: { documents: { none: { kind: "id" } }, NOT: notThisCheck.user.NOT },
        },
      });
      gate(
        "docs.approved_have_evidence",
        "pilot",
        "No approved General was let through with no identity document",
        approvedNeedingDocuments === 0,
        `${approvedNeedingDocuments} approved without an uploaded ID`,
      );

      // An override is legitimate and deliberate, and it must never be silent.
      // This surfaces the count so a pilot is not quietly running on them.
      const overridden = await prisma.driver.count({
        where: { approvalNote: { startsWith: "APPROVED WITHOUT DOCUMENTS" }, ...notThisCheck },
      });
      gate(
        "docs.overrides_visible",
        "nice",
        "No approval was pushed through without documents",
        overridden === 0,
        `${overridden} approved with a recorded override`,
      );

      // A transfer nobody resolved holds a merchant's money and cannot be sent
      // again. The sweep chases these; a backlog means the sweep is not running.
      const stuckPayouts = await prisma.payout.count({
        where: { status: "PENDING", createdAt: { lt: new Date(Date.now() - 60 * 60_000) } },
      });
      gate(
        "payouts.none_stuck",
        "blocker",
        "No payout has been in flight for over an hour",
        stuckPayouts === 0,
        `${stuckPayouts} pending for more than an hour — the recovery sweep may not be running`,
      );
    } finally {
      await prisma.$disconnect();
    }
  } else {
    console.log("\n7) Database integrity skipped (no DATABASE_URL)");
  }

  // ── Score ────────────────────────────────────────────────
  console.log("\n═══ FIXTURE ENGINEERING SCORECARD ═══\n");

  const skipped = gates.filter((g) => g.category === "skipped");
  const blockers = gates.filter((g) => g.category === "blocker");
  const pilot = gates.filter((g) => g.category === "pilot");
  const nice = gates.filter((g) => g.category === "nice");

  const bPass = blockers.filter((g) => g.ok).length;
  const pPass = pilot.filter((g) => g.ok).length;
  const nPass = nice.filter((g) => g.ok).length;

  const bFail = blockers.filter((g) => !g.ok);
  const pFail = pilot.filter((g) => !g.ok);

  console.log(
    `Blockers:  ${bPass}/${blockers.length}  ${bFail.length ? "← MUST FIX" : "CHECKS PASSED"}`,
  );
  console.log(`Pilot:     ${pPass}/${pilot.length}`);
  console.log(`Nice:      ${nPass}/${nice.length}`);

  if (bFail.length) {
    console.log("\nBlocking failures:");
    for (const g of bFail) console.log(`  ✗ ${g.title}: ${g.detail}`);
  }
  if (pFail.length) {
    console.log("\nAdditional fixture gaps (require operational assessment):");
    for (const g of pFail) console.log(`  ○ ${g.title}: ${g.detail}`);
  }

  const engineeringChecksPassed = bFail.length === 0;
  const allEvaluatedChecksPassed = engineeringChecksPassed && pFail.length === 0 && gaps.length === 0 && skipped.length === 0;

    if (skipped.length) {
    console.log("\nCould not be evaluated here (neither passed nor failed):");
    for (const g of skipped) console.log(`  — ${g.title}: ${g.detail}`);
    console.log("  These need an environment that can answer them. They are not product faults,");
    console.log("  and they are not evidence that anything works either.");
  }

console.log("\n─── VERDICT ───");
  if (engineeringChecksPassed) {
    console.log("FIXTURE REHEARSAL: CHECKS_PASSED_UAT_REQUIRED");
  } else {
    console.log("FIXTURE REHEARSAL: BLOCKED");
  }

  console.log(
    allEvaluatedChecksPassed
      ? "All fixture gates were evaluated without reported gaps."
      : "Some fixture gates failed, were skipped or reported gaps; inspect the scorecard.",
  );
  console.log("RELEASE: NOT CERTIFIED. Synthetic actors and demo settlement cannot establish merchant operations, provider receipts, device delivery, pilot readiness or TRL. Use the current evidence dossier and independent review.");

  console.log(`\nKnown residual gaps from /api/health:`);
  for (const g of gaps.length ? gaps : ["(none critical)"]) {
    console.log(`  · ${g}`);
  }

  console.log(`
Illustrative operating steps (not a release approval):
  1. Invite 5–15 merchants → /onboard/merchant
  2. Recruit 10–25 Generals → /onboard/driver → Go online
  3. Soft-launch customers → /join or /agent (Noah)
  4. Ops desk watches /admin (ADMIN_EMAILS only)
  5. Use WhatsApp/phone backup while SMS/FCM not live
  6. Liquor/cannabis: age-gate + licence checklist (attestations)
`);

  process.exit(engineeringChecksPassed ? 0 : 1);
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
