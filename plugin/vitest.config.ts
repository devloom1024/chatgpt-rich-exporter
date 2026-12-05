import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname,
      "@core": new URL("../packages/core/src/core", import.meta.url).pathname,
      "@runtime": new URL("../packages/core/src/runtime", import.meta.url).pathname
    }
  },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"]
  }
});
