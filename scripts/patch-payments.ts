import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL missing");
  const sql = fs.readFileSync(
    path.join(process.cwd(), "scripts", "patch-payments.sql"),
    "utf8",
  );
  const client = new Client({
    connectionString: url,
    ssl: url.includes("localhost") ? false : { rejectUnauthorized: false },
  });
  await client.connect();
  await client.query(sql);
  await client.end();
  console.log("Payment columns patched.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
