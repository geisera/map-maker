import { createHash } from "node:crypto";
import { defaultSettings, parsePersonalization, parseSettings, type Draft, type DraftSettings, type DraftVersion, type GenerationState, type Personalization } from "./draft.ts";

// Server-only access to Supabase Postgres (PostgREST) and private Storage with the service role.
// Every query that reads or changes a draft filters by the hashed session that owns it.

const bucket = "map-assets";
// Print-ready files are far larger than drafts, so they have their own private bucket.
const printBucket = "map-prints";

export class StorageUnavailable extends Error {}
export class NotFound extends Error {}
export class Conflict extends Error {}
export class Busy extends Error {}
export class LabelsNotReviewed extends Error {}
export class QuoteExpired extends Error {}

function config() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new StorageUnavailable("Draft storage is not configured");
  return { url, key };
}

async function call(path: string, init: RequestInit & { timeout?: number } = {}) {
  const { url, key } = config();
  const response = await fetch(new URL(path, url), {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, ...init.headers },
    signal: AbortSignal.timeout(init.timeout ?? 10000),
    cache: "no-store",
  }).catch(() => { throw new StorageUnavailable("Draft storage did not respond"); });
  return response;
}

export async function rest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await call(`/rest/v1/${path}`, {
    ...init, headers: { "Content-Type": "application/json", ...init.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    if (body?.code === "P0002") throw new NotFound();
    if (body?.code === "MMBSY") throw new Busy();
    if (body?.code === "MMLBL") throw new LabelsNotReviewed();
    if (body?.code === "MMEXP") throw new QuoteExpired();
    throw new StorageUnavailable(`Draft database returned HTTP ${response.status}`);
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const objectPath = (key: string, from = bucket) => `${from}/${key.split("/").map(encodeURIComponent).join("/")}`;

async function putObject(key: string, bytes: Uint8Array, { upsert = false, timeout = 30000, to = bucket, contentType = "image/jpeg" } = {}) {
  const response = await call(`/storage/v1/object/${objectPath(key, to)}`, {
    method: "POST", body: Buffer.from(bytes), timeout,
    headers: { "Content-Type": contentType, "x-upsert": String(upsert), "Cache-Control": "no-store" },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string; message?: string } | null;
    throw new StorageUnavailable(`Asset upload to ${to} returned HTTP ${response.status}${body?.message || body?.error ? `: ${body.message ?? body.error}` : ""}`);
  }
}

async function removeObject(key: string) {
  await call(`/storage/v1/object/${bucket}`, {
    method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: [key] }),
  }).catch(() => undefined);
}

export async function readObject(key: string, from = bucket) {
  const response = await call(`/storage/v1/object/authenticated/${objectPath(key, from)}`, { timeout: 60000 });
  if (response.status === 400 || response.status === 404) throw new NotFound();
  if (!response.ok) throw new StorageUnavailable(`Asset download returned HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const eq = (value: string) => `eq.${encodeURIComponent(value)}`;

type ProjectRow = {
  id: string; title: string; style: string; settings: unknown; revision: number;
  rights_confirmed_at: string | null; source_asset_id: string | null;
  map_versions: { id: string; asset_id: string; style: string; mode: "sketch" | "edit"; labels_reviewed: boolean; personalization: unknown }[];
  map_generations?: { id: string; mode: "sketch" | "edit"; created_at: string }[];
};
// Explicit foreign-key hints keep embeds unambiguous now that map_generations also links projects and versions.
const projectSelect = "id,title,style,settings,revision,rights_confirmed_at,source_asset_id,"
  + "map_versions!map_versions_project_id_fkey(id,asset_id,style,mode,labels_reviewed,personalization,created_at),"
  + "map_generations!map_generations_project_id_fkey(id,mode,created_at)";
const embedFilters = "&map_versions.order=created_at.asc&map_generations.status=eq.running&map_generations.order=created_at.desc&map_generations.limit=1";

function toDraft(row: ProjectRow): Draft {
  return {
    id: row.id, title: row.title, style: row.style, revision: row.revision,
    settings: parseSettings(row.settings) ?? defaultSettings,
    rightsConfirmed: row.rights_confirmed_at !== null,
    sourceAssetId: row.source_asset_id ?? "",
    versions: (row.map_versions ?? []).map(version => ({
      id: version.id, assetId: version.asset_id, style: version.style, mode: version.mode, labelsReviewed: version.labels_reviewed,
      personalization: parsePersonalization(version.personalization) ?? { title: "", subtitle: "" },
    })),
    runningGeneration: row.map_generations?.[0]
      ? { id: row.map_generations[0].id, mode: row.map_generations[0].mode, startedAt: row.map_generations[0].created_at } : null,
  };
}

async function findProject(session: string, filter: string) {
  const rows = await rest<ProjectRow[]>(
    `map_projects?select=${projectSelect}&owner_session=${eq(session)}&source_asset_id=not.is.null${filter}${embedFilters}`,
  );
  return rows[0] ? toDraft(rows[0]) : null;
}

export function latestDraft(session: string) {
  return findProject(session, "&order=updated_at.desc&limit=1");
}

export async function ownedDraft(session: string, id: string) {
  const draft = await findProject(session, `&id=${eq(id)}`);
  if (!draft) throw new NotFound();
  return draft;
}

export async function createDraft(session: string, title: string, style: string, settings: DraftSettings, source: Uint8Array) {
  const id = crypto.randomUUID();
  const key = `drafts/${id}/source-${crypto.randomUUID()}.jpg`;
  await putObject(key, source);
  try {
    await rest("rpc/create_map_project", { method: "POST", body: JSON.stringify({
      p_project: id, p_session: session, p_title: title, p_style: style, p_settings: settings,
      p_object_key: key, p_byte_size: source.length, p_sha256: sha256(source),
    }) });
  } catch (error) {
    await removeObject(key);
    throw error;
  }
  return ownedDraft(session, id);
}

// Saves framing and style. writer/seq identify the browser page and order its saves (see migration
// 20261202210000_draft_writers.sql); without them only the current revision is accepted.
export async function updateDraft(session: string, id: string, revision: number, style: string, settings: DraftSettings,
  writer: { id: string; seq: number } | null = null) {
  const result = await rest<string>("rpc/save_map_draft", { method: "POST", body: JSON.stringify({
    p_session: session, p_project: id, p_revision: revision, p_writer: writer?.id ?? null, p_seq: writer?.seq ?? null,
    p_style: style, p_settings: settings,
  }) });
  if (result === "conflict") throw new Conflict();
  return ownedDraft(session, id);
}

export async function recordRights(session: string, id: string) {
  const rows = await rest<{ id: string }[]>(
    `map_projects?id=${eq(id)}&owner_session=${eq(session)}&rights_confirmed_at=is.null&select=id`,
    { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({
      rights_version: 1, rights_confirmed_at: new Date().toISOString(),
    }) },
  );
  if (!rows[0]) await ownedDraft(session, id);
}

export async function ownedAsset(session: string, id: string) {
  const rows = await rest<{ object_key: string; role: string; map_projects: { title: string } }[]>(
    `map_assets?id=${eq(id)}&select=object_key,role,map_projects!map_assets_project_id_fkey!inner(owner_session,title)&map_projects.owner_session=${eq(session)}`,
  );
  if (!rows[0]) throw new NotFound();
  return { object_key: rows[0].object_key, role: rows[0].role, title: rows[0].map_projects.title };
}

// Reads the stored image of a version so an edit can start from it.
export async function versionAsset(session: string, projectId: string, versionId: string) {
  const draft = await ownedDraft(session, projectId);
  const version = draft.versions.find(item => item.id === versionId);
  if (!version) throw new NotFound();
  const rows = await rest<{ map_assets: { object_key: string } | null }[]>(
    `map_versions?id=${eq(versionId)}&project_id=${eq(projectId)}&select=map_assets(object_key)`,
  );
  const key = rows[0]?.map_assets?.object_key;
  if (!key) throw new NotFound();
  return { bytes: await readObject(key), personalization: version.personalization };
}

export async function setLabelsReviewed(session: string, versionId: string, labelsReviewed: boolean) {
  const rows = await rest<{ id: string; project_id: string }[]>(
    `map_versions?id=${eq(versionId)}&select=id,project_id,map_projects!inner(owner_session)&map_projects.owner_session=${eq(session)}`,
  );
  if (!rows[0]) throw new NotFound();
  await rest(`map_versions?id=${eq(versionId)}&project_id=${eq(rows[0].project_id)}`, {
    method: "PATCH", body: JSON.stringify({ labels_reviewed: labelsReviewed }),
  });
}

type GenerationRow = {
  id: string; project_id: string; status: GenerationState["status"]; mode: "sketch" | "edit";
  error: string | null; version_id: string | null; created_at: string;
};
const expiryMs = 6 * 60 * 1000;

export async function startGeneration(session: string, projectId: string, job: {
  mode: "sketch" | "edit"; style: string; directions: string; personalization: Personalization; prompt: string;
  parentVersionId: string | null; input: Uint8Array | null;
}) {
  const key = job.input ? `drafts/${projectId}/input-${crypto.randomUUID()}.jpg` : null;
  if (key && job.input) await putObject(key, job.input);
  try {
    return await rest<string>("rpc/start_map_generation", { method: "POST", body: JSON.stringify({
      p_session: session, p_project: projectId, p_mode: job.mode, p_style: job.style, p_directions: job.directions,
      p_personalization: job.personalization, p_prompt: job.prompt, p_parent: job.parentVersionId,
      p_input_key: key, p_input_bytes: job.input?.length ?? null, p_input_sha256: job.input ? sha256(job.input) : null,
    }) });
  } catch (error) {
    if (key) await removeObject(key);
    throw error;
  }
}

// The job as the owning session sees it. Jobs past the platform time limit are reported as failed.
export async function generationState(session: string, id: string): Promise<GenerationState> {
  const read = () => rest<GenerationRow[]>(
    `map_generations?id=${eq(id)}&select=id,project_id,status,mode,error,version_id,created_at,map_projects!inner(owner_session)&map_projects.owner_session=${eq(session)}`,
  );
  let row = (await read())[0];
  if (!row) throw new NotFound();
  if (row.status === "running" && Date.now() - Date.parse(row.created_at) > expiryMs) {
    await rest("rpc/expire_map_generations", { method: "POST", body: JSON.stringify({ p_project: row.project_id }) });
    row = (await read())[0] ?? row;
  }
  let version: DraftVersion | null = null;
  if (row.status === "succeeded" && row.version_id) {
    version = (await ownedDraft(session, row.project_id)).versions.find(item => item.id === row.version_id) ?? null;
  }
  return { id: row.id, status: row.status, mode: row.mode, error: row.error, version };
}

export async function cancelGeneration(session: string, id: string) {
  await rest<string>("rpc/cancel_map_generation", { method: "POST", body: JSON.stringify({ p_session: session, p_job: id }) });
  return generationState(session, id);
}

// Worker-side calls. The worker already holds an id it created for an owned draft.
export async function generationRunning(id: string) {
  const rows = await rest<{ status: string }[]>(`map_generations?id=${eq(id)}&select=status`);
  return rows[0]?.status === "running";
}

export async function completeGeneration(id: string, projectId: string, output: Uint8Array) {
  const key = `drafts/${projectId}/output-${crypto.randomUUID()}.jpg`;
  await putObject(key, output);
  let version: string | null;
  try {
    version = await rest<string | null>("rpc/complete_map_generation", { method: "POST", body: JSON.stringify({
      p_job: id, p_object_key: key, p_byte_size: output.length, p_sha256: sha256(output),
    }) });
  } catch (error) {
    await removeObject(key);
    throw error;
  }
  if (!version) await removeObject(key); // Cancelled or expired before the output was stored.
  return version;
}

export async function failGeneration(id: string, message: string) {
  await rest(`map_generations?id=${eq(id)}&status=eq.running`, { method: "PATCH", body: JSON.stringify({
    status: "failed", error: message.slice(0, 300), finished_at: new Date().toISOString(),
  }) });
}

// ---- Checkout records (Phase 4). Every read filters by the session that owns the draft. ----

export type ProofRow = {
  id: string; project_id: string; version_id: string; output_sha256: string; product: string; size: string;
  sku: string; attributes: Record<string, string>; transform: unknown; approved_at: string;
};
export type QuoteRow = {
  id: string; project_id: string; proof_id: string; copies: number; shipping_method: string; currency: string;
  unit_cost_cents: number; shipping_cost_cents: number; unit_markup_cents: number; unit_price_cents: number;
  shipping_price_cents: number; total_cents: number; expires_at: string;
};
export type OrderRow = {
  id: string; project_id: string; quote_id: string; proof_id: string; merchant_reference: string; status: string;
  currency: string; total_cents: number; stripe_session_id: string | null; created_at: string;
};
const owned = (session: string) => `map_projects!inner(owner_session)&map_projects.owner_session=${eq(session)}`;
// Drops the embedded ownership join from a row before returning it.
function strip<T extends object>(row: T & { map_projects?: unknown }): T {
  const copy: Record<string, unknown> = { ...row };
  delete copy.map_projects;
  return copy as T;
}

export async function approveProof(session: string, projectId: string, versionId: string, proof: {
  product: string; size: string; sku: string; attributes: Record<string, string>; transform: unknown;
}) {
  const id = await rest<string>("rpc/approve_map_proof", { method: "POST", body: JSON.stringify({
    p_session: session, p_project: projectId, p_version: versionId, p_product: proof.product, p_size: proof.size,
    p_sku: proof.sku, p_attributes: proof.attributes, p_transform: proof.transform,
  }) });
  return ownedProof(session, id);
}

export async function ownedProof(session: string, id: string) {
  const rows = await rest<ProofRow[]>(`map_proofs?id=${eq(id)}&select=*,${owned(session)}`);
  if (!rows[0]) throw new NotFound();
  return strip(rows[0]);
}

export async function insertQuote(quote: Omit<QuoteRow, "id"> & {
  destination_country: string; destination_postal_code: string | null; destination_state: string | null; supplier_quote: unknown;
}) {
  const rows = await rest<QuoteRow[]>("map_quotes?select=*", {
    method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(quote),
  });
  return rows[0];
}

export async function ownedQuote(session: string, id: string) {
  const rows = await rest<QuoteRow[]>(`map_quotes?id=${eq(id)}&select=*,${owned(session)}`);
  if (!rows[0]) throw new NotFound();
  return strip(rows[0]);
}

export async function openOrder(session: string, quoteId: string) {
  const id = await rest<string>("rpc/open_map_order", { method: "POST", body: JSON.stringify({ p_session: session, p_quote: quoteId }) });
  return ownedOrder(session, id);
}

export async function ownedOrder(session: string, id: string) {
  const rows = await rest<OrderRow[]>(`map_orders?id=${eq(id)}&select=*,${owned(session)}`);
  if (!rows[0]) throw new NotFound();
  return strip(rows[0]);
}

// Records the Stripe session once. Returns false when another request recorded a different session first.
// The discount code applied to the session, if any, is recorded with it.
export async function attachCheckoutSession(orderId: string, sessionId: string, promotion: { code: string; id: string } | null = null) {
  const rows = await rest<{ id: string }[]>(`map_orders?id=${eq(orderId)}&stripe_session_id=is.null&select=id`, {
    method: "PATCH", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ stripe_session_id: sessionId, promotion_code: promotion?.code ?? null, stripe_promotion_code: promotion?.id ?? null,
      updated_at: new Date().toISOString() }),
  });
  if (rows[0]) return true;
  const current = await rest<{ stripe_session_id: string | null }[]>(`map_orders?id=${eq(orderId)}&select=stripe_session_id`);
  return current[0]?.stripe_session_id === sessionId;
}

export function draftFailure(error: unknown) {
  if (error instanceof NotFound) return Response.json({ error: "That draft could not be found. Upload your sketch again." }, { status: 404 });
  if (error instanceof LabelsNotReviewed) return Response.json({ error: "Check the place names against your sketch before ordering a print." }, { status: 409 });
  if (error instanceof QuoteExpired) return Response.json({ error: "This price has expired. Get a new price to continue." }, { status: 409 });
  if (error instanceof Busy) return Response.json({ error: "An illustration is already running for this draft." }, { status: 409 });
  if (error instanceof Conflict) return Response.json({ error: "This draft changed in another tab. Reload to continue." }, { status: 409 });
  return Response.json({ error: "Draft saving is temporarily unavailable. Try again shortly." }, { status: 503 });
}

export type Customer = {
  name: string; email: string | null; phone: string | null;
  // The delivery address; null for a digital file, which nothing ships.
  address: { line1: string; line2: string | null; city: string; state: string; postalCode: string; country: string } | null;
};

// total is the pre-tax amount (it must match the quote); tax is what Stripe Tax added.
// total is the pre-tax amount paid; discount what a discount code took off (the two add up to the quote).
export async function confirmMapPayment(order: string, reference: string, session: string, total: number, currency: string,
  country: string, customer: Customer, tax: number, discount = 0) {
  return rest<boolean>("rpc/confirm_map_payment", {
    method: "POST",
    body: JSON.stringify({ p_order: order, p_reference: reference, p_session: session, p_total: total, p_currency: currency,
      p_country: country, p_customer: customer, p_tax: tax, p_discount: discount }),
  });
}

// ---- Fulfilment (Phase 5). Server-side only: these read orders without a browser session. ----

export type FulfilmentStatus = "not_started" | "queued" | "on_hold" | "submitted" | "in_production" | "shipped" | "cancelled" | "failed" | "delivered";
export type Shipment = { id: string; carrier: string | null; service: string | null; trackingNumber: string | null; trackingUrl: string | null; dispatchedAt: string | null; status: string | null };
export type FulfilmentOrder = OrderRow & {
  customer: Customer | null; fulfilment_status: FulfilmentStatus; prodigi_order_id: string | null;
  print_asset_key: string | null; shipments: Shipment[]; fulfilment_updated_at: string | null;
  refunded_cents: number; disputed_at: string | null; tax_cents: number;
  discount_cents?: number; promotion_code?: string | null;
  map_quotes: QuoteRow & { destination_postal_code: string | null; destination_state: string | null };
  map_proofs: ProofRow & { map_versions: { style: string; personalization: unknown; map_assets: { object_key: string; sha256: string } | null } | null };
};
export type QueueEntry = { order_id: string; attempts: number; next_attempt_at: string; locked_until: string | null; last_error: string | null; done_at: string | null; accept_price_rise: boolean };

export async function claimFulfilment(orderId: string | null, limit = 5) {
  const rows = await rest<string[] | { claim_map_fulfilment: string }[]>("rpc/claim_map_fulfilment", {
    method: "POST", body: JSON.stringify({ p_order: orderId, p_limit: limit }),
  });
  return rows.map(row => typeof row === "string" ? row : row.claim_map_fulfilment);
}

export async function queueEntry(orderId: string) {
  const rows = await rest<QueueEntry[]>(`map_fulfilment_queue?order_id=${eq(orderId)}&select=*`);
  return rows[0] ?? null;
}

export async function updateQueue(orderId: string, change: Partial<Omit<QueueEntry, "order_id">>) {
  await rest(`map_fulfilment_queue?order_id=${eq(orderId)}`, { method: "PATCH", body: JSON.stringify(change) });
}

export async function fulfilmentOrder(orderId: string) {
  const rows = await rest<FulfilmentOrder[]>(`map_orders?id=${eq(orderId)}&select=*,`
    + "map_quotes!map_orders_quote_id_fkey(*),map_proofs!map_orders_proof_id_fkey(*,map_versions(style,personalization,map_assets(object_key,sha256)))");
  if (!rows[0]) throw new NotFound();
  return rows[0];
}

export async function updateFulfilment(orderId: string, change: Partial<Pick<FulfilmentOrder,
  "fulfilment_status" | "prodigi_order_id" | "print_asset_key" | "shipments">>) {
  await rest(`map_orders?id=${eq(orderId)}`, { method: "PATCH", body: JSON.stringify({
    ...change, fulfilment_updated_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }) });
}

export async function recordOrderEvent(orderId: string, kind: string, detail: Record<string, unknown> = {}) {
  await rest("map_order_events", { method: "POST", body: JSON.stringify({ order_id: orderId, kind, detail }) });
}

// Orders Prodigi is working on whose status has not been refreshed for a while.
export async function staleSubmittedOrders(olderThan: Date, limit = 10) {
  const rows = await rest<{ id: string }[]>(`map_orders?select=id&prodigi_order_id=not.is.null`
    + `&fulfilment_status=in.(submitted,in_production)&fulfilment_updated_at=lt.${encodeURIComponent(olderThan.toISOString())}`
    + `&order=fulfilment_updated_at.asc&limit=${limit}`);
  return rows.map(row => row.id);
}

// Reserves an email so it is sent at most once. Returns false when it was already reserved.
export async function reserveEmail(orderId: string, kind: "confirmed" | "shipped" | "problem" | "refunded" | "digital") {
  const response = await call("/rest/v1/map_order_emails", {
    method: "POST", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ order_id: orderId, kind }),
  });
  if (!response.ok && response.status !== 409) throw new StorageUnavailable(`Email record returned HTTP ${response.status}`);
  if (response.ok) return true;
  // An email that failed or was skipped (not configured) may be tried again; one sent or sending may not.
  const retried = await rest<unknown[]>(`map_order_emails?order_id=${eq(orderId)}&kind=${eq(kind)}&status=in.(failed,skipped)`, {
    method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ status: "sending", provider_id: null }),
  });
  return retried.length > 0;
}

export async function finishEmail(orderId: string, kind: string, status: "sent" | "skipped" | "failed", providerId: string | null = null) {
  await rest(`map_order_emails?order_id=${eq(orderId)}&kind=${eq(kind)}`, {
    method: "PATCH", body: JSON.stringify({ status, provider_id: providerId }),
  });
}

export async function storePrintFile(orderId: string, bytes: Uint8Array) {
  const key = `${orderId}.jpg`;
  await putObject(key, bytes, { upsert: true, timeout: 120000, to: printBucket });
  return key;
}

export const readPrintFile = (key: string) => readObject(key, printBucket);

// The order's packing slip, next to its print file.
export const packingSlipKey = (orderId: string) => `${orderId}-packing-slip.jpg`;
export async function storePackingSlip(orderId: string, bytes: Uint8Array) {
  const key = packingSlipKey(orderId);
  await putObject(key, bytes, { upsert: true, timeout: 60000, to: printBucket });
  return key;
}

// Which paid copy of this map version an order is: 1 for the first order of it, 2 for the next, and so on.
export async function editionNumber(versionId: string, createdAt: string) {
  const rows = await rest<{ id: string }[]>(`map_orders?select=id,map_proofs!map_orders_proof_id_fkey!inner(version_id)`
    + `&map_proofs.version_id=${eq(versionId)}&status=eq.paid&created_at=lte.${encodeURIComponent(createdAt)}`);
  return Math.max(1, rows.length);
}

// A time-limited download link for a private object, for the print service to fetch.
export const signedPrintUrl = (key: string, expiresInSeconds: number) => signedUrl(key, expiresInSeconds, printBucket);

// The customer's full-resolution files: the original JPEG (the stored asset) and a PNG made from it once,
// kept beside the print files.
export const downloadPngKey = (assetSha: string) => `downloads/${assetSha}.png`;
export async function hasPrintObject(key: string) {
  const response = await call(`/storage/v1/object/info/authenticated/${objectPath(key, printBucket)}`, { timeout: 15000 });
  return response.ok;
}
export async function storeDownloadPng(key: string, bytes: Uint8Array) {
  await putObject(key, bytes, { upsert: true, timeout: 120000, to: printBucket, contentType: "image/png" });
}
export const signedAssetUrl = (key: string, expiresInSeconds: number, download?: string) => signedUrl(key, expiresInSeconds, bucket, download);
export const signedDownloadUrl = (key: string, expiresInSeconds: number, download?: string) => signedUrl(key, expiresInSeconds, printBucket, download);

// download: a file name, so the link saves the file under that name instead of opening it.
async function signedUrl(key: string, expiresInSeconds: number, from: string, download?: string) {
  const { url } = config();
  const response = await call(`/storage/v1/object/sign/${objectPath(key, from)}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: expiresInSeconds }),
  });
  if (!response.ok) throw new StorageUnavailable(`Signed link returned HTTP ${response.status}`);
  const body = await response.json() as { signedURL?: string };
  if (!body.signedURL) throw new StorageUnavailable("Signed link missing");
  const signed = new URL(`/storage/v1${body.signedURL.startsWith("/") ? "" : "/"}${body.signedURL}`, url);
  if (download) signed.searchParams.set("download", download);
  return signed.toString();
}


