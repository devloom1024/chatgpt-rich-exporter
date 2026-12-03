import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  vite: () => ({ plugins: [tailwindcss()], resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } } }),
  manifest: {
    name: "ChatGPT Rich Exporter",
    description: "Export selected ChatGPT messages with interactive widgets, charts, SVGs, and offline images to HTML, MDX, and Obsidian Markdown.",
    minimum_chrome_version: "116",
    permissions: ["sidePanel", "downloads", "tabs", "scripting"],
    host_permissions: [
      "https://chatgpt.com/*",
      "https://images.openai.com/*",
      "https://*.oaiusercontent.com/*"
    ],
    action: { default_title: "打开 ChatGPT 对话导出器" },
    side_panel: { default_path: "sidepanel.html" }
  }
});
