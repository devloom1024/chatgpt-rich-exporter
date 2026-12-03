# Privacy Policy / 隐私政策

**Last updated / 更新日期：2026-12-03**

## 简体中文

**ChatGPT Rich Exporter** 是一款完全在用户本地浏览器运行的开源扩展程序。我们高度重视用户隐私，遵循「零数据收集、纯本地处理」原则：

1. **不收集任何个人数据**  
   本扩展不收集、不存储、不出售、也不向开发者或任何第三方服务器传输你的对话记录、账号信息、Cookie、访问令牌（Access Token）或浏览历史。
2. **权限用途说明**
   - `sidePanel`：在浏览器侧边栏展示消息勾选列表、预览界面与导出控制面板。
   - `tabs` / `scripting`：识别当前活动标签页是否为 `https://chatgpt.com/*`，并在扩展重载或切换会话时注入内容脚本以读取当前对话。
   - `downloads`：将本地生成的 HTML / MDX / Markdown 文件或 ZIP 资源包保存到你的设备。
   - `host_permissions`（`https://chatgpt.com/*`、`https://images.openai.com/*`、`https://*.oaiusercontent.com/*`）：仅用于读取当前打开会话的结构化内容，以及在导出资源包时将对话中的图片下载到本地压缩包中。
3. **本地处理与存储**  
   所有消息解析、SVG 提取、交互组件打包与图片本地化均在你的本地浏览器内存中完成，关闭页面或导出完成后不会留存远程副本。
4. **开源透明**  
   全部源代码公开托管于 GitHub（[devloom1024/chatgpt-rich-exporter](https://github.com/devloom1024/chatgpt-rich-exporter)），任何用户均可随时审计。

---

## English

**ChatGPT Rich Exporter** is an open-source browser extension that runs **100% locally** inside your browser:

1. **No Data Collection**  
   We do not collect, track, store externally, sell, or transmit your conversations, account credentials, cookies, access tokens, or browsing history to any server.
2. **Permissions Used**
   - `sidePanel`: Renders the message selector, live preview, and export controls in Chrome's Side Panel.
   - `tabs` / `scripting`: Detects active `https://chatgpt.com/*` tabs and reconnects the content script when switching tabs or reloading the extension.
   - `downloads`: Saves locally generated HTML, MDX, Markdown, or ZIP bundles to your device.
   - `host_permissions` (`https://chatgpt.com/*`, `https://images.openai.com/*`, `https://*.oaiusercontent.com/*`): Used strictly to read the active conversation you choose to export and to download referenced images into your local offline bundle.
3. **Local-Only Execution**  
   All parsing, rendering, image localization, and ZIP packaging happen exclusively on your machine.
4. **Open Source**  
   Full source code is publicly auditable at [devloom1024/chatgpt-rich-exporter](https://github.com/devloom1024/chatgpt-rich-exporter).
