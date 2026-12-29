import { defineConfig } from "vitest/config";
import { TEST_ENV } from "./tests/env.ts";

export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/api/**/*.test.ts"],
    globalSetup: "tests/global-setup.ts",
    env: TEST_ENV,
    // The files share one database.
    fileParallelism: false,
    testTimeout: 20_000,
    // Request logs are shown only for a test that fails.
    silent: "passed-only",
  },
});
