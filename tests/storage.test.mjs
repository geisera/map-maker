import assert from "node:assert/strict";
import test from "node:test";
import { Conflict, createDraft, latestDraft, NotFound, ownedAsset, StorageUnavailable, updateDraft } from "../src/lib/storage.ts";
import { defaultSettings } from "../src/lib/draft.ts";

const session = "a".repeat(64);
const row = {
  id: "11111111-1111-4111-8111-111111111111", title: "Reedwater.png", style: "loremaster-ink",
  settings: { ...defaultSettings, turns: 1 }, revision: 2, rights_confirmed_at: "2026-12-01T00:00:00Z",
  source_asset_id: "22222222-2222-4222-8222-222222222222",
  map_versions: [{ id: "33333333-3333-4333-8333-333333333333", asset_id: "44444444-4444-4444-8444-444444444444", style: "loremaster-ink", mode: "sketch", labels_reviewed: true, personalization: { title: "Reach", subtitle: "" } }],
};

function stubFetch(t, handler) {
  process.env.SUPABASE_URL = "https://db.example.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init, calls.length);
  });
  return calls;
}

test("restoring a draft filters by the owning session and maps versions", async t => {
  const calls = stubFetch(t, () => Response.json([row]));
  const draft = await latestDraft(session);
  assert.match(calls[0].url, new RegExp(`owner_session=eq\\.${session}`));
  assert.match(calls[0].url, /order=updated_at\.desc&limit=1/);
  assert.equal(calls[0].init.headers.Authorization, "Bearer service-key");
  assert.deepEqual(draft, {
    id: row.id, title: row.title, style: row.style, settings: row.settings, revision: 2, rightsConfirmed: true,
    sourceAssetId: row.source_asset_id,
    versions: [{ id: row.map_versions[0].id, assetId: row.map_versions[0].asset_id, style: "loremaster-ink", mode: "sketch", labelsReviewed: true, personalization: { title: "Reach", subtitle: "" } }],
  });
});

test("stale revisions conflict and foreign drafts are not found", async t => {
  stubFetch(t, (url, init) => Response.json(init.method === "PATCH" ? [] : [row]));
  await assert.rejects(updateDraft(session, row.id, 1, "loremaster-ink", defaultSettings), Conflict);
  t.mock.restoreAll();
  stubFetch(t, () => Response.json([]));
  await assert.rejects(updateDraft(session, row.id, 2, "loremaster-ink", defaultSettings), NotFound);
});

test("assets are only returned through the owning project", async t => {
  const calls = stubFetch(t, () => Response.json([]));
  await assert.rejects(ownedAsset(session, row.source_asset_id), NotFound);
  assert.match(decodeURIComponent(calls[0].url), /map_projects!map_assets_project_id_fkey!inner/);
  assert.match(calls[0].url, new RegExp(`map_projects\\.owner_session=eq\\.${session}`));
});

test("a failed project insert removes the uploaded source object", async t => {
  const calls = stubFetch(t, url => {
    if (url.includes("/rest/v1/rpc/")) return new Response("{}", { status: 500 });
    return new Response("{}", { status: 200 });
  });
  await assert.rejects(createDraft(session, "map.png", "loremaster-ink", defaultSettings, new Uint8Array([0xff, 0xd8, 0xff])), StorageUnavailable);
  const upload = calls.find(call => call.init.method === "POST" && call.url.includes("/storage/v1/object/map-assets/drafts/"));
  const removal = calls.find(call => call.init.method === "DELETE");
  assert.ok(upload && removal);
  const key = JSON.parse(removal.init.body).prefixes[0];
  assert.ok(upload.url.endsWith(key));
});

test("missing configuration fails closed", async () => {
  delete process.env.SUPABASE_URL;
  await assert.rejects(latestDraft(session), StorageUnavailable);
});
