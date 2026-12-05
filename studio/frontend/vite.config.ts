import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname,
      "@core": new URL("../../packages/core/src/core", import.meta.url).pathname,
      "@runtime": new URL("../../packages/core/src/runtime", import.meta.url).pathname
    }
  },
  server: {
    host: "127.0.0.1",
    port: 4175,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:18475",
        changeOrigin: false
      }
    }
  }
});
