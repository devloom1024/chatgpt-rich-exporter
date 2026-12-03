# ChatGPT Rich Exporter 技术方案（设计归档）

> **说明**：本文档为早期方案设计稿，部分细节（如 4 种导出格式、MV3 Sandbox 渲染与拆解、预编译纯 JS `runtime/components.js`、Obsidian 原生 Markdown 资源包等）已演进，最新架构与使用方式请以根目录 [README.md](../README.md) 为准。

统一数据模型、资源包、双 workspace 目录和 MDX 预览的早期架构草案见 [docs/architecture/export-model-and-workspaces.md](./architecture/export-model-and-workspaces.md)。

## 1. 目标

构建一个 Chrome Manifest V3 扩展，用于导出 `https://chatgpt.com/*` 下的普通对话（`/c/*`）、项目/GPTs 对话（`/g/*/c/*`）以及共享对话（`/share/*`）。

核心能力：

- 识别 ChatGPT 全部对话页面（普通会话、项目/GPTs 会话、临时会话与共享链接）。
- 优先通过同源会话 JSON 接口（`/backend-api/conversation/*` 与 `/backend-api/share/*`）读取完整历史消息（不受 DOM 虚拟滚动截断影响）及交互组件元数据（`model_dil_v2` / `source.dil`）。
- 保留共享页内嵌 JSON 和 DOM 解析作为降级路径。
- 读取用户消息和助手消息。
- 逐条选择需要导出的消息。
- 在 Side Panel 中预览选中内容。
- 导出 Markdown 文件。
- 导出 Markdown 资源包。
- 导出 MDX 资源包。
- 导出独立 HTML 文件。
- 页面结构变化时使用 DOM 解析作为降级路径。
- 页面刷新、消息变化或连接断开时保留明确的错误状态。

当前仓库采用 WXT、React、TypeScript 和 Vitest。

插件 Side Panel 和 `mdx-preview` 使用 Tailwind CSS 生成样式，并采用 Shadcn/ui 约定组织可复用的 Button、Card、Badge、Checkbox、Select 和文件输入组件。导出 HTML 继续使用独立的快照样式，不依赖 React 运行时。

当前目录采用两个 workspace：

- `plugin/` 提供 Chrome Manifest V3 插件。
- `mdx-preview/` 提供 React + MDX 预览应用。

## 2. 页面数据评估

目标共享页当前会把会话数据嵌入 `script[type="application/json"]`。其中可以找到包含 `conversation.messages` 的状态对象。

助手消息通常包含以下信息：

- `content`
- `source.dil.fallbackMarkdown`
- `source.dil.appData`
- `approvedUrls`
- 消息 ID 和角色

页面还可能包含表格、公式、图片、SVG 和动态组件。插件不执行 ChatGPT 内部的 DIL 代码，而是将可识别内容转换成自己的统一数据模型。

## 3. 总体架构

```text
ChatGPT 分享页
    |
    v
Content Script
    |
    +-- 内嵌 JSON 解析器
    |
    +-- DOM 降级解析器
    |
    v
ConversationDocument
    |
    +-- Side Panel 选择和预览
    |
    +-- Markdown 渲染器
    |
    +-- Markdown 资源包
    |
    +-- MDX 资源包
    |
    +-- HTML 渲染器
    |
    v
Service Worker 下载文件
```

### 3.1 WXT 入口

- `entrypoints/content.ts` 注入共享页面。
- `entrypoints/sidepanel/main.tsx` 提供消息选择、预览和导出界面。
- `entrypoints/background.ts` 配置 Side Panel 的打开行为。
- `wxt.config.ts` 配置 Manifest V3 权限和页面匹配范围。

### 3.2 Content Script

Content Script 只负责读取当前页面和响应 Side Panel 请求。

支持以下消息类型：

- `GET_MESSAGES`
- `REFRESH_MESSAGES`
- `EXPORT_PREVIEW`
- `EXPORT_DOWNLOAD`

页面发生 DOM 变化时，`MutationObserver` 重新计算消息快照。快照使用内容指纹识别消息更新，避免只依赖消息 ID。

## 4. 统一消息模型

```ts
type Message = {
  id: string
  role: "user" | "assistant" | "system" | "unknown"
  label: string
  blocks: Block[]
  order: number
}

type Block =
  | { type: "text"; value: string }
  | { type: "markdown"; value: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "formula"; value: string; display: "inline" | "block" }
  | { type: "mathml"; markup: string; display: "inline" | "block" }
  | { type: "svg"; markup: string }
  | { type: "image"; src: string; alt: string }
  | { type: "link"; href: string; label: string }
  | { type: "unknown"; component: string; fallback: string }
```

`ConversationDocument` 包含标题、来源、消息、资源表和可选的高保真 HTML 快照。统一模型让解析、选择、预览和导出彼此解耦。

## 5. 数据获取策略

### 5.1 主路径

遍历页面中的 JSON 脚本，递归寻找消息数组。解析时兼容以下字段：

- `messages`
- `content`
- `message`
- `blocks`
- `parts`
- `text`

消息 ID 优先使用页面提供的 ID。没有 ID 时根据角色、内容和出现次数生成稳定的本地 ID。

### 5.2 降级路径

