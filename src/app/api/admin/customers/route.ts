import { connection } from "next/server";
import { illustrationsPerAddressPerDay, illustrationsPerVisitorPerDay } from "@/config/limits";
import { normalizeEmail } from "@/lib/accounts";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { customerIllustrations } from "@/lib/illustration-limit";
import { customerByEmail, customersWithAllowances } from "@/lib/storage";

// ?email=: one account's illustration allowance and use. Without it: the accounts with an allowance.
export async function GET(request: Request) {
  await connection();
  const headers = { "Cache-Control": "no-store" };
  try {
    await requireAdmin(request);
    const defaults = { perDay: illustrationsPerVisitorPerDay, perAddress: illustrationsPerAddressPerDay };
    const raw = new URL(request.url).searchParams.get("email");
    if (raw === null) {
      const accounts = (await customersWithAllowances()).map(row => ({ id: row.id, email: row.email, perDay: row.illustrations_per_day, unlimited: row.illustrations_unlimited }));
      return Response.json({ defaults, accounts }, { headers });
    }
    const email = normalizeEmail(raw);
    if (!email) return Response.json({ error: "Enter a valid email address." }, { status: 400, headers });
    const customer = await customerByEmail(email);
    if (!customer) return Response.json({ defaults, customer: null }, { headers });
    return Response.json({ defaults, customer: { id: customer.id, email: customer.email, createdAt: customer.created_at,
      illustrations: await customerIllustrations(customer.id) } }, { headers });
  } catch (error) {
    return adminFailure(error);
  }
}
