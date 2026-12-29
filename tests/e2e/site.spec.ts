import { checkPage, expect, test } from "./fixtures.ts";

test("home page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Choose a doctor, then a time");
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(3);
  await checkPage(page);
});

test("security headers on pages and API", async ({ request }) => {
  for (const path of ["/", "/api/doctors"]) {
    const headers = (await request.get(path)).headers();
    expect(headers["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic';/);
    expect(headers["content-security-policy"]).not.toContain("unsafe");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-powered-by"]).toBeUndefined();
  }
});

test("a write from another site is refused by the running server", async ({ request }) => {
  const response = await request.post("/api/auth/login", {
    headers: { origin: "https://evil.example.com" },
    data: { email: "a@patients.test", password: "x" },
  });
  expect(response.status()).toBe(403);
});

test.describe("missing pages", () => {
  test.use({ allowedErrors: [/status of 404/] });
  test("give a 404 with a way back", async ({ page }) => {
    for (const path of ["/nothing-here", "/doctors/1", "/doctors/00000000-0000-4000-8000-000000000000"]) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(404);
      await expect(page.getByRole("link", { name: "See all doctors" })).toBeVisible();
    }
  });
});

test("phase 1 to-do app", async ({ page }) => {
  await page.goto(new URL("../../phase1-todo/index.html", import.meta.url).href);
  const input = page.getByLabel("New task");
  await input.fill("<b>Buy milk</b>");
  await input.press("Enter");
  await input.fill("Call the bank");
  await page.getByRole("button", { name: "Add" }).click();
  await page.getByRole("checkbox", { name: "Call the bank" }).check();
  await expect(page.getByText("1 of 2 still open")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("listitem")).toHaveText([/<b>Buy milk<\/b>/, /Call the bank/]);
  await page.getByLabel("Done").check();
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Delete Call the bank" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(0);
  await checkPage(page);
});
