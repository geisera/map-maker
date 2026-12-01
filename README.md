# Map Maker Atelier

Upload a PNG, JPEG or WebP sketch up to 12 MB. Rotate the photo and trim its edges, choose a map style, and add optional illustration directions. Select **Illustrate sketch** to send the prepared image and directions to OpenAI. Compare the prepared sketch with the finished illustration and download the map as a JPEG.

Run `npm ci` and `npm run dev` to open the studio locally. Set `OPENAI_API_KEY` in the server environment to enable illustration. The default image model is `gpt-image-2`. Use `OPENAI_IMAGE_MODEL` to override it. Uploading, rotating, cropping, and changing settings happen in the browser. Only an explicit illustration request starts image generation.

## Saved drafts

Each upload becomes a draft on the server. The browser keeps a random token in an httpOnly cookie, and the database stores only its SHA-256 hash. Reloading `/create` restores the latest draft for that browser: the sketch, rotation, framing, style, directions, rights confirmation, every illustration version and its place-name review. The cookie renews on each visit and expires after 30 days without one. Clearing cookies or switching devices starts a new draft. Accounts arrive in Phase 6.

The browser saves the sketch as a JPEG with its longest side at most 2048 px, so uploads stay under the 4.5 MB request limit for Vercel functions. Images live in the private `map-assets` bucket and are only served through `/api/assets/[id]` to the session that owns them. Edits start from the stored version on the server.

Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the server environment and apply the migrations in `supabase/migrations/`. See `.env.example`. Run `npm test` for the unit tests.

