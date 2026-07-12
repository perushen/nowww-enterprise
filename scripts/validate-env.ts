import "dotenv/config";
import { validateEnv, milestoneReport } from "../lib/env";

const strict = process.argv.includes("--strict");
const result = validateEnv(strict);

console.log("=== nowww env validation ===");
console.log(JSON.stringify(result.flags, null, 2));
if (result.missingRequired.length) {
  console.log("\nRequired missing:", result.missingRequired.join(", "));
}
if (result.missingOptional.length) {
  console.log("Optional missing:", result.missingOptional.join(", "));
}

console.log("\n=== milestones ===");
for (const m of milestoneReport()) {
  const mark = m.status === "done" ? "✓" : m.status === "partial" ? "○" : "✗";
  console.log(`${mark} [${m.status}] ${m.title} — ${m.detail}`);
}

if (!result.ok) {
  console.error("\nFAILED: required env missing");
  process.exit(1);
}
console.log("\nOK");
