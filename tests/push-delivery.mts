import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync } from "node:crypto";
import { runInNewContext } from "node:vm";

// Isolated: no database, no push service. Proves that a notification is only
// "delivered" when a device actually accepted it, that a dead device is retired
// rather than retried forever, and that a temporary outage is retried.
Object.assign(process.env, { NODE_ENV: "test" });

const { privateKey } = generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
Object.assign(process.env, {
  VAPID_PRIVATE_KEY: privateKey as string,
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: "BJxc-test-public-key",
  VAPID_SUBJECT: "ops@nowww.invalid",
});

type Row = Record<string, unknown>;

let devices: Row[];
let deliveries: Row[];
let notifications: Row[];
let offers: Row[];
let responses: Array<{ status: number; body?: unknown }>;
let beforeClaim: (() => void) | undefined;
let duringOfferRead: (() => void) | undefined;
let duringSend: (() => void) | undefined;
let requests: Array<{ url: string; headers: Record<string, string>; body?: string }>;
let driver: Row;
let currentBooking: Row | null;

function reset() {
  beforeClaim = undefined; duringSend = undefined; duringOfferRead = undefined;
  devices = [
    { id: "web1", userId: "customer", platform: "WEB", token: "https://fcm.googleapis.com/endpoint-1", enabled: true, revokedAt: null, failureCount: 0 },
    { id: "phone1", userId: "customer", platform: "ANDROID", token: "ExponentPushToken[abc123]", enabled: true, revokedAt: null, failureCount: 0 },
  ];
  deliveries = [];
  notifications = [{ id: "n1", userId: "customer", title: "General assigned", body: "On the way", type: "DRIVER_ASSIGNED", data: { href: "/orders" } }];
  offers = [];
  responses = [];
  requests = [];
  driver = {
    approvalStatus: "APPROVED", status: "ONLINE", currentLat: -30.2, currentLng: 30.8,
    locationUpdatedAt: new Date(), locationAccuracy: 10, bookings: [], user: { documents: [] },
  };
  currentBooking = { type: "GROCERY", fulfillment: "delivery", pickup: { lat: -30.2, lng: 30.8 }, dropoff: { lat: -30.21, lng: 30.81 }, aiAgentLog: { testMode: true }, status: "PENDING", paymentStatus: "PAID", dispatchReady: true, driverId: null };
}
reset();

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") {
      return (value as Row[]).some((clause) => matches(row, clause));
    }
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const op = value as Row;
      if ("in" in op) return (op.in as unknown[]).includes(row[key]);
      if ("lte" in op) return row[key] !== null && (row[key] as Date) <= (op.lte as Date);
      if ("gte" in op) return row[key] !== null && (row[key] as Date) >= (op.gte as Date);
      return true;
    }
    if (value instanceof Date) return row[key] instanceof Date && (row[key] as Date).getTime() === value.getTime();
    return row[key] === value;
  });
}