// ---- Order operations (admin). Server-side only. ----

export type OrderEvent = { id: number; kind: string; detail: Record<string, unknown>; created_at: string };
export type AdminOrderSummary = Pick<FulfilmentOrder, "id" | "merchant_reference" | "status" | "fulfilment_status" | "total_cents"
  | "currency" | "refunded_cents" | "disputed_at" | "created_at" | "fulfilment_updated_at" | "prodigi_order_id" | "tax_cents" | "stripe_session_id"> & {
  paid_at: string | null;
  shipments: Shipment[] | null;
  customer: Pick<Customer, "name" | "email"> | null;
  map_fulfilment_queue: Pick<QueueEntry, "attempts" | "last_error" | "next_attempt_at" | "done_at"> | null;
};

const attentionStatuses = "on_hold,failed,cancelled";
// sort: by date placed, newest first (desc) or oldest first (asc).
export type OrderSort = "asc" | "desc";
// Which orders an admin list, its totals and its export cover: a filter or an order-number search, and
// optionally a range of payment times ([from, to) as instants).
export type OrderQuery = { filter?: "attention" | "active" | "all"; search?: string; paidFrom?: Date; paidBefore?: Date; sort?: OrderSort };

function orderWhere({ filter, search, paidFrom, paidBefore }: OrderQuery) {
  let where = search !== undefined ? `&merchant_reference=ilike.*${encodeURIComponent(search)}*`
    : "&status=neq.pending_payment" + (filter === "attention" ? `&or=(fulfilment_status.in.(${attentionStatuses}),disputed_at.not.is.null)`
      : filter === "active" ? "&status=eq.paid&fulfilment_status=in.(queued,submitted,in_production)" : "");
  if (paidFrom) where += `&paid_at=gte.${paidFrom.toISOString()}`;
  if (paidBefore) where += `&paid_at=lt.${paidBefore.toISOString()}`;
  return where;
}

