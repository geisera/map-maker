import { createHash } from "node:crypto";
import { defaultSettings, parsePersonalization, parseSettings, type Draft, type DraftSettings, type Personalization } from "./draft.ts";

// Server-only access to Supabase Postgres (PostgREST) and private Storage with the service role.
// Every query that reads or changes a draft filters by the hashed session that owns it.

const bucket = "map-assets";

export class StorageUnavailable extends Error {}
export class NotFound extends Error {}
export class Conflict extends Error {}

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
};
const projectSelect = "id,title,style,settings,revision,rights_confirmed_at,source_asset_id,map_versions(id,asset_id,style,mode,labels_reviewed,personalization,created_at)";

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
  };
}

async function findProject(session: string, filter: string) {
  const rows = await rest<ProjectRow[]>(
    `map_projects?select=${projectSelect}&owner_session=${eq(session)}&source_asset_id=not.is.null${filter}&map_versions.order=created_at.asc`,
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
    `map_projects?id=${eq(id)}&owner_session=${eq(session)}&revision=eq.${revision}&select=${projectSelect}&map_versions.order=created_at.asc`,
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

export async function recordVersion(session: string, projectId: string, parent: string | null, style: string,
  mode: "sketch" | "edit", directions: string, personalization: Personalization, output: Uint8Array) {
  const key = `drafts/${projectId}/output-${crypto.randomUUID()}.jpg`;
  await putObject(key, output);
  let id: string;
  try {
    id = await rest<string>("rpc/record_map_version", { method: "POST", body: JSON.stringify({
      p_session: session, p_project: projectId, p_parent: parent, p_style: style, p_mode: mode, p_directions: directions,
      p_personalization: personalization, p_object_key: key, p_byte_size: output.length, p_sha256: sha256(output),
    }) });
  } catch (error) {
    await removeObject(key);
    throw error;
  }
  const draft = await ownedDraft(session, projectId);
  const version = draft.versions.find(item => item.id === id);
  if (!version) throw new StorageUnavailable("Version was not recorded");
  return version;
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

export function draftFailure(error: unknown) {
  if (error instanceof NotFound) return Response.json({ error: "That draft could not be found. Upload your sketch again." }, { status: 404 });
  if (error instanceof Conflict) return Response.json({ error: "This draft changed in another tab. Reload to continue." }, { status: 409 });
  return Response.json({ error: "Draft saving is temporarily unavailable. Try again shortly." }, { status: 503 });
}
