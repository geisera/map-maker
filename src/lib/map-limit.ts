import { mapLimitMessage, maxActiveMaps } from "./accounts.ts";
import { readAccount, readSaver } from "./account-session.ts";
import { activeMapCount } from "./storage.ts";

// Route Handlers only. The account this browser's new maps are saved to (signed in, or saved by email),
// and whether it may start another map.
export async function mapAllowance() {
  const account = await readAccount().catch(() => null) ?? await readSaver().catch(() => null);
  if (!account) return { account: null, allowed: true as const };
  const used = await activeMapCount(account.id);
  return used >= maxActiveMaps
    ? { account, allowed: false as const, used, error: mapLimitMessage(account.email) }
    : { account, allowed: true as const, used };
}