// The orders shown in the admin table (at most 100, or 50 for a search).
export async function adminOrders(query: OrderQuery) {
  return rest<AdminOrderSummary[]>(`map_orders?select=id,merchant_reference,status,fulfilment_status,total_cents,currency,`
    + `refunded_cents,disputed_at,created_at,paid_at,fulfilment_updated_at,prodigi_order_id,tax_cents,customer,stripe_session_id,shipments,`
    + `map_fulfilment_queue(attempts,last_error,next_attempt_at,done_at)${orderWhere(query)}`
    + `&order=created_at.${query.sort ?? "desc"}&limit=${query.search !== undefined ? 50 : 100}`);
}

// Every order the query covers, with what the totals and the export need (up to 10,000).
export type OrderRecord = {
  id: string; merchant_reference: string; status: string; fulfilment_status: string; currency: string;
  total_cents: number; tax_cents: number; refunded_cents: number; created_at: string; paid_at: string | null;
  discount_cents?: number; promotion_code?: string | null;
  customer: { name?: string; email?: string | null } | null; stripe_session_id: string | null;
  map_quotes: { copies: number; unit_cost_cents: number; shipping_cost_cents: number; shipping_method: string } | null;
  map_proofs: { product: string; size: string } | null;
};
export async function adminOrderRecords(query: OrderQuery) {
  return rest<OrderRecord[]>(`map_orders?select=id,merchant_reference,status,fulfilment_status,currency,total_cents,tax_cents,`
    + `refunded_cents,discount_cents,promotion_code,created_at,paid_at,customer,stripe_session_id,`
    + `map_quotes!map_orders_quote_id_fkey(copies,unit_cost_cents,shipping_cost_cents,shipping_method),map_proofs!map_orders_proof_id_fkey(product,size)`
    + `${orderWhere(query)}&order=created_at.${query.sort ?? "desc"}&limit=10000`);
}

