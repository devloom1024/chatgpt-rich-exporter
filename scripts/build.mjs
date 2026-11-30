import { build } from "esbuild";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const out = resolve(root, "dist");
await rm(out, { recursive: true, force: true });
await mkdir(resolve(out, "sidepanel"), { recursive: true });
const alias = { name: "local-react-runtime", setup(buildApi) { buildApi.onResolve({ filter: /^react$/ }, () => ({ path: resolve(root, "src/ui/react-runtime.ts") })); buildApi.onResolve({ filter: /^react-dom\/client$/ }, () => ({ path: resolve(root, "src/ui/react-runtime.ts") })); } };
await build({ entryPoints: { content: resolve(root, "entrypoints/content.ts"), background: resolve(root, "entrypoints/background.ts"), "sidepanel/main": resolve(root, "entrypoints/sidepanel/main.tsx") }, outdir: out, bundle: true, format: "iife", target: "chrome110", platform: "browser", sourcemap: true, plugins: [alias] });
await writeFile(resolve(out, "sidepanel.html"), '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>共享对话导出</title></head><body><div id="root"></div><script src="sidepanel/main.js"></script></body></html>');
await writeFile(resolve(out, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "ChatGPT Shared Conversation Exporter", version: "0.1.0", description: "Export selected messages from ChatGPT shared conversations.", permissions: ["sidePanel", "downloads", "tabs"], host_permissions: ["https://chatgpt.com/share/*"], action: { default_title: "打开共享对话导出器" }, side_panel: { default_path: "sidepanel.html" }, background: { service_worker: "background.js" }, content_scripts: [{ matches: ["https://chatgpt.com/share/*"], js: ["content.js"], run_at: "document_idle" }] }, null, 2));
console.log(`Built Chrome MV3 extension at ${out}`);
