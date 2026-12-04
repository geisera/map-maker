import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";

// The copies of a finished map that leave the server. The browser only ever gets a screen-size copy
// (1536 px on the long edge): unmarked for showing in the studio and account, watermarked for the free
// download. The full-resolution file goes to Prodigi for printing and, unmarked, to customers who have
// paid for a print of it (/api/orders/[id]/download).

export const screenLongEdge = 1536;
export const watermarkText = "worldbuildermaps.com";

export async function screenCopy(bytes: Uint8Array) {
  return new Uint8Array(await sharp(bytes, { limitInputPixels: false }).autoOrient()
    .resize(screenLongEdge, screenLongEdge, { fit: "inside", withoutEnlargement: true, kernel: "lanczos3" })
    .toColourspace("srgb").jpeg({ quality: 88, mozjpeg: true }).toBuffer());
}

// A small label in the bottom-right corner: white text on a translucent dark pill, sized to the image.
function watermarkPng(imageWidth: number, imageHeight: number) {
  const fontSize = Math.max(14, Math.round(Math.max(imageWidth, imageHeight) * 0.016));
  const padX = Math.round(fontSize * 0.8), padY = Math.round(fontSize * 0.45);
  const textWidth = Math.round(watermarkText.length * fontSize * 0.52);
  const width = textWidth + padX * 2, height = fontSize + padY * 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="${width}" height="${height}" rx="${height / 2}" fill="#000" fill-opacity="0.45"/>
    <text x="${width / 2}" y="${padY + fontSize * 0.82}" font-family="Lato" font-weight="700" font-size="${fontSize}" fill="#fff" fill-opacity="0.92" text-anchor="middle">${watermarkText}</text>
  </svg>`;
  const png = new Resvg(svg, { font: { fontFiles: ["Lato-Bold.ttf"].map(file => join(process.cwd(), "assets", "fonts", file)), loadSystemFonts: false, defaultFontFamily: "Lato" } })
    .render().asPng();
  return { png, width, height, margin: Math.round(fontSize * 1.1) };
}

// The free download: the screen-size copy with the site's address in the corner.
export async function watermarkedCopy(bytes: Uint8Array) {
  const screen = await screenCopy(bytes);
  const { width = 0, height = 0 } = await sharp(screen).metadata();
  const mark = watermarkPng(width, height);
  return new Uint8Array(await sharp(screen)
    .composite([{ input: mark.png, left: width - mark.width - mark.margin, top: height - mark.height - mark.margin }])
    .jpeg({ quality: 88, mozjpeg: true }).toBuffer());
}
