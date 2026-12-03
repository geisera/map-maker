# Worldbuilder Maps

Upload a PNG, JPEG or WebP sketch up to 12 MB. Rotate the photo and trim its edges, choose a map style, and add optional illustration directions. Select **Illustrate sketch** to send the prepared image and directions to OpenAI. Compare the prepared sketch with the finished illustration and download the map as a JPEG.

Run `npm ci` and `npm run dev` to open the studio locally. Set `OPENAI_API_KEY` in the server environment to enable illustration. The default image model is `gpt-image-2`. Use `OPENAI_IMAGE_MODEL` to override it. Uploading, rotating, cropping, and changing settings happen in the browser. Only an explicit illustration request starts image generation.

## Saved drafts

Each upload becomes a draft on the server. The browser keeps a random token in an httpOnly cookie, and the database stores only its SHA-256 hash. Reloading `/create` restores the latest draft for that browser: the sketch, rotation, framing, style, directions, rights confirmation, every illustration version and its place-name review. The cookie renews on each visit and expires after 30 days without one. Clearing cookies or switching devices starts a new draft. Accounts arrive in Phase 6.

The browser saves the sketch as a JPEG with its longest side at most 2048 px, so uploads stay under the 4.5 MB request limit for Vercel functions. Images live in the private `map-assets` bucket and are only served through `/api/assets/[id]` to the session that owns them. Edits start from the stored version on the server.

Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the server environment and apply the migrations in `supabase/migrations/`. See `.env.example`. Run `npm test` for the unit tests.

## End-to-end tests

`npm run test:e2e` runs the Playwright suite in `tests/e2e/` at 375 px and 1280 px. It recreates a `mapmaker_e2e` database from `supabase/migrations/` and serves it through PostgREST. A small local server (`tests/e2e/support/services.mjs`) stands in for Supabase Storage and OpenAI, and the tests use it to inject failures and slow image requests. The suite covers draft restore, a change made just before a reload, save retries, a failed sketch upload, two-tab conflicts, a failed illustration that is retried, an illustration resumed after a reload, a cancelled edit and download.

