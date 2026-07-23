# Request Monitor Extension

Chrome 浏览器请求监听插件（MV3），录制用户操作 + HTTP 请求 + DOM 变化，导出为可回放的 Playwright 脚本。

## 架构

```
┌─────────────────────────────────────────────────────────┐
│  Chrome Extension (MV3)                                 │
│                                                         │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────────┐ │
│  │ background.js │  │  content.js  │  │ popup.html/js │ │
│  │ ServiceWorker │  │ ContentScript│  │   弹出面板     │ │
│  │              │  │              │  │               │ │
│  │ webRequest   │  │ XHR/fetch劫持│  │ 请求列表      │ │
│  │ cookieJar    │  │ MutationObs  │  │ 过滤/选择     │ │
│  │ 存储/导出    │  │ 用户交互记录  │  │ 屏蔽管理      │ │
│  │ 消息路由     │  │ selector生成  │  │ 导出JSON/脚本 │ │
│  └──────┬───────┘  └──────┬───────┘  └───────┬───────┘ │
│         │                 │                   │         │
│         └────────┬────────┘                   │         │
│                  │ chrome.runtime.sendMessage  │         │
│                  ▼                             │         │
│         ┌────────────────┐                    │         │
│         │  requests[]     │◄───────────────────┘         │
│         │  chrome.storage │                              │
│         │  cookieJar      │                              │
│         └────────────────┘                              │
└─────────────────────────────────────────────────────────┘
```

## 文件职责

| 文件 | 角色 | 核心功能 |
|------|------|----------|
| `manifest.json` | 声明 | 权限: webRequest, storage, downloads, cookies |
| `background.js` | Service Worker | webRequest 拦截、cookieJar 合并、消息路由、存储、脚本生成 |
| `content.js` | Content Script | XHR/fetch 劫持、MutationObserver、用户交互记录、元素 selector 生成 |
| `popup.html` | 弹出面板 UI | 工具栏、过滤栏、列表、详情面板、屏蔽管理弹窗 |
| `popup.js` | 弹出面板逻辑 | 过滤、勾选、详情展开、屏蔽 CRUD、导出 |
| `record.js` | Node 脚本 | Playwright 无头浏览器自动录制 |
| `login-test.js` | Node 脚本 | 华为云登录回放（cookie 复用 + fallback 登录） |
| `test-page.html` | 测试页面 | 包含按钮/输入框/表单/动态DOM 的完整测试页面 |

## 数据流

```
用户操作 → content.js 拦截
         → chrome.runtime.sendMessage({type: "USER_CLICK"/"USER_INPUT"/"XHR_COMPLETE"/...})
         → background.js onMessage 接收
         → persistRequest(data) → requests[] + chrome.storage.local

浏览器请求 → webRequest.onBeforeRequest
          → tabRequestMap[requestId] = record
          → onCompleted → persistRequest(record) + mergeCookie()

popup 打开 → chrome.runtime.sendMessage({type: "GET_REQUESTS"})
          → popup.js 渲染列表

导出脚本 → chrome.runtime.sendMessage({type: "EXPORT_SCRIPT"})
        → buildPlaywrightScript(records) → 下载 .js
```

## 关键函数

### background.js
- `persistRequest(data)` — 分配 `_id`，存入 `requests[]`，上限 500 条
- `parseCookies(setCookie)` — 解析 Set-Cookie 头为 `[{name, value}]`
- `mergeCookie(url, cookies)` — 按 domain 合并到 `cookieJar`
- `buildPlaywrightScript(records)` — 生成可执行 Playwright 回放脚本
- `buildLocator(r)` — 根据录制数据生成 Playwright locator
- `chrome.runtime.onMessage` — 处理 10+ 种消息类型

### content.js
- `buildSelector(el)` — 生成 CSS selector（#id > [name] > [placeholder] > :has-text > class > nth-child）
- `getElInfo(el)` — 提取元素定位信息
- click/input/submit 事件监听（`isTrusted` 过滤，排除程序化触发）

### popup.js
- `matchFilter(r)` — 四维过滤（URL/方法/来源/状态码）
- `isIgnored(url)` — 屏蔽列表匹配
- `renderList()` / `renderBlockList()` — 列表渲染
- `showDetail(req)` — 展开请求详情
- `selectedIds` Set / `ignoredUrls` Set — 勾选状态 + 屏蔽列表 CRUD

## 消息类型

| type | 来源 | 说明 |
|------|------|------|
| `GET_REQUESTS` | popup → background | 获取全部请求 |
| `CLEAR_REQUESTS` | popup → background | 清空 |
| `EXPORT_REQUESTS` | popup → background | 导出 JSON |
| `EXPORT_SCRIPT` | popup → background | 导出 Playwright 脚本 |
| `EXPORT_SESSION` | popup → background | 导出当前浏览器 cookie |
| `USER_CLICK` | content → background | 用户点击 |
| `USER_INPUT` | content → background | 用户输入 |
| `USER_SUBMIT` | content → background | 表单提交 |
| `XHR_COMPLETE` | content → background | XHR 完成 |
| `FETCH_COMPLETE` | content → background | Fetch 完成 |
| `FETCH_ERROR` | content → background | Fetch 错误 |
| `DOM_TRIGGERED_REQUEST` | content → background | DOM 动态插入资源 |

## 存储

| 存储 | 说明 |
|------|------|
| `requests[]` | 内存，最多 500 条 |
| `chrome.storage.local.requests` | 持久化最近 200 条 |
| `chrome.storage.local.ignoredUrls` | 屏蔽列表 |
| `cookieJar` | 内存，`{domain: {name: {value, path, secure, httpOnly}}}` |
| `tabRequestMap` | 内存，webRequest 请求生命周期映射 |

## 测试

### 铁律：任何代码改动必须同步改动测试

修改 `background.js` → 检查并更新 `tests/unit/background.test.js`
修改 `popup.js` → 检查并更新 `tests/unit/popup.test.js`

### 运行

```bash
npx vitest run        # 全部测试 (39 条)
npx vitest            # watch 模式
```

### 测试文件

| 文件 | 条数 | 覆盖 |
|------|------|------|
| `tests/unit/background.test.js` | 21 | parseCookies, mergeCookie, buildLocator, persistRequest |
| `tests/unit/popup.test.js` | 18 | matchFilter, selectedIds, ignoredUrls CRUD |

## 录制记录格式

每条记录关键字段：
- `_id` — 递增序号
- `source` — webRequest | xhr | fetch | dom | event | action
- `url`, `method`, `statusCode`, `requestBody`, `responseBody`, `duration`
- `selector` — CSS selector（action 类型）
- `cookies` — Set-Cookie 解析结果
- `timeStamp` — 时间戳
