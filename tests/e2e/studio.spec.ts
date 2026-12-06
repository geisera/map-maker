import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { servicesUrl } from "./support/env.mjs";
import { alerts, finishedMap, illustrate, openStudio, personalize, resetServices, saved, serviceLog, sketch, steer, toOrder, toStep, uploadSketch } from "./support/helpers";

// Drafts, autosave and illustration jobs at phone and desktop widths, against a local database,
// PostgREST and stand-ins for Supabase Storage and OpenAI (see tests/e2e/support).

test.beforeEach(async ({ page }) => { await resetServices(page); });

test("restores the draft after a reload without horizontal scrolling", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  await page.getByRole("button", { name: "Top left crop handle" }).press("ArrowRight");
  const frame = await page.locator(".crop-frame").getAttribute("style");
  await personalize(page);
  await page.getByLabel("Map style").selectOption("nautical-parchment");
  await page.getByLabel("Map title (optional)").fill("The Reedwater Reach");
  await page.getByLabel("Subtitle or dedication (optional)").fill("Drawn for Ada");
  await page.getByLabel("Special instructions (optional)").fill("Use blue only for water.");
  await expect(page.getByText(saved)).toBeVisible();
  await page.waitForTimeout(1200);

  await page.reload();
  await expect(page.getByText(saved)).toBeVisible();
  // A map without an illustration opens at the crop.
  await expect(page.getByLabel("Sketch to crop")).toBeVisible();
  await expect(page.locator(".crop-frame")).toHaveAttribute("style", frame!);
  await personalize(page);
  await expect(page.getByLabel("Map style")).toHaveValue("nautical-parchment");
  await expect(page.getByLabel("Map title (optional)")).toHaveValue("The Reedwater Reach");
  await expect(page.getByLabel("Subtitle or dedication (optional)")).toHaveValue("Drawn for Ada");
  await expect(page.getByLabel("Special instructions (optional)")).toHaveValue("Use blue only for water.");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("each corner resizes the frame and dragging inside moves it", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  const frame = page.locator(".crop-frame");
  for (const name of ["Top left", "Top right", "Bottom left", "Bottom right", "Move"]) {
    const handle = page.getByRole("button", { name: name === "Move" ? "Move crop" : name + " crop handle" });
    await handle.scrollIntoViewIfNeeded();
    const box = (await handle.boundingBox())!;
    const before = (await frame.boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + (name.endsWith("right") ? -5 : 5), y + (name.startsWith("Bottom") ? -8 : 8));
    await page.mouse.up();
    const after = (await frame.boundingBox())!;
    // The sketch is wider than tall, so the frame keeps 3:2.
    expect(after.width / after.height).toBeCloseTo(3 / 2, 2);
    if (name === "Move") {
      expect(after.x).toBeGreaterThan(before.x);
      expect(after.width).toBeCloseTo(before.width, 1);
    } else expect(after.width).toBeLessThan(before.width);
  }
});

test("rotating preserves the selection and saves the rotated orientation", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  await page.getByRole("button", { name: "Top left crop handle" }).press("ArrowRight");
  const frame = page.locator(".crop-frame");
  const edges = () => frame.evaluate(el => {
    const { left, top, right, bottom } = (el as HTMLElement).style;
    return [left, top, right, bottom].map(parseFloat);
  });
  const [left, top, right, bottom] = await edges();
  await page.getByRole("button", { name: "Rotate 90°" }).click();
  const rotated = await edges();
  [bottom, left, top, right].forEach((n, i) => expect(rotated[i]).toBeCloseTo(n, 4));
  // The landscape sketch turned a quarter is portrait.
  await expect(page.getByLabel("Crop orientation")).toHaveValue("portrait");
  const prepared = page.locator("canvas[aria-label='Prepared sketch']");
  expect(await prepared.evaluate(el => (el as HTMLCanvasElement).width / (el as HTMLCanvasElement).height)).toBe(2 / 3);
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(page.getByLabel("Crop orientation")).toHaveValue("portrait");
  await page.getByLabel("Crop orientation").selectOption("landscape");
  await expect.poll(() => prepared.evaluate(el => (el as HTMLCanvasElement).width / (el as HTMLCanvasElement).height)).toBe(1.5);
});

test("keeps a change made just before the page reloads", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  await personalize(page);
  await page.getByLabel("Map title (optional)").fill("Typed then reloaded");
  await page.reload(); // Before the 600 ms autosave runs.
  await personalize(page);
  await expect(page.getByLabel("Map title (optional)")).toHaveValue("Typed then reloaded");
});