Requirements: build first with `npm run build`; a Postgres server at `E2E_ADMIN_DATABASE_URL` (default `postgres://postgres:postgres@127.0.0.1:5432/postgres`) and `psql`; a PostgREST 12 binary on the path or at `POSTGREST_BIN`; and Chromium (`npx playwright install chromium`, or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE`). GitHub Actions runs lint, unit tests, the build and this suite on every pull request and on pushes to `main` (`.github/workflows/ci.yml`).

## Print checkout (test mode)

When `COMMERCE_MODE=test` and `PRODIGI_API_KEY` and a Stripe test key (`sk_test_…`) are set, an **Order a print** section appears under a finished map. Its products are fine art posters, framed prints and stretched canvas, in 12 × 18, 16 × 24 and 24 × 36 in, shipped to the US and priced in USD. Before ordering, the customer has to check the place names. They then pick a print and approve a proof that shows the trimmed edge and the safe area, enter a delivery ZIP code and state, choose copies and delivery, get a price, and continue to hosted Stripe Checkout.

If the section does not appear, open `/api/catalog`: when checkout is off, `disabledReason` names the setting at fault (`mode_off`, `mode_invalid`, `keys_missing`, `stripe_key_mode`, `pricing_unconfirmed`, `app_url_missing`, `stand_in_invalid`), describing keys only by their prefix. The same reason is logged as `[commerce] checkout disabled (…)`. Settings are trimmed of spaces and surrounding quotes. Environment variable changes on Vercel apply only after a redeploy.

- **Catalogue:** `src/config/catalog.ts`. Every SKU, option, dimension and bleed is TODO(verify). The server checks each SKU against Prodigi API v4.0 product details (`GET /products/{sku}`: dimensions, attribute options, a US-shipping variant, default print area) before it approves a proof or quotes a price, and refuses any mismatch. Prices come from `POST /quotes` for US delivery; the customer's ZIP code and state are stored with the quote. Test mode uses `https://api.sandbox.prodigi.com/v4.0` and live mode `https://api.prodigi.com/v4.0`, each with the key Prodigi issues for that environment.
- **Sales tax:** Stripe Tax adds US sales tax at checkout once Stripe knows the delivery address (prices are tax-exclusive; prints use tax code `txcd_99999999`, shipping `txcd_92010001`). The quote and order total stay pre-tax; the tax collected is stored in `map_orders.tax_cents`, shown on the order page and admin, and included in emails and refunds. Checkout works before Stripe Tax is set up, but Stripe only charges tax in the states added under Tax → Registrations in the dashboard; until then the tax is $0. Set `STRIPE_TAX=off` to turn it off.
- **Price:** Prodigi's unit cost plus `pricing.unitMarkupCents` per print, with shipping at Prodigi's cost. The markup is $15, confirmed 2026-12-03, and stays on the server: customers see only the unit price, shipping and total. Live mode refuses to start unless `pricing.pricingConfirmed` is true.
- **Records:** approved proofs and quotes are immutable rows. A proof binds the version's image hash, SKU, options and print transform. A quote holds integer-cent amounts for 30 minutes, and Stripe is sent exactly those amounts.

## Fulfilment (Phase 5)

1. **Payment:** Stripe's `checkout.session.completed` webhook (`/api/webhooks/stripe`, needs `STRIPE_WEBHOOK_SECRET`) marks the order paid, stores the customer's name, email and delivery address, and queues fulfilment in the same transaction.
2. **Print file:** the stored illustration is checked against the proof's image hash, cropped exactly as the proof showed it, resized to Prodigi's print area (Lanczos, 300 dpi, sRGB JPEG) with `sharp`, and stored at `<order id>.jpg` in the private `map-prints` bucket (50 MB limit; `map-assets` allows 4 MB).
3. **Price check:** Prodigi is asked for a fresh quote. A rise of up to $1 or 2% of the quoted cost, whichever is larger (`supplierCostTolerance` in `src/config/catalog.ts`), comes out of the markup; a larger rise puts the order on hold and nothing is sent.
4. **Prodigi order:** `POST /orders` with the merchant reference as idempotency key, a 14-day signed link to the print file and its MD5, the Stripe address, and a callback URL with a per-order token. A retry or a repeated webhook never orders twice.
5. **Updates:** Prodigi's callbacks (`/api/webhooks/prodigi`) trigger a fresh `GET /orders/{id}`; the order page shows the stage and tracking links.
6. **Emails** (Resend; `RESEND_API_KEY`, `EMAIL_FROM`): order confirmed, shipped with tracking, and a problem notice if Prodigi cancels or the order cannot be sent. Each is sent at most once per order; one that failed or was skipped is tried again on the next fulfilment attempt.

Fulfilment runs right after payment. Temporary failures are retried after 5 min, 30 min, 2 h, 6 h and 12 h; after six attempts the order is marked failed and the customer emailed. Retries run when the order page is viewed and in a daily Vercel Cron sweep (`vercel.json`, `/api/cron/fulfilment`, needs `CRON_SECRET`), which also refreshes orders Prodigi has not reported on for six hours. Every step is written to `map_order_events`. Logs are prefixed `[fulfilment]`, `[prodigi]`, `[email]`, `[alert]` and `[admin]`.

## Orders admin

`/admin` (not indexed) is for the operator. It needs `ADMIN_PASSWORD` (at least 12 characters): signing in sets a signed, httpOnly, same-site cookie for 12 hours, changing the password signs everyone out, and ten failed attempts from one address lock it out for 15 minutes. Changes must come from the site's own pages (Origin check).

- **Orders:** needs attention (on hold, failed, cancelled, disputed), in progress, or all paid orders, with customer, status, refunds and the last error.
- **Order page:** print, quote and Prodigi cost, customer and delivery address, tracking, the full event history and the emails sent.
- **Prodigi charges:** read live from Prodigi (`GET /orders/{id}`, its `charges`) through `/api/admin/orders/[id]/charges`: invoice number, each line, tax and total billed, and the margin (pre-tax payment less the pre-tax share of refunds, less Prodigi's total; before Stripe fees; only when Prodigi bills in the order's currency). Invoice PDFs are not in Prodigi's API; they are in the Prodigi dashboard under Settings → Billing. Orders placed in test mode are only in Prodigi's sandbox, so their charges cannot be read once `COMMERCE_MODE=live`.
- **Actions:** *Release* or *Retry* puts a held or failed order back in the queue and runs it; *Accept current price and send* releases an order held for a price rise without the price check; *Refresh from Prodigi* re-reads its status; *Cancel and refund* cancels the Prodigi order (refused once Prodigi has started production, in which case nothing is refunded), stops fulfilment, refunds the payment in full through Stripe and emails the customer. Shipped orders are refunded from the Stripe dashboard.
- **Stripe events:** add `charge.refunded` and `charge.dispute.created` to the webhook endpoint. Refunds made in the Stripe dashboard update the order's refunded total; disputes mark the order.
- **Alerts** go to `ADMIN_EMAIL` when an order is put on hold or fails, Prodigi cancels it or reports an issue, a refund is made outside the admin, or a payment is disputed.

## Policies and retention

The terms, privacy, refunds and reprints, and shipping pages are written in `src/content/policies.ts` for Metanomic Automated Systems LLC, doing business as Worldbuilder Maps (single-member LLC): all sales are final, with free reprints for damaged, faulty or lost prints, and drafts are deleted 30 days after they last change. Their contact line uses `SUPPORT_EMAIL` (or `EMAIL_REPLY_TO`) at build time. The checkout states that sales are final and links the terms and refund policy. The daily cron deletes drafts unchanged for 30 days that have no orders, with their images (`purge_map_drafts`, migration `20261202230000_draft_retention.sql`), and admin sign-in records older than 30 days. TODO(legal): lawyer review before live checkout.

## Customer accounts

Accounts follow Shopify's customer accounts: no sign-up and no password. `/account` ("Your maps" in the header) asks for an email address and sends a six-digit code (10 minutes, five guesses, five codes per address and ten per client per hour); signing in sets a signed `mm_account` cookie for 90 days. Orders belong to the account with the email they were paid with (the Stripe webhook creates the account and links the order's map), so a customer who never signed in sees all their orders the first time they do. In the studio, **Save to your account** asks for an email and the emailed code in a dialog and saves the map without leaving the studio (signed-in customers see where it is saved instead). Signing in saves the drafts in that browser to the account, and drafts made while signed in are saved straight away; "Open in studio" moves a saved map to the current device. "Delete" removes a saved map with its versions and images; a map that was ordered is only removed from the account and kept with its order (`delete_account_map`, migration `20261203100000_delete_account_maps.sql`). Saved maps are kept until 12 months after the last sign-in; anonymous drafts still last 30 days. Order emails link to `/account`. Code is in `src/lib/accounts.ts`, `src/lib/account-session.ts`, `src/app/api/account` and `src/components/account`; migration `20261203000000_customer_accounts.sql`.
