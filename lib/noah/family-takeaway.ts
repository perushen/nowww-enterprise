import type { CommerceProduct } from "@/lib/agent-commerce";
import type { MealPlan } from "@/lib/meal-plans";
import { budgetIssue, fitsNoahBudget, type NoahConstraints } from "@/lib/noah-constraints";
import { conciergeShortlist } from "@/lib/noah-search";
import { productConstraintIssue } from "@/lib/product-evidence";

const FRESHSTOP = "vendor_freshstop_umkomaas";
const numbers: Record<string, number> = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10, eleven:11, twelve:12 };
const headcount = /\bfor\s+(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?![.,]\d)\b/i;
const atFreshStop = /\bfresh\s*stop\b/i;
const firstRequest = (text: string) => atFreshStop.test(text) &&
  /\b(?:take[ -]?away|family (?:meal|combo)|(?:full|whole) chicken (?:meal|combo))\b/i.test(text) &&
  !/\b(?:raw|frozen|recipe|cook(?:ing)?|fish|vegan|vegetarian|(?:no|without|skip) (?:chicken|chips|rolls)|instead of chicken)\b/i.test(text);
const controlledRevision = /^\s*(?:update this takeaway brief for (?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) people|(?:actually|make it) (?:for )?(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?: people)?|(?:(?:skip|no|leave out) (?:cold )?drinks)|(?:show|see) (?:optional )?(?:cold )?drinks|(?:skip|no|leave out) burgers|(?:show|see) (?:optional )?burgers|add (?:a few |some )?burgers|(?:new )?budget (?:is |of )?R\s*\d+(?:[.,]\d{1,2})?(?: delivered)?)[.?!\s]*$/i;
type Options = { drinks: boolean; burgers: boolean };
export type TakeawayBrief = Options & { people: number | null; deliveredBudget: boolean };

/** Only this task's explicit revisions can inherit the other choices. An
 * unrelated turn ends the takeaway context; it cannot resurrect an old brief. */
export function freshStopTakeaway(message: string, history: string[]): TakeawayBrief | null {
  const turns = [...history, message];
  const start = turns.findLastIndex(firstRequest);
  if (start < 0 || turns.slice(start + 1).some(turn => !controlledRevision.test(turn))) return null;
  const first = turns[start];
  const selected: TakeawayBrief = { people:null, drinks:true, burgers:/\bburgers?\b/i.test(first), deliveredBudget:/\bdeliver(?:ed|y)\b/i.test(first) };
  for (const turn of turns.slice(start)) {
    const count = (headcount.exec(turn) ??
      /^\s*(?:actually|make it) (\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?: people)?[.!?\s]*$/i.exec(turn))?.[1];
    if (count) {
      const n = numbers[count.toLowerCase()] ?? Number(count);
      selected.people = Number.isSafeInteger(n) && n >= 1 && n <= 12 ? n : null;
    }
    if (/\b(?:skip|no|leave out) (?:cold )?drinks\b/i.test(turn)) selected.drinks = false;
    if (/\b(?:show|see) (?:optional )?(?:cold )?drinks\b/i.test(turn)) selected.drinks = true;
    if (/\b(?:skip|no|leave out) burgers\b/i.test(turn)) selected.burgers = false;
    if (/\b(?:add|show|see) (?:optional |a few |some )?burgers\b/i.test(turn)) selected.burgers = true;
    if (/\bdeliver(?:ed|y)\b/i.test(turn)) selected.deliveredBudget = true;
  }
  return selected;
}

const mainMatch = (p: CommerceProduct) => p.servedHot && /\b(?:whole|full) chicken\b/i.test(p.name) &&
  /\bchips\b/i.test(p.name) && /\brolls?\b/i.test(p.name) &&
  !/\b(?:raw|frozen|half|quarters?|strips?|wings?|burger|pieces?)\b/i.test(p.name);
const usable = (p: CommerceProduct) => p.priceConfirmed && !p.proposalOnly &&
  Number.isSafeInteger(p.priceCents) && p.priceCents >= 50 &&
  Number.isSafeInteger(p.stockRemaining) && (p.stockRemaining ?? 0) > 0;

/** Catalogue facts only. Suggestions are not a cart or a fulfilment claim. */
export function buildFreshStopTakeaway(brief: TakeawayBrief, catalogue: CommerceProduct[], constraints: NoahConstraints): MealPlan {
  const shelf = catalogue.filter(p => p.vendorId === FRESHSTOP && /^(food|grocery|groceries)$/i.test(p.category));
  const eligible = shelf.filter(p => usable(p) && !productConstraintIssue(p,constraints));
  const main = eligible.filter(mainMatch).sort((a,b)=>a.priceCents - b.priceCents || a.id.localeCompare(b.id))[0];
  const matchingShelf = shelf.filter(mainMatch);
  const blockedByDiet = matchingShelf.some(p=>usable(p) && productConstraintIssue(p,constraints));
  const issue = !brief.people ? "How many people are you planning for? Enter 1 to 12 for this takeaway brief." : budgetIssue(main?.priceCents ?? 0,constraints) ?? undefined;
  const option = (p:CommerceProduct) => ({ id:p.id, name:p.name, unitCents:p.priceCents });
  // A suggested extra must fit alongside the main, not merely on its own.
  // This is only a subtotal ceiling: delivery and combined extras are not quoted here.
  const budget = constraints.budget;
  const extras = eligible.filter(p => p.id !== main?.id);
  const group = (enabled: boolean, candidates: CommerceProduct[]) => {
    if (!enabled) return { status:"left_out" as const, choices:[] };
    if (!main || issue) return { status:"main_needed" as const, choices:[] };
    if (!candidates.length) return { status:"no_eligible_match" as const, choices:[] };
    const choices = candidates.filter(p=>!budget || fitsNoahBudget(main.priceCents + p.priceCents,budget))
      .slice(0,4).map(option);
    return { status:choices.length ? "choose" as const : "over_budget" as const, choices };
  };
  const drinks = group(brief.drinks,conciergeShortlist("cold drinks",extras).matches);
  const burgers = group(brief.burgers,extras.filter(p=>p.servedHot && /\bburgers?\b/i.test(p.name)));
  return {
    kind:"list", title:"FreshStop family takeaway", people:brief.people ?? 0, constraints, constraintIssue:issue,
    takeaway:{ ...brief, budgetCents:budget?.maximumCents, drinkChoices:drinks.choices, burgerChoices:burgers.choices,
      review:{ mainProductId:main && !issue ? main.id : null, drinks:drinks.status, burgers:burgers.status } },
    stores: main && brief.people && !issue ? [{vendorId:FRESHSTOP,merchant:"FreshStop Umkomaas",proposalOnly:false,subtotalCents:main.priceCents,
      items:[{productId:main.id,name:main.name,category:main.category,quantity:1,unitCents:main.priceCents,for:"Main meal",need:"1 combo to review",sized:true,indicative:false}]}] : [],
    missing:main ? [] : [{item:"Full chicken combo with chips and rolls",need:"1 combo to review",optional:false,
      reason:blockedByDiet?"dietary_unverified":matchingShelf.length?"unverified_listing":"not_listed"}],
    notes:[
      "One combo is a starting point, not a promise that it serves everyone. Confirm portions with the outlet.",
      ...(brief.deliveredBudget && constraints.budget ? ["Your budget includes delivery. Only the final checkout quote can tell whether the delivered total fits."] : []),
    ],recipes:[],method:null,
  };
}
