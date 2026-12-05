// What an order number search in the admin can match: MMA- and hex digits, so "mma-77924e",
// "77924E9E3215" and "MMA 7792" all work. Anything else is refused (null).
export function orderSearch(value: string) {
  const cleaned = value.toUpperCase().replace(/\s+/g, "").replace(/^MMA-?/, "");
  return /^[0-9A-F]{1,12}$/.test(cleaned) ? cleaned : null;
}

// The full order number when the search is one, so the admin can open it straight away.
export function exactReference(value: string) {
  const cleaned = orderSearch(value);
  return cleaned && cleaned.length === 12 ? `MMA-${cleaned}` : null;
}
