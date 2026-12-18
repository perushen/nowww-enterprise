// Run from repo root with node --import tsx. Never start a web listener.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { Client, neonConfig } from "@neondatabase/serverless";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "@prisma/client";
import { HttpsProxyAgent } from "https-proxy-agent";
import WebSocket from "ws";
import { neonFixtureTarget } from "../../lib/freshstop-pilot.ts";

assert(neonFixtureTarget(), "Expected the pinned, non-production rehearsal target");
const mode = process.argv[2];
assert(["--prepare", "--rehearse", "--verify"].includes(mode));
const connectionString = process.env.DATABASE_URL;
const endpoint = new URL(connectionString).hostname;
const agent = process.env.HTTPS_PROXY ? new HttpsProxyAgent(process.env.HTTPS_PROXY) : undefined;
neonConfig.webSocketConstructor = class extends WebSocket {
  constructor(url) {
    assert.equal(new URL(url).origin, "wss://" + endpoint);
    super(url, { agent, handshakeTimeout: 15000 });
  }
};
globalThis.fetch = async () => { throw Error("External calls disabled"); };
const config = { connectionString, connectionTimeoutMillis: 15000 };
const client = new Client(config);
await client.connect();
try {
  const { rows: [target] } = await client.query(`
    SELECT current_database() AS db, current_user AS owner,
      (SELECT count(*)::int FROM pg_tables WHERE schemaname='public') AS tables`);
  assert.equal(target.db, "freshstop_rehearsal");
  assert.equal(target.owner, "rehearsal_owner");
  if (mode === "--prepare") {
    assert.equal(target.tables, 0, "Refusing to initialize a nonempty database");
    // Raw SQL replay on a dedicated fixture database. No production baseline
    // or Prisma migration history is copied or fabricated.
    const root = new URL("../../prisma/migrations/", import.meta.url);
    const paths = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort();
    for (const dir of paths) {
      await client.query(readFileSync(new URL(dir + "/migration.sql", root), "utf8"));
      console.log("Applied", dir);
    }
  }
  const { rows: [flags] } = await client.query(`
    SELECT count(*)::int AS protected FROM pg_class
    WHERE oid IN ('public."PilotReview"'::regclass, 'public."PilotStock"'::regclass)
    AND relrowsecurity`);
  assert.equal(flags.protected, 2);
  if (mode === "--rehearse") {
    const { rows } = await client.query(`
      SELECT count(*)::int AS occupied FROM (
        SELECT 1 FROM "User" UNION ALL SELECT 1 FROM "Booking"
        UNION ALL SELECT 1 FROM "PilotReview" UNION ALL SELECT 1 FROM "PilotStock"
      ) AS existing`);
    assert.equal(rows[0].occupied, 0, "Already used. Run --verify instead.");
    const adapter = new PrismaNeon({ ...config, max: 6 });
    globalThis.prisma = new PrismaClient({ adapter, transactionOptions: { timeout: 30000, maxWait: 15000 } });
    await import("../verify-freshstop-local.mts");
  }
  if (mode !== "--prepare") {
    const { rows } = await client.query(`
      SELECT right(b.id, 6) AS suffix, b."totalCents", b."paymentProvider", b."paymentStatus",
        b."merchantStatus", b."pickupVerified", b."otpVerified", s.units, s.paused,
        (SELECT count(*)::int FROM "Booking" WHERE status='CANCELLED') AS cancellations,
        (SELECT count(*)::int FROM "Booking") AS bookings,
        (SELECT count(*)::int FROM "PaymentEvent") AS provider_events,
        (SELECT sum("amountCents")::int FROM "LedgerEntry" WHERE "bookingId"=b.id) AS balance,
        (SELECT array_agg(event ORDER BY "createdAt") FROM "BookingEvent" WHERE "bookingId"=b.id) AS events
      FROM "Booking" b JOIN "PilotReview" r ON r."bookingId"=b.id
      JOIN "PilotStock" s ON s."productId"=r.snapshot->>'productId'
      WHERE b.status='COMPLETED' AND b."userId"='fixture-buyer'`);
    assert.equal(rows.length, 1);
    const { suffix, events, ...facts } = rows[0];
    assert.deepEqual(facts, { totalCents: 8500, paymentProvider: "demo", paymentStatus: "PAID",
      merchantStatus: "READY", pickupVerified: true, otpVerified: true, units: 1, paused: true,
      cancellations: 1, bookings: 2, provider_events: 0, balance: 0 });
    for (const event of ["MERCHANT_PREPARING", "MERCHANT_READY", "PICKUP_VERIFIED",
      "HANDOVER_CODE_REJECTED", "COMPLETED"]) assert(events.includes(event), event);
    console.log("PASS Neon …" + suffix, facts, events);
  }
} finally {
  await client.end();
}
