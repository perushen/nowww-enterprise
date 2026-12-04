# Noah: Shopper’s Concierge reference

The supplied *Shopper’s Concierge* deck (pp. 5–9 and 15–16) is the product reference for discovery. NOWWW borrows the workflow, not the demo’s scale, query count or latency figures.

| Step | NOWWW implementation | Boundary |
| --- | --- | --- |
| Clarify the brief | Retain the occasion, servings, requested outlet, budget and dietary constraints as the user revises. | Research provides ideas, not a price, stock or safety claim. |
| Find catalogue matches | For explicit references and direct measured lookups, prefer deterministic product reference, whole-word variant and equivalent metric pack matching. Use a small local intent vocabulary to find related items for broad requests. | No fallback to a different pack, unconfirmed shelf price or proposal listing. Label related items separately. This release does not claim embeddings or image ranking. |
| Curate and review | Filter against shopper constraints, show gaps and quantities, and let the customer review choices in the basket. | A visible listing is not a counted quantity or a promise of fulfilment. Recheck at checkout; a shortlist does not create an order or book a ride. |

Pilot examples: a direct Coke Zero 2 L lookup excludes 500 mL and Original; “cold drinks” opens a labelled shortlist, not a replacement. The Christmas lunch for 33 remains a regression case. The real FreshStop family order stays separate and requires outlet verification.
