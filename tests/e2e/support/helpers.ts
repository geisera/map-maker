import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";
import { databaseUrl, servicesUrl } from "./env.mjs";

export const sketch = "tests/e2e/fixtures/sketch.png";
export const saved = "Draft saved to this browser.";

export type Control = {
  imageDelayMs?: number; failImages?: number; failPatches?: number; failUploads?: number; unavailableSkus?: string[];
  quoteSurchargeCents?: number; failOrders?: number; refuseCancel?: boolean; slowSaveMs?: number; refuseImageLongEdgeOver?: number; inboxRestricted?: boolean;
};
export const steer = (page: Page, control: Control = {}) => page.request.post(`${servicesUrl}/__control`, { data: control });
export const serviceLog = async (page: Page) => (await page.request.get(`${servicesUrl}/__log`)).json() as Promise<string[]>;
export const sql = (query: string) => execFileSync("psql", [databaseUrl, "-qAt", "-c", query]).toString().trim();

export async function resetServices(page: Page) {
  await steer(page);
  // Every test runs from the same address, so the daily illustration limits start empty each time.
  sql("delete from public.map_illustration_usage");
  // Sign-in codes are limited per address too.
  sql("delete from public.map_sign_in_codes");
}

export async function openStudio(page: Page) {
  await page.goto("/create");
  await expect(page.getByText("Restoring your saved draft")).toHaveCount(0);
}

export async function uploadSketch(page: Page) {
  await page.locator("input[type=file]:not([capture])").setInputFiles(sketch);
  await expect(page.getByText(saved)).toBeVisible();
}

// The studio's step menu (Upload, Crop, Style, Create, Order).
export const studioStep = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Creation steps" }).getByRole("button", { name: new RegExp(`^${name},`) });

// Confirms the framing (from the Crop step) if Style and Create are not open yet, then shows the step.
export async function toStep(page: Page, name: "Upload" | "Crop" | "Style" | "Create" | "Order") {
  if (name === "Style" || name === "Create") {
    await expect(studioStep(page, "Crop")).toBeEnabled();
    if (await studioStep(page, name).isDisabled()) {
      await studioStep(page, "Crop").click();
      await page.getByRole("button", { name: /^(Confirm framing|Next: Style)$/ }).click();
    }
  }
  await studioStep(page, name).click();
}

// Opens the Style step's "Personalize your map" section (title, subtitle, special instructions).
export async function personalize(page: Page) {
  await toStep(page, "Style");
  const title = page.getByLabel("Map title (optional)");
  if (!(await title.isVisible())) await page.getByText("Personalize your map").click();
  await expect(title).toBeVisible();
}

// Starts an illustration from the Create step, ticking the rights box.
export async function illustrate(page: Page) {
  await toStep(page, "Create");
  const rights = page.getByRole("checkbox", { name: "I own or have the rights" });
  if (!(await rights.isChecked())) await rights.check();
  await page.getByRole("button", { name: /^(Create my map|Create another version)$/ }).click();
}

// Moves on to ordering a print once there is a finished map.
export async function toOrder(page: Page) {
  await toStep(page, "Order");
  await expect(page.getByRole("region", { name: "Order a print" })).toBeVisible();
}

export const finishedMap = (page: Page) => page.getByAltText("Finished illustrated map");
// The studio's own alerts; Next.js also renders an empty route announcer with role="alert".
export const alerts = (page: Page) => page.locator("main [role=alert]");
