<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Map Maker Atelier

## Architecture

The map uses two independent visual layers:

1. **Raster terrain:** The original sketch and its styled terrain image are separate image layers. `src/lib/terrainRenderer.ts` transforms the source image in a browser canvas and returns a new raster data URL. `MapCanvas` displays these images independently; changing, moving, or deleting a label or landmark never redraws the terrain.
2. **Vector scene graph:** Place labels and landmarks are HTML/SVG-rendered elements positioned over the raster layer. They remain individually selectable, editable, and draggable. Proof export deliberately flattens both layers only at download time.

The local style renderer is isolated behind `renderTerrainStyle(imageDataUrl, style)`. It currently applies palette mapping, edge ink, grain, and a parchment wash. A future remote renderer can replace this function without changing the map editing model.

## Scene-graph JSON schema

The typed schema lives in `src/types/map.ts`. A manifest is a `MapScene`:

```ts
{
  schemaVersion: 1,
  title: string,
  style: "loremaster-ink" | "nautical-parchment" | "vibrant-watercolor",
  sourceImage: string | null, // original image data URL
  sketchOpacity: number,      // 0–100
  items: MapItem[]
}
```

`MapItem` is a discriminated union. A place label has `type: "label"`, `kind: "capital" | "town" | "region" | "water"`, `text`, normalized `x` and `y` coordinates (0–100), and a font `size`. A landmark has `type: "landmark"`, `kind: "mountain" | "castle" | "port" | "forest"`, and normalized `x` and `y` coordinates. Each item has a stable `id`.

## UI

Styling is Tailwind CSS v4 (`src/app/globals.css`). Semantic colour tokens (`bg-paper`, `bg-surface`, `bg-well`, `text-ink`, `text-muted`, `ring-line`, `bg-primary`, `text-accent`, …) are `light-dark()` CSS variables that follow the visitor's system theme unless the footer switch (`src/components/site/ThemeToggle.tsx`) sets `data-theme="light"` or `"dark"` on `<html>` (saved in `localStorage`, applied by a head script before paint), so components should use them instead of raw colours or `dark:` pairs. Shared components (buttons, fields, select, checkbox, alert, badge, panel, segmented control) live in `src/components/ui`, the header, footer and FAQ in `src/components/site`; they follow the Tailwind UI snippets in `/templates`, which are reference material only and are excluded from lint and the Tailwind build. Icons come from `@heroicons/react`; overlays and disclosures use `@headlessui/react`.

## Local commands

- `npm run dev` — start the local Next.js development server.
- `npm run build` — type-check and create a production build.
- `npm test` — run the Node unit tests in `tests/`.
- `npm run test:e2e` — run the Playwright suite in `tests/e2e/` at 375 px and 1280 px after `npm run build`. Needs Postgres (`E2E_ADMIN_DATABASE_URL`) and a PostgREST binary (`POSTGREST_BIN`).

Map edits use `POST /api/map-edit`. Without `OPENAI_API_KEY`, deterministic local parsing handles common commands. With a key configured in `.env.local`, natural-language instructions are parsed through OpenAI; the key is only read by the server route. Drafts are stored in Supabase Postgres and the private `map-assets` Storage bucket, owned by an anonymous httpOnly session cookie (`src/lib/session.ts`, `src/lib/storage.ts`). Print checkout (Phase 4) runs only when `COMMERCE_MODE` is `test` or `live`: the catalogue is `src/config/catalog.ts`, Prodigi API v4.0 product checks and quotes are in `src/lib/prodigi.ts` (sandbox `https://api.sandbox.prodigi.com/v4.0` in test mode, `https://api.prodigi.com/v4.0` in live mode), and hosted Stripe Checkout is in `src/lib/stripe.ts`. Fulfilment (Phase 5) is `src/lib/fulfilment.ts`: the Stripe webhook queues paid orders, the worker renders the print file (`src/lib/print-file.ts`, sharp), re-checks the price and creates the Prodigi order; Prodigi callbacks and a daily cron refresh status, and `src/lib/email.ts` sends order emails through Resend. The orders admin (`/admin`, `src/components/admin`, `src/app/api/admin`) signs in with `ADMIN_PASSWORD` (`src/lib/admin-auth.ts`), and its actions (release, accept price, refresh, cancel and refund) are in `src/lib/operations.ts`; alerts go to `ADMIN_EMAIL`. Customer accounts (`/account`) follow Shopify's pattern: no sign-up, a six-digit code emailed to the customer, orders linked by payment email (`src/lib/accounts.ts`, `src/app/api/account`).
