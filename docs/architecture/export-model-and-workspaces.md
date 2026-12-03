# 导出模型与双工作区架构方案（设计归档）

> **说明**：本文档记录了项目初期的数据模型与双工作区规划。当前版本已在此基础上升级支持 ChatGPT 全页面后端 JSON 解析、DIL 交互式运行时、MV3 Sandbox 预览、原始图片本地化、VS Code 直出 MDX 运行时以及 Obsidian 原生 Markdown 资源包，最新文档请参考 [README.md](../../README.md)。

## 1. 背景

当前插件已经可以从 `https://chatgpt.com/share/*` 读取共享对话，并导出 Markdown 和 HTML。后续需要继续支持以下能力：

- Markdown 单文件导出。
- Markdown 资源包导出。
- MDX 资源包导出。
- 独立 HTML 导出。
- React 组件预览。
- SVG、MathML、图片和未知组件的统一处理。

如果每种格式分别解析页面或分别处理消息选择，后续会出现消息顺序、资源引用、公式处理和安全策略不一致的问题。本方案将页面内容先归一化成一份规范化导出文档，再由不同导出器生成目标格式。

## 2. 目标与边界

### 2.1 目标

- 将 Chrome 插件和 MDX 预览应用拆成两个独立子项目。
- 保留当前插件的消息解析、选择、Side Panel 和 HTML 预览能力。
- 建立 `ConversationDocument` 作为所有导出的唯一规范化输入。
- 建立统一资源表，支持 SVG、图片和未来字体资源的本地化。
- 用统一的 `ExportBundle` 表示单文件和多文件导出。
- 提供可在 React 环境运行的受控 MDX 组件。
- 让 Markdown 资源包和 MDX 资源包共用资源收集逻辑。
- 使插件导出的 MDX 可以由独立的 `mdx-preview` 工程加载。

### 2.2 边界

- 插件不执行 ChatGPT 页面提取出的任意 JavaScript。
- 不尝试还原 ChatGPT 内部未公开的 React 组件实现。
- 未知动态组件通过结构化数据和文本降级。
- HTML 高保真快照可以保留原始页面片段，但必须和规范化文档建立消息 ID 映射。
- 图片本地化需要处理跨域、临时地址失效和下载失败，失败时保留安全外链。

## 3. 目录结构

根目录采用 npm workspace，业务代码拆成两个子项目：

```text
chatgpt-content-export-plugin/
├─ package.json
├─ package-lock.json
├─ README.md
├─ docs/
│  ├─ technical-plan.md
│  └─ architecture/
│     └─ export-model-and-workspaces.md
├─ plugin/
│  ├─ package.json
│  ├─ tsconfig.json
│  ├─ vitest.config.ts
│  ├─ wxt.config.ts
│  ├─ entrypoints/
│  ├─ src/
│  │  ├─ core/
│  │  ├─ exporters/
│  │  └─ extension/
│  ├─ tests/
│  └─ .output/
└─ mdx-preview/
   ├─ package.json
   ├─ tsconfig.json
   ├─ vite.config.ts
   ├─ index.html
   ├─ src/
   │  ├─ App.tsx
   │  ├─ components/
   │  ├─ loaders/
   │  ├─ runtime/
   │  └─ styles/
   ├─ public/
   └─ tests/
```

根目录只保留 workspace 配置、文档和统一命令。Chrome 扩展的构建产物移动到 `plugin/.output/chrome-mv3`。

## 4. 规范化数据模型

### 4.1 ConversationDocument

```ts
type ConversationDocument = {
  id: string;
  title: string;
  sourceUrl: string;
  source: "embedded-json" | "dom";
  messages: ExportMessage[];
  assets: ExportAsset[];
  metadata: ConversationMetadata;
  fidelity?: FidelitySnapshot;
};
```

`ConversationDocument` 是导出层唯一的规范化输入。解析器、选择逻辑、预览和导出器都围绕它工作。

### 4.2 ExportMessage

```ts
type ExportMessage = {
  id: string;
  role: "user" | "assistant" | "system" | "unknown";
  label: string;
  order: number;
  blocks: ExportBlock[];
};
```

消息顺序由 `order` 表示，消息选择始终使用稳定的 `id`。导出器不得重新根据 DOM 位置推断消息顺序。

### 4.3 ExportBlock

```ts
type ExportBlock =
  | { type: "text"; value: string }
  | { type: "markdown"; value: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "formula"; value: string; display: "inline" | "block" }
  | { type: "mathml"; markup: string; display: "inline" | "block" }
  | { type: "svg"; assetId: string; fallback?: string }
  | { type: "image"; assetId: string; alt: string }
  | { type: "link"; href: string; label: string }
  | { type: "unknown"; component: string; fallback: string; data?: unknown };
```