Object.assign(globalThis, {
  prisma: {
    booking: { findUnique: async ({ select }: { select: Row }) => {
      assert.deepEqual(Object.keys(select).sort(), ["aiAgentLog", "dispatchReady", "driverId", "dropoff", "fulfillment", "paymentStatus", "pickup", "status", "type"].sort(), "Delayed push reads only internal dispatch eligibility fields, without customer identities or codes");
      return structuredClone(currentBooking);
    } },
    driver: { findUnique: async () => structuredClone(driver) },
    dispatchOffer: {
      findFirst: async ({ where }: { where: Row }) => {
        duringOfferRead?.(); duringOfferRead = undefined;
        return offers.find(offer => matches(offer, where) &&
          (offer.driver as Row).userId === (where.driver as Row).userId &&
          matches(offer.booking as Row, where.booking as Row)) ?? null;
      },
    },
    pushDevice: {
      findUnique: async ({ where }: { where: Row }) => structuredClone(devices.find(d => matches(d, where)) ?? null),
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const rows = devices.filter(d => matches(d, where));
        for (const row of rows) for (const [k,v] of Object.entries(data)) row[k] = v && typeof v === 'object' && 'increment' in v ? Number(row[k]) + Number((v as Row).increment) : v;
        return {count: rows.length};
      },
      findMany: async ({ where }: { where: Row }) => devices.filter((d) => matches(d, where)),
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = devices.find((d) => d.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
      count: async () => devices.filter((d) => d.enabled && !d.revokedAt).length,
    },
    notificationDelivery: {
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        beforeClaim?.(); beforeClaim = undefined;
        const rows = deliveries.filter(d => matches(d, where));
        rows.forEach(row => Object.assign(row, data));
        return { count: rows.length };
      },
      createMany: async ({ data }: { data: Row[] }) => {
        deliveries.push(...data.map((d, i) => ({ id: `d${deliveries.length + i}`, attempts: 0, ...d })));
        return { count: data.length };
      },
      findMany: async ({ where, take }: { where: Row; take?: number }) =>
        deliveries
          .filter((d) => matches(d, where))
          .slice(0, take ?? 50)
          .map((d) => ({
            ...d,
            notification: notifications.find((n) => n.id === d.notificationId) ?? null,
            device: structuredClone(devices.find((dev) => dev.id === d.deviceId) ?? null),
          })),
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = deliveries.find((d) => d.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
      count: async ({ where }: { where: Row }) => deliveries.filter((d) => matches(d, where)).length,
      findFirst: async ({ where }: { where: Row }) =>
        deliveries
          .filter((d) => matches(d, where))
          .sort((a, b) => Number(a.createdAt ?? 0) - Number(b.createdAt ?? 0))[0] ?? null,
    },
  },
});

