import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  vite: () => ({ plugins: [tailwindcss()], resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } } }),
  manifest: {
    name: "ChatGPT Shared Conversation Exporter",
    description: "Export selected messages from ChatGPT shared conversations.",
    minimum_chrome_version: "116",
    permissions: ["sidePanel", "downloads", "tabs"],
    host_permissions: ["https://chatgpt.com/share/*"],
    action: { default_title: "打开共享对话导出器" },
    side_panel: { default_path: "sidepanel.html" }
  }
});
