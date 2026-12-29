import { expect, test } from "vitest";
import { safePath } from "../../src/lib/safe-path.ts";

test("keeps paths on this site", () => {
  expect(safePath("/doctors/1?from=2027-01-01", "/x")).toBe("/doctors/1?from=2027-01-01");
});

test.each([undefined, "", "//evil.example.com", "/\\evil.example.com", "/\t/evil.example.com", "https://evil.example.com", "javascript:alert(1)"])(
  "falls back for %j",
  (value) => {
    expect(safePath(value, "/x")).toBe("/x");
  },
);
