import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    exclude: ["docs/**", "node_modules/**", ".bmad-core/**"],
    // Organization and project tests share the same hosted memberships.
    fileParallelism: false,
  },
});