// Stand in for both push services. Each call takes the next queued response.
const realFetch = globalThis.fetch;
Object.assign(globalThis, {
  fetch: async (url: string | URL | Request, init?: RequestInit) => {
    const href = typeof url === "string" ? url : url instanceof URL ? url.href : url.url;
    requests.push({
      url: href,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    duringSend?.(); duringSend = undefined;
    const next = responses.shift() ?? { status: 201 };
    return new Response(next.body === undefined ? null : JSON.stringify(next.body), { status: next.status });
  },
});

const queue = await import("../lib/push/queue");
const transports = await import("../lib/push/transports");
const vapid = await import("../lib/push/vapid");
const pushWorker = await import("../app/push-worker.js/route");

function jobOffer(expiresAt = new Date(Date.now() + 45_000)) {
  notifications[0].type = "JOB_OFFER";
  notifications[0].data = { bookingId: "job1", expiresAt: expiresAt.toISOString() };
  offers = [{
    id: "offer1", bookingId: "job1", status: "OFFERED", expiresAt,
    driver: { userId: "customer" },
    booking: { status: "PENDING", paymentStatus: "PAID", dispatchReady: true, driverId: null, fulfillment: "delivery" },
  }];
}

test("a notification is queued to every live device, on the right channel", async () => {
  reset();
  const queued = await queue.queueNotificationDelivery("n1", "customer");
  assert.equal(queued, 2);
  assert.deepEqual(deliveries.map((d) => d.channel).sort(), ["EXPO_PUSH", "WEB_PUSH"]);
  assert.equal(deliveries.every((d) => d.status === "PENDING"), true);
});

test("a revoked device is not queued", async () => {
  reset();
  devices[0].revokedAt = new Date();
  devices[0].enabled = false;
  const queued = await queue.queueNotificationDelivery("n1", "customer");
  assert.equal(queued, 1);
  assert.equal(deliveries[0].channel, "EXPO_PUSH");
});

test("a web push carries VAPID authorisation and no payload", async () => {
  reset();
  await queue.queueNotificationDelivery("n1", "customer");
  deliveries = deliveries.filter((d) => d.channel === "WEB_PUSH");
  responses = [{ status: 201 }];

  const result = await queue.flushDeliveries();
  assert.equal(result.sent, 1);
  assert.equal(requests[0].url, "https://fcm.googleapis.com/endpoint-1");
  assert.match(requests[0].headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/);
  assert.equal(requests[0].body, undefined, "the content never passes through the push service");
  assert.equal(deliveries[0].status, "SENT");
  assert.ok(deliveries[0].deliveredAt);
});

test("an Expo push carries the headline and nothing sensitive", async () => {
  reset();
  await queue.queueNotificationDelivery("n1", "customer");
  deliveries = deliveries.filter((d) => d.channel === "EXPO_PUSH");
  responses = [{ status: 200, body: { data: { status: "ok" } } }];

  await queue.flushDeliveries();
  const payload = JSON.parse(requests[0].body!)[0];
  assert.equal(payload.to, "ExponentPushToken[abc123]");
  // Fixed and generic: the provider and the lock screen get no name, amount,
  // address or code, whatever the notification was about.
  assert.equal(payload.title, "nowww");
  assert.equal(payload.body, "Open nowww to review your update.");
  assert.equal(deliveries[0].status, "SENT");
});

test("expiry and Android channel follow what the notification is for", async () => {
  // One TTL for everything was wrong for something. An offer lapses in well under
  // a minute, so delivering it late is worse than not delivering it. A message is
  // the opposite: someone is at a door waiting, and a phone that was in a tunnel
  // for three minutes must still get it.
  assert.deepEqual(transports.pushPolicyFor("JOB_REQUEST"), { ttl: 120, channelId: "offers" });
  assert.deepEqual(transports.pushPolicyFor("CHAT_MESSAGE"), { ttl: 3600, channelId: "messages" });
  assert.deepEqual(transports.pushPolicyFor("DRIVER_ASSIGNED"), { ttl: 3600, channelId: "updates" });

  reset();
  notifications = [{
    id: "n1", userId: "customer", title: "New message",
    body: "Thandi sent a message about your NOWWW order.", type: "CHAT_MESSAGE",
    data: { conversationId: "conv1", href: "/chat/conv1" },
  }];
  await queue.queueNotificationDelivery("n1", "customer");
  deliveries = deliveries.filter((d) => d.channel === "EXPO_PUSH");
  responses = [{ status: 200, body: { data: { status: "ok" } } }];

  await queue.flushDeliveries();
  const payload = JSON.parse(requests[0].body!)[0];
  assert.equal(payload.ttl, 3600);
  // Android drops a notification whose channel the app never created, so the
  // name the server sends has to be one mobile/src/push.ts registers.
  assert.equal(payload.channelId, "messages");

  // Expiry and channel are the only things about this notification that reach the
  // provider. Not the message, not who sent it, and not which conversation it
  // belongs to — the app fetches all of that over its own authenticated session.
  const serialised = JSON.stringify(payload);
  assert.equal(serialised.includes("gate"), false);
  assert.equal(serialised.includes("Thandi"), false);
  assert.equal(serialised.includes("conv1"), false);
});

test("a gone subscription retires the device instead of retrying", async () => {
  reset();
  await queue.queueNotificationDelivery("n1", "customer");
  deliveries = deliveries.filter((d) => d.channel === "WEB_PUSH");
  responses = [{ status: 410 }];

  const result = await queue.flushDeliveries();
  assert.equal(result.deviceGone, 1);
  assert.equal(deliveries[0].status, "ABANDONED");
  assert.equal(devices[0].enabled, false);
  assert.ok(devices[0].revokedAt);
});

test("an uninstalled app retires the device", async () => {
  reset();
  await queue.queueNotificationDelivery("n1", "customer");
  deliveries = deliveries.filter((d) => d.channel === "EXPO_PUSH");
  responses = [{ status: 200, body: { data: { status: "error", message: "not registered", details: { error: "DeviceNotRegistered" } } } }];

  await queue.flushDeliveries();
  assert.equal(devices[1].enabled, false);
  assert.equal(deliveries[0].status, "ABANDONED");
});

test("a push service outage is retried on a backoff, not abandoned", async () => {
  reset();
  await queue.queueNotificationDelivery("n1", "customer");
  deliveries = deliveries.filter((d) => d.channel === "WEB_PUSH");
  responses = [{ status: 503 }];

  await queue.flushDeliveries();
  assert.equal(deliveries[0].status, "FAILED");
  assert.equal(deliveries[0].attempts, 1);
  assert.ok((deliveries[0].nextAttemptAt as Date) > new Date(), "it waits before trying again");
  assert.equal(devices[0].enabled, true, "the device is still good");
});

test("retries give up eventually so nothing is retried forever", async () => {
  reset();
  await queue.queueNotificationDelivery("n1", "customer");
  deliveries = deliveries.filter((d) => d.channel === "WEB_PUSH");
  deliveries[0].attempts = 4;
  responses = [{ status: 503 }];

  const result = await queue.flushDeliveries();
  assert.equal(result.abandoned, 1);
  assert.equal(deliveries[0].status, "ABANDONED");
  assert.equal(deliveries[0].nextAttemptAt, null);
});

test("a success clears an intermittent device's failure run", async () => {
  reset();
  devices[0].failureCount = 3;
  await queue.queueNotificationDelivery("n1", "customer");
  deliveries = deliveries.filter((d) => d.channel === "WEB_PUSH");
  responses = [{ status: 201 }];

  await queue.flushDeliveries();
  assert.equal(devices[0].failureCount, 0);
  assert.equal(devices[0].enabled, true);
});

test("the backoff grows and is capped", () => {
  assert.equal(queue.backoffMs(1), 60_000);
  assert.equal(queue.backoffMs(2), 120_000);
  assert.equal(queue.backoffMs(5), 960_000);
  assert.equal(queue.backoffMs(50), 960_000, "capped rather than growing without limit");
});

test("a delivery whose device vanished is abandoned, not left pending", async () => {
  reset();
  await queue.queueNotificationDelivery("n1", "customer");
  beforeClaim = undefined; duringSend = undefined;
  devices = [];
  const result = await queue.flushDeliveries();
  assert.equal(result.abandoned, 2);
  assert.equal(deliveries.every((d) => d.status === "ABANDONED"), true);
});

test("a mismatched token fails permanently rather than being retried", async () => {
  const verdict = await transports.sendExpoPush("https://not-an-expo-token", { title: "x", body: "y" });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.retryable, false);
  assert.equal(verdict.deviceGone, false);
});

test("web push refuses to send when it is not configured", async () => {
  const original = process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  const verdict = await transports.sendWebPush("https://fcm.googleapis.com/endpoint-1");
  assert.equal(verdict.ok, false);
  assert.equal(verdict.retryable, false, "a missing key is not a temporary outage");
  process.env.VAPID_PRIVATE_KEY = original;
});

test("the VAPID token is scoped to the push service it was minted for", () => {
  const token = vapid.vapidToken("https://fcm.googleapis.com/endpoint-1");
  const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
  assert.equal(claims.aud, "https://fcm.googleapis.com", "a token cannot be replayed at another service");
  assert.equal(claims.sub, "mailto:ops@nowww.invalid");
  assert.ok(claims.exp > Math.floor(Date.now() / 1000));
  assert.ok(claims.exp <= Math.floor(Date.now() / 1000) + 24 * 60 * 60, "within the spec limit");

  const header = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString());
  assert.equal(header.alg, "ES256");
  // Raw r||s, 32 bytes each. A DER signature here would be rejected by every
  // push service, and the failure would look like a service outage.
  assert.equal(Buffer.from(token.split(".")[2], "base64url").length, 64);
});

