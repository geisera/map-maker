import { Alert } from "@/components/ui";

// Shared layout for the policy pages while their text is pending legal review.
export function PolicyPage({ title, pending }: { title: string; pending: string }) {
  return <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
    <h1 className="font-serif text-4xl font-semibold tracking-tight text-ink">{title}</h1>
    <Alert tone="warning" className="mt-8">{pending}</Alert>
  </main>;
}
