import { connection } from "next/server";
import { maxActiveMaps } from "@/lib/accounts";
import { mapAllowance } from "@/lib/map-limit";

// Whether this browser may start a new map (asked before the studio clears the current one).
export async function GET() {
  await connection();
  const headers = { "Cache-Control": "no-store" };
  try {
    const allowance = await mapAllowance();
    return Response.json(allowance.allowed
      ? { allowed: true, used: allowance.used ?? null, max: maxActiveMaps }
      : { allowed: false, used: allowance.used, max: maxActiveMaps, error: allowance.error }, { headers });
  } catch {
    // The upload itself is checked again, so an unavailable check does not stop anyone.
    return Response.json({ allowed: true, used: null, max: maxActiveMaps }, { headers });
  }
}
