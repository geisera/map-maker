import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import QRCode from "qrcode";
import sharp from "sharp";

// The per-order packing slip Prodigi prints and puts in the box: a black-and-white "Map Charter" with
// the customer's map, its title, what is in the package, care notes, the reprint offer and two QR codes.
// Prodigi's b&w slip is 2480 × 3508 px (A4 at 300 dpi) and is resized to US Letter at US labs, which
// crops about 160 px from the top and bottom; everything stays at least 200 px from every edge.

export const slipSize = { width: 2480, height: 3508 } as const;
const margin = 220;
const inner = slipSize.width - margin * 2;
const centre = slipSize.width / 2;

export type SlipData = {
  reference: string;
  printedOn: Date;
  title: string;
  subtitle: string;
  styleName: string | null;
  product: "poster" | "canvas" | string;
  productLabel: string;
  sizeLabel: string;
  optionLabel: string | null;
  optionName: string | null;
  copies: number;
  edition: number;
  thumbnail: Uint8Array | null;
  appUrl: string;
};

// Bundled open-licence fonts (assets/fonts, traced into the server functions by next.config.ts). System
// fonts are never used, so the slip looks the same everywhere.
const fontFiles = () => ["CrimsonText-Regular.ttf", "CrimsonText-Bold.ttf", "CrimsonText-Italic.ttf", "Lato-Regular.ttf", "Lato-Bold.ttf"]
  .map(file => join(process.cwd(), "assets", "fonts", file));

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Breaks text into lines that fit a width, from an average glyph width (no layout engine in SVG).
export function wrap(text: string, width: number, fontSize: number, glyph = 0.5) {
  const perLine = Math.max(10, Math.floor(width / (fontSize * glyph)));
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!line) line = word;
    else if ((line + " " + word).length <= perLine) line += " " + word;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

function lines(texts: string[], x: number, y: number, size: number, leading: number, attrs: string) {
  return texts.map((text, index) => `<text x="${x}" y="${y + index * leading}" font-size="${size}" ${attrs}>${escape(text)}</text>`).join("");
}

async function qr(url: string, x: number, y: number, size: number) {
  const code = QRCode.create(url, { errorCorrectionLevel: "M" });
  const count = code.modules.size;
  const cell = size / (count + 2); // one-module quiet zone each side
  const rects: string[] = [];
  for (let row = 0; row < count; row++) for (let col = 0; col < count; col++)
    if (code.modules.get(row, col)) rects.push(`<rect x="${(x + (col + 1) * cell).toFixed(2)}" y="${(y + (row + 1) * cell).toFixed(2)}" width="${(cell + 0.6).toFixed(2)}" height="${(cell + 0.6).toFixed(2)}"/>`);
  return `<rect x="${x}" y="${y}" width="${size}" height="${size}" fill="#fff"/><g fill="#000">${rects.join("")}</g>`;
}

function care(product: string) {
  return product === "canvas"
    ? "Your canvas arrives ready to hang. Keep it out of strong direct sunlight and away from damp walls, and dust it gently with a soft, dry cloth."
    : "Unroll your poster and let it rest flat under a few books for a day before framing. Handle it by the edges, and frame it behind glass or acrylic to keep it at its best.";
}

const ordinalDate = (date: Date) => date.toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "America/New_York" });
const plainUrl = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

// The map thumbnail, fitted into its frame in greyscale.
async function thumbnailPng(source: Uint8Array, width: number, height: number) {
  const bytes = await sharp(source, { limitInputPixels: false }).autoOrient()
    .resize(width, height, { fit: "inside", kernel: "lanczos3" }).greyscale().normalise().png().toBuffer();
  const meta = await sharp(bytes).metadata();
  return { href: `data:image/png;base64,${bytes.toString("base64")}`, width: meta.width ?? width, height: meta.height ?? height };
}

