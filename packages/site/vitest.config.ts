import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@core": new URL("../core/src/core", import.meta.url).pathname,
      "@runtime": new URL("../core/src/runtime", import.meta.url).pathname
    }
  },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"]
  }
});
