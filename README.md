# ChatGPT Conversation Exporter

支持导出 ChatGPT 普通会话、项目/GPTs 会话与共享链接中的选中消息。

项目包含两个 workspace：

- `plugin/` 是 Chrome Manifest V3 插件。
- `mdx-preview/` 是 React + MDX 预览应用。

## 安装依赖

```bash
npm install
```

## 验证

```bash
npm run typecheck
npm test
npm run build
```

## 构建插件

```bash
npm run build:plugin
```

在 Chrome 或 ego lite 的 `chrome://extensions` 中加载：

```text
plugin/.output/chrome-mv3
```

## 启动 MDX 预览

```bash
npm run dev:mdx
```

打开 `http://127.0.0.1:4175/`。预览应用支持加载：

- `conversation-data.json`
- `conversation.mdx`
- Markdown 或 MDX ZIP 资源包

完整架构方案见 [docs/architecture/export-model-and-workspaces.md](docs/architecture/export-model-and-workspaces.md)。
