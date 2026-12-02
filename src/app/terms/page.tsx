import { PolicyPage } from "@/components/site/PolicyPage";
import { copy } from "@/content/copy";

export const metadata = { title: copy.policies.terms };

export default function Page() {
  return <PolicyPage title={copy.policies.terms} pending={copy.pending} />;
}
