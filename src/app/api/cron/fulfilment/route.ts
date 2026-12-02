import { connection } from "next/server";
import { commerceMode } from "@/lib/commerce";
import { sweep } from "@/lib/fulfilment";

export const maxDuration = 300;

// Daily sweep (vercel.json): retries due fulfilment and refreshes orders Prodigi is still working on.
// Vercel sends CRON_SECRET as a bearer token; without the secret the route refuses to run.
export async function GET(request: Request) {
  await connection();
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    console.warn("[fulfilment] scheduled sweep refused: CRON_SECRET is not set");
    return new Response("Scheduled fulfilment is not configured", { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  if (commerceMode() === "off") return Response.json({ processed: 0, synced: 0, skipped: "COMMERCE_MODE is off" });
  try {
    const result = await sweep();
    console.info(`[fulfilment] sweep processed ${result.processed} and refreshed ${result.synced}`);
    return Response.json(result);
  } catch (error) {
    console.error("[fulfilment] sweep failed", error instanceof Error ? error.message : error);
    return new Response("Sweep failed", { status: 503 });
  }
}
