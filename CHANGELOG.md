# Changelog

All notable changes to **ChatGPT Rich Exporter** will be documented in this file.

## [0.1.0] - 2026-12-03

### Added
- **Universal ChatGPT Conversation Support**: Support regular chats (`/c/*`), Projects / GPTs (`/g/*/c/*`), temporary chats, and shared links (`/share/*`) via same-origin backend JSON APIs (`/backend-api/conversation/:id` and `/backend-api/share/:id`) with automatic DOM fallback.
- **Interactive DIL Runtime (`DilRenderer`)**: Faithful React runtime for ChatGPT's `model_dil_v2` interactive widgets (sliders, buttons, radio groups, checkboxes, segmented controls, dynamic SVGs, horizontal bar charts, flowcharts, steppers, and Bento galleries with lightbox).
- **Chrome MV3 Side Panel & Sandbox Preview**: Native light/dark theme matching ChatGPT, isolated MV3 sandbox preview, automatic content script reconnection, and live export progress bar.
- **4 Export Formats with Smart Filenames**:
  - **HTML Bundle (`*-html.zip`)**: 100% offline interactive package (`index.html`, `data.js`, `runtime.js`, local original images).
  - **MDX Bundle (`*-mdx.zip`)**: Idiomatic Markdown-first MDX with external `./assets/svg/*.svg`, `./assets/images/*`, static ESM `./assets/widgets/*.js`, and precompiled pure-JS `runtime/components.js` compatible with VS Code `MDX Preview` (zero `npm install`).
  - **Obsidian Markdown Bundle (`*-markdown.zip`)**: Clean JSX-free Markdown with LaTeX math, external SVGs & images, GFM tables for grids/bar charts, and Obsidian `> [!note]` callouts.
  - **Single-File Markdown (`*.md`)**: Lightweight Markdown export.
- **Local MDX Preview Workbench (`mdx-preview/`)**: Standalone Vite + React preview app with 4 view modes (`Preview`, `Split`, `Source`, `Structure`), clean relative asset resolution via `AssetUrlContext`, and drag-and-drop ZIP import.
- **GitHub Actions CI & Release Workflows**: Automated typecheck, unit tests, Chrome MV3 extension ZIP artifact builds, automatic PR creation on feature branches, and tagged GitHub Releases.
