# Request Monitor Extension — CDP 增强 + AI 操控设计

日期: 2026-07-23
状态: 已批准

## 目标

在现有 Request Monitor 扩展基础上增加两项核心能力：

1. **录制增强** — 通过 CDP (Chrome DevTools Protocol) 获取完整响应体 + 精确 DOM 元素识别
2. **AI 操控** — 通过 WebSocket + Native Messaging 让 Claude Code 能实时操控浏览器（完整 CDP 能力）

最终形成两个 Claude Code Skill：`record-browser`（录制→脚本）和 `browser-test`（AI 测试）。

## 整体架构

```
┌─────────┐  WebSocket (9222)  ┌────────────────┐  WebSocket (9223)  ┌─────────────┐  CDP    ┌────────┐
│  Claude  │ ◄───────────────► │  relay.js      │ ◄────────────────► │ background.js│ ◄─────►│ Chrome │
│  Code    │  JSON-RPC         │  (Node.js)     │  JSON-RPC          │  (SW)        │        │ 内核    │
└─────────┘                   └────────────────┘                    └─────────────┘        └────────┘
                                   │                                     │
                              ws://localhost:9222                    ┌────┴────┐
                              (Claude 侧)                       content.js  popup
                                                                 (录制层)    (UI层)
```

通信方向说明：
- **Claude → Relay**: WebSocket，Claude 是客户端，relay 是服务端（端口 9222）
- **Relay → Extension**: WebSocket，Extension 是客户端，relay 同时在端口 9223 提供 Extension 侧服务（和 QoderWork 模式一致：extension 主动连 relay）
- 两个方向都是双向的（WebSocket 支持 server push）

三层职责：
- **Relay** (`relay.js`): WebSocket 双端服务，Claude 侧（9222）+ Extension 侧（9223），JSON-RPC 路由
- **Extension** (`background.js`): 主动连接 relay，接收 CDP 命令执行，上报录制数据
- **Content** (`content.js`): XHR/fetch 劫持 + 用户操作录制（现有逻辑不变）

## 新增/改动文件清单

| 文件 | 类型 | 说明 |
|------|------|------|
| `manifest.json` | 改动 | 加 `debugger` 权限 |
| `background.js` | 改动 | 加 CDP Network 监听层，合并录制数据 |
| `content.js` | 改动 | 集成 accessibility-tree，增强 `getElInfo()` |
| `popup.html` / `popup.js` | 改动 | 详情面板展示新增字段 |
| `cdp-controller.js` | 新增 | CDP 操作封装模块 |
| `accessibility-tree.js` | 新增 | DOM 语义树 + ref 引用（基于 QoderWork 改造） |
| `relay.js` | 新增 | Node.js WebSocket relay（~200 行），双端口：9222(Claude) + 9223(Extension) |
| `install-relay.sh` / `install-relay.bat` | 新增 | relay 安装/启动脚本 |
| `skills/record-browser.md` | 新增 | 录制 Skill 定义 |
| `skills/browser-test.md` | 新增 | AI 测试 Skill 定义 |

## 痛点 1: 响应体获取增强

### 现状问题

- `chrome.webRequest` 在 MV3 下无法读取 response body
- XHR/fetch 劫持截断到 2000 字符，异步 clone 可能在页面跳转时失败
- 非 JS 触发的请求（图片跳转、表单重定向）拿不到响应

### 方案：CDP Network.getResponseBody

```js
// cdp-controller.js
async getResponseBody(tabId, requestId) {
  const { body, base64Encoded } = await chrome.debugger.sendCommand(
    { tabId }, "Network.getResponseBody", { requestId }
  );
  return base64Encoded ? atob(body) : body;
}
```

CDP Network 事件流：
1. `Network.requestWillBeSent` — 请求发出，记录 requestId + URL + method
2. `Network.responseReceived` — 响应到达，记录 status + headers + mimeType
3. `Network.getResponseBody` — 拿完整响应体（需要在 responseReceived 之后调用）

### 录制合并策略

CDP 和 webRequest 可能同时捕获同一个请求。合并规则：
- 匹配条件：同一 tabId + URL + method + 2 秒时间窗口
- 合并逻辑：CDP 拿到的响应体补全到 webRequest 记录的 `responseBodyFull` 字段
- 不覆盖 content.js 的 XHR/fetch 劫持数据（两者互补）

## 痛点 2: DOM 元素精确识别

### 现状问题