test("an endpoint fingerprint is stable and does not leak the endpoint", () => {
  const a = vapid.endpointFingerprint("https://fcm.googleapis.com/endpoint-1");
  assert.equal(a, vapid.endpointFingerprint("https://fcm.googleapis.com/endpoint-1"));
  assert.notEqual(a, vapid.endpointFingerprint("https://fcm.googleapis.com/endpoint-2"));
  assert.equal(a.includes("endpoint"), false);
});

test("delivery health counts what an operator needs", async () => {
  reset();
  await queue.queueNotificationDelivery("n1", "customer");
  deliveries[0].status = "SENT";
  deliveries[0].deliveredAt = new Date();
  deliveries[1].status = "FAILED";

  const health = await queue.deliveryHealth();
  assert.equal(health.activeDevices, 2);
  assert.equal(health.failed, 1);
  assert.equal(health.sentLast24h, 1);
  assert.equal(health.webPushConfigured, true);
});

// The worst push failure is the silent one: the queue fills, every row stays
// PENDING, no error is raised anywhere, and the first anyone hears of it is a
// driver who never got an offer. A due delivery that nobody has collected is
// the only evidence of it, so health has to report it.
test("a queue nobody is collecting is reported as a stalled worker", async () => {
  reset();
  const now = new Date();
  await queue.queueNotificationDelivery("n1", "customer");
  // nextAttemptAt as well as createdAt. queueNotificationDelivery stamps
  // nextAttemptAt with its own `new Date()`, which is captured after this
  // test's `now`; if the clock ticks in between, the row reads as scheduled
  // for the future, deliveryHealth filters it out as not yet due, and the
  // assertion below fails for a reason that has nothing to do with stalling.
  // That was an intermittent failure in the full suite — roughly one run in
  // three — and deterministic once a five millisecond gap was forced.
  const queuedAt = new Date(now.getTime() - 20 * 60_000);
  for (const row of deliveries) {
    row.createdAt = queuedAt;
    row.nextAttemptAt = queuedAt;
  }

  const stalled = await queue.deliveryHealth(now);
  assert.equal(stalled.workerStalled, true);
  assert.equal(stalled.oldestDueAgeSeconds, 1200);

  // A worker that is running keeps the backlog young, and says so.
  const recently = new Date(now.getTime() - 30_000);
  for (const row of deliveries) {
    row.createdAt = recently;
    row.nextAttemptAt = recently;
  }
  assert.equal((await queue.deliveryHealth(now)).workerStalled, false);

  // Nothing queued is not a stall.
  deliveries.length = 0;
  const empty = await queue.deliveryHealth(now);
  assert.equal(empty.oldestDueAgeSeconds, null);
  assert.equal(empty.workerStalled, false);
});

