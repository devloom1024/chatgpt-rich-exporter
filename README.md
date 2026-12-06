# ChatGPT Rich Exporter

[English](./README_EN.md) | 简体中文

一个面向 ChatGPT 富媒体与交互式内容的 **瘦 Chrome Manifest V3 采集扩展** 与独立 **ChatGPT Export Studio（Wails v3 桌面端 / Go 远程自托管服务端 + SQLite）**。  
Chrome 插件专注轻量采集（支持普通会话 `/c/*`、项目 / GPTs 会话 `/g/*/c/*`、共享链接 `/share/*`、批量标签页与链接抓取）与单会话快速导出，并可**自动发现本地 Studio 或连接远程 Studio**；复杂的多会话素材库、FTS5 全文检索、教材编排（Book → Chapter → Lesson → Block）与流式打包导出均由独立 Studio 承载，完整保留 **交互实验、柱状图、流程图、时间轴、SVG 图解、Bento 图集与离线原始高清图片**，一键输出 **无损原始数据包（`*-source.zip`）、离线 HTML、VS Code MDX 与 Obsidian 知识库** 标准资源包。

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
- **瘦插件 + 本地自动发现 & 远程连接**  
  Chrome 插件负责当前会话选择/预览裁剪/单会话导出与批量采集，所有网络通信统一经 Background Service Worker 代理：自动探测本地 Studio（`127.0.0.1:18475-18479`）并支持一键配对；连接远程 Studio 时通过 `optional_host_permissions` 按需申请单域名权限并使用 Bearer Token 认证，离线时自动回退导出 `*-source.zip`。
- **独立 Studio（Wails v3 桌面端 + Go 远程服务端 + SQLite/FTS5）**  
  采用「**共享 TS 核心 (`packages/core`) + 纯 Go 后端 (`studio/internal`) + React 工作台 (`studio/frontend`)**」分离架构：Go 后端严格只做数据持久化（SQLite WAL + FTS5 全文搜索）、SHA-256 磁盘 Blob 资源去重、REST API、鉴权配对与通用流式 ZIP 打包，不介入任何前端渲染逻辑；同一内核可分别构建为 **Wails v3 桌面应用（含系统托盘与原生保存对话框）** 或 **单二进制 / Docker 远程自托管服务**。
- **Chrome MV3 沙箱安全预览与自动重连**  
  侧边栏内置独立 MV3 Sandbox 预览页面，扩展重载或切换标签页后自动注入并重连内容脚本。

---

## 五种导出格式对比

| 导出格式 | 下载文件名 | 适用场景 | 推荐打开方式 |
| :--- | :--- | :--- | :--- |
| **原始数据包** | `<标题>-source.zip` | 无损存档、跨会话合并与脱离插件在独立 Web Studio 中二次编辑 | 拖入独立静态 Web 版或扩展内置的 **ChatGPT Export Studio** |
| **HTML 资源包** | `<标题>-html.zip` | 100% 离线高保真归档与分享，完整保留全部交互实验与原图 | 解压后直接双击 `index.html` 在浏览器打开 |
| **MDX 资源包** | `<标题>-mdx.zip` | 开发者文档、课程网站（Next.js / Astro / Docusaurus）或本地富交互编辑 | 1. 解压后用 VS Code 打开文件夹，通过 `MDX Preview` 插件（Trusted Mode）直接预览<br>2. 直接将 `.zip` 拖入 **ChatGPT Export Studio** |
| **Markdown 资源包** | `<标题>-markdown.zip` | Obsidian / Typora / 笔记软件离线知识库归档 | 解压后直接放进 Obsidian Vault 打开 `conversation.md` / `index.md` |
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

## 独立 Studio（Wails v3 桌面端 / 远程自托管服务端）

### 方式一：构建并运行 Wails v3 本地桌面应用（推荐）

要求：Node.js 20+、Go 1.26+。

```bash
# 构建嵌入式前端 + Wails v3 桌面端单文件二进制
npm run build:desktop

# 启动本地桌面端（自动监听 127.0.0.1:18475-18479 供 Chrome 扩展自动发现与配对）
./studio/bin/chatgpt-export-studio
```

### 方式二：远程自托管服务（单二进制或 Docker）

```bash
# 构建无头服务端（内嵌前端静态资源）
npm run build:server
STUDIO_MODE=remote STUDIO_HOST=0.0.0.0 STUDIO_PORT=18475 STUDIO_AUTH_TOKEN="cgs_your_secret_token" \
  ./studio/bin/chatgpt-export-studio-server

# 或使用 Docker（在仓库根目录执行）
docker build -f studio/Dockerfile -t chatgpt-export-studio .
docker run -d -p 18475:18475 -v studio-data:/data -e STUDIO_AUTH_TOKEN="cgs_your_secret_token" chatgpt-export-studio
```

### 方式三：本地开发热重载

```bash
# 终端 1：启动 Go 本地 API 服务
cd studio && go run ./cmd/server

# 终端 2：启动 React 前端开发服务器（自动代理 /api 到 127.0.0.1:18475）
npm run dev:studio
```

---

## 开发与校验

```bash
# 类型检查（packages/core + plugin + studio/frontend）
npm run typecheck

# 运行全部 TypeScript 单元测试（Vitest）
npm test

# 运行 Go 后端集成测试（SQLite/FTS5 + Blob + 配对鉴权 + 流式 ZIP）
npm run test:go

# 全量生产构建（运行时 + Studio 前端 + Chrome 扩展）
npm run build
```

### 仓库结构

```text
.
├── packages/
│   └── core/                # 共享 TS 核心（契约、ChatGPT 解析、DIL 运行时、MDX/Markdown/HTML 导出生成）
├── plugin/                  # 瘦身后的 Chrome MV3 扩展（采集、批量抓取、单会话导出、StudioClient）
│   ├── entrypoints/         # background / content / sidepanel / sandbox
│   ├── src/extension/       # ChatGPT API 采集与 Studio 自动发现/配对/推送客户端
│   └── tests/               # Vitest 单元测试
├── studio/                  # 独立 Studio（Wails v3 桌面端 + Go 远程服务端 + React 前端）
│   ├── cmd/desktop/         # Wails v3 桌面壳（窗口、系统托盘、配对唤醒、原生保存对话框）
│   ├── cmd/server/          # 远程无头服务端（支持 -tags embed_webui 嵌入前端）
│   ├── internal/            # 纯 Go 后端（SQLite/FTS5、Blob 磁盘存储、REST API、鉴权、流式 ZIP）
│   ├── frontend/            # React + Vite 三栏教材工作台（复用 packages/core）
│   └── Dockerfile           # 远程自托管容器镜像
├── docs/                    # 架构设计文档（含 studio-wails3-upgrade.md）
├── .github/workflows/       # CI（TS + Go 测试与构建）与 Release 工作流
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