如果没有找到有效的内嵌状态，则读取 DOM 中带有以下属性的节点：

- `data-message-id`
- `data-message-author-role`
- `data-role`
- `article[data-role]`

DOM 解析会清理脚本、样式和模板节点，然后提取图片、链接、表格、公式、MathML、SVG 和未知组件。图形标记会移除脚本节点、事件属性和 javascript 协议属性。

### 5.3 接口监听边界

当前版本不依赖 ChatGPT 内部接口。接口路径、匿名会话和响应结构都可能变化，页面内嵌状态和 DOM 足以完成共享页导出。

## 6. 导出设计

### 6.1 Markdown

Markdown 是默认格式，支持：

- 用户、助手和系统消息标题。
- 普通文本。
- 表格。
- 数学公式原文和可保留的 MathML 标记。
- SVG 图形标记。
- 图片外链。
- 安全协议范围内的链接。
- 未识别组件的文本降级。

导出前会对文本、链接、图片地址和 HTML 特殊字符进行转义或协议校验。

### 6.2 HTML

HTML 使用独立 CSS，适合离线查看和保留基本结构。

当前 HTML 导出包含：

- 消息文章结构。
- 标题、段落、表格、图片和链接。
- 公式代码块、MathML 和 SVG。
- 未知组件的文本提示。
- `default-src 'none'` 的基础内容安全策略。

当前版本优先输出共享页 DOM 快照，并在无法匹配页面消息结构时回退到统一模型渲染 HTML。

快照会移除操作控件、隐藏占位节点和无内容的 `aria-hidden` 节点，并在导出文件末尾追加浅色主题 CSS，隔离共享页颜色变量和组件样式对正文、背景、表格及代码块的影响。

## 7. Side Panel 交互

Side Panel 当前提供：

- 共享对话标题。
- 数据来源标识。
- 消息逐条勾选。
- 全选和清空。
- Markdown、Markdown 资源包、MDX 资源包与 HTML 格式切换。
- 选中内容预览。
- 刷新或重新连接。
- 错误和失效选择提示。
- 下载按钮。

页面消息更新后，插件会按照消息 ID 保留仍然有效的选择，并提示失效的选择。

## 8. 权限

当前 Manifest 权限如下：

- `sidePanel` 用于展示导出控制面板。
- `downloads` 用于保存 Markdown 和 HTML 文件。
- `downloads` 也用于保存 ZIP 资源包。
- `tabs` 用于查询当前活动页面。
- `https://chatgpt.com/share/*` 用于注入 Content Script。

当前没有申请网络拦截、所有网站访问或 ChatGPT 登录权限。

## 9. 测试策略

测试分为四类：

1. 页面识别和消息解析。
2. JSON 主路径与 DOM 降级路径。
3. 消息选择、更新和失效恢复。
4. Markdown 与 HTML 渲染安全性。

当前测试覆盖：

- 61 个 Vitest 测试，其中插件 57 个，MDX 预览 4 个。
- JSON 消息数组解析。
- DOM 消息解析。
- 表格、公式、MathML、SVG、图片、链接和未知组件。
- 空选择、无效格式和下载失败。
- 页面更新后的选择恢复。
- Markdown 资源包 ZIP 文件清单。
- MDX 资源包 ZIP 文件清单。
- MDX 组件编译和资源包加载。

## 10. 当前完成状态

已完成：

- WXT + React + TypeScript 初始化。
- Manifest V3 构建配置。
- Content Script。
- Side Panel。
- 内嵌 JSON 解析。
- DOM 降级解析。
- 消息选择。
- Markdown 导出。
- HTML 导出。
- 共享页 DOM 快照 HTML 导出。
- Side Panel 安全 HTML 预览。
- 助手消息 `fallbackMarkdown` 保留。
- 下载流程。
- 错误状态和连接恢复。
- 自动化测试。
- SVG 和 MathML 的 DOM 降级提取及安全清理。
- HTML 快照对共享页原始图形结构的保留和脚本属性清理。
- HTML 快照主题隔离和隐藏占位节点清理。
- 统一导出文档、资源表和导出产物方案。
- `plugin/` 和 `mdx-preview/` workspace 重组。
- `ConversationDocument` 和 `ExportBundle`。
- Markdown 资源包导出。
- MDX 资源包导出。
- MDX 预览应用和 ZIP 资源包加载。
- ego-browser 对 MDX 预览页面和 ZIP 资源包的验证。

待增强：

- 增加更完整的动态组件专用渲染器。
- 增加远程图片的本地化下载。
- 优化 Side Panel 的视觉布局。

## 11. 验收标准

- 在共享对话页面可以打开 Side Panel。
- 可以识别全部可见消息。
- 可以单独选择消息并保持原顺序。
- Markdown 下载内容与选中消息一致。
- Markdown 资源包包含 `conversation.md`、`manifest.json` 和 SVG 资源。
- MDX 资源包包含 `conversation.mdx`、`conversation-data.json` 和清单。
- HTML 下载文件可以直接打开。
- `mdx-preview` 可以加载 JSON、MDX 和 ZIP 资源包。
- 无效页面、空消息、连接断开和失效选择都有明确提示。
- `npm run typecheck` 通过。
- `npm test -- --run` 通过。
- `npm run build` 通过。
