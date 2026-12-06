import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";

// The copies of a finished map that leave the server. The browser only ever gets a screen-size copy
// (1536 px on the long edge) with a diagonal WorldbuilderMaps.com banner across its lower-right part, in
// the studio, the account and the free download alike, so a saved or screenshotted copy carries it. The
// full-resolution file goes to Prodigi for printing and, unmarked, to customers who have paid for a print
// of it (/api/orders/[id]/download).

export const screenLongEdge = 1536;
export const watermarkText = "WorldbuilderMaps.com";

// The screen-size copy, unmarked: only used under the banner.
export async function screenCopy(bytes: Uint8Array) {
  return new Uint8Array(await sharp(bytes, { limitInputPixels: false }).autoOrient()
    .resize(screenLongEdge, screenLongEdge, { fit: "inside", withoutEnlargement: true, kernel: "lanczos3" })
    .toColourspace("srgb").jpeg({ quality: 88, mozjpeg: true }).toBuffer());
}

const fonts = { fontFiles: ["Lato-Bold.ttf"].map(file => join(process.cwd(), "assets", "fonts", file)), loadSystemFonts: false, defaultFontFamily: "Lato" };

// The banner's geometry: a diagonal band whose centre line runs from a third of the way down the right
// edge to a third of the way along the bottom edge, so it crosses the right and bottom thirds, running
// off both edges. Exported for tests.
export function bannerGeometry(width: number, height: number) {
  const from = { x: width / 3, y: height }, to = { x: width, y: height / 3 }; // left-bottom to right-top: text reads upwards
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length }, across = { x: -along.y, y: along.x };
  const thickness = Math.round(Math.min(width, height) * 0.12);
  const centre = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  return { from, to, along, across, thickness, centre, angle: Math.atan2(along.y, along.x) * 180 / Math.PI };
}

// The semi-transparent banner as a PNG the size of the image.
function bannerPng(width: number, height: number) {
  const { from, to, along, across, thickness, centre, angle } = bannerGeometry(width, height);
  const reach = Math.max(width, height), half = thickness / 2;
  const a = { x: from.x - along.x * reach, y: from.y - along.y * reach }, b = { x: to.x + along.x * reach, y: to.y + along.y * reach };
  const corner = (point: { x: number; y: number }, side: number) => `${(point.x + across.x * half * side).toFixed(1)},${(point.y + across.y * half * side).toFixed(1)}`;
  const edge = (side: number) => `M${corner(a, side)} L${corner(b, side)}`;
  const fontSize = Math.round(thickness * 0.46);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <polygon points="${corner(a, -1)} ${corner(b, -1)} ${corner(b, 1)} ${corner(a, 1)}" fill="#000" fill-opacity="0.24"/>
    <path d="${edge(-1)} ${edge(1)}" stroke="#fff" stroke-opacity="0.38" stroke-width="${Math.max(1, Math.round(thickness * 0.025))}"/>
    <text x="${centre.x.toFixed(1)}" y="${centre.y.toFixed(1)}" transform="rotate(${angle.toFixed(2)} ${centre.x.toFixed(1)} ${centre.y.toFixed(1)})"
      dominant-baseline="central" text-anchor="middle" font-family="Lato" font-weight="700" font-size="${fontSize}" letter-spacing="${(fontSize * 0.06).toFixed(1)}"
      fill="#fff" fill-opacity="0.62">${watermarkText}</text>
  </svg>`;
  return new Resvg(svg, { font: fonts }).render().asPng();
}

// What the browser gets of a finished map: the screen-size copy with the banner.
export async function bannerCopy(bytes: Uint8Array) {
  const screen = await screenCopy(bytes);
  const { width = 0, height = 0 } = await sharp(screen).metadata();
  return new Uint8Array(await sharp(screen).composite([{ input: bannerPng(width, height), left: 0, top: 0 }])
    .jpeg({ quality: 88, mozjpeg: true }).toBuffer());
}

// The print proof in the order form: unmarked, and only large enough for its 600 px preview canvas.
export const proofLongEdge = 900;
export async function proofCopy(bytes: Uint8Array) {
  return new Uint8Array(await sharp(bytes, { limitInputPixels: false }).autoOrient()
    .resize(proofLongEdge, proofLongEdge, { fit: "inside", withoutEnlargement: true, kernel: "lanczos3" })
    .toColourspace("srgb").jpeg({ quality: 82, mozjpeg: true }).toBuffer());
}

// The free download: the same copy as shown in the studio.
export const watermarkedCopy = bannerCopy;
