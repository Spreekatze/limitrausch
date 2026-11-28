import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "./frontend/vitest.config.ts",
      "./backend/vitest.config.ts",
      "./contracts/vitest.config.ts",
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json-summary", "lcov"],
      include: [
        "frontend/src/**/*.{ts,vue}",
        "backend/src/**/*.ts",
        "contracts/src/**/*.ts",
      ],
      exclude: ["**/tests/**", "**/*.test.ts", "**/*.d.ts", "**/dist/**"],
    },
  },
});
