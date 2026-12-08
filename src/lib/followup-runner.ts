import { followUpLabels, sendFollowUp, type Due } from "./followups";
import { dueFollowUps, heldFollowUps, marketingSettings, recordFollowUp, skipFollowUp } from "./storage";

// The daily follow-up run: sends what is due, or holds it while no postal address is set. A held email
// that is no longer due (the order was paid, the map ordered, changed or deleted, a review left, the
// address unsubscribed) is marked skipped; it comes back if it falls due again.
export async function runFollowUps(now = new Date(), env: Record<string, string | undefined> = process.env) {
  const appUrl = env.PUBLIC_APP_URL?.trim().replace(/\/$/, "");
  if (!appUrl) return { sent: 0, held: 0, failed: 0, skipped: 0, note: "PUBLIC_APP_URL is not set" };
  const limit = 100;
  const [settings, due] = await Promise.all([marketingSettings(), dueFollowUps(now, limit)]);
  const postalAddress = settings.postal_address?.trim() || null;
  let sent = 0, held = 0, failed = 0, skipped = 0;
  for (const item of due as Due[]) {
    const base = { kind: item.kind, subject_id: item.subject_id, email: item.email };
    if (!postalAddress) {
      await recordFollowUp({ ...base, status: "held", detail: "Waiting for the postal address (admin → Follow-ups)." });
      held++;
      continue;
    }
    try {
      const id = await sendFollowUp(item, { appUrl, postalAddress }, env);
      await recordFollowUp({ ...base, status: "sent", detail: id ? `Resend ${id}` : null });
      sent++;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[follow-ups] ${followUpLabels[item.kind]} for ${item.subject_id} failed`, message);
      await recordFollowUp({ ...base, status: "failed", detail: message.slice(0, 300) });
      failed++;
    }
  }
  // Only when every due email was seen: a held one missing from the list is no longer due.
  if (due.length < limit) {
    const dueKeys = new Set(due.map(item => `${item.kind}:${item.subject_id}`));
    for (const row of await heldFollowUps()) {
      if (dueKeys.has(`${row.kind}:${row.subject_id}`)) continue;
      await skipFollowUp(row.id, "No longer due.");
      skipped++;
    }
  }
  return { sent, held, failed, skipped };
}
