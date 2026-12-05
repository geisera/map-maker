import { createHmac } from "node:crypto";
import { illustrationsPerAddressPerDay, illustrationsPerVisitorPerDay } from "../config/limits.ts";
import { readAccount, readSaver } from "./account-session.ts";
import { derivedSecret } from "./order-link.ts";
import { readSession } from "./session.ts";
import { rest } from "./storage.ts";

// limit and remaining are null for an account without a limit.
export type IllustrationStatus = {
  used: number; limit: number | null; remaining: number | null; unlimited: boolean; byAddress: number; addressLimit: number; resetsAt: string;
};
export type Reservation = IllustrationStatus & { allowed: boolean; id?: string; reason?: "visitor" | "address" };

// Route Handlers only. Who is asking: their account (signed in, or saved by email), or else this browser,
// and their IP address in scrambled form (Vercel sets x-forwarded-for, so it cannot be supplied from outside).
async function who(request: Request) {
  // An allowance set in the admin applies only when the browser is signed in to the account.
  const signedIn = await readAccount().catch(() => null);
  const account = signedIn ?? await readSaver().catch(() => null);
  const session = await readSession();
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  return {
    p_visitor: account ? `account:${account.id}` : `browser:${session ?? "none"}`,
    p_address: createHmac("sha256", derivedSecret("illustration-client")).update(ip).digest("hex"),
    p_customer: account?.id ?? null,
    p_session: session,
    p_visitor_limit: illustrationsPerVisitorPerDay,
    p_address_limit: illustrationsPerAddressPerDay,
    p_signed_in: signedIn?.id ?? null,
  };
}

export async function illustrationStatus(request: Request) {
  return rest<IllustrationStatus>("rpc/map_illustration_status", { method: "POST", body: JSON.stringify(await who(request)) });
}

export async function reserveIllustration(request: Request) {
  return rest<Reservation>("rpc/reserve_map_illustration", { method: "POST", body: JSON.stringify(await who(request)) });
}

// Hands a slot back, for a job that failed before the image service charged for it.
export async function releaseIllustration(id: string) {
  await rest("rpc/release_map_illustration", { method: "POST", body: JSON.stringify({ p_id: id }) });
}

// One account's allowance and use, for the admin.
export type CustomerIllustrations = { usedToday: number; total: number; perDay: number | null; unlimited: boolean };
export async function customerIllustrations(customerId: string) {
  return rest<CustomerIllustrations>("rpc/map_customer_illustrations", { method: "POST", body: JSON.stringify({ p_customer: customerId }) });
}

export async function setCustomerIllustrations(customerId: string, allowance: { perDay: number | null; unlimited: boolean }) {
  await rest(`map_customers?id=eq.${customerId}`, { method: "PATCH",
    body: JSON.stringify({ illustrations_per_day: allowance.perDay, illustrations_unlimited: allowance.unlimited }) });
}

export function limitMessage(status: Pick<Reservation, "reason" | "limit" | "addressLimit">) {
  return status.reason === "address"
    ? `This connection has used today's ${status.addressLimit} illustrations. More are available at midnight Eastern time, or straight away after you order a print.`
    : `You've used today's ${status.limit} illustrations. More are available at midnight Eastern time, or straight away after you order a print.`;
}