SVG 和图片通过 `assetId` 引用资源表，避免同一资源被复制到多个消息中。公式保留原始公式文本，MathML 保留经过清理的视觉标记。

### 4.4 ExportAsset

```ts
type ExportAsset = {
  id: string;
  kind: "image" | "svg" | "font" | "other";
  mime: string;
  sourceUrl?: string;
  localPath?: string;
  content?: string | Uint8Array;
  status: "embedded" | "downloaded" | "external" | "failed";
};
```

资源状态用于区分已经写入资源包的内容、仍然使用外链的内容和下载失败的内容。

### 4.5 高保真快照

HTML 快照需要保留原始 DOM 和页面样式，因此在规范化文档上增加可选的 `fidelity` 数据：

```ts
type FidelitySnapshot = {
  messageFragments: Record<string, string>;
  stylesheets: string[];
  inlineStyles: string[];
};
```

HTML 导出可以优先使用 `fidelity.messageFragments`，其他导出器只使用规范化消息和资源表。这样仍然只有一个 `ConversationDocument`，而 HTML 可以获得更高的视觉保真度。

## 5. 数据处理流水线

```text
页面采集
  ↓
原始页面快照
  ↓
内嵌 JSON 解析 / DOM 降级解析
  ↓
规范化 ConversationDocument
  ↓
资源收集与本地化
  ↓
消息选择
  ↓
Markdown / Markdown 资源包 / MDX 资源包 / HTML
```

### 5.1 页面采集

Content Script 负责读取当前页面、监听页面变化和提供原始 DOM 快照。页面数据不直接传给每个导出器。

### 5.2 规范化

解析器将以下来源统一为 `ConversationDocument`：

- `script[type="application/json"]` 中的共享页状态。
- DOM 消息节点。
- 页面中的表格、图片、链接、公式、MathML、SVG 和未知组件。

### 5.3 资源收集

资源收集器遍历规范化 Block：

- SVG 保存为独立 `.svg` 资源。
- 图片尝试下载并保存到 `assets/images/`。
- 下载失败时保留经过协议校验的外链。
- 资源路径由资源表统一生成。
- 资源 ID 由消息 ID、Block 顺序和内容指纹组成。

### 5.4 消息选择

消息选择发生在规范化之后：

```ts
function selectMessages(
  document: ConversationDocument,
  selectedIds: string[]
): ConversationDocument;
```

选择逻辑按消息 ID 过滤，并按照原始 `order` 排序。资源收集可以在选择前完成，也可以在选择后只收集选中消息，最终以避免未选中资源进入导出包为准。

## 6. 导出产物

所有导出器返回统一的 `ExportBundle`：

```ts
type ExportBundle = {
  entry: string;
  files: Array<{
    path: string;
    mime: string;
    content: string | Uint8Array;
  }>;
};
```

- 单文件导出返回一个文件。
- 资源包导出返回入口文件和资源文件。
- 下载层根据文件数量决定直接下载还是生成 ZIP。

## 7. 四种导出格式

### 7.1 Markdown

入口文件为 `conversation.md`：

- 文本、表格、链接和公式写入 Markdown。
- SVG 可以使用内嵌标记。
- 图片使用原始安全外链。
- 不保证所有 Markdown 查看器执行原始 SVG。

### 7.2 Markdown 资源包

```text
conversation/
├─ conversation.md
├─ assets/
│  ├─ svg/
│  └─ images/
└─ manifest.json
```

Markdown 使用相对资源路径：

```md
![课程结构图](./assets/svg/message-002-block-003.svg)
```

这是本地 Markdown 工具显示 SVG 和图片的推荐方式。

### 7.3 MDX 资源包

```text
conversation/
├─ conversation.mdx
├─ conversation-data.json
├─ runtime/
│  ├─ components.tsx
│  ├─ Message.tsx
│  ├─ ConversationTable.tsx
│  ├─ Formula.tsx
│  ├─ SvgBlock.tsx
│  └─ UnknownBlock.tsx
├─ assets/
├─ package.json
└─ README.md
```

MDX 只使用受控组件，不执行页面提取出的任意脚本。组件通过结构化 props 获取数据。

### 7.4 HTML

HTML 导出按以下顺序处理：

1. 如果 `fidelity` 中存在选中消息的 DOM 片段，使用高保真快照。
2. 否则使用规范化 `ConversationDocument` 渲染。
3. 统一应用安全的链接、图片和 SVG 清理。

快照保留选中消息的原始结构和页面资源，以保留图片、SVG、MathML、表格及交互内容的视觉信息。页面原始 CSS 会被复制到导出文件中，文件末尾追加浅色主题 CSS，统一设置页面背景、正文颜色、链接、代码块和表格颜色，避免页面颜色变量和组件规则把正文渲染成浅色或带入蓝灰色背景。快照阶段还会移除按钮、表单、文本框、脚本、模板、隐藏节点、助手占位节点和无可见内容的 `aria-hidden` 节点。

