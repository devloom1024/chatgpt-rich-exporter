# Privacy Policy / 隐私政策

**Last updated / 更新日期：2026-12-07**

## 简体中文

**Refolio Clipper** 是 **Refolio** 的浏览器采集扩展，完全在用户本地浏览器内运行。我们高度重视用户隐私，遵循「零数据收集、纯本地处理」原则：

1. **不收集任何个人数据**  
   本扩展不收集、不存储、不出售、也不向开发者或任何第三方服务器传输你的对话记录、账号信息、Cookie、访问令牌（Access Token）或浏览历史。
2. **权限用途说明**
   - `sidePanel`：在浏览器侧边栏展示消息勾选列表、预览界面与导出/推送控制面板。
   - `tabs` / `scripting`：识别当前活动标签页（如 `https://chatgpt.com/*`），并在扩展重载或切换会话时注入内容脚本以读取当前对话。
   - `downloads`：将本地生成的 HTML / MDX / Markdown 文件或 ZIP 资源包保存到你的设备。
   - `host_permissions`（`https://chatgpt.com/*`、`https://images.openai.com/*`、`https://*.oaiusercontent.com/*`、`http://127.0.0.1/*`）：仅用于读取当前打开会话的结构化内容、下载对话引用的图片到本地，以及连接本机运行的 **Refolio** 桌面端/服务端。
   - `optional_host_permissions`：仅在你主动配置自托管远程 Refolio 服务时，按需申请对应单域名的网络权限。
3. **本地处理与存储**  
   所有消息解析、SVG 提取、交互组件打包与图片本地化均在你的本地设备完成；连接到本地 Refolio 时数据仅存于 `~/.refolio`（SQLite + 本地 Blob）。
4. **开源透明**  
   全部源代码公开托管于 GitHub（[devloom1024/refolio](https://github.com/devloom1024/refolio)），任何用户均可随时审计。

---

## English

**Refolio Clipper** is the open-source browser extension for **Refolio** that runs **100% locally** inside your browser:

1. **No Data Collection**  
   We do not collect, track, store externally, sell, or transmit your conversations, account credentials, cookies, access tokens, or browsing history to any third-party server.
2. **Permissions Used**
   - `sidePanel`: Renders the message selector, live preview, and export/push controls in Chrome's Side Panel.
   - `tabs` / `scripting`: Detects supported active tabs (such as `https://chatgpt.com/*`) and reconnects the content script when switching tabs or reloading the extension.
   - `downloads`: Saves locally generated HTML, MDX, Markdown, or ZIP bundles to your device.
   - `host_permissions` (`https://chatgpt.com/*`, `https://images.openai.com/*`, `https://*.oaiusercontent.com/*`, `http://127.0.0.1/*`): Used strictly to read the active conversation you choose to capture, download referenced images locally, and connect to your local **Refolio** desktop/server instance.
   - `optional_host_permissions`: Requested strictly on demand for the single host you explicitly configure when connecting to a self-hosted remote Refolio server.
3. **Local-Only Execution**  
   All parsing, rendering, image localization, and ZIP packaging happen exclusively on your machine (and in `~/.refolio` when paired with local Refolio).
4. **Open Source**  
   Full source code is publicly auditable at [devloom1024/refolio](https://github.com/devloom1024/refolio).
