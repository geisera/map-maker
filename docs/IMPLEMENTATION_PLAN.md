# Worldbuilder Maps commerce implementation plan

## Inspection and decision before implementation

The deployed codebase uses Next.js 16.4.6 App Router, React 19.3, TypeScript, lucide-react and global CSS. The active / page renders MapStudio. Uploaded sketches and edits live in React state. The browser fits the sketch within 2048 px, encodes JPEG and posts multipart data to /api/illustrate. That route calls OpenAI Images edits with OPENAI_API_KEY, OPENAI_IMAGE_MODEL (default gpt-image-2), high quality and JPEG output. No output dimensions are requested or validated. The older editor components and /api/map-edit remain in the tree. There are no tracked test suites or test scripts. No database, checkout or fulfilment integration exists.

**Approved decision.** Shipped is the final automatic customer status. Send tracking when supplied. For split orders, wait until every item ships before marking the whole order shipped.

## Integration contracts

- [Prodigi v4 reference](https://www.prodigi.com/print-api/docs/v4/): use https://api.sandbox.prodigi.com/v4.0 for development and https://api.prodigi.com/v4.0 for live orders, with X-API-Key. Quote by destination, SKU, quantity and attributes. Create orders with merchant reference, idempotencyKey, shipping method, recipient and items containing SKU, copies, sizing and assets with printArea and URL. Verify each actual SKU, print area, dimensions and available attributes via product details before enabling it. Use a product-specific proof transform including bleed. Reconcile callbacks against authenticated GET order responses. Deduplicate events and account for split shipments.
- [Stripe Checkout fulfilment](https://docs.stripe.com/checkout/fulfillment.md?ui=full-page): calculate prices server-side and use hosted Checkout in test mode. Verify raw webhook body and Stripe-Signature. Retrieve session, verify payment status, currency, expected amount and internal order reference. Atomically enqueue once. Delayed methods require async payment confirmation or exclusion.
- [Vercel limits](https://vercel.com/docs/functions/limitations): upload large originals with scoped upload authorization to private quarantine storage, validate/decode there and retain only sanitized originals. Serve private images by expiring signed download URLs. Return asset IDs instead of large response bodies.

## Files, phases and validation

| Phase | Files to add or change | Release gate |
|---|---|---|
| 1. Rights and moderation | src/config/styles.ts, src/content/copy.ts, src/types/map.ts, src/components/MapStudio.tsx, src/app/api/illustrate/route.ts, src/app/api/map-edit/route.ts, src/lib/terrainRenderer.ts, legacy components and sampleSketch.ts, public/showcase/README.md, src/app/{terms,privacy,refunds}/page.tsx, migrations/ | Migrate legacy slug and read old drafts. Record rights assertion. Moderate inputs and outputs. Fail closed. Test legacy values and moderation failure. |
| 2. Landing and gallery | src/app/{page,layout,sitemap,robots,opengraph-image}.tsx or corresponding metadata .ts, src/app/gallery/page.tsx, src/components/Showcase.tsx | Accessible comparison, owner-authorized images, factual pricing, FAQ and product structured data matching displayed content. |
| 3. Create | src/app/create/page.tsx, src/components/create/, src/app/api/{projects,uploads,generations}/, src/lib/{storage,moderation}.ts | Server draft restoration, mobile camera upload, HEIC decode, original toggle, ratio-locked crop, personalization, cancellable jobs, versions, label check and download-mode enforcement. Test reload, retry and device widths. |
| 4. Checkout | src/config/catalog.ts, src/components/checkout/, src/app/api/{quotes,checkout}/, src/lib/{stripe,prodigi,proof}.ts | SKU-specific dimensions and bleed validated. Store immutable proof approval. Quote amount, address destination, payable price and shipping must agree. |
| 5. Fulfilment | src/app/api/webhooks/{stripe,prodigi}/route.ts, src/jobs/, src/app/order/[id]/page.tsx, src/app/admin/ | Atomic outbox and idempotent submissions. Upscale, embed sRGB, check master, sign URL, dispatch mail, retry with backoff, inspect dead letters. Confirm one sandbox order before enabling live checkout. |
| 6. Accounts and retention | src/app/{account,auth}/, src/lib/{auth,referrals,consent}.ts, src/jobs/reminders.ts | Magic-link ownership transfer, first-purchase coupon, consent-gated reminders and referral credit ledger. |
| 7–8. Design and copy | src/app/globals.css, src/content/copy.ts, route layouts and components | Theme all native controls, visible focus, reduced motion, 375 px touch flow, responsive preview and persistent step action. Centralize errors, metadata and emails. |
| 9–10. Security and measurement | src/lib/{telemetry,flags}.ts, middleware or route guards, instrumentation.ts | Bot checks, asset access control, PII-free errors, funnel events and flags. Record purchase once from payment confirmation. |
| Acceptance and handoff | tests/unit/, tests/integration/, tests/e2e/, playwright.config.ts, .github/workflows/ci.yml, README.md, .env.example, this plan | Per-phase test results; mocked vendor pipeline plus documented real sandbox order; axe by route, mobile/desktop Playwright, Lighthouse and field metrics where available. |

## Proposed persistence and dependencies

Use isolated Supabase Postgres, Auth and private Storage. Projects belong to an anonymous session or user and retain consent timestamp, versioned crop coordinates, preprocessing, style, personalization and revision. Assets store owner, object key, role, dimensions, hash and moderation state. Generations reference an immutable project revision, prompt and input asset; versions store output and label review. Proofs bind output hash, transform, variant and approval timestamp. Orders store proof ID, monetary totals in integer minor units, currency, shipping quote and protected recipient fields. Keep unique Stripe session and Prodigi merchant reference per order. Separate shipments, webhook receipts, outbox/jobs, mail deliveries, consents, referral credits and admin audit entries. Enforce ownership in policies and server operations.

Proposed packages: stripe for Checkout and signature verification; @supabase/supabase-js and @supabase/ssr for auth, storage and sessions; sharp for color-managed raster preparation (verify deployed HEIC decoder support separately); a crop component with pinch support plus keyboard controls; Playwright and axe for audits. Use Postgres job leases and an outbox. Use fetch for Prodigi, email and hosted upscaling. Pin dependencies only at implementation.

## Environment and release inputs

Server secrets: OPENAI_API_KEY, SUPABASE_SERVICE_ROLE_KEY, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, PRODIGI_API_KEY, UPSCALE_API_TOKEN, RESEND_API_KEY, TURNSTILE_SECRET_KEY and worker invocation secret. Configure OPENAI_IMAGE_MODEL, Supabase URL and publishable key, private bucket names, PUBLIC_APP_URL, COMMERCE_MODE, verified sender, upscaler model/endpoint, Turnstile site key and authorized admin account IDs. Derive Prodigi host from an allowlisted mode and reject incompatible Stripe key modes. Only public client identifiers enter browser bundles. Keep preview/test data separate from production.

TODO(verify): owner-supplied showcase pairs and licensing, retail prices, SKU coverage, destination-specific shipping times, frame mockups, bleed, paper descriptions, HEIC support, upscaler limits, callback behavior, real sandbox receipt and measured performance. TODO(legal): rights, privacy and retention, terms, refunds, reprints and promotional consent. Withhold unsupported marketing claims pending verification.

## Phase 1 implementation

Added server-side rights recording and input/output moderation, renamed the ink style with legacy request compatibility, and linked policy stubs. Verified the Next.js production build and two intake unit tests. TODO(legal): owner review of all three policies. TODO(verify): end-to-end sandbox generation and owner-approved gallery assets.

## Storefront preview

Landing, creation and gallery routes are separate. A keyboard-operable comparison and three original illustrative studies demonstrate the layout. Replace these placeholders with owner-approved generated examples and framed photographs. Pricing, verified print claims and Product offers are pending a configured catalogue.

## Phase 3 · server draft restoration

Added anonymous draft ownership and restoration. An httpOnly `mm_draft` cookie holds a random 256-bit token; Postgres stores only its SHA-256 hash in `map_projects.owner_session`. `owner_user` is reserved for Phase 6 ownership transfer. Migration `20261201233000_draft_restoration.sql` adds draft settings, an optimistic-concurrency revision, `map_assets`, `map_versions`, two service-role RPCs that write a project or version together with its asset, and the private `map-assets` bucket. Rights are now recorded on the draft rather than as a new project per generation.

Routes: `GET/POST /api/projects` restores or starts a draft, `PATCH /api/projects/[id]` saves framing, style and directions against the current revision, `GET /api/assets/[id]` streams an owned image, `PATCH /api/generations/[id]` records label review, and `/api/illustrate` stores each moderated output as a version. Edits read the parent version from storage.

Validated: production build, lint with no errors, 11 unit tests (settings validation, sanitizing, session filters, revision conflicts, asset ownership, upload cleanup, fail-closed configuration) and the three migrations applied to a local Postgres 16 with stubbed Supabase roles, including ownership and parent-version rejection.

TODO(verify): apply the migration to the Supabase project, then check restore, reload during autosave, retry after a failed save and two-tab conflicts end to end against real PostgREST and Storage at 375 px and desktop widths. TODO(legal): draft retention period and deletion; no cleanup job exists yet. Remaining Phase 3 items: HEIC decode, cancellable jobs, personalization and download-mode enforcement.


## Phase 3 · personalization

Personalization is an optional map title (up to 100 characters) and an optional subtitle or dedication (up to 120 characters), each a single line. Both are saved in the draft settings, so they restore with the draft; drafts saved earlier restore with empty values. `/api/illustrate` validates them, moderates them with the directions and passes them to the prompt as JSON-quoted cartouche lettering. Migration `20261201234500_version_personalization.sql` records the lettering used on each version. Edits keep the parent version's lettering unless the edit instruction changes it. Validated with 13 unit tests, the production build and the migration on local Postgres 16.

## Phase 3 · cancellable illustration jobs

Illustrations now run as background jobs. `POST /api/generations` validates the request, then the `start_map_generation` RPC records a job against the draft. The job records the project revision, the prompt, the lettering, and the input asset: a new `input` asset for a sketch, or the parent version's output for an edit. After the job is recorded the route returns 202 and runs the work in `after()` under the route's 300-second limit. The browser polls `GET /api/generations/[id]` and can call `POST /api/generations/[id]/cancel`. The worker checks the job's status every 3 seconds and aborts the OpenAI request once the job is cancelled. `complete_map_generation` stores a version only while the job is still running, so a late result is discarded and its object removed. Each draft can have one running job; a second request gets 409. A job still running after 6 minutes is marked failed, because the platform has already stopped it. A reload during a job resumes polling from the restored draft. Label review moved to `PATCH /api/versions/[id]`; `/api/illustrate` is removed.

Validated: production build, lint with no errors, 16 unit tests, and all five migrations on local Postgres 16. A local end-to-end run used PostgREST 12.2.3 on that database, with stand-ins for Storage and OpenAI (`OPENAI_BASE_URL`). It covered draft create, restore, save, stale revision and foreign-session asset access. It also covered a job that succeeds, a busy draft, restore during a running job, an edit cancelled mid-request (the stand-in saw the request aborted), label review and download headers. Headless Chrome at 375 px and 1280 px uploaded, illustrated, reloaded mid-job, then cancelled an edit and restored the reviewed version, with no page errors.

TODO(verify): one real OpenAI generation through `after()` on Vercel, and a cancellation there.

## Phase 3 · reload, retry and device-width tests

Added a Playwright suite (`tests/e2e/studio.spec.ts`, `playwright.config.ts`). It runs at 375 px and 1280 px against the migrations on a real Postgres through PostgREST 12.2.3, with a local stand-in for Supabase Storage and OpenAI that can inject failures and delays. Its 7 scenarios per width cover:

- draft restore without horizontal scrolling
- a change made just before reload
- an automatic retry after a failed save
- re-uploading after a failed sketch save
- a two-tab conflict
- retrying a failed illustration
- resuming a running illustration after reload, cancelling an edit (the stand-in confirms the image request was aborted), label review persistence and download

CI (`.github/workflows/ci.yml`) runs lint, unit tests, the build and this suite.

The suite found two gaps, which are now fixed. Changes typed within 600 ms of closing or reloading were lost; they are now sent with a keepalive request on `pagehide`. A failed autosave only retried after the next edit; it now retries every 3 seconds and shows "Retrying…", and a conflict with another tab stops autosave until reload. Removing the keepalive flush makes the reload test fail, so the test does cover it.

Phase 3 status: complete except HEIC decode and download-mode enforcement, both deferred.

## Phase 4 · checkout (test mode)

Approved decisions:
- **Products:** posters (`GLOBAL-FAP`) and stretched canvas (`GLOBAL-CAN`, edges mirrored, black or white). Framed prints (`GLOBAL-CFPM`) were removed on 2026-12-03: Prodigi could not supply them.
- **Sizes:** 12 × 18, 16 × 24 and 24 × 36 in, all 2:3 to match the studio frames.
- **Market:** US delivery only, in USD.
- **Pricing:** Prodigi cost plus a fixed per-print markup (placeholder $15.00), with shipping at cost.
- **Integrations:** Prodigi and Stripe run through local stand-ins until keys exist.

`COMMERCE_MODE` (`off` by default, `test` or `live`) gates checkout. Test mode requires an `sk_test_`/`rk_test_` Stripe key and uses Prodigi's sandbox host; it is the only mode that honours `PRODIGI_API_BASE` and `STRIPE_API_BASE` stand-ins. Live mode requires a live key, `PUBLIC_APP_URL` and `pricing.pricingConfirmed`.

Flow and gate:

1. **Proof (`POST /api/proofs`).** The server reads the stored version, measures the JPEG, checks the SKU against Prodigi product details (dimensions in any unit, options, a US-shipping variant and a 2:3 default print area) and computes the transform: orientation, centred cover crop, trim size, bleed, safe margin, print-area pixels and effective DPI. `approve_map_proof` records it only for a version the session owns whose place names were checked, binding that version's image hash.
2. **Quote (`POST /api/quotes`).** The server re-checks the product and quotes the proof through Prodigi for the US in USD. It converts amounts to integer cents without floating point and stores an immutable quote. Database checks enforce unit price = cost + markup, shipping = cost and total = unit × copies + shipping. The quote expires after 30 minutes.
3. **Checkout (`POST /api/checkout`).** `open_map_order` opens one order per quote (idempotent, refused once the quote expires) with a unique `MMA-` merchant reference. It creates a hosted Checkout Session with an idempotency key, line items and shipping taken only from the quote, US-only address collection, and delayed payment methods excluded. The order is accepted only if Stripe's `amount_total` and currency equal the quote; the session id is then recorded once.
4. **Order page.** `/order/[id]` shows the pending order to the browser that placed it.

The database rejects updates to proofs and quotes, and only the service role can write checkout tables.

Validated: build, lint, 23 unit tests, all seven migrations on local Postgres 16, and 20 e2e tests at 375 px and 1280 px. The e2e checkout tests use Prodigi and Stripe stand-ins and cover:
- a canvas proof, quote and checkout, with exact cents compared across the UI, database and Stripe parameters
- the cancel-return notice and the order page
- approval withdrawn when the print changes
- a print Prodigi does not offer is refused
- a server refusal for unchecked place names

TODO(verify):
- every SKU, option value, bleed and safe margin against the Prodigi sandbox
- ~~the real markup, then set `pricingConfirmed`~~ done 2026-12-03: $15 per print
- one real Stripe test Checkout and one Prodigi sandbox quote with real keys
- canvas mockups, paper descriptions and delivery times

TODO(legal): US sales tax (Stripe Tax is not enabled), and the terms, refunds and privacy policies before live mode.

Phase 5 confirms payment through the Stripe webhook. It must check the shipping address country, currency and amount against the quote before it submits to Prodigi.

## Phase 4 · Prodigi API v5

Prodigi checks and quotes moved from v4 to the v5 API, following Prodigi’s v5 OpenAPI spec (5.0.0), saved as `docs/vendor/prodigi-api-v5.openapi.json`.

- **Host and keys:** every call goes to `https://api.prodigi.com/v5`. The `X-API-Key` prefix selects the environment: `sandbox_` (no fulfilment or charges) or `live_`. Test mode requires a sandbox key and live mode a live key; a dashboard key without a prefix gets the right one added, and a key prefixed for the other mode is refused. The v4 sandbox host is no longer used, which is why v5 keys failed with "The print service is unavailable".
- **Products:** `GET /catalogue/variants/{sku}` (`data`). The server checks:
  - the dimensions in inches (or derived from millimetres);
  - the chosen options against `attributeOptions` and `combinations`, filling in any attribute that has a single value and refusing a product that needs a choice the catalogue doesn't make;
  - the shipping regions (a country-code list must include `US`; region labels such as `Worldwide` defer to the quote);
  - the `default` print area, in pixels from `widthMm`/`heightMm` × `recommendedDpi`.

  Approved proofs store the full attribute set Prodigi will receive.
- **Quotes:** `POST /quotes/order` with `catalogueVariantId`, `quantity`, `attributes`, a lowercase `shippingMethod`, `currencyCode: "USD"` and a shipping address. The customer enters a ZIP code and state before **Get price**; the street and city sent to Prodigi are placeholders. The server reads `items`, `shipping` and `tax` in exact cents, refuses a quote for a different method or currency, and stores the request, response, tax and warnings with the quote. Migration `20261202130000_quote_delivery_area.sql` adds `destination_postal_code` and `destination_state` to `map_quotes`.
- **Errors:** failed Prodigi calls are logged with the HTTP status, Prodigi's error `type` and `message`, and the `X-Correlation-Id`; the key is never logged.

Validated: build, lint, 24 unit tests and 26 e2e tests at 375 px and 1280 px, against a v5-shaped Prodigi stand-in.

TODO(verify):
- Against the real sandbox: the attribute names for framed (`color` in the catalogue; v5 examples show `framecolour`) and canvas (`wrap`) prints, SKU coverage, and whether placeholder street and city lines are accepted.
- At fulfilment: re-quote with the address collected by Stripe and compare it with the amount charged.

TODO(legal): v5 order quotes exclude US sales tax (`us_sales_tax_excluded`). Prodigi charges it when an order is charged unless the order sets `usSalesTaxAlreadyCollected: true`, so decide whether to collect sales tax at checkout.

## Phase 4 · Back to Prodigi API v4.0

The Prodigi account issues `test_` keys, which v5 does not accept, so checks and quotes went back to v4.0. The v5 section above is kept for reference.

- **Host and keys:** test mode calls `https://api.sandbox.prodigi.com/v4.0` and live mode `https://api.prodigi.com/v4.0`. `PRODIGI_API_KEY` is sent as `X-API-Key` as given (trimmed); the `sandbox_`/`live_` prefix handling and the `prodigi_key_mode` check are removed.
- **Products:** `GET /products/{sku}`. Dimensions (in, cm or mm), attribute options (single-value options filled in), a variant matching the options that ships to the US, and its default print area in pixels are checked.
- **Quotes:** `POST /quotes` with `shippingMethod`, `destinationCountryCode: "US"`, `currencyCode: "USD"` and `items[{sku, copies, attributes, assets}]`. The chosen method's `costSummary.items` and `shipping` (and `totalTax` when present) are read in exact cents. The customer still enters a ZIP code and state, stored with the quote.
- Failed Prodigi calls are logged with status, `outcome`, `failures` and `traceParent`.

## Phase 5 · fulfilment

- **Migration `20261202170000_fulfilment.sql`:** `map_orders` gains `customer`, `fulfilment_status`, `prodigi_order_id`, `print_asset_key`, `shipments` and `fulfilment_updated_at`; the queue gains attempts, back-off, a ten-minute claim and completion; `map_order_events` logs each step; `map_order_emails` makes each email kind once-only. `confirm_map_payment` gets a seven-argument version that stores the customer and queues fulfilment (the six-argument version stays until this code ships); `claim_map_fulfilment` claims due entries with `for update skip locked`.
- **Worker (`src/lib/fulfilment.ts`):** confirmation email → print file (hash-checked against the proof, cropped, Lanczos resize to the print area, 300 dpi) → fresh Prodigi quote (higher cost → on hold) → `POST /orders` with idempotency key = merchant reference, signed 14-day file link and MD5, callback URL with an HMAC token. Price rises, refused orders and a changed image put the order on hold; other failures retry after 5 min, 30 min, 2 h, 6 h, 12 h, then fail with a problem email.
- **Triggers:** Stripe webhook (`after()`), viewing the order page (due retry, or a refresh after an hour), Prodigi callbacks (re-read the order from Prodigi; the body is not trusted), and a daily Vercel Cron sweep protected by `CRON_SECRET`. The schedule is daily so that it deploys on any Vercel plan.
- **Emails (`src/lib/email.ts`):** Resend, with an idempotency key per order and kind; skipped and logged without `RESEND_API_KEY`/`EMAIL_FROM`.
- **Order page:** fulfilment stage, badge and tracking links.

Validated: build, lint, 32 unit tests and 30 e2e tests at 375 px and 1280 px, against stand-ins for Stripe (session retrieval, signed events), Prodigi orders and callbacks, signed Storage links and Resend.

TODO(verify) against the real services: Prodigi v4 `idempotencyKey`/`AlreadyExists` behaviour and callback shape, Supabase's 50 MB object limit for 24 × 36 in files, and print quality from resampling (an AI upscaler may be needed). Not built: releasing held orders, refunds, and an operator alert for held or failed orders.

Fix after the first sandbox order: print files exceeded `map-assets`' 4 MB limit (upload HTTP 400). Migration `20261202190000_print_bucket.sql` adds the private `map-prints` bucket (50 MB, JPEG) for them, upload errors now include Storage's message, and orders paid before fulfilment shipped move from `not_started` to `queued` when processed. The e2e Storage stand-in enforces each bucket's size limit.

Second sandbox fix: Prodigi's sandbox re-quoted the first order 3 cents higher (items $21.72 → $21.74, shipping $12.98 → $12.99), which put it on hold. Fulfilment now absorbs a rise of up to the larger of $1 and 2% of the quoted cost (`supplierCostTolerance`), and holds only above that. Emails that failed or were skipped are tried again on the next fulfilment attempt; Resend refuses senders on unverified domains such as gmail.com (HTTP 403).

## Phase 5 · order operations

- **Migration `20261202200000_operations.sql`:** `map_orders.refunded_cents` and `disputed_at`; `map_fulfilment_queue.accept_price_rise`; the `refunded` email kind; `map_admin_logins` (hashed client address, for throttling); `requeue_map_fulfilment` puts a held, failed or queued order back in the queue.
- **Admin sign-in (`src/lib/admin-auth.ts`, `admin-session.ts`):** one `ADMIN_PASSWORD` (≥ 12 characters), HMAC-signed 12-hour cookie (httpOnly, SameSite=Strict) keyed to the password, constant-time comparison, ten failures per address per 15 minutes, Origin check on changes. Customer accounts remain Phase 6.
- **Admin (`/admin`, `/admin/orders/[id]`):** order lists (needs attention, in progress, all paid), order detail with history and emails, and actions: release/retry, accept current price, refresh from Prodigi, cancel and refund.
- **Cancel and refund (`src/lib/operations.ts`):** Prodigi `POST /orders/{id}/actions/cancel` first (stops with nothing refunded if Prodigi refuses), then Stripe refund with idempotency key `refund-<order>`, refunded total recorded, refund email to the customer.
- **Stripe webhook:** `charge.refunded` (refunded total read from the charge; never lowered) and `charge.dispute.created`, matched through the payment's metadata.
- **Alerts (`sendAdminAlert`) to `ADMIN_EMAIL`:** on hold, failed, Prodigi cancelled or reported an issue, refund made outside the admin, dispute.

Validated: build, lint, 37 unit tests and the e2e suite (admin sign-in, lockout, origin check, accept price, cancel and refund, refused cancellation, dashboard refund, dispute) at 375 px and 1280 px.

Not built: partial refunds from the admin, reprinting a damaged order, and dispute evidence.

## Fix · edits lost on reload during a save

An edit made while an earlier autosave was still in flight was lost if the page reloaded: the exit save carried the same base revision as the in-flight save, so whichever arrived second was refused as a conflict. Each studio page now has a writer id and numbers its saves; migration `20261202210000_draft_writers.sql` adds `map_projects.last_writer`/`last_writer_seq` and `save_map_draft`, which applies a save at the current revision, or a newer save from the page that wrote last, ignores an older one from that page, and still refuses stale saves from any other tab. The e2e test holds a save's response after the database applies it, edits, reloads, and checks the newest edit survives.

## Sales tax · Stripe Tax

Checkout sessions use `automatic_tax` with tax-exclusive prices (prints `txcd_99999999`, shipping `txcd_92010001`), unless `STRIPE_TAX=off`. The quote, order total and Prodigi cost stay pre-tax. The checkout route compares Stripe's pre-tax amount with the quote; the webhook passes the pre-tax total and the tax to the eight-argument `confirm_map_payment` (migration `20261202220000_sales_tax.sql`, applied to Map Maker Sandbox), which stores `tax_cents`. The order page shows sales tax and total paid; emails, refunds and the admin use total plus tax. Stripe errors are logged with their message, so an inactive Stripe Tax account is visible in the logs.

TODO(legal): register for sales tax where required, and tell Prodigi (resale exemption) so it does not charge sales tax on the wholesale order as well.

## Policies and draft retention

Owner decisions (2026-12-02): Metanomic Automated Systems LLC dba Worldbuilder Maps, single-member LLC; no refunds; drafts kept 30 days. Policy text lives in `src/content/policies.ts` and renders through `PolicyPage` on `/terms`, `/privacy`, `/refunds` and a new `/shipping`; the pending-review banner is gone. Decisions made in drafting, to confirm: free reprints for damaged, faulty, misprinted or lost prints reported within 30 days; a full refund when the print partner cannot fulfil; Pennsylvania governing law; order records kept about seven years. The checkout shows "All sales are final" with links to the terms and refund policy, and the FAQ no longer says printing is in development. Retention: `purge_map_drafts` (security definer) deletes drafts unchanged for 30 days with no orders, returning their image keys for Storage deletion; the daily cron runs it and clears admin sign-in records older than 30 days. TODO(legal): review by a lawyer. Brand renamed to Worldbuilder Maps on 2026-12-03 (domain worldbuildermaps.com); the trade name in the policies follows it.

## Fix · order status links on other devices

The order page only worked in the browser that placed the order (it was tied to the anonymous draft cookie), and a miss showed the draft error. Order links now carry a key (`src/lib/order-link.ts`: HMAC of the order id with `ORDER_LINK_SECRET`, or a secret derived from `SUPABASE_SERVICE_ROLE_KEY`). The Stripe return address and every order email use the keyed link; `/api/orders/[id]` accepts the key or the owning browser, and otherwise answers "That order could not be found. Open it from the link in your order email." The order page sends no referrer and is not indexed. Links in emails sent before this change still work only in the original browser.

## Phase 6 · customer accounts (Shopify pattern)

Owner decision (2026-12-02): copy Shopify's customer accounts. Accounts are optional and never required before checkout; an account is an email address; sign-in is a one-time six-digit code; orders link by the payment email.

- **Migration `20261203000000_customer_accounts.sql`:** `map_customers` (email), `map_sign_in_codes` (HMAC of the code, expiry, attempts, hashed client), `map_projects.owner_user` → customer, an index on the order email, and security-definer functions `ensure_map_customer`, `redeem_map_sign_in_code`, `link_map_drafts`, `open_map_draft`. `purge_map_drafts` keeps account drafts until 12 months after the last sign-in.
- **Sign-in:** `/api/account/code` (same answer whether or not the account exists; 5 codes per address and 10 per client per hour; Origin check) and `/api/account/session` (code, 10 minutes, 5 guesses, single use; signed 90-day `mm_account` cookie; links this browser's drafts).
- **Account:** `/account` lists saved maps (with images, via `/api/assets` for the account owner) and orders (with keyed order links); "Open in studio" moves a map to the current device. New drafts are saved to the account when signed in. The Stripe webhook creates the account for the payment email and links the order's map. Order emails link to `/account`.
- **Privacy and terms** describe accounts, the `mm_account` cookie and the 12-month retention.
- **Fix found by the tests:** leaving the studio by a link within the 600 ms autosave delay lost the change; the studio now flushes unsaved changes when it unmounts.

## Deleting saved maps

Each saved map on `/account` has **Delete** (with a confirmation that it cannot be undone). `DELETE /api/account/maps/[id]` (Origin check, signed-in owner only; other accounts get 404) calls `delete_account_map` (migration `20261203100000_delete_account_maps.sql`, security definer): a map with no orders is deleted with its versions, generations, proofs and quotes, and its images are removed from Storage; a map that was ordered shows **Remove** instead, is detached from the account and the browser, and stays with the order for sales and tax records. The account page now shows the title the customer gave the map, falling back to the sketch's file name. The privacy policy says maps can be deleted from Your maps.
