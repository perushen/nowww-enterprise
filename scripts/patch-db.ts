import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL missing");

  const sqlPath = path.join(process.cwd(), "scripts", "patch-schema.sql");
  const sql = fs.readFileSync(sqlPath, "utf8");

  const client = new Client({ connectionString: url, ssl: false });
  await client.connect();
  await client.query(sql);
  await client.end();
  console.log("Database schema patched successfully.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
