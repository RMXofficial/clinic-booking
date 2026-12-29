import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";
import { DEMO_PASSWORD } from "../../scripts/seed.ts";

/** A page that fails its test on any console error, page error or CSP violation. */
export const test = base.extend<{ allowedErrors: RegExp[] }>({
  // The browser itself reports refused requests (401, 409) as errors; a test names the ones it causes.
  allowedErrors: [[], { option: true }],
  page: async ({ page, allowedErrors }, use) => {
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
    });
    page.on("pageerror", (error) => problems.push(String(error)));
    await use(page);
    expect(problems.filter((text) => !allowedErrors.some((allowed) => allowed.test(text)))).toEqual([]);
  },
});

export { expect };

let counter = 0;
export async function register(page: Page): Promise<{ email: string; password: string }> {
  const account = { email: `e2e${Date.now()}${++counter}@patients.test`, password: "a long enough password" };
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Nora Example");
  await page.getByLabel("E-mail").fill(account.email);
  await page.getByLabel("Phone").fill("+000 555 0142");
  await page.getByLabel("Password").fill(account.password);
  await page.getByRole("button", { name: "Register" }).click();
  await expect(page.getByRole("heading", { name: "My appointments" })).toBeVisible();
  return account;
}

export async function signIn(page: Page, email: string, password = DEMO_PASSWORD): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

/** Opens a doctor from the home page, one week ahead so that every weekday is free to use. */
export async function openDoctor(page: Page, name: string): Promise<void> {
  await page.goto("/");
  await page.getByRole("link", { name }).click();
  await page.getByRole("link", { name: "Later" }).click();
  await expect(page).toHaveURL(/from=/);
}

/** Picks the first free time and returns its label. */
export async function pickFirstTime(page: Page): Promise<string> {
  const time = page.locator(".times label").first();
  await time.click();
  await expect(time.getByRole("radio")).toBeChecked();
  return (await time.innerText()).trim();
}

export async function checkPage(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).options({ preload: false }).analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.html)])).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}
