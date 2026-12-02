import { cookies } from "next/headers";
import { accountCookie, accountSessionSeconds, accountToken, readAccountToken } from "./accounts";
import { customerById } from "./storage";

// Route Handlers only. The signed-in customer, or null.
export async function readAccount() {
  const customerId = readAccountToken((await cookies()).get(accountCookie)?.value);
  return customerId ? customerById(customerId) : null;
}

export async function startAccountSession(customerId: string) {
  (await cookies()).set(accountCookie, accountToken(customerId), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: accountSessionSeconds, secure: process.env.NODE_ENV === "production",
  });
}

export async function endAccountSession() {
  (await cookies()).delete(accountCookie);
}

// Account changes must come from this site's own pages.
export function sameSite(request: Request) {
  const origin = request.headers.get("origin");
  return !!origin && origin === new URL(request.url).origin;
}
