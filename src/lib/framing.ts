export const fullFrame = { top: 0, right: 0, bottom: 0, left: 0 };
export const frameRatios = { square: 1, portrait: 2 / 3, landscape: 3 / 2 };

export function centeredFrame(width: number, height: number, ratio: number) {
  const horizontalTrim = 50 * Math.max(0, 1 - height * ratio / width);
  const verticalTrim = 50 * Math.max(0, 1 - width / (height * ratio));
  return { left: horizontalTrim, right: horizontalTrim, top: verticalTrim, bottom: verticalTrim };
}
