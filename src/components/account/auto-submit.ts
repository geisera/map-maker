import type { ChangeEvent } from "react";

// Sends a sign-in code as soon as all six digits are in (typed, pasted or filled in from the email by the
// phone), so nobody has to press Sign in. A code that was already tried is not sent again until it changes.
export function submitWhenComplete(event: ChangeEvent<HTMLInputElement>, tried: { current: string | null }) {
  const digits = event.target.value.replace(/\D/g, "");
  if (digits.length !== 6 || digits === tried.current) return;
  tried.current = digits;
  event.target.form?.requestSubmit();
}