// A delivery serving its retry backoff is working exactly as designed. Counting
// it as a stall would cry wolf on every transient provider failure.
test("a delivery waiting out its backoff is not a stalled worker", async () => {
  reset();
  const now = new Date();
  await queue.queueNotificationDelivery("n1", "customer");
  for (const row of deliveries) {
    row.status = "FAILED";
    row.attempts = 2;
    row.createdAt = new Date(now.getTime() - 60 * 60_000);
    row.nextAttemptAt = new Date(now.getTime() + 4 * 60_000);
  }

  const health = await queue.deliveryHealth(now);
  assert.equal(health.oldestDueAgeSeconds, null);
  assert.equal(health.workerStalled, false);
});

test.after(() => {
  Object.assign(globalThis, { fetch: realFetch });
});


test("revoked devices cannot receive already queued messages", async () => {
  reset(); await queue.queueNotificationDelivery("n1", "customer");
  devices.forEach(d => { d.enabled = false; d.revokedAt = new Date(); });
  await queue.flushDeliveries();
  assert.equal(requests.length, 0);
  assert.ok(deliveries.every(d => d.status === "ABANDONED"));
});

test("account changes cannot deliver a previous user's queued alerts", async () => {
  reset(); await queue.queueNotificationDelivery("n1", "customer");
  devices.forEach(d => { d.userId = "someone-else"; });
  await queue.flushDeliveries();
  assert.equal(requests.length, 0);
});

