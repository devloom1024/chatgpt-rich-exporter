import { defineConfig } from "wxt";

// WXT is the primary toolchain. `scripts/build.mjs` is kept as an offline build fallback for this workspace.
export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "ChatGPT Shared Conversation Exporter",
    description: "Export selected messages from ChatGPT shared conversations.",
    permissions: ["sidePanel", "downloads", "tabs"],
    host_permissions: ["https://chatgpt.com/share/*"],
    action: { default_title: "打开共享对话导出器" },
    side_panel: { default_path: "sidepanel.html" },
    content_scripts: [{ matches: ["https://chatgpt.com/share/*"], js: ["content.js"], run_at: "document_idle" }],
    background: { service_worker: "background.js", type: "module" }
  }
});
