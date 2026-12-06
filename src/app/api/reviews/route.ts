import { connection } from "next/server";
import { sameSite } from "@/lib/account-session";
import { isUuid } from "@/lib/draft";
import { parseReview } from "@/lib/followups";
import { validOrderKey } from "@/lib/order-link";
import { fulfilmentOrder, NotFound, reviewFor, saveReview } from "@/lib/storage";

// A review of a paid order, from the link in the review-request email (the order id and its key). One
// review per order; sending again replaces it. Leaving a review agrees to its use on the site and in
// marketing, with the name given, as the review page says.
async function paidOrder(orderId: unknown, key: unknown) {
  if (typeof orderId !== "string" || !isUuid(orderId) || !validOrderKey(orderId, key)) return null;
  const order = await fulfilmentOrder(orderId).catch(error => { if (error instanceof NotFound) return null; throw error; });
  return order?.status === "paid" ? order : null;
}

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  try {
    const order = await paidOrder(url.searchParams.get("order"), url.searchParams.get("key"));
    if (!order) return Response.json({ error: "This review link is not valid." }, { status: 404 });
    const review = await reviewFor(order.id);
    const title = (order.map_proofs.map_versions?.personalization as { title?: string } | null)?.title ?? null;
    return Response.json({
      reference: order.merchant_reference, title, name: order.customer?.name ?? null,
      review: review ? { thumbsUp: review.thumbs_up, name: review.name, comment: review.comment } : null,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[reviews] read failed", error instanceof Error ? error.message : error);
    return Response.json({ error: "Something went wrong. Try again shortly." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  await connection();
  if (!sameSite(request)) return Response.json({ error: "Request refused." }, { status: 403 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  try {
    const order = await paidOrder(body?.order, body?.key);
    if (!order) return Response.json({ error: "This review link is not valid." }, { status: 404 });
    const review = parseReview(body);
    if ("error" in review) return Response.json({ error: review.error }, { status: 400 });
    await saveReview(order.id, review);
    return Response.json({ saved: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[reviews] save failed", error instanceof Error ? error.message : error);
    return Response.json({ error: "Your review was not saved. Try again shortly." }, { status: 503 });
  }
}