// Deletes an order that is not a real sale (unpaid, or paid in Stripe test mode), with its queue entry,
// events, email records, print file and packing slip. A real paid order is refused ("paid").
export async function deleteOrder(orderId: string) {
  const outcome = await rest<{ result: "deleted" | "paid" | "not_found"; reference?: string; printKey?: string | null }>("rpc/delete_map_order", {
    method: "POST", body: JSON.stringify({ p_order: orderId }),
  });
  if (outcome.result === "deleted") {
    const keys = [outcome.printKey, packingSlipKey(orderId)].filter((key): key is string => Boolean(key));
    const response = await call(`/storage/v1/object/${printBucket}`, {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: keys }),
    }).catch(() => null);
    if (!response?.ok) console.error(`[admin] removing the print files of deleted order ${orderId} returned HTTP ${response?.status ?? "no answer"}`);
  }
  return outcome;
}

// Whether the admin may delete an order: not a real sale.
export const deletableOrder = (order: { status: string; stripe_session_id?: string | null }) =>
  order.status !== "paid" || Boolean(order.stripe_session_id?.startsWith("cs_test_"));

export async function orderEvents(orderId: string) {
  return rest<OrderEvent[]>(`map_order_events?order_id=${eq(orderId)}&select=id,kind,detail,created_at&order=created_at.asc`);
}

