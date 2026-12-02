import { PolicyPage } from "@/components/site/PolicyPage";
import { policies } from "@/content/policies";

export const metadata = { title: `${policies().privacy.title} — Map Maker Pro` };

export default function Page() {
  return <PolicyPage policy="privacy" />;
}