test("keeps a change made while an earlier save is still in flight when the page reloads", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  await personalize(page);
  await steer(page, { slowSaveMs: 4000 });
  await page.getByLabel("Map title (optional)").fill("First change");
  // The first save reaches the database, but its response is held back.
  await expect.poll(async () => (await serviceLog(page)).some(line => line.startsWith("rest slow save"))).toBe(true);
  await page.getByLabel("Map title (optional)").fill("Second change");
  await page.reload();
  await steer(page);
  await personalize(page);
  await expect(page.getByLabel("Map title (optional)")).toHaveValue("Second change");
  await expect(page.getByText("This draft changed in another tab")).toHaveCount(0);
});

test("keeps a change made just before leaving the studio by a link", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  await personalize(page);
  await page.getByLabel("Map title (optional)").fill("Typed then left");
  const terms = page.getByRole("navigation", { name: "Help and policies" }).getByRole("link", { name: "Terms" });
  // The first time, leaving offers to save the map by email; closing it and clicking again leaves.
  await terms.click();
  await page.getByRole("dialog", { name: "Save your map before you go?" }).getByRole("button", { name: "Close" }).click();
  await terms.click();
  await page.waitForURL("**/terms");
  await openStudio(page);
  await personalize(page);
  await expect(page.getByLabel("Map title (optional)")).toHaveValue("Typed then left");
});

test("retries a save that failed", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  await personalize(page);
  await steer(page, { failPatches: 1 });
  await page.getByLabel("Map title (optional)").fill("Saved on retry");
  await expect(page.getByText("Recent changes could not be saved. Retrying…")).toBeVisible();
  await expect(page.getByText(saved)).toBeVisible();
  await page.reload();
  await personalize(page);
  await expect(page.getByLabel("Map title (optional)")).toHaveValue("Saved on retry");
});

test("a sketch that could not be saved can be uploaded again", async ({ page }) => {
  await openStudio(page);
  await steer(page, { failUploads: 1 });
  await page.locator('input[type=file]:not([capture])').setInputFiles(sketch);
  await expect(alerts(page).filter({ hasText: "could not be saved" })).toBeVisible();
  await toStep(page, "Create");
  await page.getByRole("checkbox", { name: "I own or have the rights" }).check();
  await expect(page.getByRole("button", { name: "Create my map" })).toBeDisabled();
  // Uploading again replaces the unsaved sketch, after confirming.
  page.once("dialog", dialog => void dialog.accept());
  await toStep(page, "Upload");
  await uploadSketch(page);
  await expect(alerts(page).filter({ hasText: "could not be saved" })).toHaveCount(0);
});

test("a second tab stops saving after the first tab changes the draft", async ({ page, context }) => {
  await openStudio(page);
  await uploadSketch(page);
  const other = await context.newPage();
  await openStudio(other);
  await expect(other.getByLabel("Sketch to crop")).toBeVisible();

  await personalize(page);
  await page.getByLabel("Map title (optional)").fill("From the first tab");
  await page.waitForTimeout(1200);
  await expect(page.getByText(saved)).toBeVisible();
  await personalize(other);
  await other.getByLabel("Special instructions (optional)").fill("From the second tab");
  await expect(alerts(other)).toHaveText("This draft changed in another tab. Reload to continue.");

  await other.reload();
  await personalize(other);
  await expect(other.getByLabel("Map title (optional)")).toHaveValue("From the first tab");
  await expect(other.getByLabel("Special instructions (optional)")).toHaveValue("");
});

test("an illustration that failed can be tried again", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  await steer(page, { failImages: 1 });
  await illustrate(page);
  await expect(alerts(page)).toContainText("Image service declined the request (HTTP 500)", { timeout: 15_000 });
  await page.getByRole("button", { name: "Create my map" }).click();
  await expect(finishedMap(page)).toBeVisible({ timeout: 15_000 });
  await expect(alerts(page)).toHaveCount(0);
});

test("a running illustration resumes after a reload, and an edit can be cancelled", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  await steer(page, { imageDelayMs: 6000 });
  await illustrate(page);
  await expect(page.getByText("Illustrating your map")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "Cancel illustration" })).toBeVisible();
  // The resumed job keeps counting from when it started, not from the reload.
  await expect(page.getByText(/^0:0[2-9] elapsed$/)).toBeVisible();
  await expect(page.getByText("While you wait")).toBeVisible();
  await expect(finishedMap(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Cancel illustration" })).toHaveCount(0);

  await page.getByLabel("What should change?").fill("Rename Westhaven to Greywatch.");
  await page.getByRole("button", { name: "Apply changes" }).click();
  await page.getByRole("button", { name: "Cancel illustration" }).click();
  await expect(page.getByText("Illustration cancelled.")).toBeVisible();
  await expect.poll(() => serviceLog(page), { timeout: 10_000 }).toContain("openai /images/edits aborted");

  // The place-names check is in the Order step; a reload opens the finished map at Create.
  await toOrder(page);
  await page.getByRole("checkbox", { name: "I checked the place names" }).check();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(finishedMap(page)).toBeVisible();
  await expect(page.getByLabel("Illustration version").locator("option")).toHaveCount(1);
  await toOrder(page);
  await expect(page.getByRole("checkbox", { name: "I checked the place names" })).toBeChecked();
  await toStep(page, "Create");
  const download = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download preview" }).click()]);
  expect(download[0].suggestedFilename()).toBe("sketch-v1-illustrated.jpg");
  await expect(page.getByText("The download is a screen-size preview with a small watermark.")).toBeVisible();
});

