"use client";

// Expandable questions (template: 01-with-four-tiers FAQ section).
import { Disclosure, DisclosureButton, DisclosurePanel } from "@headlessui/react";
import { MinusSmallIcon, PlusSmallIcon } from "@heroicons/react/24/outline";

export function Faq({ items }: { items: readonly (readonly string[])[] }) {
  return <dl className="divide-y divide-line">
    {items.map(([question = "", answer = ""]) => <Disclosure key={question} as="div" className="py-5 first:pt-0 last:pb-0">
      <dt>
        <DisclosureButton className="group flex w-full items-start justify-between rounded-md text-left text-ink">
          <span className="text-base/7 font-semibold">{question}</span>
          <span className="ml-6 flex h-7 items-center">
            <PlusSmallIcon aria-hidden="true" className="size-6 group-data-open:hidden" />
            <MinusSmallIcon aria-hidden="true" className="size-6 group-not-data-open:hidden" />
          </span>
        </DisclosureButton>
      </dt>
      <DisclosurePanel as="dd" className="mt-2 pr-12">
        <p className="text-base/7 text-muted">{answer}</p>
      </DisclosurePanel>
    </Disclosure>)}
  </dl>;
}
