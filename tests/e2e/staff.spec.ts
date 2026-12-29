import { DEMO } from "../../scripts/seed.ts";
import { checkPage, expect, signIn, test } from "./fixtures.ts";

test("a doctor sees the own schedule and no administration", async ({ page }) => {
  await signIn(page, DEMO.doctor);
  await expect(page).toHaveURL("/schedule");
  await expect(page.getByText("Yearly check-up")).toBeVisible();
  await expect(page.getByText("+000 555 0101")).toBeVisible();
  await checkPage(page);
  await page.goto("/admin");
  await expect(page).toHaveURL("/schedule");
});

test("an administrator changes working hours and the public page follows", async ({ page }) => {
  await signIn(page, DEMO.admin);
  await expect(page.getByText("Dr. Goran Petrov with Mila Horvat").first()).toBeVisible();
  await checkPage(page);
  await page.getByRole("link", { name: "Dr. Sanja Ilić" }).click();
  await checkPage(page);

  const sunday = page.getByRole("group", { name: "Sunday" });
  await expect(sunday.getByText("Closed")).toBeVisible();
  await sunday.getByRole("button", { name: "Add hours on Sunday" }).click();
  await sunday.getByLabel("Sunday opens, 1").fill("10:00");
  await sunday.getByLabel("Sunday closes, 1").fill("11:00");
  await page.getByRole("button", { name: "Save hours" }).click();
  await expect(page.getByText("Hours saved.")).toBeVisible();

  await page.goto("/");
  await page.getByRole("link", { name: "Dr. Sanja Ilić" }).click();
  await page.getByRole("link", { name: "Later" }).click();
  await page.locator(".days label").filter({ hasText: "Sun" }).click();
  await expect(page.locator(".times label")).toHaveText(["10:00", "10:20", "10:40"]);

  // Leave the clinic as it was, for the next run of this test
  await page.goBack();
  await page.goto("/admin");
  await page.getByRole("link", { name: "Dr. Sanja Ilić" }).click();
  await page.getByRole("button", { name: "Remove Sunday hours 1" }).click();
  await page.getByRole("button", { name: "Save hours" }).click();
  await expect(page.getByText("Hours saved.")).toBeVisible();
});