`buildSelector()` 生成的 CSS selector 脆弱：
- `nth-child` 路径 — 页面结构一变就废
- `:has-text()` — 同名元素冲突
- 无法区分语义（按钮 vs 链接 vs 输入框）

### 方案：Accessibility Tree + ref 引用

新增 `accessibility-tree.js`，注入到每个页面：

```js
// accessibility-tree.js 核心逻辑
globalThis.__rmAccessibilityTree = {
  // 生成语义树（给 AI/脚本用）
  generate(filter, depth, maxChars, refId) → { tree, elementCount, truncated }

  // 元素 ↔ ref 双向映射
  getRefForElement(el) → "ref_42"
  getElementByRef(ref) → HTMLElement
  getElementCoordinates(ref, opts?) → { x, y, width, height }
}
```

每个元素记录的语义信息：
- `role` — 语义角色（button/link/textbox/heading 等，从 tag + aria 推断）
- `name` — 可访问名称（aria-label > aria-labelledby > title > placeholder > textContent）
- `states` — 状态（disabled/checked/readonly/required）
- `ref` — 唯一引用 ID（`ref_1`, `ref_2`, ...）

### content.js getElInfo() 增强

```js
function getElInfo(el) {
  return {
    // 现有字段（保留）
    selector: buildSelector(el),
    tag: el.tagName,
    id: el.id || null,
    // ...

    // 新增字段
    ref: getRefForElement(el),        // accessibility tree ref
    role: getRole(el),                // 语义角色
    ariaLabel: el.getAttribute('aria-label'),
    boundingRect: el.getBoundingClientRect(),
  };
}
```

### 双层定位策略

导出 Playwright 脚本时自动选择最优定位：
1. **语义定位**（优先）：`ref` + `role` + `ariaLabel` — 页面改版也不怕
2. **CSS 选择器**（兜底）：现有 `buildSelector` 作为降级

## CDP Controller 模块

封装所有 CDP 操作，background.js 通过此模块调用：

```js
class CDPController {
  // 生命周期
  async attach(tabId)           // debugger.attach + Network/Page/Runtime.enable
  async detach(tabId)           // 清理 + 从 attachedTabs 移除
  isAttached(tabId)

  // 网络
  async getResponseBody(requestId)

  // 截图
  async screenshot(tabId, quality?)     // Page.captureScreenshot
  async screenshotRegion(tabId, rect)   // 局部截图

  // 输入模拟
  async click(tabId, x, y, modifiers?)
  async type(tabId, text)
  async key(tabId, key, modifiers?)
  async hover(tabId, x, y)

  // DOM / JS
  async evaluate(tabId, expression)

  // 事件缓冲
  getNetworkBuffer(tabId)
  getConsoleBuffer(tabId)
  clearBuffer(tabId)
}
```

关键设计决策：
- **按需 attach** — 只在录制开始或 AI 操控时 attach，15 秒无操作自动 detach
- **事件缓冲** — Network.enable 后所有请求/响应自动流入 buffer，录制模式合并到 requests[]，AI 模式作为工具返回值
- **黄色警告条** — attach 期间浏览器顶部会显示调试警告，detach 后消失

## WebSocket Relay

relay.js — Node.js 进程，~200 行，双端口 WebSocket：

```js
// relay.js 结构
const WebSocket = require('ws');

// 端口 9222: Claude 侧（Claude 连这里发命令）
const wssClaude = new WebSocket.Server({ port: 9222 });

// 端口 9223: Extension 侧（Extension 主动连这里）
const wssExtension = new WebSocket.Server({ port: 9223 });

// Claude 发命令 → 路由到 Extension 执行 → 结果回传
// Extension 上报录制数据 → 缓存 → Claude 可查询
```

和 QoderWork 同一模式：relay 是中间人，两端都是 WebSocket 客户端连进来。

### 工具列表（精简版）

| 工具 | 功能 | CDP 命令 |
|------|------|----------|
| `screenshot` | 全页截图 | Page.captureScreenshot |
| `screenshot_region` | 局部截图 | Page.captureScreenshot + clip |
| `click` | 点击坐标/ref | Input.dispatchMouseEvent |
| `type` | 输入文字 | Input.dispatchKeyEvent |
| `press_key` | 按键（含修饰键）| Input.dispatchKeyEvent |
| `navigate` | 跳转 URL / 前进后退 | Page.navigate |
| `evaluate` | 执行 JS | Runtime.evaluate |
| `read_page` | 读 DOM 语义树 | scripting.executeScript |
| `find` | 关键词搜索元素 | scripting.executeScript |
| `fill_form` | 填表单 | scripting.executeScript |
| `get_requests` | 获取录制数据 | 内存读取 |
| `wait` | 等待 N 秒 | setTimeout |
| `get_console` | 读 console 日志 | CDP 缓冲区 |
| `get_network` | 读网络请求 | CDP 缓冲区 |

