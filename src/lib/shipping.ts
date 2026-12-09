// How a shipment's carrier and service are shown to the customer. Prodigi's service name often repeats the
// carrier ("Direct Link" + "Direct Link Level 3"), so the service alone is shown when it starts with it.
export function carrierLabel(carrier: string | null, service: string | null) {
  const name = carrier?.trim() ?? "", detail = service?.trim() ?? "";
  if (!name) return detail || "Carrier";
  if (!detail) return name;
  return detail.toLowerCase().startsWith(name.toLowerCase()) ? detail : `${name} ${detail}`;
}

// The carrier's own tracking page for a tracking number. Prodigi's USPS link (TrackConfirmAction with
// qtc_tLabels1) can open blank, so USPS (named, or a tools.usps.com link) gets tools.usps.com/tracking/<number> and
// other known carriers their standard public link; others keep Prodigi's.
export function trackingLink(carrier: string | null, trackingNumber: string | null, prodigiUrl: string | null) {
  const number = trackingNumber?.replace(/\s+/g, "");
  if (number && /^[A-Za-z0-9-]{6,40}$/.test(number)) {
    const name = carrier?.toLowerCase() ?? "";
    if (/usps|postal service/.test(name) || /^https:\/\/tools\.usps\.com\//.test(prodigiUrl ?? "")) return `https://tools.usps.com/tracking/${number}`;
    if (/\bups\b/.test(name)) return `https://www.ups.com/track?tracknum=${number}`;
    if (/fedex/.test(name)) return `https://www.fedex.com/fedextrack/?trknbr=${number}`;
    if (/dhl/.test(name)) return `https://www.dhl.com/us-en/home/tracking/tracking-express.html?tracking-id=${number}`;
  }
  return prodigiUrl && /^https:\/\//.test(prodigiUrl) ? prodigiUrl : null;
}