test("illustrations are generated at the largest size, and at the standard size if the model refuses it", async ({ page }) => {
  const sizes = async () => (await (await page.request.get(`${servicesUrl}/__openai/sizes`)).json()) as { size: string; compression: string }[];
  await openStudio(page);
  await uploadSketch(page);
  await illustrate(page);
  await expect(finishedMap(page)).toBeVisible({ timeout: 60_000 });
  const [first] = await sizes();
  expect(first.compression).toBe("92");
  expect(["3504x2336", "2336x3504"]).toContain(first.size);
  const [width, height] = first.size.split("x").map(Number);
  // The browser gets a 1536 px copy; the full size is only reported.
  const shown = width > height ? "1536x1024" : "1024x1536";
  await expect.poll(() => finishedMap(page).evaluate((image: HTMLImageElement) => `${image.naturalWidth}x${image.naturalHeight}`)).toBe(shown);
  const src = await finishedMap(page).getAttribute("src");
  expect(await (await page.request.get(`${src}?meta`)).json()).toEqual({ width, height });

  // The free download is the same screen-size copy with a watermark in its bottom-right corner.
  const display = Buffer.from(await (await page.request.get(src!)).body());
  const preview = Buffer.from(await (await page.request.get(`${src}?download=v1`)).body());
  const [displayMeta, previewMeta] = await Promise.all([sharp(display).metadata(), sharp(preview).metadata()]);
  expect(`${previewMeta.width}x${previewMeta.height}`).toBe(shown);
  // stats() reads the whole input, so each region is cut out first.
  const mean = async (bytes: Buffer, region: { left: number; top: number; width: number; height: number }) =>
    (await sharp(await sharp(bytes).extract(region).toBuffer()).stats()).channels[0].mean;
  const corner = (bytes: Buffer, meta: { width?: number; height?: number }) => mean(bytes, { left: meta.width! - 360, top: meta.height! - 80, width: 340, height: 60 });
  expect(await corner(display, displayMeta) - await corner(preview, previewMeta)).toBeGreaterThan(15);
  const middle = (bytes: Buffer) => mean(bytes, { left: 400, top: 400, width: 100, height: 100 });
  expect(Math.abs(await middle(display) - await middle(preview))).toBeLessThan(3);

  await resetServices(page);
  await steer(page, { refuseImageLongEdgeOver: 1536 });
  await openStudio(page);
  // The studio reopens the finished map; uploading again replaces it, after confirming.
  page.once("dialog", dialog => void dialog.accept());
  await uploadSketch(page);
  await expect(finishedMap(page)).toHaveCount(0);
  await illustrate(page);
  await expect(finishedMap(page)).toBeVisible({ timeout: 60_000 });
  await expect.poll(async () => (await sizes()).length).toBe(2);
  const fallback = (await sizes()).map(item => item.size);
  expect(fallback).toEqual([first.size, width > height ? "1536x1024" : "1024x1536"]);
});

