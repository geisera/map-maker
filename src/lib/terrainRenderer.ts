import type { MapStyle } from "@/types/map";

const palettes: Record<
  MapStyle,
  { shadow: [number, number, number]; mid: [number, number, number]; light: [number, number, number] }
> = {
  "loremaster-ink": {
    shadow: [67, 55, 39],
    mid: [156, 137, 103],
    light: [235, 224, 196],
  },
  "nautical-parchment": {
    shadow: [74, 62, 47],
    mid: [177, 152, 108],
    light: [239, 223, 184],
  },
  "vibrant-watercolor": {
    shadow: [44, 75, 66],
    mid: [130, 153, 113],
    light: [225, 214, 172],
  },
};

function interpolate(
  from: [number, number, number],
  to: [number, number, number],
  amount: number,
): [number, number, number] {
  return [
    from[0] + (to[0] - from[0]) * amount,
    from[1] + (to[1] - from[1]) * amount,
    from[2] + (to[2] - from[2]) * amount,
  ];
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The selected sketch could not be opened."));
    image.src = source;
  });
}

export async function renderTerrainStyle(
  imageDataUrl: string,
  style: MapStyle,
): Promise<string> {
  const image = await loadImage(imageDataUrl);
  const scale = Math.min(1, 1500 / image.width, 1000 / image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });

  if (!context) {
    throw new Error("Your browser could not create a canvas for the terrain renderer.");
  }

  context.fillStyle = "#e9dfc5";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);

  const pixels = context.getImageData(0, 0, width, height);
  const { data } = pixels;
  const luminance = new Float32Array(width * height);

  for (let index = 0; index < data.length; index += 4) {
    luminance[index / 4] =
      data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
  }

  const palette = palettes[style];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x;
      const index = pixel * 4;
      const gray = luminance[pixel];
      const normalized = Math.min(1, Math.max(0, gray / 255));
      const base =
        normalized < 0.54
          ? interpolate(palette.shadow, palette.mid, normalized / 0.54)
          : interpolate(palette.mid, palette.light, (normalized - 0.54) / 0.46);
      const left = luminance[y * width + Math.max(0, x - 1)];
      const right = luminance[y * width + Math.min(width - 1, x + 1)];
      const above = luminance[Math.max(0, y - 1) * width + x];
      const below = luminance[Math.min(height - 1, y + 1) * width + x];
      const edgeStrength = Math.abs(left - right) + Math.abs(above - below);
      const ink = Math.min(0.52, Math.max(0, (edgeStrength - 34) / 170));
      const grain =
        (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const grainAmount = (grain - Math.floor(grain) - 0.5) * 8;

      data[index] = Math.max(0, Math.min(255, base[0] * (1 - ink) + 52 * ink + grainAmount));
      data[index + 1] = Math.max(0, Math.min(255, base[1] * (1 - ink) + 43 * ink + grainAmount));
      data[index + 2] = Math.max(0, Math.min(255, base[2] * (1 - ink) + 33 * ink + grainAmount));
      data[index + 3] = 255;
    }
  }

  context.putImageData(pixels, 0, 0);

  if (style === "nautical-parchment") {
    const wash = context.createLinearGradient(0, 0, width, height);
    wash.addColorStop(0, "rgba(160, 129, 81, 0.08)");
    wash.addColorStop(0.52, "rgba(255, 247, 220, 0)");
    wash.addColorStop(1, "rgba(113, 97, 67, 0.12)");
    context.fillStyle = wash;
    context.fillRect(0, 0, width, height);
  }

  return canvas.toDataURL("image/png");
}

export async function illustrateSketch(source: string, style: MapStyle, directions = "", rights = false, mode: "sketch" | "edit" = "sketch"): Promise<string> {
  const image = await loadImage(source);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 2048 / Math.max(image.width, image.height));
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Cannot prepare the sketch.");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("Cannot encode the sketch.")), "image/jpeg", 0.9));
  const body = new FormData();
  body.set("image", blob, "sketch.jpg");
  body.set("style", style);
  body.set("mode", mode);
  body.set("rights", rights ? "confirmed" : "");
  body.set("directions", directions.trim());
  const response = await fetch("/api/illustrate", {method: "POST", body});
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "Illustration failed.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Cannot open the illustration."));
    response.blob().then(blob => reader.readAsDataURL(blob)).catch(reject);
  });
}
