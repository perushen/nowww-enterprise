import type { Client } from "pg";
import { assessMigrationHistory } from "./migration-safety.mjs";

// One read-only snapshot distinguishes fresh, failed and diverged history.
export async function inspectMigrationHistory(client: Client, committed: Map<string, string>) {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    const exists = await client.query<{ present: boolean }>("SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS present");
    const present = exists.rows[0].present;
    const relations = await client.query<{ count: string }>("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S')");
    const rows = present ? (await client.query("SELECT migration_name, checksum, finished_at, rolled_back_at FROM public._prisma_migrations ORDER BY started_at, id")).rows : [];
    const result = assessMigrationHistory(committed, rows, present, Number(relations.rows[0].count));
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}
