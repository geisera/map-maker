import type Stripe from "stripe";
import type { Customer } from "./storage.ts";

// The buyer of a digital file: no delivery address, only who they are (and their billing country, for
// the record). Stripe asks for a name only when the card needs one, so the email stands in.
export function digitalCustomerFrom(session: Stripe.Checkout.Session): { customer: Customer; country: string } | null {
  const details = session.customer_details;
  if (!details?.email) return null;
  return { customer: { name: details.name?.trim() || details.email, email: details.email, phone: details.phone ?? null, address: null },
    country: details.address?.country ?? "" };
}

// The delivery address Stripe collected, in the shape fulfilment sends to Prodigi.
export function customerFrom(session: Stripe.Checkout.Session): Customer | null {
  const shipping = session.collected_information?.shipping_details;
  const address = shipping?.address;
  if (!shipping?.name || !address?.line1 || !address.city || !address.state || !address.postal_code || !address.country) return null;
  return {
    name: shipping.name, email: session.customer_details?.email ?? null, phone: session.customer_details?.phone ?? null,
    address: { line1: address.line1, line2: address.line2 ?? null, city: address.city, state: address.state,
      postalCode: address.postal_code, country: address.country },
  };
}
