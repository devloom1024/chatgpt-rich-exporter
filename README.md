# ChatGPT Rich Exporter

[English](./README_EN.md) | 简体中文

一个面向 ChatGPT 富媒体与交互式内容的 Chrome Manifest V3 扩展与本地 MDX 预览工作台。  
支持从 **普通会话 (`/c/*`)、项目 / GPTs 会话 (`/g/*/c/*`)、临时会话与共享链接 (`/share/*`)** 中逐条勾选并高保真导出内容——完整保留 **交互实验、柱状图、流程图、时间轴、SVG 图解、Bento 图集与离线原始高清图片**，一键输出适配 **浏览器离线阅读、VS Code MDX Preview 与 Obsidian 知识库** 的标准资源包。

---

## 核心特性

- **全场景会话解析（不受虚拟滚动截断）**  
  优先通过同源后端会话 JSON 接口（`/backend-api/conversation/:id` 与 `/backend-api/share/:id`）沿 `mapping` / `current_node` 完整读取历史消息及交互元数据（`model_dil_v2` / `source.dil`），并在接口不可用时自动降级到 DOM 解析。
- **高保真还原 ChatGPT 交互式 DIL 组件与可视化图表**  
  内置 React `DilRenderer` 运行时，支持滑块、按钮、单选/复选、分段控件、动态 SVG、横向柱状图、流程图、时间轴、Bento 拼图与灯箱预览，自动适配系统浅色 / 深色主题（贴合 ChatGPT 原生视觉风格）。
- **原生 Markdown 优先的智能 MDX 拆解**  
  将 DIL 树智能拆解为干净的原生 Markdown（标题、段落、列表、GFM 表格、公式、外置 `.svg` 文件）+ 仅针对真正需要交互或可视化布局的卡片输出轻量 `<InteractiveWidget />`，并附带预编译纯 JS 的 `runtime/components.js`（零 TypeScript 依赖），在 **VS Code `MDX Preview`** 插件中解压即可直接预览与交互，无需 `npm install`。
- **Obsidian 原生 Markdown 资源包**  
  复用同一套拆解引擎，导出零 JSX、零私有占位符的纯净 `.md` 文档：LaTeX 公式使用 `$...$` / `$$...$$`、SVG 外置为独立 `.svg`、多图网格与柱状图转为标准 GFM 表格、交互卡片优雅降级为 Obsidian Callout（`> [!note]`），放入 Vault 零插件完美阅读。
- **原始高清图离线打包与实时进度**  
  自动优先下载原始高清图（`content_url`），失败时自动回退备用地址并保留外链；Side Panel 内置实时下载与打包进度条，并按导出格式自动生成带格式后缀与单条主标题的文件名（如 `第 03 讲：导体、绝缘体与半导体-mdx.zip`）。
- **Chrome MV3 沙箱安全预览与自动重连**  
  侧边栏内置独立 MV3 Sandbox 预览页面，扩展重载或切换标签页后自动注入并重连内容脚本。

---

## 四种导出格式对比

| 导出格式 | 下载文件名 | 适用场景 | 推荐打开方式 |
| :--- | :--- | :--- | :--- |
| **HTML 资源包** | `<标题>-html.zip` | 100% 离线高保真归档与分享，完整保留全部交互实验与原图 | 解压后直接双击 `index.html` 在浏览器打开 |
| **MDX 资源包** | `<标题>-mdx.zip` | 开发者文档、课程网站（Next.js / Astro / Docusaurus）或本地富交互编辑 | 1. 解压后用 VS Code 打开文件夹，通过 `MDX Preview` 插件（Trusted Mode）直接预览<br>2. 直接将 `.zip` 拖入本项目 `mdx-preview` 页面 |
| **Markdown 资源包** | `<标题>-markdown.zip` | Obsidian / Typora / 笔记软件离线知识库归档 | 解压后直接放进 Obsidian Vault 打开 `conversation.md` |
| **Markdown** | `<标题>.md` | 快速复制、轻量纯文本归档 | 任意 Markdown 编辑器 |

