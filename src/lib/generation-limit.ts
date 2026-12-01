import { createHmac } from "node:crypto";

export async function reserveGeneration(request: Request) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Generation quota unavailable");

  const address = process.env.VERCEL === "1"
    ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
    : undefined;
  const visitor = createHmac("sha256", key).update(address || "unknown").digest("hex");
  const response = await fetch(new URL("/rest/v1/rpc/reserve_map_generation", url), {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ visitor }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Generation quota unavailable");

  const allowed = await response.json();
  if (typeof allowed !== "boolean") throw new Error("Invalid generation quota response");
  return allowed;
}
