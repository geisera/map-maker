import { products, sizes, type ProductKey, type SizeKey } from "../config/catalog.ts";
import { normalizeStyle, styleNames } from "../config/styles.ts";
import { parsePersonalization } from "./draft.ts";
import { renderPackingSlip, type SlipData } from "./packing-slip.ts";
import { editionNumber, readObject, type FulfilmentOrder } from "./storage.ts";

// Builds an order's packing slip from what was approved and paid for.
export async function orderSlipData(order: FulfilmentOrder, appUrl: string, printedOn = new Date()): Promise<SlipData> {
  const proof = order.map_proofs;
  const version = proof.map_versions;
  const product = products[proof.product as ProductKey];
  const option = product && "option" in product ? product.option : null;
  const chosen = option ? proof.attributes[option.attribute] : undefined;
  const personalization = parsePersonalization(version?.personalization) ?? { title: "", subtitle: "" };
  const style = normalizeStyle(version?.style);
  return {
    reference: order.merchant_reference,
    printedOn,
    title: personalization.title,
    subtitle: personalization.subtitle,
    styleName: typeof style === "string" ? styleNames[style] ?? null : null,
    product: proof.product,
    productLabel: product?.label ?? proof.product,
    sizeLabel: sizes[proof.size as SizeKey]?.label ?? proof.size,
    optionName: option?.label ?? null,
    optionLabel: option && chosen ? (option.values as Record<string, string>)[chosen] ?? chosen : null,
    copies: order.map_quotes.copies,
    edition: await editionNumber(proof.version_id, order.created_at),
    thumbnail: version?.map_assets ? await readObject(version.map_assets.object_key) : null,
    appUrl: appUrl.replace(/\/$/, ""),
  };
}

export async function renderOrderSlip(order: FulfilmentOrder, appUrl: string, printedOn?: Date) {
  return renderPackingSlip(await orderSlipData(order, appUrl, printedOn));
}