### 导出资源包结构一览

```text
# HTML 资源包 (*-html.zip)          # MDX 资源包 (*-mdx.zip)              # Markdown 资源包 (*-markdown.zip)
├── index.html                      ├── conversation.mdx                  ├── conversation.md
├── data.js                         ├── conversation-data.json            ├── manifest.json
├── runtime.js                      ├── manifest.json                     └── assets/
├── manifest.json                   ├── jsconfig.json                         ├── images/img-*.jpg
└── assets/                         ├── package.json                          └── svg/*-diagram-*.svg
    └── images/img-*.jpg            ├── README.md
                                    ├── runtime/components.js
                                    └── assets/
                                        ├── images/img-*.jpg
                                        ├── svg/*-diagram-*.svg
                                        └── widgets/*-widget-*.js
```

---

## 快速开始

### 方式一：直接下载构建包（推荐）
前往本仓库的 [Releases](https://github.com/devloom1024/chatgpt-rich-exporter/releases) 或 Actions 产物下载 `chatgpt-rich-exporter-*-chrome-mv3.zip`，解压后：
1. 打开 Chrome（或 Edge / Brave / Arc / Ego Lite），访问 `chrome://extensions`。
2. 开启右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择解压后的目录。
4. 打开任意 `https://chatgpt.com/` 会话页，点击浏览器工具栏扩展图标打开 Side Panel 即可勾选、预览与导出。

### 方式二：从源码构建

要求：Node.js 20+、npm 10+。

```bash
# 1. 安装依赖
npm install

# 2. 构建 Chrome MV3 扩展（自动预编译 HTML & MDX 运行时）
npm run build:plugin
```

在 `chrome://extensions` 中加载构建产物目录：

```text
plugin/.output/chrome-mv3
```

---

## 本地 MDX 预览工作台

仓库同时内置了一个独立的 React + MDX 预览应用（`mdx-preview/`），支持「预览 / 分栏 / 源码 / 结构」四种视图与拖拽导入：

```bash
npm run dev:mdx
```

浏览器打开 `http://127.0.0.1:4175/`，直接拖入导出的 `*-mdx.zip`、`conversation.mdx` 或 `conversation-data.json` 即可实时查看。

---

## 开发与校验

```bash
# 类型检查（plugin + mdx-preview）
npm run typecheck

# 运行全部单元测试（Vitest）
npm test

# 全量生产构建（HTML 运行时 + MDX 运行时 + Chrome 扩展 + mdx-preview）
npm run build
```

### 仓库结构

```text
.
├── plugin/                  # Chrome Manifest V3 扩展（WXT + React 19 + Tailwind v4）
│   ├── entrypoints/         # background / content / sidepanel / sandbox
│   ├── scripts/             # HTML & MDX 纯 JS 运行时预打包脚本
│   ├── src/core/            # 解析、DIL 运行时、MDX/Markdown 拆解器、图片本地化、资源包打包
│   └── tests/               # Vitest 单元测试
├── mdx-preview/             # 独立 React + MDX 本地预览工作台
├── docs/                    # 设计归档文档
├── .github/workflows/       # CI（自动创建 PR + 生成构建包 zip）与 Release 工作流
├── PRIVACY.md               # 隐私政策
├── CHANGELOG.md             # 变更日志
└── LICENSE                  # MIT 开源协议
```

---

## 隐私与安全

本扩展 **100% 在本地浏览器内运行**：
- 不收集、不统计、不向任何第三方服务器上传你的对话内容或登录凭据；
- 仅在你主动打开并操作 `https://chatgpt.com/*` 页面时读取当前会话数据，并在导出资源包时下载会话引用的图片资源到本地；
- 完整说明见 [PRIVACY.md](./PRIVACY.md)。

---

## License

[MIT](./LICENSE) © 2026 devloom1024
