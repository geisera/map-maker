// One local origin standing in for Supabase and OpenAI during end-to-end runs:
//   /rest/v1/*     proxied to PostgREST on the e2e database
//   /storage/v1/*  private object storage kept in memory
//   /openai/v1/*   moderation that always passes and an image edit that returns a fixture
// Tests steer failures and timing through /__control and read what happened from /__log.
import http from "node:http";
import { readFileSync } from "node:fs";
import { ports, serviceRoleKey } from "./env.mjs";

const illustration = readFileSync(new URL("../fixtures/illustration.jpg", import.meta.url));
const defaults = { imageDelayMs: 1500, failImages: 0, failPatches: 0, failUploads: 0 };
let control = { ...defaults };
let log = [];
const objects = new Map();

const readBody = request => new Promise(resolve => {
  const chunks = [];
  request.on("data", chunk => chunks.push(chunk));
  request.on("end", () => resolve(Buffer.concat(chunks)));
});

function send(response, status, payload, type = "application/json") {
  response.writeHead(status, { "Content-Type": type });
  response.end(Buffer.isBuffer(payload) || typeof payload === "string" ? payload : JSON.stringify(payload));
}

async function openai(path, request, response) {
  log.push(`openai ${path}`);
  if (path === "/moderations") return send(response, 200, { results: [{ flagged: false }] });
  if (path !== "/images/edits") return send(response, 404, {});
  let closed = false;
  response.on("close", () => { if (!response.writableEnded) closed = true; });
  await new Promise(resolve => setTimeout(resolve, control.imageDelayMs));
  if (closed) { log.push("openai /images/edits aborted"); return; }
  if (control.failImages > 0) { control.failImages--; return send(response, 500, { error: { message: "test failure" } }); }
  send(response, 200, { data: [{ b64_json: illustration.toString("base64") }] });
}

function storage(path, method, body, response) {
  if (method === "POST") {
    if (control.failUploads > 0) { control.failUploads--; return send(response, 503, { error: "test failure" }); }
    const key = path.replace(/^map-assets\//, "");
    if (objects.has(key)) return send(response, 409, { error: "Duplicate" });
    objects.set(key, body);
    return send(response, 200, { Key: path });
  }
  if (method === "GET") {
    const key = path.replace(/^authenticated\/map-assets\//, "");
    return objects.has(key) ? send(response, 200, objects.get(key), "image/jpeg") : send(response, 400, { error: "not_found" });
  }
  if (method === "DELETE") {
    for (const key of JSON.parse(body.toString()).prefixes) objects.delete(key);
    return send(response, 200, []);
  }
  send(response, 405, {});
}

async function rest(path, url, request, body, response) {
  if (request.method === "PATCH" && path.startsWith("map_projects") && control.failPatches > 0) {
    control.failPatches--;
    return send(response, 503, { message: "test failure" });
  }
  const headers = Object.fromEntries(Object.entries(request.headers)
    .filter(([name]) => !["host", "content-length", "connection"].includes(name)));
  const upstream = await fetch(`http://127.0.0.1:${ports.postgrest}/${path}${url.search}`, {
    method: request.method, headers, body: ["GET", "HEAD"].includes(request.method) ? undefined : body,
  });
  const text = await upstream.text();
  if (!upstream.ok) log.push(`rest ${request.method} /${path} ${upstream.status} ${text}`);
  send(response, upstream.status, text, upstream.headers.get("content-type") || "application/json");
}

http.createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  const body = await readBody(request);
  try {
    if (url.pathname === "/__health") return send(response, 200, { ok: true });
    if (url.pathname === "/__log") return send(response, 200, log);
    if (url.pathname === "/__control") {
      control = { ...defaults, ...JSON.parse(body.toString() || "{}") };
      log = [];
      return send(response, 200, control);
    }
    if (url.pathname.startsWith("/openai/v1/")) return await openai(url.pathname.slice(10), request, response);
    if (request.headers.authorization !== `Bearer ${serviceRoleKey}`) return send(response, 401, { message: "Invalid service key" });
    if (url.pathname.startsWith("/storage/v1/object/"))
      return storage(decodeURIComponent(url.pathname.slice(19)), request.method, body, response);
    if (url.pathname.startsWith("/rest/v1/")) return await rest(url.pathname.slice(9), url, request, body, response);
    send(response, 404, { message: "No such route" });
  } catch (error) {
    send(response, 500, { message: String(error) });
  }
}).listen(ports.services, "127.0.0.1", () => console.log(`e2e services on ${ports.services}`));
