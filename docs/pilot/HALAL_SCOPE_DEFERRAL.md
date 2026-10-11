# Halal capability deferred for the pilot

Founder instruction, 11 October 2026: remove halal certification as a general pilot gate; implement certified halal commerce when a halal butcher is onboarded.

FreshStop and Food Lover’s ordinary catalogue, cart and checkout do not require a halal certificate. The default signature demo request is **“Noah, get me everything for a mutton curry for eight people.”** Certification does not establish stock, price or merchant consent; removing it does not establish those either.

Both demo scopes replace the unconditional `dietary_sources` evidence gate with `dietary_request_safety`. The latter requires reviewed evidence that an ordinary request works without a certificate and that explicit halal/allergen constraints are respected: products with unsupported claims are excluded and unavailable requirements are explained. It does not require obtaining a halal certificate for an ordinary basket. Existing manifests must use the new proof key with current reviewed evidence; old certificate proof is not automatically treated as passed safety evidence.

Generated manifests, evidence templates and acceptance results report `halal_certified_commerce` in `deferredCapabilities`. A successful checklist does not claim that capability is delivered, including under the historically named `full-section-17` assessment scope.

## Runtime behaviour

- Preserve customer dietary constraints across turns and channels.
- Require current, reviewed product-specific evidence for an explicit halal or allergen claim; product names and missing pork are not proof.
- Keep products with unknown certification labelled unknown. Do not rewrite public promotional evidence as certified or checkout eligible.
- If no eligible product is available for a requested restriction, show the gap and invite the customer to choose; do not silently weaken the requirement.
- When the approved halal butcher is onboarded, review its certificate scope, validity, actual product catalogue and operational journey before enabling or advertising certified halal commerce.

Payments, merchant authority, verified inventory, delivery, security and real-world TRL evidence requirements are unchanged. No database migration or production deployment is part of this scope change.

## Validation

Focused automated checks cover ordinary uncertified mutton matching, explicit halal/allergen refusal, deferred capability reporting, refusal of missing dietary safety review, pending private capture forms and existing checkout/reconciliation evidence rules. Test fixtures are engineering evidence, not real merchant or TRL demonstration evidence.
