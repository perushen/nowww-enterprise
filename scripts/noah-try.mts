import { proposeFromCatalogue } from "../lib/ai/noah";
import { commerceCatalogue } from "../lib/agent-commerce";

const message = process.argv.slice(2).join(" ");
const catalogue = await commerceCatalogue();
console.log("catalogue size:", catalogue.length);
// NOWWW_TRY_AREA lets a run stand in a town, so "the airport" can resolve.
const out = await proposeFromCatalogue(message, [], catalogue, process.env.NOWWW_TRY_AREA);
if (!out) { console.log("RESULT: null (gate off, unconfigured, or provider failed)"); process.exit(0); }
console.log("REPLY:", out.reply);
console.log("NEEDS_CLARIFICATION:", out.needsClarification);
let total = 0;
for (const pick of out.picks) {
  const p = out.products.find((x) => x.id === pick.productId)!;
  total += p.priceCents * pick.quantity;
  console.log(`  ${pick.quantity} x ${p.name}  R${(p.priceCents/100).toFixed(2)} ea`);
}
console.log("SERVER-COMPUTED TOTAL: R" + (total/100).toFixed(2));
for (const s of out.services) {
  console.log("  SERVICE " + s.type + ": " + s.title + (s.notes ? " — " + s.notes : ""));
  if (s.pickupQuery) console.log("    pickup field   -> " + s.pickupQuery);
  if (s.destinationQuery) console.log("    destination    -> " + s.destinationQuery);
}
