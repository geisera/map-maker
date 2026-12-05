import { connection } from "next/server";
import { adminFailure, requireAdmin } from "@/lib/admin-session";
import { listReviews } from "@/lib/storage";

// Reviews left from the review-request email, newest first.
export async function GET(request: Request) {
  await connection();
  try {
    await requireAdmin(request);
    const reviews = await listReviews();
    return Response.json({ reviews: reviews.map(review => ({
      id: review.id, orderId: review.order_id, reference: review.map_orders?.merchant_reference ?? null,
      thumbsUp: review.thumbs_up, name: review.name, comment: review.comment, createdAt: review.created_at, updatedAt: review.updated_at,
    })) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminFailure(error);
  }
}
