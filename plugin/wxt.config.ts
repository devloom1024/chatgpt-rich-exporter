import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  vite: () => ({
    plugins: [tailwindcss()],
    resolve: {
      alias: [
        { find: "@/components/ui", replacement: new URL("../packages/ui/src/components/ui", import.meta.url).pathname },
        { find: "@ui", replacement: new URL("../packages/ui/src/components/ui", import.meta.url).pathname },
        { find: "@", replacement: new URL("./src", import.meta.url).pathname },
        { find: "@core", replacement: new URL("../packages/core/src/core", import.meta.url).pathname },
        { find: "@runtime", replacement: new URL("../packages/core/src/runtime", import.meta.url).pathname }
      ]
    }
  }),
  hooks: {
    "build:manifestGenerated": (_wxt, manifest) => {
      const pages = new Set<string>(manifest.sandbox?.pages || []);
      pages.add("sandbox.html");
      manifest.sandbox = { pages: Array.from(pages) };
    }
  },
  manifest: {
    name: "ChatGPT Rich Exporter",
    description: "Export selected ChatGPT messages with interactive widgets, charts, SVGs, and offline images, or push directly to ChatGPT Export Studio.",
    minimum_chrome_version: "116",
    permissions: ["sidePanel", "downloads", "tabs", "scripting", "storage"],
    host_permissions: [
      "https://chatgpt.com/*",
      "https://images.openai.com/*",
      "https://*.oaiusercontent.com/*",
      "http://127.0.0.1/*"
    ],
    optional_host_permissions: [
      "https://*/*",
      "http://*/*"
    ],
    action: { default_title: "打开 ChatGPT 对话导出器" },
    side_panel: { default_path: "sidepanel.html" }
  }
});