export async function orderEmails(orderId: string) {
  return rest<{ kind: string; status: string; created_at: string }[]>(`map_order_emails?order_id=${eq(orderId)}&select=kind,status,created_at&order=created_at.asc`);
}

export async function requeueFulfilment(orderId: string, acceptPriceRise: boolean) {
  return rest<boolean>("rpc/requeue_map_fulfilment", { method: "POST", body: JSON.stringify({ p_order: orderId, p_accept_price_rise: acceptPriceRise }) });
}

// Stripe's running refund total for the order's payment.
export async function recordRefund(orderId: string, refundedCents: number) {
  await rest(`map_orders?id=${eq(orderId)}`, { method: "PATCH", body: JSON.stringify({ refunded_cents: refundedCents, updated_at: new Date().toISOString() }) });
}

export async function recordDispute(orderId: string, at: string) {
  await rest(`map_orders?id=${eq(orderId)}&disputed_at=is.null`, { method: "PATCH", body: JSON.stringify({ disputed_at: at, updated_at: new Date().toISOString() }) });
}

export async function orderIdForReference(reference: string) {
  const rows = await rest<{ id: string }[]>(`map_orders?merchant_reference=${eq(reference)}&select=id`);
  return rows[0]?.id ?? null;
}

export async function recordAdminLogin(clientHash: string, succeeded: boolean) {
  await rest("map_admin_logins", { method: "POST", body: JSON.stringify({ client_hash: clientHash, succeeded }) });
}

