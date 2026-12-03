import { PolicyPage } from "@/components/site/PolicyPage";
import { policies } from "@/content/policies";

export const metadata = { title: `${policies().terms.title} — Worldbuilder Maps` };

export default function Page() {
  return <PolicyPage policy="terms" />;
}
