"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeftIcon } from "@heroicons/react/20/solid";
import { Alert, Badge, Button } from "@/components/ui";
import type { CatalogueLine } from "@/lib/catalogue-check";
import { money, whenExact } from "./format";

type Result = { mode: string; sampleArea: { postalCode: string; state: string }; checkedAt: string; lines: CatalogueLine[] };

export function AdminCatalogue() {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    setError("");
    const response = await fetch("/api/admin/catalogue", { cache: "no-store" }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    if (response?.ok) setResult(body); else setError(body.error ?? "The check could not run.");
    setBusy(false);
  }

  const failed = result?.lines.filter(line => !line.ok).length ?? 0;
  const methods = result?.lines.find(line => line.delivery.length)?.delivery.map(item => item.method) ?? [];

  return <section aria-labelledby="catalogue-title" className="space-y-6">
    <Link href="/admin" className="inline-flex items-center gap-1 text-sm font-medium text-accent"><ArrowLeftIcon aria-hidden="true" className="size-4" /> All orders</Link>
    <div className="flex flex-wrap items-center justify-between gap-4">
      <h1 id="catalogue-title" className="font-serif text-3xl font-semibold tracking-tight text-ink">Print catalogue</h1>
      <Button variant="primary" disabled={busy} onClick={run}>{busy ? "Checking with Prodigi…" : result ? "Check again" : "Check with Prodigi"}</Button>
    </div>
    <p className="max-w-3xl text-sm text-muted">Checks every product, size and option the site offers against Prodigi with the current key: the SKU exists and matches the size and option, ships to the US, and can be quoted for each delivery option. Costs are for one copy; nothing is ordered.</p>
    {error && <Alert tone="error" role="alert">{error}</Alert>}
    {result && <>
      <Alert tone={failed ? "warning" : "success"} role="status">
        {failed ? `${failed} of ${result.lines.length} prints cannot be ordered.` : `All ${result.lines.length} prints can be ordered.`}
        {" "}Checked in {result.mode} mode at {whenExact(result.checkedAt)}, quoted to {result.sampleArea.postalCode} {result.sampleArea.state}.
      </Alert>
      <div className="overflow-x-auto rounded-lg bg-surface shadow-xs ring-1 ring-line">
        <table className="min-w-full divide-y divide-line text-left text-sm">
          <thead><tr className="text-muted">
            <th scope="col" className="px-4 py-3 font-medium">Print</th>
            <th scope="col" className="px-4 py-3 font-medium">SKU</th>
            <th scope="col" className="px-4 py-3 font-medium">Status</th>
            {methods.map(method => <th key={method} scope="col" className="px-4 py-3 font-medium whitespace-nowrap">{method}<span className="block text-xs font-normal">cost + shipping → price</span></th>)}
          </tr></thead>
          <tbody className="divide-y divide-line">
            {result.lines.map(line => <tr key={`${line.sku}-${line.option}`} className="align-top">
              <td className="px-4 py-3 text-ink">{line.product}, {line.size}{line.option && <span className="text-muted"> · {line.option}</span>}</td>
              <td className="px-4 py-3 font-mono text-xs text-ink whitespace-nowrap">{line.sku}</td>
              <td className="px-4 py-3">{line.ok ? <Badge tone="success">OK</Badge> : <><Badge tone="error">Unavailable</Badge><p className="mt-1 text-xs text-muted">{line.problem}</p></>}</td>
              {methods.map(method => {
                const item = line.delivery.find(entry => entry.method === method);
                return <td key={method} className="px-4 py-3 tabular-nums whitespace-nowrap text-ink">
                  {item?.ok && item.itemsCents !== null && item.shippingCents !== null && item.retailCents !== null
                    ? <>{money(item.itemsCents)} + {money(item.shippingCents)} <span className="text-muted">→</span> {money(item.retailCents)}</>
                    : <span className="text-muted">—</span>}
                </td>;
              })}
            </tr>)}
          </tbody>
        </table>
      </div>
    </>}
  </section>;
}
