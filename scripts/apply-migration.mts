import { readFileSync } from "node:fs";
import { prisma } from "../lib/prisma";

const file = process.argv[2];
const sql = readFileSync(file, "utf8");
// Idempotent DDL only: every statement in these files is IF NOT EXISTS guarded.
const statements = sql
  .split(";")
  .map((s) => s.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim())
  .filter(Boolean);

for (const statement of statements) {
  console.log("> " + statement.replace(/\s+/g, " ").slice(0, 90));
  await prisma.$executeRawUnsafe(statement);
}
console.log("applied " + statements.length + " statements");
