# Two-merchant proposal range

This release adds Food Lover's Market's illustrative supermarket selection and FreshStop convenience selections while retaining FreshStop's existing published hot-food menu. It does not claim branch availability, supplier authorisation, verified stock, current till prices or halal certification.

All added products have `priceConfirmed=false`, unknown inventory and an explicit demonstration description. Both merchants must remain `proposalOnly=true`; ordinary checkout remains blocked. Nagiah's is a proposed meat-counter selection in the demonstration, not proof of a particular branch relationship. Competitor categories inform breadth only; competitor inventory/prices are not attributed to these stores.

Apply from GitHub Actions → Update two proposal catalogues → Run workflow → main → apply → confirmation `freshstop-and-foodlovers-proposals-only`. The production environment's existing DATABASE_URL is used without revealing it. No migration or schema change runs. A single serializable transaction validates both proposal identities and unconfirmed products before writing. FreshStop's published menu, orders, payments and unrelated merchants are preserved. Retry is idempotent. To withdraw additions, run the same workflow with mode withdraw. It hides managed proposal products without deleting records.

Verify the public catalogue contains exactly the two allowed merchants, Food Lover's has 279 illustrative products and FreshStop has its existing 37 published-menu selections plus 110 illustrative convenience selections. Verify a mutton curry/braai routes to Food Lover's with the proposed Nagiah's meat selection, while a full cooked chicken and convenience goods route to FreshStop. Confirm missing goods remain missing; no catalogue can literally carry every possible item. The hosted site and confirmed provider/merchant operations must be tested separately before pilot certification.

Status at preparation: catalogue data and sync prepared; application and hosted verification pending. No TRL certification implied.
