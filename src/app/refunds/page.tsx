import { PolicyPage } from "@/components/site/PolicyPage";
import { copy } from "@/content/copy";

export const metadata = { title: copy.policies.refunds };

export default function Page() {
  return <PolicyPage title={copy.policies.refunds} pending={copy.pending} />;
}
