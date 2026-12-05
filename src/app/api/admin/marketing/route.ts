import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { parseSettings } from "@/lib/followups";
import { marketingSettings, recentFollowUps, saveMarketingSettings } from "@/lib/storage";

// Follow-up email settings (which are on, after how many days, the postal address) and the recent log.
export async function GET(request: Request) {
  await connection();
  try {
    await requireAdmin(request);
    const [settings, followUps] = await Promise.all([marketingSettings(), recentFollowUps(100)]);
    return Response.json({ settings, followUps }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminFailure(error);
  }
}

export async function PUT(request: Request) {
  await connection();
  try {
    const actor = await requireAdmin(request, { mutation: true });
    const settings = parseSettings(await request.json().catch(() => null) as Record<string, unknown> | null);
    if ("error" in settings) return Response.json({ error: settings.error }, { status: 400 });
    await saveMarketingSettings(settings);
    console.info(`[admin] ${actor} updated follow-up email settings`);
    return Response.json({ settings: await marketingSettings() });
  } catch (error) {
    return adminFailure(error);
  }
}
