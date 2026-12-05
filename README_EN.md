# ChatGPT Rich Exporter

English | [简体中文](./README.md)

A Chrome Manifest V3 extension and pure-local static web tutorial studio (**ChatGPT Export Studio**) for exporting and organizing rich, interactive ChatGPT conversations.  
Supports **regular chats (`/c/*`), Projects / GPTs (`/g/*/c/*`), temporary chats, and shared links (`/share/*`)**—with multi-session staging, batch tab/URL collection, lossless source packages (`*-source.zip`), and offline **HTML, VS Code MDX, and Obsidian Markdown** bundles.

---

## Key Features

- **Full Conversation Fetching (No Virtual-Scroll Truncation)**  
  Reads complete conversation trees and `model_dil_v2` / `source.dil` interactive payloads directly from same-origin backend JSON endpoints (`/backend-api/conversation/:id` and `/backend-api/share/:id`), with automatic DOM parser fallback.
- **Faithful Interactive DIL Runtime & Visual Charts**  
  Built-in React `DilRenderer` executes interactive experiments (sliders, buttons, radio/checkboxes, segmented controls, dynamic SVGs) and rich visual layouts (horizontal bar charts, flowcharts, steppers, Bento galleries with lightbox), styled to match ChatGPT's native light and dark themes.
- **Idiomatic Markdown-First MDX for VS Code (Zero `npm install`)**  
  Splits DIL payloads into clean native Markdown + standalone `.svg` files + lightweight `<InteractiveWidget data={widgetN} />` islands, bundled with a precompiled pure-JS `runtime/components.js` (zero TypeScript syntax, external `react`). Unzip and open directly in **VS Code `MDX Preview`** (Trusted Mode) with working interactivity out of the box.
- **Obsidian-Native Markdown Bundles**  
  Reuses the same AST splitter to produce clean JSX-free `.md` files with `$...$` / `$$...$$` LaTeX math, external `./assets/svg/*.svg` diagrams, GFM tables for image grids and bar charts, and native Obsidian `> [!note]` callouts—ready to drop straight into any Obsidian Vault.
- **Offline Original-Resolution Images & Progress Tracking**  
  Downloads original images (`content_url`) concurrently with automatic fallback, live Side Panel progress bar, and smart format-suffixed filenames (e.g. `<Title>-mdx.zip`, `<Title>-markdown.zip`, `<Title>-html.zip`).

---

## Export Formats

| Format | Filename | Best For | How to Open |
| :--- | :--- | :--- | :--- |
| **Source Package** | `<title>-source.zip` | Lossless backup, multi-session merging, and editing outside the extension | Drag into standalone or extension-embedded **ChatGPT Export Studio** |
| **HTML Bundle** | `<title>-html.zip` | 100% offline archival & sharing with full interactivity | Unzip and double-click `index.html` |
| **MDX Bundle** | `<title>-mdx.zip` | VS Code MDX Preview, Next.js / Astro / Docusaurus docs | Open folder in VS Code with `MDX Preview` (Trusted Mode), or drop `.zip` into **ChatGPT Export Studio** |
| **Markdown Bundle** | `<title>-markdown.zip` | Obsidian / Typora offline knowledge base | Unzip into your Obsidian Vault and open `conversation.md` / `index.md` |
| **Markdown** | `<title>.md` | Quick plain-text / lightweight archival | Any Markdown editor |

---

## Quick Start

### Option 1: Download Prebuilt Extension
Download `chatgpt-rich-exporter-*-chrome-mv3.zip` from [Releases](https://github.com/devloom1024/chatgpt-rich-exporter/releases) or GitHub Actions artifacts, unzip it, open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked**.

### Option 2: Build from Source

Requires Node.js 20+ and npm 10+.

```bash
npm install
npm run build:plugin
```

Load `plugin/.output/chrome-mv3` in `chrome://extensions`.

### Launch Local Static Web Studio

```bash
npm run dev:studio
```

Open `http://127.0.0.1:4175/` and drag-and-drop one or more exported `*-source.zip`, `*-mdx.zip`, `*-html.zip`, `.json`, or `.mdx` files—or click **Studio** directly inside the extension Side Panel.

---

## Verification & Testing

```bash
npm run typecheck
npm test
npm run build
```

---

## Privacy & Security

This extension runs **100% locally in your browser**:
- Zero telemetry, zero analytics, and zero third-party data transmission;
- Only reads the active `https://chatgpt.com/*` conversation when you open the Side Panel, and downloads referenced images locally when exporting a bundle;
- See [PRIVACY.md](./PRIVACY.md) for full details.

---

## License

[MIT](./LICENSE) © 2026 devloom1024
