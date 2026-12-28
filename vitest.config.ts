import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 60000,
    // Keep sequential execution across test files so multi-query Supabase
    // integration files do not contend for concurrent connection pools.
    fileParallelism: false,
  },
});
