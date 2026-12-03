import { PolicyPage } from "@/components/site/PolicyPage";
import { policies } from "@/content/policies";

export const metadata = { title: `${policies().privacy.title} — Worldbuilder Maps` };

export default function Page() {
  return <PolicyPage policy="privacy" />;
}
