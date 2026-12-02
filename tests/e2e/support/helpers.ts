import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";
import { databaseUrl, servicesUrl } from "./env.mjs";

export const sketch = "tests/e2e/fixtures/sketch.png";
export const saved = "Draft saved to this browser.";

export type Control = {
  imageDelayMs?: number; failImages?: number; failPatches?: number; failUploads?: number; unavailableSkus?: string[];
};
export const steer = (page: Page, control: Control = {}) => page.request.post(`${servicesUrl}/__control`, { data: control });
export const serviceLog = async (page: Page) => (await page.request.get(`${servicesUrl}/__log`)).json() as Promise<string[]>;
export const sql = (query: string) => execFileSync("psql", [databaseUrl, "-qAt", "-c", query]).toString().trim();

// Every test illustrates from the same address, so each one starts with an unused daily quota.
export async function resetServices(page: Page) {
  sql("delete from public.map_generation_usage");
  await steer(page);
}

export async function openStudio(page: Page) {
  await page.goto("/create");
  await expect(page.getByText("Restoring your saved draft")).toHaveCount(0);
}

export async function uploadSketch(page: Page) {
  await page.locator("input[type=file]:not([capture])").setInputFiles(sketch);
  await expect(page.getByText(saved)).toBeVisible();
}

export async function illustrate(page: Page) {
  await page.getByRole("checkbox", { name: "I own or have the rights" }).check();
  await page.getByRole("button", { name: "Illustrate sketch" }).click();
}

export const finishedMap = (page: Page) => page.getByAltText("Finished illustrated map");
// The studio's own alerts; Next.js also renders an empty route announcer with role="alert".
export const alerts = (page: Page) => page.locator("main [role=alert]");