## 8. mdx-preview 应用

`mdx-preview` 是独立的 React + Vite 应用，负责：

- 读取 MDX 资源包。
- 加载 `conversation.mdx`。
- 注册受控组件。
- 解析相对资源路径。
- 显示消息、表格、公式、SVG 和图片。
- 展示未知组件的静态降级。

插件 Side Panel 和 `mdx-preview` 共用 Tailwind CSS 的主题变量，并按 Shadcn/ui 的 `components/ui`、`lib/utils` 和 `components.json` 约定组织基础组件。WXT 当前不是 Shadcn CLI 自动识别的模板，因此插件使用手动接入方式，功能和生成目录保持一致。

建议先实现两种加载方式：

1. 选择本地 `conversation-data.json`，直接用规范化模型渲染。
2. 选择 MDX 资源包，编译并运行受控 MDX。

第一种方式用于稳定预览和测试，第二种方式用于验证 MDX 文件本身。

## 9. VS Code 使用方式

VS Code 可以作为 MDX 编辑器使用，但完整组件预览依赖 MDX 预览扩展和资源包中的 React 运行时。导出的 `MDX Package` 应附带 `README.md`，说明：

1. 安装 MDX 语法支持扩展。
2. 安装依赖。
3. 启动 `mdx-preview` 或项目中的 MDX 预览。
4. 使用 `conversation.mdx` 进行编辑。

普通 Markdown 使用 `conversation.md`，不依赖 React 运行时。

## 10. 目录迁移

第一阶段只移动文件，不改变业务行为：

```text
entrypoints/ → plugin/entrypoints/
src/         → plugin/src/
tests/       → plugin/tests/
package.json → plugin/package.json
tsconfig.json → plugin/tsconfig.json
vitest.config.ts → plugin/vitest.config.ts
wxt.config.ts → plugin/wxt.config.ts
```

根目录新增 workspace `package.json` 和统一脚本。现有测试与构建命令通过 workspace 转发。

第二阶段整理插件内部模块：

```text
plugin/src/core/
plugin/src/exporters/
plugin/src/extension/
```

第三阶段新增 `mdx-preview`，并接入规范化模型和导出资源包。

## 11. 测试策略

### 11.1 插件测试

- 页面识别。
- JSON 主路径。
- DOM 降级路径。
- 规范化模型。
- 消息选择和排序。
- 资源 ID 稳定性。
- SVG、MathML 和图片清理。
- Markdown 单文件。
- Markdown 资源包文件清单。
- MDX 入口文件和组件引用。
- HTML 快照和模型回退。
- 下载失败和资源下载失败。

### 11.2 MDX 预览测试

- JSON 文档加载。
- MDX 编译。
- 组件注册。
- 相对 SVG 和图片资源加载。
- 未知组件降级。
- 恶意属性和脚本被拒绝。

### 11.3 浏览器验证

- 在 ego lite 中加载 `plugin/.output/chrome-mv3`。
- 打开真实共享页。
- 检查消息数量和 Side Panel。
- 选择单条、部分和全部消息。
- 下载 Markdown、Markdown 资源包和 HTML。
- 在 `mdx-preview` 中打开 MDX 资源包。

## 12. 验收标准

- 根目录只保留 workspace、文档和统一脚本。
- `plugin/` 可以独立运行 `typecheck`、`test` 和 `build`。
- `mdx-preview/` 可以独立运行开发服务器和构建。
- 所有导出都从同一个 `ConversationDocument` 生成。
- Markdown 资源包中的 SVG 和图片使用相对路径。
- MDX 资源包包含运行时组件和资源文件。
- HTML 快照仍能保留共享页的视觉结构。
- 选中消息的顺序和内容在四种格式中一致。
- 插件和预览应用不执行未知页面脚本。
- 方案完成后重新通过全部自动化测试和生产构建。

## 13. 执行顺序

1. 提交本方案文档。
2. 移动现有插件到 `plugin/`。
3. 初始化根 workspace 和插件 workspace。
4. 抽取规范化导出文档和资源模型。
5. 重构现有 Markdown、HTML 和快照导出。
6. 实现 Markdown 资源包和统一 ZIP 下载。
7. 初始化 `mdx-preview/`。
8. 实现 MDX 组件运行时和资源包加载。
9. 补充测试和 ego lite 浏览器验证。
10. 更新文档并提交实现。

## 14. 风险与取舍

- 单文件 Markdown 无法保证所有查看器支持 SVG。
- 资源本地化受跨域、临时签名 URL 和资源权限影响。
- HTML 快照依赖 ChatGPT 页面结构，页面更新后需要保留模型回退。
- MDX 交互组件只能覆盖插件明确实现的组件类型。
- 任意未知页面组件只做静态降级，不执行其脚本。
