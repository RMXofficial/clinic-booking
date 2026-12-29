// Takes the pictures in docs/screenshots from the running app: SCREENSHOTS=1 npx playwright test screenshots
import { DEMO } from "../../scripts/seed.ts";
import { openDoctor, pickFirstTime, signIn, test } from "./fixtures.ts";

test("pictures for the documentation", async ({ page }, { project }) => {
  const shot = (name: string) => page.screenshot({ path: `docs/screenshots/${name}-${project.name}.png`, fullPage: true });
  await page.goto("/");
  await shot("home");

  await signIn(page, DEMO.patient);
  await openDoctor(page, "Dr. Goran Petrov");
  await pickFirstTime(page);
  await page.getByLabel("Reason for the visit").fill("Sore throat for a week");
  await shot("booking");
  await page.getByRole("button", { name: "Book and pay" }).click();
  await page.getByRole("button", { name: /^Pay \d/ }).waitFor();
  await shot("fake-checkout");
  await page.getByRole("button", { name: /^Pay \d/ }).click();
  await page.getByText("Confirmed").first().waitFor();
  await shot("my-appointments");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("link", { name: "Sign in" }).waitFor();

  await signIn(page, DEMO.doctor);
  await page.getByText("Yearly check-up").waitFor();
  await shot("doctor-schedule");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("link", { name: "Sign in" }).waitFor();

  await signIn(page, DEMO.admin);
  await page.getByRole("link", { name: "Dr. Goran Petrov" }).click();
  await page.getByRole("button", { name: "Save hours" }).waitFor();
  await shot("working-hours");
});