去掉了 QoderWork 的 tab group / MCP 专属工具（不需要多 agent 隔离场景）。

### Extension ↔ Relay 通信

Extension 主动连接 relay 的 WebSocket 端口 9223（和 QoderWork 模式一致）：

```js
// background.js 中新增
const ws = new WebSocket('ws://127.0.0.1:9223/extension');
ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  // 路由到 CDP controller 执行
  handleCommand(msg).then(result => ws.send(JSON.stringify({ id: msg.id, result })));
};
```

优势：
- 双向实时通信，支持 server push（relay 可主动推命令）
- 不需要 Native Messaging host 注册（零安装成本）
- Extension 重连机制：SW 重启后自动重连 relay

## 增强后的录制格式

向后兼容，新字段全部 optional：

```js
{
  _id: 42,
  source: "action" | "webRequest" | "xhr" | "fetch" | "cdp",
  timeStamp: 1690000000000,

  // 现有字段（保留）
  url, method, statusCode, requestBody, responseBody,
  requestHeaders, responseHeaders, duration, stack,

  // 新增字段（CDP 增强，全部 optional）
  responseBodyFull,    // CDP 拿到的完整响应体
  screenshot,          // base64 JPEG
  ref,                 // accessibility tree ref ID
  role,                // 语义角色
  ariaLabel,           // 无障碍标签
  boundingRect,        // { x, y, width, height }
  cdpRequestId,        // CDP request ID
}
```

## 导出脚本增强

`buildPlaywrightScript()` 增强：

```js
// 旧: 只用 CSS selector
await page.locator('#btn-submit').click();

// 新: 优先用语义定位，CSS selector 兜底
// 如果有 ref + ariaLabel
await page.getByRole('button', { name: '提交订单' }).click();
// 否则降级
await page.locator('#btn-submit').click();
```

定位优先级：
1. `page.getByRole(role, { name: ariaLabel })` — 语义定位
2. `page.locator(selector)` — CSS 选择器
3. `page.locator(tag + text)` — 文本兜底

## Skill 定义

### Skill 1: record-browser

触发词: "录制" / "record" / "录制浏览器操作"

流程:
1. 检查 relay 是否运行，未运行则启动
2. 通知 extension 开始录制（开启 CDP Network 监听）
3. 用户在浏览器操作
4. 用户说"停止录制"
5. Claude 拿到完整录制数据（请求+响应+截图+DOM ref）
6. 自动优化并生成 Playwright 脚本

### Skill 2: browser-test

触发词: "测试" / "test" / "浏览器测试" / "帮我测"

流程:
1. 检查 relay 是否运行
2. Claude 通过 WebSocket 操控浏览器
3. 打开页面 → 读 DOM → 填表单 → 点击 → 截图 → 验证结果
4. 输出测试报告（含每步截图）

## 实施阶段

分三阶段：

### Phase 1: 录制增强（CDP 响应体 + Accessibility Tree）
- manifest.json 加 debugger 权限
- 新增 accessibility-tree.js
- 新增 cdp-controller.js
- 改造 content.js 的 getElInfo()
- 改造 background.js 的网络监听层
- 改造 popup.js 详情面板
- 改造 buildPlaywrightScript() 导出逻辑

### Phase 2: WebSocket Relay
- 新增 relay.js（双端口：9222 Claude 侧 + 9223 Extension 侧）
- background.js 加 WebSocket 客户端连接 relay
- 工具注册表 + JSON-RPC 路由
- SW 重启自动重连机制

### Phase 3: Skill 集成
- 新增 skills/record-browser.md
- 新增 skills/browser-test.md
- 端到端测试

## 风险

| 风险 | 影响 | 缓解 |
|------|------|------|
| debugger 权限显示黄色警告条 | 用户体验 | 按需 attach，用完即 detach |
| relay 需要单独启动 Node 进程 | 用户上手成本 | 提供一键启动脚本，extension 自动检测并提示 |
| Service Worker 被 kill 后 WebSocket 断开 | 录制中断 | SW 重启后自动重连 relay |
| CDP 和 webRequest 数据重复 | 录制数据冗余 | URL+时间窗口合并策略 |
