import { PolicyPage } from "@/components/site/PolicyPage";
import { copy } from "@/content/copy";

export const metadata = { title: copy.policies.privacy };

export default function Page() {
  return <PolicyPage title={copy.policies.privacy} pending={copy.pending} />;
}
