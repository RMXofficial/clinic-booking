import { checkPage, expect, openDoctor, pickFirstTime, register, signIn, test } from "./fixtures.ts";

test("a visitor registers from the booking page, books, pays and cancels", async ({ page }) => {
  await openDoctor(page, "Dr. Goran Petrov");
  await checkPage(page);
  await page.getByRole("link", { name: "Sign in to book" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByRole("link", { name: "Register" }).last().click();
  await checkPage(page);
  await page.getByLabel("Full name").fill("Nora Example");
  await page.getByLabel("E-mail").fill(`nora${Date.now()}@patients.test`);
  await page.getByLabel("Phone").fill("+000 555 0142");
  await page.getByLabel("Password").fill("a long enough password");
  await page.getByRole("button", { name: "Register" }).click();

  // Back on the same week of the same doctor
  await expect(page.getByRole("heading", { name: "Dr. Goran Petrov" })).toBeVisible();
  const time = await pickFirstTime(page);
  await page.getByLabel("Reason for the visit").fill("Sore throat");
  await page.getByRole("button", { name: "Book and pay" }).click();

  await expect(page.getByRole("heading", { name: "Fake Pay" })).toBeVisible();
  await expect(page.getByText("35.00 EUR").first()).toBeVisible();
  await checkPage(page);
  await page.getByRole("button", { name: "Pay 35.00 EUR" }).click();

  await expect(page).toHaveURL("/appointments");
  const visit = page.locator(".visit").first();
  await expect(visit).toContainText("Confirmed");
  await expect(visit).toContainText(time); // clinic time, although this browser is in New York
  await checkPage(page);

  await visit.getByRole("button", { name: /^Cancel/ }).click();
  await visit.getByRole("button", { name: "Yes, cancel" }).click();
  await expect(page.getByText("Cancelled, refund due")).toBeVisible();
});

test("a declined payment keeps the time, and a second try works", async ({ page }) => {
  await register(page);
  await openDoctor(page, "Dr. Anna Weber");
  await pickFirstTime(page);
  await page.getByLabel("Reason for the visit").fill("Check of the heart");
  await page.getByRole("button", { name: "Book and pay" }).click();
  await page.getByRole("button", { name: "Decline the payment" }).click();
  await expect(page.getByText(/Payment declined, held until \d\d:\d\d/)).toBeVisible();
  await page.getByRole("button", { name: /^Pay for/ }).click();
  await page.getByRole("button", { name: /^Pay \d/ }).click();
  await expect(page.getByText("Confirmed")).toBeVisible();
});

test("the booking form works with the keyboard alone", async ({ page }) => {
  await register(page);
  await openDoctor(page, "Dr. Goran Petrov");
  await page.locator(".days input:checked").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".times input").nth(1)).toBeChecked();
  await page.keyboard.press("Tab");
  await page.keyboard.type("Cough");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Fake Pay" })).toBeVisible();
});

test.describe("with expected refusals", () => {
  test.use({ allowedErrors: [/status of (401|409|422)/] });

  test("two patients choose the same time: the second is told and sees it disappear", async ({ page, browser }) => {
    await register(page);
    await openDoctor(page, "Dr. Goran Petrov");
    const context = await browser.newContext({ baseURL: "http://127.0.0.1:4345" });
    const rival = await context.newPage();
    await register(rival);
    await openDoctor(rival, "Dr. Goran Petrov");

    const time = await pickFirstTime(page);
    expect(await pickFirstTime(rival)).toBe(time);
    for (const patient of [page, rival]) await patient.getByLabel("Reason for the visit").fill("Same time");
    await rival.getByRole("button", { name: "Book and pay" }).click();
    await expect(rival.getByRole("heading", { name: "Fake Pay" })).toBeVisible();

    await page.getByRole("button", { name: "Book and pay" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "just taken this time" })).toBeVisible();
    await expect(page.locator(".times label").first()).not.toHaveText(time);
    await context.close();
  });

  test("a wrong password gives a clear message; the right one signs in; signing out closes the page", async ({ page }) => {
    const { email, password } = await register(page);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await page.goto("/appointments");
    await expect(page).toHaveURL("/login?next=%2Fappointments");
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Password").fill("not the password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Wrong e-mail or password.")).toBeVisible();
    await checkPage(page);
    await signIn(page, email, password);
    await expect(page).toHaveURL("/appointments");
  });

  test("registration errors are shown at the fields", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel("Password").fill("short");
    await page.getByRole("button", { name: "Register" }).click();
    await expect(page.getByText("Use at least 12 characters.")).toBeVisible();
    await expect(page.getByLabel("Full name")).toBeFocused();
    await checkPage(page);
  });
});
