import { connection } from "next/server";
import { commerceMode } from "@/lib/commerce";
import { sweep } from "@/lib/fulfilment";
import { runFollowUps } from "@/lib/followup-runner";
import { purgeAdminLogins, purgeDiscountChecks, purgeExpiredDrafts, purgeSignInCodes } from "@/lib/storage";

const draftRetentionDays = 30;

export const maxDuration = 300;

// Daily sweep (vercel.json): retries due fulfilment, refreshes orders Prodigi is still working on, and deletes
// drafts unchanged for 30 days that have no orders (the privacy page promises this), and sends the follow-up
// emails that are due (abandoned orders, unfinished maps, review requests).
// Vercel sends CRON_SECRET as a bearer token; without the secret the route refuses to run.
export async function GET(request: Request) {
  await connection();
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    console.warn("[fulfilment] scheduled sweep refused: CRON_SECRET is not set");
    return new Response("Scheduled fulfilment is not configured", { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  try {
    const day = 24 * 60 * 60 * 1000;
    const purged = await purgeExpiredDrafts(new Date(Date.now() - draftRetentionDays * day));
    await purgeAdminLogins(new Date(Date.now() - draftRetentionDays * day));
    await purgeSignInCodes(new Date(Date.now() - day));
    await purgeDiscountChecks(new Date(Date.now() - day));
    if (purged) console.info(`[retention] deleted ${purged} images from expired drafts`);
    const followUps = await runFollowUps().catch(error => {
      console.error("[follow-ups] run failed", error instanceof Error ? error.message : error);
      return { error: "failed" };
    });
    console.info("[follow-ups]", JSON.stringify(followUps));
    if (commerceMode() === "off") return Response.json({ processed: 0, synced: 0, purgedImages: purged, followUps, skipped: "COMMERCE_MODE is off" });
    const result = await sweep();
    console.info(`[fulfilment] sweep processed ${result.processed} and refreshed ${result.synced}`);
    return Response.json({ ...result, purgedImages: purged, followUps });
  } catch (error) {
    console.error("[fulfilment] sweep failed", error instanceof Error ? error.message : error);
    return new Response("Sweep failed", { status: 503 });
  }
}
