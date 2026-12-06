import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { checkCatalogue, sampleArea } from "@/lib/catalogue-check";
import { commerceConfig, CommerceUnavailable } from "@/lib/commerce";
import { SupplierUnavailable } from "@/lib/prodigi";
import { appSettings } from "@/lib/storage";

export const maxDuration = 60;

// Checks every print the site offers against Prodigi with the current settings. Read-only.
export async function GET(request: Request) {
  await connection();
  const headers = { "Cache-Control": "no-store" };
  try {
    await requireAdmin(request);
    const config = commerceConfig();
    const lines = await checkCatalogue(config, (await appSettings()).unit_markup_cents);
    return Response.json({ mode: config.mode, sampleArea, checkedAt: new Date().toISOString(), lines }, { headers });
  } catch (error) {
    if (error instanceof CommerceUnavailable || error instanceof SupplierUnavailable)
      return Response.json({ error: `The check could not run: ${error.message}` }, { status: 502, headers });
    return adminFailure(error);
  }
}
