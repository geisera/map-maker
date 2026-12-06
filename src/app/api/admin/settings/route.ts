import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { defaultPrompts, parseSettings, placeholders } from "@/lib/settings";
import { appSettings, saveAppSettings, settingsHistory } from "@/lib/storage";

// Prices and the illustration prompt, with the built-in defaults and the latest changes.
export async function GET(request: Request) {
  await connection();
  try {
    await requireAdmin(request);
    const [settings, history] = await Promise.all([appSettings(0), settingsHistory(20)]);
    return Response.json({ settings, defaults: defaultPrompts, placeholders, history }, { headers: { "Cache-Control": "no-store" } });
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
    const saved = await saveAppSettings(settings, actor);
    console.info(`[admin] ${actor} updated prices and prompt settings`);
    return Response.json({ settings: saved, history: await settingsHistory(20) });
  } catch (error) {
    return adminFailure(error);
  }
}
