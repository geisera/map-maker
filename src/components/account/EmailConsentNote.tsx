import Link from "next/link";

// Shown where customers give us their email: giving it agrees to our emails, including reminders and a
// review request, each with an unsubscribe link (terms: "Emails from us").
export function EmailConsentNote() {
  return <p className="text-xs/5 text-muted">
    By giving us your email you agree to the <Link href="/terms" className="underline underline-offset-2">terms</Link>, including
    occasional reminders about unfinished maps and orders and a request to review your print. Every one has an unsubscribe link.
  </p>;
}
