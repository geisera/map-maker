import type { treatments } from "@/config/styles";
import type { Personalization } from "./draft";
import { illustrationPromptWith } from "./settings";
import { appSettings } from "./storage";

// The prompt sent with the sketch (or the finished map, for an edit): the admin's templates
// (/admin/settings) or the defaults, filled with the style, directions and lettering.
export async function illustrationPrompt(mode: "sketch" | "edit", style: keyof typeof treatments, directions: string, personalization: Personalization) {
  return illustrationPromptWith(await appSettings(), mode, style, directions, personalization);
}

// Text moderated with the input image. Edits moderate only the new instruction; the parent was already approved.
export function reviewText(mode: "sketch" | "edit", directions: string, { title, subtitle }: Personalization) {
  return (mode === "edit" ? [directions] : [title, subtitle, directions]).filter(text => text.trim()).join("\n");
}