export async function slipSvg(data: SlipData) {
  const feedbackUrl = `${data.appUrl}/feedback?order=${encodeURIComponent(data.reference)}`;
  const accountUrl = `${data.appUrl}/account`;
  const serif = `font-family="Crimson Text"`, sans = `font-family="Lato"`;
  const parts: string[] = [];

  // Masthead: compass mark, name, and the document's title.
  parts.push(`<g transform="translate(${margin} 200) scale(4)">
    <circle cx="16" cy="16" r="14.5" fill="#fff" stroke="#000" stroke-width="1.5"/>
    <path d="M16 3.5 19.5 16 16 28.5 12.5 16Z" fill="#000"/>
    <path d="M3.5 16 16 12.5 28.5 16 16 19.5Z" fill="#666"/>
    <circle cx="16" cy="16" r="2" fill="#fff"/></g>`);
  parts.push(`<text x="${margin + 160}" y="300" font-size="80" font-weight="700" ${serif}>Worldbuilder Maps</text>`);
  parts.push(`<text x="${slipSize.width - margin}" y="296" font-size="38" font-weight="700" letter-spacing="9" text-anchor="end" ${sans}>MAP CHARTER</text>`);
  parts.push(`<rect x="${margin}" y="372" width="${inner}" height="4" fill="#000"/>`);

  // The map itself.
  const frame = { x: margin, y: 430, width: inner, height: 1180 };
  parts.push(`<rect x="${frame.x}" y="${frame.y}" width="${frame.width}" height="${frame.height}" fill="none" stroke="#000" stroke-width="3"/>`);
  if (data.thumbnail) {
    const image = await thumbnailPng(data.thumbnail, frame.width - 60, frame.height - 60);
    parts.push(`<image href="${image.href}" x="${frame.x + (frame.width - image.width) / 2}" y="${frame.y + (frame.height - image.height) / 2}" width="${image.width}" height="${image.height}"/>`);
  }

  // Title block.
  const title = data.title.trim() || "Your world";
  const titleSize = title.length > 34 ? 84 : title.length > 24 ? 104 : 124;
  const titleLines = wrap(title, inner, titleSize, 0.48).slice(0, 2);
  let y = 1770;
  parts.push(lines(titleLines, centre, y, titleSize, titleSize * 1.05, `text-anchor="middle" font-weight="700" ${serif}`));
  y += (titleLines.length - 1) * titleSize * 1.05;
  if (data.subtitle.trim()) { y += 84; parts.push(lines([data.subtitle.trim()], centre, y, 58, 64, `text-anchor="middle" font-style="italic" ${serif}`)); }
  y += 84;
  const meta = [data.styleName && `Rendered in ${data.styleName}`, `Printed ${ordinalDate(data.printedOn)}`, `No. ${data.edition}`].filter(Boolean).join("  ·  ");
  parts.push(lines([meta], centre, y, 38, 46, `text-anchor="middle" letter-spacing="1" ${sans}`));
  y += 110;
  parts.push(lines(["This world began as a sketch. Thank you for letting us help bring it to life —",
    "we hope it hangs somewhere you’ll see it every day."], centre, y, 52, 66, `text-anchor="middle" font-style="italic" ${serif}`));
  y += 66 + 80;
  parts.push(`<rect x="${margin}" y="${y}" width="${inner}" height="2" fill="#000"/>`);

  // In this package / Care and display.
  const column = (inner - 120) / 2;
  const right = margin + column + 120;
  y += 90;
  parts.push(`<text x="${margin}" y="${y}" font-size="34" font-weight="700" letter-spacing="6" ${sans}>IN THIS PACKAGE</text>`);
  parts.push(`<text x="${right}" y="${y}" font-size="34" font-weight="700" letter-spacing="6" ${sans}>CARE AND DISPLAY</text>`);
  const rows: [string, string][] = [
    ["Print", `${data.productLabel}, ${data.sizeLabel}`],
    ...(data.optionLabel && data.optionName ? [[data.optionName, data.optionLabel] as [string, string]] : []),
    ["Quantity", String(data.copies)],
    ["Order", data.reference],
  ];
  rows.forEach(([label, value], index) => {
    const rowY = y + 80 + index * 64;
    parts.push(`<text x="${margin}" y="${rowY}" font-size="40" fill="#444" ${sans}>${escape(label)}</text>`);
    parts.push(`<text x="${margin + 280}" y="${rowY}" font-size="40" font-weight="700" ${sans}>${escape(value)}</text>`);
  });
  parts.push(lines(wrap(care(data.product), column, 40, 0.5), right, y + 80, 40, 60, sans));
  y += 80 + 4 * 64 + 60;
  parts.push(`<rect x="${margin}" y="${y}" width="${inner}" height="2" fill="#000"/>`);

  // Help and the account, each with a QR code.
  y += 70;
  const code = 330, gap = 50;
  const blocks = [
    { url: feedbackUrl, x: margin, heading: "Something not right? Questions?",
      body: "If your print arrived damaged, faulty or misprinted, tell us within 30 days and we’ll reprint it free. Questions and comments are always welcome.",
      link: `${plainUrl(data.appUrl)}/feedback` },
    { url: accountUrl, x: right, heading: "Your map is saved",
      body: "Sign in with your email to see your maps and orders, print another size, or send a copy to a friend.",
      link: `${plainUrl(data.appUrl)}/account` },
  ];
  for (const block of blocks) {
    parts.push(await qr(block.url, block.x, y, code));
    const textX = block.x + code + gap, textWidth = column - code - gap;
    parts.push(`<text x="${textX}" y="${y + 50}" font-size="40" font-weight="700" ${sans}>${escape(block.heading)}</text>`);
    const body = wrap(block.body, textWidth, 34, 0.5);
    parts.push(lines(body, textX, y + 110, 34, 48, `fill="#222" ${sans}`));
    parts.push(`<text x="${textX}" y="${y + 110 + body.length * 48 + 14}" font-size="34" font-weight="700" ${sans}>${escape(block.link)}</text>`);
  }
  y += code + 150;

  parts.push(lines(["Show us where it hangs — #WorldbuilderMaps"], centre, y, 54, 60, `text-anchor="middle" font-style="italic" ${serif}`));
  parts.push(lines([`${plainUrl(data.appUrl)}  ·  Worldbuilder Maps is a trade name of Metanomic Automated Systems LLC`],
    centre, Math.min(y + 90, slipSize.height - 220), 28, 34, `text-anchor="middle" fill="#444" ${sans}`));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${slipSize.width}" height="${slipSize.height}" viewBox="0 0 ${slipSize.width} ${slipSize.height}">
<rect width="100%" height="100%" fill="#fff"/>${parts.join("\n")}</svg>`;
}

// Renders the slip as a greyscale 300 dpi JPEG at Prodigi's size (the print bucket takes JPEGs).
export async function renderPackingSlip(data: SlipData) {
  const svg = await slipSvg(data);
  const rendered = new Resvg(svg, {
    font: { fontFiles: fontFiles(), loadSystemFonts: false, defaultFontFamily: "Lato", serifFamily: "Crimson Text", sansSerifFamily: "Lato" },
    fitTo: { mode: "original" },
  }).render().asPng();
  return new Uint8Array(await sharp(rendered).flatten({ background: "#ffffff" }).toColourspace("b-w").withDensity(300).jpeg({ quality: 90, mozjpeg: true }).toBuffer());
}
