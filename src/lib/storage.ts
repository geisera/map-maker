import { createHash } from "node:crypto";
import { defaultSettings, parsePersonalization, parseSettings, type Draft, type DraftSettings, type DraftVersion, type GenerationState, type Personalization } from "./draft.ts";

// Server-only access to Supabase Postgres (PostgREST) and private Storage with the service role.
// Every query that reads or changes a draft filters by the hashed session that owns it.

const bucket = "map-assets";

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

async function rest<T>(path: string, init: RequestInit = {}): Promise<T> {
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
  return response.status === 204 ? (undefined as T) : response.json();
}

const objectPath = (key: string) => `${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;

async function putObject(key: string, bytes: Uint8Array) {
  const response = await call(`/storage/v1/object/${objectPath(key)}`, {
    method: "POST", body: Buffer.from(bytes), timeout: 30000,
    headers: { "Content-Type": "image/jpeg", "x-upsert": "false", "Cache-Control": "no-store" },
  });
  if (!response.ok) throw new StorageUnavailable(`Asset upload returned HTTP ${response.status}`);
}

async function removeObject(key: string) {
  await call(`/storage/v1/object/${bucket}`, {
    method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: [key] }),
  }).catch(() => undefined);
}

export async function readObject(key: string) {
  const response = await call(`/storage/v1/object/authenticated/${objectPath(key)}`, { timeout: 30000 });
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

export async function updateDraft(session: string, id: string, revision: number, style: string, settings: DraftSettings) {
  const rows = await rest<ProjectRow[]>(
    `map_projects?id=${eq(id)}&owner_session=${eq(session)}&revision=eq.${revision}&select=${projectSelect}${embedFilters}`,
    { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({
      style, settings, revision: revision + 1, updated_at: new Date().toISOString(),
    }) },
  );
  if (rows[0]) return toDraft(rows[0]);
  await ownedDraft(session, id); // Throws NotFound when the session does not own the draft.
  throw new Conflict();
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
  destination_country: string; destination_postal_code: string; destination_state: string; supplier_quote: unknown;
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
export async function attachCheckoutSession(orderId: string, sessionId: string) {
  const rows = await rest<{ id: string }[]>(`map_orders?id=${eq(orderId)}&stripe_session_id=is.null&select=id`, {
    method: "PATCH", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ stripe_session_id: sessionId, updated_at: new Date().toISOString() }),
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

export async function confirmMapPayment(order: string, reference: string, session: string, total: number, currency: string, country: string) {
  return rest<boolean>("rpc/confirm_map_payment", {
    method: "POST",
    body: JSON.stringify({ p_order: order, p_reference: reference, p_session: session, p_total: total, p_currency: currency, p_country: country }),
  });
}
