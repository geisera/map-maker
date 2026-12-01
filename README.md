# Map Maker Atelier

Upload a PNG, JPEG or WebP sketch up to 12 MB. Rotate the photo and trim its edges, choose a map style, and add optional illustration directions. Select **Illustrate sketch** to send the prepared image and directions to OpenAI. Compare the prepared sketch with the finished illustration and download the map as a JPEG.

Run `npm ci` and `npm run dev` to open the studio locally. Set `OPENAI_API_KEY` in the server environment to enable illustration. The default image model is `gpt-image-2`. Use `OPENAI_IMAGE_MODEL` to override it. Uploading, rotating, cropping, and changing settings happen in the browser. Only an explicit illustration request starts image generation.

## Saved drafts

Each upload becomes a draft on the server. The browser keeps a random token in an httpOnly cookie, and the database stores only its SHA-256 hash. Reloading `/create` restores the latest draft for that browser: the sketch, rotation, framing, style, directions, rights confirmation, every illustration version and its place-name review. The cookie renews on each visit and expires after 30 days without one. Clearing cookies or switching devices starts a new draft. Accounts arrive in Phase 6.

The browser saves the sketch as a JPEG with its longest side at most 2048 px, so uploads stay under the 4.5 MB request limit for Vercel functions. Images live in the private `map-assets` bucket and are only served through `/api/assets/[id]` to the session that owns them. Edits start from the stored version on the server.

Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the server environment and apply the migrations in `supabase/migrations/`. See `.env.example`. Run `npm test` for the unit tests.

## End-to-end tests

`npm run test:e2e` runs the Playwright suite in `tests/e2e/` at 375 px and 1280 px. It recreates a `mapmaker_e2e` database from `supabase/migrations/` and serves it through PostgREST. A small local server (`tests/e2e/support/services.mjs`) stands in for Supabase Storage and OpenAI, and the tests use it to inject failures and slow image requests. The suite covers draft restore, a change made just before a reload, save retries, a failed sketch upload, two-tab conflicts, a failed illustration that is retried, an illustration resumed after a reload, a cancelled edit and download.

Requirements: build first with `npm run build`; a Postgres server at `E2E_ADMIN_DATABASE_URL` (default `postgres://postgres:postgres@127.0.0.1:5432/postgres`) and `psql`; a PostgREST 12 binary on the path or at `POSTGREST_BIN`; and Chromium (`npx playwright install chromium`, or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE`). GitHub Actions runs lint, unit tests, the build and this suite on every pull request and on pushes to `main` (`.github/workflows/ci.yml`).