export async function recentFailedLogins(clientHash: string, since: Date) {
  const rows = await rest<{ id: number }[]>(`map_admin_logins?client_hash=${eq(clientHash)}&succeeded=is.false`
    + `&created_at=gte.${encodeURIComponent(since.toISOString())}&select=id`);
  return rows.length;
}


// ---- Retention ----

// Deletes drafts that have not changed for 30 days and have no orders, then their stored images.
export async function purgeExpiredDrafts(before: Date, limit = 100) {
  const keys = await rest<string[] | { purge_map_drafts: string }[]>("rpc/purge_map_drafts", {
    method: "POST", body: JSON.stringify({ p_before: before.toISOString(), p_limit: limit }),
  });
  const objectKeys = keys.map(key => typeof key === "string" ? key : key.purge_map_drafts);
  for (let index = 0; index < objectKeys.length; index += 100) {
    const response = await call(`/storage/v1/object/${bucket}`, {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: objectKeys.slice(index, index + 100) }),
    });
    if (!response.ok) console.error(`[retention] deleting ${objectKeys.length} draft images returned HTTP ${response.status}`);
  }
  return objectKeys.length;
}

export async function purgeAdminLogins(before: Date) {
  await rest(`map_admin_logins?created_at=lt.${encodeURIComponent(before.toISOString())}`, { method: "DELETE" });
}


// ---- Customer accounts ----

export type AccountDraft = { id: string; title: string; updated_at: string; settings: { personalization?: { title?: string } } | null; map_versions: { asset_id: string; created_at: string }[]; source_asset_id: string;
  map_orders: { id: string }[] };
export type AccountOrder = {
  id: string; merchant_reference: string; status: string; fulfilment_status: string; total_cents: number; tax_cents: number;
  refunded_cents: number; currency: string; created_at: string; shipments: Shipment[];
  map_proofs: { product: string; size: string } | null; map_quotes: { copies: number } | null;
};

export async function recentSignInCodes(email: string, clientHash: string, since: Date) {
  const after = encodeURIComponent(since.toISOString());
  const [byEmail, byClient] = await Promise.all([
    rest<{ id: number }[]>(`map_sign_in_codes?email=${eq(email)}&created_at=gte.${after}&select=id`),
    rest<{ id: number }[]>(`map_sign_in_codes?client_hash=${eq(clientHash)}&created_at=gte.${after}&select=id`),
  ]);
  return { byEmail: byEmail.length, byClient: byClient.length };
}

export async function storeSignInCode(email: string, clientHash: string, codeHash: string, expiresAt: Date) {
  await rest("map_sign_in_codes", { method: "POST", body: JSON.stringify({
    email, client_hash: clientHash, code_hash: codeHash, expires_at: expiresAt.toISOString(),
  }) });
}

export async function redeemSignInCode(email: string, codeHash: string) {
  return rest<string | null>("rpc/redeem_map_sign_in_code", { method: "POST", body: JSON.stringify({ p_email: email, p_code_hash: codeHash }) });
}

export async function customerByEmail(email: string) {
  const rows = await rest<{ id: string; email: string; created_at: string }[]>(`map_customers?email=${eq(email)}&select=id,email,created_at`);
  return rows[0] ?? null;
}

// The admin's customer list (admin_customers): one page, searched, filtered and sorted in the database.
export const customerFilters = ["all", "ordered", "not_ordered", "allowance", "subscribed", "unsubscribed"] as const;
export const customerSorts = ["created", "email", "last_sign_in", "maps", "orders", "spent"] as const;
export type CustomerListRow = {
  id: string; email: string; created_at: string; last_sign_in_at: string | null; maps: number; orders: number;
  spent_cents: number; last_order_at: string | null; illustrations_per_day: number | null; illustrations_unlimited: boolean;
  marketing: "subscribed" | "unsubscribed" | "none"; total_count: number;
};
export async function customerList(query: { search: string; filter: (typeof customerFilters)[number]; sort: (typeof customerSorts)[number];
  desc: boolean; limit: number; offset: number }) {
  return rest<CustomerListRow[]>("rpc/admin_customers", { method: "POST", body: JSON.stringify({
    p_search: query.search, p_filter: query.filter, p_sort: query.sort, p_desc: query.desc, p_limit: query.limit, p_offset: query.offset }) });
}

export async function customerById(id: string) {
  const rows = await rest<{ id: string; email: string; created_at: string }[]>(`map_customers?id=${eq(id)}&select=id,email,created_at`);
  return rows[0] ?? null;
}

export async function ensureCustomer(email: string) {
  return rest<string>("rpc/ensure_map_customer", { method: "POST", body: JSON.stringify({ p_email: email }) });
}

