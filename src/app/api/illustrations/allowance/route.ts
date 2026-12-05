import { connection } from "next/server";
import { illustrationStatus } from "@/lib/illustration-limit";

// How many illustrations this visitor has left today, for the studio.
export async function GET(request: Request) {
  await connection();
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(await illustrationStatus(request), { headers });
  } catch {
    return Response.json({ error: "Unavailable." }, { status: 503, headers });
  }
}
