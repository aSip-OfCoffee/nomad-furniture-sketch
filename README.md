# kopa furniture

Original kopa plywood box and table prototypes, with a static storefront and a prepared Stripe-to-production-email backend.

## Current state

- Five original designs are revision P01, for prototype review, not released manufacturing specifications.
- DXF profiles, 1:1 SVG stock layouts, cut lists, assembly notes and drawing digests are generated from `commerce/catalog.json`.
- The storefront does not accept payments until merchant services, prices, shipping and released designs are configured.
- Existing NOMAD seating is labelled as design reference and cannot be purchased from this store.
- No production email has been sent and no live payment has been processed by this implementation.

## Drawing packs

Run `npm run drawings` (or `node commerce/drawings.mjs`). Output is in `manufacturing/prototypes/`, excluded from Git.

| SKU | Original kopa design | Nominal external dimensions, mm |
| --- | --- | --- |
| kopa-mini-150 | Mini Box | 150 W x 150 H x 150 D |
| kopa-record-380 | Record Cube | 380 W x 380 H x 380 D |
| kopa-long-600 | Long Box | 600 W x 300 H x 300 D |
| kopa-display-450 | Display Cube | 450 W x 450 H x 450 D |
| kopa-table-600 | Cross Table | 600 diameter x 450 H |

All use nominal 18 mm plywood. Each pack contains:

- `.dxf`: nominal profiles, in mm. Only the CUT layer is for machining. LABEL and STOCK layers are references.
- `.svg`: a 1220 x 2440 mm sheet drawing at 1:1. Print at actual size, not fit-to-page. Labels are not cutting geometry.
- `-cut-list.csv`: component dimensions and quantities for one unit.
- `-assembly.txt`: assembly order, assumptions and unresolved workshop details.
- `-spec.json`: versioned parameters, part geometry and SHA-256 drawing identity.

These are part drawings, not CAM toolpaths or G-code. The table's slot-end corners need to be squared after routing. Material thickness, slot fit, fixings, hold-down, edge treatment, intended loads and stability need physical prototype verification. Boxes have no rating for use as stages, steps or seats. Review and prototype before production. If geometry changes, issue a new revision; never silently change a sold revision.

## Hosting and payments

GitHub Pages serves static HTML and cannot execute the webhook. The prepared server deployment uses Netlify Functions and Netlify Blobs. `netlify.toml` builds the storefront into `dist/`; it does not publish the server source or generated workshop files.

1. Import this repository into a Netlify project, using the checked-in build settings. This requires a connected hosting account.
2. Connect a Stripe merchant account. Create one-time EUR prices for the five original products after setting your own selling prices. The earlier reference-brand prices are not kopa selling prices.
3. Configure shipping countries and a Stripe shipping rate. `LT` in the example is an initial placeholder, not a shipping commitment. Set tax behavior and customer-facing delivery/returns information before launch.
4. Configure Resend with a verified sender domain. Set the order recipient privately in `KOPA_ORDER_EMAIL`; never commit email-service keys or merchant secrets.
5. Add environment variables from `.env.example` in the hosting dashboard. `KOPA_SITE_URL` must be the full HTTPS storefront URL with a trailing slash. `KOPA_ALLOWED_ORIGINS` is a comma-separated origin allowlist.
6. Map SKU to Stripe price ID with `STRIPE_PRICE_MAP`, for example `{"kopa-mini-150":"price_..."}`. Configure `STRIPE_SHIPPING_RATE_ID`.
7. Register `https://YOUR-SITE.netlify.app/.netlify/functions/stripe-webhook` in Stripe for `checkout.session.completed` and `checkout.session.async_payment_succeeded`; store its signing secret server-side.
8. Test first with `sk_test_...`, test-mode prices/shipping rate, `KOPA_ENABLE_CHECKOUT=true`, and `KOPA_ALLOW_PROTOTYPE_TESTS=true`. Test emails are explicitly marked DO NOT MANUFACTURE.
9. After physical prototype review, publish an approved drawing revision in the catalog and set its `releaseApproved` flag. Keep the matching version's files/parameters archived. Confirm final selling prices, shipping and order information.
10. Switch to live credentials only after the end-to-end sandbox payment and owner email have been verified. Set `KOPA_ALLOW_PROTOTYPE_TESTS=false`. Re-register the live webhook with its separate live signing secret. Enable checkout when ready.

The Netlify build enables the same-origin payment API in its generated storefront. The GitHub Pages copy deliberately keeps checkout disconnected. To keep GitHub Pages as the storefront later, configure an HTTPS API base and CORS for that exact origin; do not put Stripe keys in browser code.

## Fulfilment behavior

Checkout sends only SKU and quantity. The server chooses the Stripe price, validates the requested product and records its drawing revision/digest. Customer address collection is handled by Stripe Checkout.

A signed paid event triggers retrieval of the session directly from Stripe. Only an authenticated paid session with the expected SKU, price, currency, quantity and drawing digest can generate an owner email. The email attaches the corresponding DXF, SVG, CSV and assembly notes and includes the quantity and Stripe order reference. Customer delivery/contact details remain in Stripe.

The order ledger uses strong-consistency conditional writes to claim delivery, with a 60-second lease. Completed sessions are recorded to suppress later duplicates. Resend uses a stable idempotency key for concurrent/retried sends. An uncertain attempt older than 23 hours is held for manual reconciliation to avoid sending it again after Resend's 24-hour deduplication window. Inspect the ledger and provider delivery receipt before manually retrying an uncertain order. Disabling new checkout does not stop fulfilment of already-paid orders.

If the email provider or ledger fails, the webhook returns 503 so Stripe retries. No success page alone can mark an order fulfilled. A redirect is not treated as proof of payment.

## Validation

`npm test` uses Node's built-in test runner without requiring a Stripe account. It checks part sizes and non-overlapping sheet layouts, box assembly dimensions, table slots, webhook signatures, server-side prices, unreleased-design gating, unpaid/mismatched orders, duplicate/concurrent delivery and retries. These are automated geometry/payment logic checks, not physical engineering approval or a live merchant integration test.

Official references:

- https://docs.stripe.com/checkout/fulfillment
- https://docs.stripe.com/webhooks
- https://resend.com/docs/api-reference/emails/send-email
- https://resend.com/docs/dashboard/emails/idempotency-keys
- https://docs.netlify.com/build/functions/overview/
- https://docs.netlify.com/build/data-and-storage/netlify-blobs/