test("overlapping workers claim each delivery once", async () => {
  reset(); await queue.queueNotificationDelivery("n1", "customer");
  responses = [{ status: 201 }, { status: 200, body: { data: [{ status: "ok" }] } }];
  await Promise.all([queue.flushDeliveries(), queue.flushDeliveries()]);
  assert.equal(requests.length, 2);
});

test("web push rejects arbitrary internal and external destinations", async () => {
  reset();
  for (const url of ["https://127.0.0.1/admin", "https://example.com", "https://fcm.googleapis.com.evil.test", "https://fcm.googleapis.com:8443/test"]) {
    assert.equal((await transports.sendWebPush(url)).retryable, false);
  }
  assert.equal(requests.length, 0);
});


test("Expo never forwards secrets from titles, body or arbitrary data", async () => {
  reset();
  responses = [{ status: 200, body: { data: { status: "ok" } } }];
  await transports.sendExpoPush("ExponentPushToken[abc123]", { title: "Alice at 12 Main Street", body: "OTP 123456, paid R500", data: { otp: "123456", address: "12 Main Street" } });
  const payload = JSON.parse(requests[0].body!)[0];
  assert.equal(payload.title, "nowww");
  assert.equal(payload.body, "Open nowww to review your update.");
  assert.deepEqual(payload.data, { type: "NOTIFICATION_UPDATE", href: "/notifications" });
});

test("ownership changed after selecting the batch is checked before send", async () => {
  reset(); await queue.queueNotificationDelivery("n1", "customer");
  beforeClaim = () => { devices.forEach(d => { d.userId = "new-owner"; }); };
  await queue.flushDeliveries();
  assert.equal(requests.length, 0);
  assert.ok(deliveries.every(d => d.status === "ABANDONED"));
});

test("late failure cannot revoke a device reassigned while sending", async () => {
  reset(); await queue.queueNotificationDelivery("n1", "customer");
  deliveries = deliveries.filter(d => d.channel === "WEB_PUSH");
  duringSend = () => { devices[0].userId = "new-owner"; };
  responses = [{ status: 410 }];
  await queue.flushDeliveries();
  assert.equal(devices[0].enabled, true);
  assert.equal(devices[0].failureCount, 0);
});

test("an expired worker cannot settle a successor lease", async () => {
  reset(); await queue.queueNotificationDelivery("n1", "customer");
  deliveries = deliveries.filter(d => d.channel === "WEB_PUSH");
  duringSend = () => { deliveries[0].nextAttemptAt = new Date(Date.now() + 120_000); };
  responses = [{ status: 201 }];
  const summary = await queue.flushDeliveries();
  assert.equal(summary.sent, 0);
  assert.equal(deliveries[0].status, "PENDING");
});

test("provider outages never disable an otherwise live device", async () => {
  reset(); devices[0].failureCount = 20;
  await queue.queueNotificationDelivery("n1", "customer");
  deliveries = deliveries.filter(d => d.channel === "WEB_PUSH");
  responses = [{ status: 503 }];
  await queue.flushDeliveries();
  assert.equal(devices[0].enabled, true);
  assert.equal(devices[0].failureCount, 21);
});

test("expired job offers are abandoned before either transport is called", async () => {
  reset(); jobOffer(new Date(Date.now() - 60_000));
  await queue.queueNotificationDelivery("n1", "customer");
  const result = await queue.flushDeliveries();
  assert.equal(requests.length, 0);
  assert.equal(result.abandoned, 2);
  assert.ok(deliveries.every(d => d.status === "ABANDONED" && d.nextAttemptAt === null));
  assert.ok(devices.every(d => d.enabled && d.failureCount === 0), "An expired job is not a failed device");
});

