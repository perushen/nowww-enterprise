// Applies only this reviewed additive migration. Never replays the initial schema.
import "dotenv/config";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
const migration = "20260913_paystack_attempts";
const sql = readFileSync(new URL(`../prisma/migrations/${migration}/migration.sql`, import.meta.url), "utf8");
const checksum = createHash("sha256").update(sql).digest("hex");
const db = new pg.Client({connectionString:process.env.DATABASE_URL});
await db.connect();
try {
 await db.query("BEGIN");
 await db.query("SELECT pg_advisory_xact_lock(2026091301)");
 const existing = await db.query('SELECT checksum, finished_at FROM "_prisma_migrations" WHERE migration_name=$1 AND rolled_back_at IS NULL',[migration]);
 if(existing.rowCount) {
  if(existing.rows[0].checksum !== checksum || !existing.rows[0].finished_at) throw Error("Migration history requires review");
  console.log("Paystack migration already applied");
 } else {
  const table = await db.query(`SELECT to_regclass('public."PaystackAttempt"') AS name`);
  if(table.rows[0].name) throw Error("Payment table exists without matching migration history; review required");
  await db.query(sql);
  await db.query('INSERT INTO "_prisma_migrations" (id,checksum,migration_name,started_at,finished_at,applied_steps_count) VALUES ($1,$2,$3,NOW(),NOW(),1)',[randomUUID(),checksum,migration]);
  console.log("Added PaystackAttempt and recorded its migration; existing data unchanged");
 }
 await db.query("COMMIT");
} catch (error) { await db.query("ROLLBACK"); throw error; }
finally { await db.end(); }
