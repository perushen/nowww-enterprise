import * as React from "react";
import type { TakeawayExtraStatus } from "@/lib/meal-plans";

const EXTRA_STATUS: Record<TakeawayExtraStatus,string> = {
  left_out:"left out of this brief",
  main_needed:"review the main meal first",
  no_eligible_match:"no verified match for this brief at this outlet",
  choose:"select separately",
  over_budget:"none fit alongside the main, even before delivery",
};

export function takeawayExtraStatus(status:TakeawayExtraStatus|undefined,enabled:boolean,choices:number) {
  return status ? EXTRA_STATUS[status] : !enabled ? EXTRA_STATUS.left_out :
    choices ? EXTRA_STATUS.choose : "no options shown for this brief";
}

/** An explanation of the server review, not a fresh inventory check or quote. */
export function TakeawayMatchDetails({ currentPlan }: { currentPlan:boolean }) {
  return <details className="meal-plan-recipe">
    <summary>Why this matches</summary>
    <dl className="grid gap-2 py-2 text-sm">
      <div><dt className="font-semibold">Matched to your brief</dt>
        <dd>A whole hot chicken combo with chips and rolls at the requested outlet. No smaller meal was substituted.</dd></div>
      <div><dt className="font-semibold">Catalogue checks</dt>
        <dd>The outlet’s listing had a confirmed shelf price and a positive stock count when {currentPlan ? "this plan was prepared" : "that plan was prepared"}. Stock is not reserved here.</dd></div>
      <div><dt className="font-semibold">Still to confirm</dt>
        <dd>The serving size of one combo hasn’t been verified here. Review the current price, stock and delivery fee at checkout.</dd></div>
    </dl>
  </details>;
}
