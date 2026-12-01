import { treatments } from "@/config/styles";
import { letteringInstruction, type Personalization } from "./draft";

export function illustrationPrompt(mode: "sketch" | "edit", style: keyof typeof treatments, directions: string, personalization: Personalization) {
  return mode === "edit"
    ? `Edit this finished fantasy map. Apply only the requested changes. Preserve its framing, illustration style, layout, and all geography and labels that are unaffected by the edit. Requested changes: ${directions}`
    : `Redraw this specific sketch as a finished illustrated fantasy atlas plate. Orient the lettering upright. Remove the table, page edges, shadows and camera perspective. Preserve every shoreline silhouette, road connection, settlement and mountain position relative to the upright drawing. Transcribe legible names exactly beside their features. Use only names or titles supplied in the sketch, the illustration directions or the lettering below. Give the main peak sculptural relief, develop existing woods and settlements into miniature illustrations and keep labels clear. Use a balanced border around the entire map. ${treatments[style]} Additional art direction: ${directions}${letteringInstruction(personalization)}`;
}

// Text moderated with the input image. Edits moderate only the new instruction; the parent was already approved.
export function reviewText(mode: "sketch" | "edit", directions: string, { title, subtitle }: Personalization) {
  return (mode === "edit" ? [directions] : [title, subtitle, directions]).filter(text => text.trim()).join("\n");
}
