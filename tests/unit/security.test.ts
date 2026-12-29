import { describe, expect, test } from "vitest";
import { parseConfig } from "../../src/server/config.ts";
import { hashPassword, verifyPassword } from "../../src/server/password.ts";
import { isValidSignature, signPayload } from "../../src/server/payments.ts";
import { TEST_ENV } from "../env.ts";

describe("password hashing", () => {
  test("is salted, checks correctly and does not contain the password", async () => {
    const [first, second] = await Promise.all([hashPassword("correct horse"), hashPassword("correct horse")]);
    expect(first).not.toBe(second);
    expect(first).toMatch(/^scrypt\$17\$8\$1\$/);
    expect(first).not.toContain("correct");
    expect(await verifyPassword("correct horse", first)).toBe(true);
    expect(await verifyPassword("correct horsf", first)).toBe(false);
  });
});

describe("webhook signature", () => {
  const now = 1_800_000_000_000;
  const time = now / 1000;
  const header = (body: string, at: number, secret = "s") => `t=${at},v1=${signPayload(body, at, secret)}`;

  test("accepts the exact body with a fresh time", () => {
    expect(isValidSignature("{}", header("{}", time), "s", now)).toBe(true);
  });

  test.each([
    ["another body", "{ }", header("{}", time)],
    ["another secret", "{}", header("{}", time, "other")],
    ["six minutes old", "{}", header("{}", time - 360)],
    ["six minutes in the future", "{}", header("{}", time + 360)],
    ["a changed time", "{}", header("{}", time).replace(`t=${time}`, `t=${time + 1}`)],
    ["a short signature", "{}", `t=${time},v1=abcd`],
    ["no header", "{}", null],
  ])("refuses %s", (_name, body, value) => {
    expect(isValidSignature(body, value, "s", now)).toBe(false);
  });
});

describe("configuration", () => {
  const publicSite = { ...TEST_ENV, APP_ORIGIN: "https://clinic.example.com" };

  test("cookies are Secure on https and not on local http", () => {
    expect(parseConfig(publicSite).secureCookies).toBe(true);
    expect(parseConfig(TEST_ENV).secureCookies).toBe(false);
  });

  test("refuses http and dev-only secrets on a public address", () => {
    expect(() => parseConfig({ ...TEST_ENV, APP_ORIGIN: "http://clinic.example.com" })).toThrow(/https/);
    const env = { ...publicSite, PAYMENT_API_KEY: "dev-only-payment-api-key-0123456789" };
    expect(() => parseConfig(env)).toThrow(/dev-only/);
  });

  test("an error names the setting and not its value", () => {
    expect(() => parseConfig({ ...TEST_ENV, PAYMENT_WEBHOOK_SECRET: "too-short" })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("too-short") }),
    );
  });
});