export async function linkDrafts(session: string, customerId: string) {
  return rest<number>("rpc/link_map_drafts", { method: "POST", body: JSON.stringify({ p_session: session, p_customer: customerId }) });
}

// Maps saved to the account that count toward maxActiveMaps: those with a sketch and no print order.
export async function activeMapCount(customerId: string) {
  const rows = await rest<{ id: string; map_orders: { id: string }[] }[]>(`map_projects?owner_user=${eq(customerId)}&source_asset_id=not.is.null`
    + "&select=id,map_orders!map_orders_project_id_fkey(id)&map_orders.limit=1&limit=1000");
  return rows.filter(row => !row.map_orders?.length).length;
}

export async function linkProject(projectId: string, customerId: string) {
  await rest(`map_projects?id=${eq(projectId)}&owner_user=is.null`, { method: "PATCH", body: JSON.stringify({ owner_user: customerId }) });
}

export async function openAccountDraft(session: string, customerId: string, projectId: string) {
  return rest<boolean>("rpc/open_map_draft", { method: "POST", body: JSON.stringify({ p_session: session, p_customer: customerId, p_project: projectId }) });
}

export async function accountDrafts(customerId: string) {
  return rest<AccountDraft[]>(`map_projects?owner_user=${eq(customerId)}&source_asset_id=not.is.null`
    + "&select=id,title,updated_at,settings,source_asset_id,map_versions!map_versions_project_id_fkey(asset_id,created_at),"
    + "map_orders!map_orders_project_id_fkey(id)"
    + "&map_versions.order=created_at.desc&map_versions.limit=1&map_orders.limit=1&order=updated_at.desc&limit=100");
}

// Deletes a saved map, or removes it from the account if it was ordered (orders keep their map).
export async function deleteAccountMap(customerId: string, projectId: string) {
  const outcome = await rest<{ result: "deleted" | "removed" | "not_found"; objectKeys?: string[] }>("rpc/delete_account_map", {
    method: "POST", body: JSON.stringify({ p_customer: customerId, p_project: projectId }),
  });
  const keys = outcome.objectKeys ?? [];
  if (keys.length) {
    const response = await call(`/storage/v1/object/${bucket}`, {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: keys }),
    });
    if (!response.ok) console.error(`[account] deleting ${keys.length} images of a map returned HTTP ${response.status}`);
  }
  return outcome.result;
}

// Orders paid with this email address, matched case-insensitively (as Shopify links guest orders).
export async function accountOrders(email: string) {
  const pattern = email.replace(/[\\%_]/g, char => `\\${char}`);
  return rest<AccountOrder[]>(`map_orders?customer->>email=ilike.${encodeURIComponent(pattern)}&status=neq.pending_payment`
    + "&select=id,merchant_reference,status,fulfilment_status,total_cents,tax_cents,refunded_cents,currency,created_at,shipments,"
    + "map_proofs!map_orders_proof_id_fkey(product,size),map_quotes!map_orders_quote_id_fkey(copies)&order=created_at.desc&limit=100");
}

// The admin's view of an account's orders: those placed with its email and those from its maps, newest first,
// including unpaid and expired checkouts.
export async function customerOrders(customerId: string, email: string) {
  const pattern = email.replace(/[\\%_]/g, char => `\\${char}`);
  const select = "&select=id,merchant_reference,status,fulfilment_status,total_cents,tax_cents,refunded_cents,currency,created_at,shipments,"
    + "map_proofs!map_orders_proof_id_fkey(product,size),map_quotes!map_orders_quote_id_fkey(copies)";
  const [byEmail, byMaps] = await Promise.all([
    rest<AccountOrder[]>(`map_orders?customer->>email=ilike.${encodeURIComponent(pattern)}${select}&order=created_at.desc&limit=200`),
    rest<AccountOrder[]>(`map_orders?map_projects.owner_user=${eq(customerId)}${select},map_projects!map_orders_project_id_fkey!inner(owner_user)&order=created_at.desc&limit=200`),
  ]);
  const orders = new Map([...byEmail, ...byMaps].map(order => [order.id, order]));
  return [...orders.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 200);
}

// The asset, if it belongs to a draft the customer saved or ordered from.
export async function customerAsset(customerId: string, email: string, id: string) {
  const rows = await rest<{ object_key: string; role: string; project_id: string; map_projects: { title: string; owner_user: string | null } }[]>(
    `map_assets?id=${eq(id)}&select=object_key,role,project_id,map_projects!map_assets_project_id_fkey!inner(title,owner_user)`);
  const asset = rows[0];
  if (!asset) throw new NotFound();
  if (asset.map_projects.owner_user === customerId) return { object_key: asset.object_key, role: asset.role, title: asset.map_projects.title };
  const orders = await accountOrders(email);
  const ordered = await rest<{ id: string }[]>(`map_orders?project_id=${eq(asset.project_id)}&select=id`);
  if (ordered.some(order => orders.some(own => own.id === order.id)))
    return { object_key: asset.object_key, role: asset.role, title: asset.map_projects.title };
  throw new NotFound();
}

export async function purgeDiscountChecks(before: Date) {
  await rest(`map_discount_checks?created_at=lt.${encodeURIComponent(before.toISOString())}`, { method: "DELETE" });
}

export async function purgeSignInCodes(before: Date) {
  await rest(`map_sign_in_codes?created_at=lt.${encodeURIComponent(before.toISOString())}`, { method: "DELETE" });
}

// ---- Contact form ----

// Discount code checks from one visitor (clientKey) since a time, recording this one.
export async function countDiscountCheck(clientHash: string, since: Date) {
  const rows = await rest<{ id: number }[]>(`map_discount_checks?client_hash=${eq(clientHash)}&created_at=gte.${encodeURIComponent(since.toISOString())}&select=id`);
  await rest("map_discount_checks", { method: "POST", body: JSON.stringify({ client_hash: clientHash }) });
  return rows.length;
}

export async function recentFeedbackCount(clientHash: string, since: Date) {
  const rows = await rest<{ id: string }[]>(`map_feedback?client_hash=${eq(clientHash)}&created_at=gte.${encodeURIComponent(since.toISOString())}&select=id`);
  return rows.length;
}