test("the step menu chooses which controls show, and opens each step once it is reached", async ({ page }) => {
  await openStudio(page);
  const steps = page.getByRole("navigation", { name: "Creation steps" });
  const step = (name: string) => steps.getByRole("button", { name: new RegExp(`^${name},`) });
  await expect(steps).toContainText("Step 1 of 5 · Upload");
  await expect(step("Upload")).toHaveAttribute("aria-current", "step");
  for (const name of ["Crop", "Style", "Create", "Order"]) await expect(step(name)).toBeDisabled();
  await expect(page.getByRole("button", { name: "Upload sketch" })).toBeVisible();

  // Uploading moves on to Crop, which shows only the crop controls.
  await uploadSketch(page);
  await expect(steps).toContainText("Step 2 of 5 · Crop");
  await expect(page.getByLabel("Crop orientation")).toBeVisible();
  await expect(page.getByRole("button", { name: "Replace sketch" })).toBeHidden();
  await expect(step("Style")).toBeDisabled();

  // Confirming the framing opens Style and Create.
  await page.getByRole("button", { name: "Confirm framing" }).click();
  await expect(steps).toContainText("Step 3 of 5 · Style");
  await expect(page.getByLabel("Map style")).toBeVisible();
  await expect(page.getByLabel("Crop orientation")).toBeHidden();
  // One example picture, which follows the style chosen in the dropdown.
  const example = page.getByRole("img", { name: /example:/ });
  await expect(example).toHaveCount(1);
  await expect(example).toHaveAccessibleName(/^Loremaster’s Ink example/);
  await page.getByLabel("Map style").selectOption("nautical-parchment");
  await expect(example).toHaveAccessibleName(/^Nautical Parchment example/);
  await expect(example).toHaveAttribute("src", /nautical-parchment/);
  await expect(step("Order")).toBeDisabled();
  await expect(steps.getByRole("button", { name: "Crop, completed" })).toBeVisible();
  // Moving on from Style checks it, even before the rights box is ticked.
  await page.getByRole("button", { name: "Next: Create" }).click();
  await expect(steps).toContainText("Step 4 of 5 · Create");
  await expect(steps.getByRole("button", { name: "Style, completed" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create my map" })).toBeVisible();
  await expect(page.getByLabel("Map style")).toBeHidden();

  // Any reached step can be chosen again.
  await step("Upload").click();
  await expect(page.getByRole("button", { name: "Replace sketch" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create my map" })).toBeHidden();
  await step("Style").click();
  await expect(page.getByLabel("Map style")).toBeVisible();
});

test("New map starts a blank map after confirming, and the new map is restored after a reload", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  const newMap = page.getByRole("link", { name: "New map" });

  // The first time, leaving offers to save the map; closing that stays in the studio.
  await newMap.click();
  const prompt = page.getByRole("dialog", { name: "Save your map before you go?" });
  await expect(prompt.getByText("Your map is only in this browser.")).toBeVisible();
  await prompt.getByRole("button", { name: "Close" }).click();
  await expect(prompt).toHaveCount(0);

  // New map checks the map limit with the server before it asks, so each click waits for its own
  // confirmation; a handler registered in advance could catch the previous click's dialog instead.
  const [declined] = await Promise.all([page.waitForEvent("dialog"), newMap.click()]);
  expect(declined.message()).toContain("This map is saved only to this browser");
  await declined.dismiss();
  await expect(page).toHaveURL(/\/create$/);
  await expect(page.getByLabel("Sketch to crop")).toBeVisible();

  const [accepted] = await Promise.all([page.waitForEvent("dialog"), newMap.click()]);
  expect(accepted.message()).toContain("This map is saved only to this browser");
  await accepted.accept();
  await expect(page).toHaveURL(/\/create\?new$/);
  await expect(page.getByRole("button", { name: "Upload sketch" })).toBeVisible();
  await expect(page.getByText("sketch.png")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Creation steps" })).toContainText("Step 1 of 5");
  await expect(newMap).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "Upload sketch" })).toBeVisible();
  await expect(page.getByText("sketch.png")).toHaveCount(0);

  await uploadSketch(page);
  await expect(page).toHaveURL(/\/create$/);
  await page.reload();
  await expect(page.getByLabel("Sketch to crop")).toBeVisible();
});

test("zoom enlarges the finished map inside its frame; nothing around it moves", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  await illustrate(page);
  await expect(finishedMap(page)).toBeVisible({ timeout: 20_000 });
  const frame = page.getByTestId("artwork-frame");
  const zoom = page.getByRole("slider", { name: "Artwork zoom" });
  const box = async (locator: typeof frame) => { const value = (await locator.boundingBox())!; return { x: Math.round(value.x), y: Math.round(value.y), width: Math.round(value.width), height: Math.round(value.height) }; };
  // The artwork column can stick to the top of the window as the page scrolls, so the controls are
  // compared with the frame, not with the page.
  const layout = async () => {
    const [f, s] = [await box(frame), await box(zoom)];
    return { frame: { width: f.width, height: f.height }, slider: { x: s.x - f.x, y: s.y - f.y }, page: await page.evaluate(() => document.documentElement.scrollHeight) };
  };
  await expect.poll(async () => (await box(frame)).width).toBeGreaterThan(100);
  const before = await layout();
  const map = await box(finishedMap(page));

  await zoom.fill("200");
  await expect.poll(async () => (await box(finishedMap(page))).width).toBeGreaterThan(map.width * 1.9);
  // The frame, the controls under it and the page keep their size and place.
  expect(await layout()).toEqual(before);
  // The view stays on the middle of the map: scrolled half of the extra width and height.
  const scroll = await frame.evaluate(element => ({ left: element.scrollLeft, top: element.scrollTop, maxLeft: element.scrollWidth - element.clientWidth, maxTop: element.scrollHeight - element.clientHeight }));
  expect(Math.abs(scroll.left - scroll.maxLeft / 2)).toBeLessThanOrEqual(2);
  expect(Math.abs(scroll.top - scroll.maxTop / 2)).toBeLessThanOrEqual(2);

  await zoom.fill("100");
  await expect.poll(async () => (await box(finishedMap(page))).width).toBe(map.width);
  expect(await layout()).toEqual(before);
});
