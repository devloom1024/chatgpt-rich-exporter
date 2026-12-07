import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: "@/components/ui", replacement: new URL("../../packages/ui/src/components/ui", import.meta.url).pathname },
      { find: "@ui", replacement: new URL("../../packages/ui/src/components/ui", import.meta.url).pathname },
      { find: "@", replacement: new URL("./src", import.meta.url).pathname },
      { find: "@core", replacement: new URL("../../packages/core/src/core", import.meta.url).pathname },
      { find: "@runtime", replacement: new URL("../../packages/core/src/runtime", import.meta.url).pathname },
      { find: "@site", replacement: new URL("../../packages/site/src", import.meta.url).pathname }
    ]
  },
  server: {
    host: "127.0.0.1",
    port: 4175,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:18475",
        changeOrigin: false
      },
      "/site": {
        target: "http://127.0.0.1:18475",
        changeOrigin: false
      }
    }
  }
});
