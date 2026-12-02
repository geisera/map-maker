import { CommerceUnavailable } from "./commerce";
import { ProductUnavailable, SupplierUnavailable } from "./prodigi";
import { draftFailure } from "./storage";

// Maps checkout failures to customer-facing responses.
export function checkoutFailure(error: unknown) {
  if (error instanceof CommerceUnavailable) {
    console.warn(`[commerce] checkout disabled (${error.code}): ${error.message}`);
    return Response.json({ error: "Print ordering is unavailable right now.", code: error.code }, { status: 503 });
  }
  if (error instanceof ProductUnavailable) return Response.json({ error: "This print isn't available right now. Choose another size or option." }, { status: 409 });
  if (error instanceof SupplierUnavailable) return Response.json({ error: "The print service is unavailable. Try again shortly." }, { status: 502 });
  if (error instanceof Error && "type" in error && String(error.type).startsWith("Stripe")) {
    // Stripe's message names the cause, for example Stripe Tax not being activated for the account.
    console.error(`[stripe] ${String(error.type)}: ${error.message}`);
    return Response.json({ error: "Payment could not be started. Try again shortly." }, { status: 502 });
  }
  return draftFailure(error);
}