test("a queued offer or job request cannot alert a driver whose document was rejected or expired", async () => {
  for (const type of ["JOB_OFFER", "JOB_REQUEST"]) {
    for (const expiryDecision of ["VERIFIED", "REJECTED"]) {
      reset(); jobOffer(); notifications[0].type = type;
      await queue.queueNotificationDelivery("n1", "customer");
      // Review changed after the durable alert was queued but before sending.
      (driver.user as Row).documents = [{ id: "old-license", kind: "license", uploadedAt: new Date("2020-01-01"),
        declaredExpiryDate: "2021-01-01", verifiedExpiryDate: "2021-01-01", expiryDecision, expiryReviewedAt: new Date() }];
      const summary = await queue.flushDeliveries();
      assert.equal(summary.abandoned, 2);
      assert.equal(requests.length, 0);
      assert.ok(deliveries.every(row => row.status === "ABANDONED" && /no longer eligible/.test(String(row.lastError))));
      assert.ok(devices.every(device => device.enabled && device.failureCount === 0));
    }
  }
});

test("delayed merchant offer and request pushes recheck current coverage and General position before sending", async () => {
  const original = { area: process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON, approved: process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED };
  try {
    for (const type of ["JOB_OFFER", "JOB_REQUEST"]) for (const change of ["zone_closed", "driver_outside", "destination_outside", "booking_missing", "already_assigned"]) {
      reset(); jobOffer(); notifications[0].type = type;
      process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON = JSON.stringify({ type: "Polygon", coordinates: [[[30.79, -30.22], [30.82, -30.22], [30.82, -30.19], [30.79, -30.19], [30.79, -30.22]]] });
      process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = "true";
      currentBooking!.aiAgentLog = { testMode: false };
      await queue.queueNotificationDelivery("n1", "customer");
      if (change === "zone_closed") process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = "false";
      if (change === "driver_outside") driver.currentLng = 30.83;
      if (change === "destination_outside") currentBooking!.dropoff = { lat: -30.21, lng: 30.83 };
      if (change === "booking_missing") currentBooking = null;
      if (change === "already_assigned") currentBooking!.driverId = "another-General";
      const result = await queue.flushDeliveries();
      assert.equal(requests.length, 0, `${type}/${change} must not contact a push provider`);
      assert.equal(result.abandoned, 2);
      assert.ok(deliveries.every(row => row.status === "ABANDONED" && /approved service area/.test(String(row.lastError))));
      assert.ok(devices.every(device => device.enabled && device.failureCount === 0), "A closed job never retires an otherwise healthy device");
    }
  } finally {
    for (const [key, value] of Object.entries({ NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON: original.area, NOWWW_TRANSPORT_SERVICE_AREA_APPROVED: original.approved })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});

test("an offer without a usable deadline cannot become a fresh alert", async () => {
  for (const expiresAt of [undefined, "not-a-date"]) {
    reset(); notifications[0].type = "JOB_OFFER"; notifications[0].data = { expiresAt };
    await queue.queueNotificationDelivery("n1", "customer");
    assert.equal((await queue.flushDeliveries()).abandoned, 2);
    assert.equal(requests.length, 0);
  }
});

test("rejected and superseded offers and changed bookings are not pushed", async () => {
  for (const change of [
    () => { offers[0].status = "REJECTED"; },
    () => { offers[0].status = "SUPERSEDED"; },
    () => { (offers[0].booking as Row).status = "CANCELLED"; },
    () => { (offers[0].booking as Row).driverId = "another-driver"; },
    () => { (offers[0].driver as Row).userId = "another-account"; },
    () => { offers[0].expiresAt = new Date(Date.now() + 120_000); },
  ]) {
    reset(); jobOffer(); await queue.queueNotificationDelivery("n1", "customer");
    beforeClaim = change;
    assert.equal((await queue.flushDeliveries()).abandoned, 2);
    assert.equal(requests.length, 0);
  }
});

test("live offer transports expire within the remaining source deadline", async () => {
  reset(); jobOffer(new Date(Date.now() + 30_000));
  await queue.queueNotificationDelivery("n1", "customer");
  responses = [{ status: 201 }, { status: 200, body: { data: { status: "ok" } } }];
  assert.equal((await queue.flushDeliveries()).sent, 2);
  const web = requests.find(r => !r.body)!;
  const expo = JSON.parse(requests.find(r => r.body)!.body!)[0];
  assert.ok(Number(web.headers.TTL) > 0 && Number(web.headers.TTL) <= 30);
  assert.ok(expo.ttl > 0 && expo.ttl <= 30);
  assert.equal(expo.channelId, "offers");
  assert.deepEqual(expo.data, { type: "NOTIFICATION_UPDATE", href: "/notifications" });
});

test("a retry after the original offer expires never renews its lifetime", async () => {
  reset(); const deadline = new Date(Date.now() + 45_000); jobOffer(deadline);
  await queue.queueNotificationDelivery("n1", "customer");
  responses = [{ status: 503 }, { status: 503 }];
  assert.equal((await queue.flushDeliveries()).failed, 2);
  deliveries.forEach(d => { d.nextAttemptAt = new Date(0); });
  const realNow = Date.now;
  Date.now = () => deadline.getTime() + 1;
  try {
    assert.equal((await queue.flushDeliveries()).abandoned, 2);
    assert.equal(requests.length, 2, "Only the original live attempts reached a transport");
  } finally { Date.now = realNow; }
});

test("offer abandonment cannot overwrite a successor worker's lease", async () => {
  reset(); jobOffer();
  await queue.queueNotificationDelivery("n1", "customer");
  deliveries = deliveries.filter(d => d.channel === "WEB_PUSH");
  const successorLease = new Date(Date.now() + 120_000);
  duringOfferRead = () => { offers = []; deliveries[0].nextAttemptAt = successorLease; };
  assert.equal((await queue.flushDeliveries()).abandoned, 0);
  assert.equal(deliveries[0].status, "PENDING");
  assert.equal(deliveries[0].nextAttemptAt, successorLease);
  assert.equal(requests.length, 0);
});

test("expired transports refuse to contact a push provider", async () => {
  reset(); const expiresAt = new Date(Date.now() - 1);
  assert.equal((await transports.sendWebPush(devices[0].token as string, expiresAt)).retryable, false);
  assert.equal((await transports.sendExpoPush(devices[1].token as string, { title: "ignored", body: "ignored", type: "JOB_OFFER", expiresAt })).retryable, false);
  assert.equal(requests.length, 0);
});

test("browser lock screens keep notification titles and details private", async () => {
  const listeners: Record<string, (event: { waitUntil: (work: Promise<void>) => void }) => void> = {};
  let shown: { title: string; body: string } | undefined;
  const source = await pushWorker.GET().text();
  runInNewContext(source, {
    self: {
      addEventListener: (kind: string, listener: typeof listeners[string]) => { listeners[kind] = listener; },
      registration: { showNotification: async (title: string, data: { body: string }) => { shown = { title, body: data.body }; } },
    },
    fetch: async () => new Response(JSON.stringify({ notifications: [{ title: "Alice — support reference PRIVATE", body: "OTP 123456", data: { href: "/support" } }] })),
  });
  let work: Promise<void> | undefined;
  listeners.push({ waitUntil: pending => { work = pending; } });
  await work;
  assert.deepEqual(shown, { title: "nowww", body: "Open nowww to review your update." });
});


test("an offer without an authoritative booking is abandoned rather than bypassing preflight", async () => {
  reset(); jobOffer();
  notifications[0].data = { expiresAt: new Date(Date.now() + 45_000).toISOString() };
  await queue.queueNotificationDelivery("n1", "customer");
  assert.equal((await queue.flushDeliveries()).abandoned, 2);
  assert.equal(requests.length, 0);
});