export async function storeFeedback(message: { name: string | null; email: string; category: string | null; orderReference: string | null; message: string; clientHash: string }) {
  const rows = await rest<{ id: string }[]>("map_feedback", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({
    name: message.name, email: message.email, category: message.category, order_reference: message.orderReference, message: message.message, client_hash: message.clientHash,
  }) });
  return rows[0].id;
}

export async function markFeedbackEmailed(id: string, emailed: "sent" | "skipped" | "failed") {
  await rest(`map_feedback?id=${eq(id)}`, { method: "PATCH", body: JSON.stringify({ emailed }) });
}

// Follow-up emails, consent and reviews (supabase/migrations/20261205200000_follow_ups.sql).
export type FollowUpRow = { id: number; kind: string; subject_id: string; email: string; status: string; detail: string | null; created_at: string; sent_at: string | null };
export type ReviewRow = { id: string; order_id: string; thumbs_up: boolean; name: string | null; comment: string | null; created_at: string; updated_at: string;
  map_orders?: { merchant_reference: string } | null };

export async function marketingSettings() {
  const rows = await rest<import("./followups").MarketingSettings[]>("map_marketing_settings?id=eq.1&select=*");
  if (!rows[0]) throw new Error("Marketing settings are missing.");
  return rows[0];
}

export async function saveMarketingSettings(settings: import("./followups").MarketingSettings) {
  await rest("map_marketing_settings?id=eq.1", { method: "PATCH", body: JSON.stringify({ ...settings, updated_at: new Date().toISOString() }) });
}

export async function recordEmailConsent(email: string, source: "saved_map" | "sign_in" | "order") {
  await rest("rpc/record_email_consent", { method: "POST", body: JSON.stringify({ p_email: email, p_source: source }) });
}

// Marks an address unsubscribed (creating its record if it never had one).
export async function unsubscribeEmail(email: string) {
  const address = email.toLowerCase(), now = new Date().toISOString();
  const updated = await rest<{ email: string }[]>(`map_email_consents?email=${eq(address)}&select=email`, {
    method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ unsubscribed_at: now }) });
  if (!updated.length) await rest("map_email_consents?on_conflict=email", {
    method: "POST", headers: { Prefer: "resolution=ignore-duplicates" },
    body: JSON.stringify({ email: address, source: "sign_in", unsubscribed_at: now }) });
}

export async function emailConsent(email: string) {
  const rows = await rest<{ email: string; consented_at: string; unsubscribed_at: string | null }[]>(
    `map_email_consents?email=${eq(email.toLowerCase())}&select=email,consented_at,unsubscribed_at`);
  return rows[0] ?? null;
}

export async function dueFollowUps(now = new Date(), limit = 100) {
  return rest<import("./followups").Due[]>("rpc/due_followups", { method: "POST", body: JSON.stringify({ p_now: now.toISOString(), p_limit: limit }) });
}

export async function recordFollowUp(entry: { kind: string; subject_id: string; email: string; status: "held" | "sent" | "skipped" | "failed"; detail?: string | null }) {
  await rest("map_followups?on_conflict=kind,subject_id", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ ...entry, detail: entry.detail ?? null, sent_at: entry.status === "sent" ? new Date().toISOString() : null }),
  });
}

export async function heldFollowUps() {
  return rest<FollowUpRow[]>("map_followups?status=eq.held&select=id,kind,subject_id,email,status,detail,created_at,sent_at");
}

export async function skipFollowUp(id: number, detail: string) {
  await rest(`map_followups?id=eq.${id}&status=eq.held`, { method: "PATCH", body: JSON.stringify({ status: "skipped", detail }) });
}

export async function recentFollowUps(limit = 100) {
  return rest<FollowUpRow[]>(`map_followups?select=id,kind,subject_id,email,status,detail,created_at,sent_at&order=created_at.desc&limit=${limit}`);
}

export async function saveReview(orderId: string, review: { thumbsUp: boolean; name: string | null; comment: string | null }) {
  await rest("map_reviews?on_conflict=order_id", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ order_id: orderId, thumbs_up: review.thumbsUp, name: review.name, comment: review.comment, updated_at: new Date().toISOString() }),
  });
}

export async function reviewFor(orderId: string) {
  const rows = await rest<ReviewRow[]>(`map_reviews?order_id=${eq(orderId)}&select=*`);
  return rows[0] ?? null;
}

export async function listReviews(limit = 200) {
  return rest<ReviewRow[]>(`map_reviews?select=*,map_orders(merchant_reference)&order=created_at.desc&limit=${limit}`);
}

// Admin-editable settings (prices and the illustration prompt). Read at most every 15 seconds per
// server instance; saving clears this instance's copy at once.
let settingsCache: { at: number; value: Promise<import("./settings").AppSettings> } | null = null;
export function appSettings(now = Date.now()) {
  if (settingsCache && now - settingsCache.at < 15_000) return settingsCache.value;
  const value = rest<import("./settings").AppSettings[]>("map_app_settings?id=eq.1&select=*").then(rows => {
    if (!rows[0]) throw new Error("App settings are missing.");
    return rows[0];
  });
  settingsCache = { at: now, value };
  value.catch(() => { settingsCache = null; });
  return value;
}

export async function saveAppSettings(next: Omit<import("./settings").AppSettings, "updated_at" | "updated_by">, actor: string) {
  const previous = await appSettings(0);
  await rest("map_settings_history", { method: "POST", body: JSON.stringify({ changed_by: actor, previous }) });
  await rest("map_app_settings?id=eq.1", { method: "PATCH", body: JSON.stringify({ ...next, updated_at: new Date().toISOString(), updated_by: actor }) });
  settingsCache = null;
  return appSettings();
}

export async function settingsHistory(limit = 20) {
  return rest<{ id: number; changed_at: string; changed_by: string | null; previous: import("./settings").AppSettings }[]>(
    `map_settings_history?select=id,changed_at,changed_by,previous&order=changed_at.desc&limit=${limit}`);
}
