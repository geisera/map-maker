// How a shipment's carrier and service are shown to the customer. Prodigi's service name often repeats the
// carrier ("Direct Link" + "Direct Link Level 3"), so the service alone is shown when it starts with it.
export function carrierLabel(carrier: string | null, service: string | null) {
  const name = carrier?.trim() ?? "", detail = service?.trim() ?? "";
  if (!name) return detail || "Carrier";
  if (!detail) return name;
  return detail.toLowerCase().startsWith(name.toLowerCase()) ? detail : `${name} ${detail}`;
}
