export type MapStyle =
  | "loremaster-ink"
  | "nautical-parchment"
  | "vibrant-watercolor";

export type LabelKind = "capital" | "town" | "region" | "water";
export type LandmarkKind = "mountain" | "castle" | "port" | "forest";

export interface PlaceLabel {
  id: string;
  type: "label";
  kind: LabelKind;
  text: string;
  x: number;
  y: number;
  size: number;
}

export interface Landmark {
  id: string;
  type: "landmark";
  kind: LandmarkKind;
  x: number;
  y: number;
}

export type MapItem = PlaceLabel | Landmark;

export interface MapScene {
  schemaVersion: 1;
  title: string;
  style: MapStyle;
  sourceImage: string | null;
  sketchOpacity: number;
  items: MapItem[];
}

export type MapEditCommand =
  | { action: "rename"; from: string; to: string }
  | { action: "add"; kind: LabelKind; text: string; direction?: string }
  | { action: "region_size"; size: number }
  | { action: "set_style"; style: MapStyle }
  | { action: "help" };

export interface MapEditResponse {
  command: MapEditCommand;
  message: string;
  provider: "local" | "openai";
}
