/**
 * inject.js 单元测试
 * inject.js 运行在页面 MAIN world，负责劫持 fetch/XHR 并通过 postMessage
 * 把请求数据发给 isolated world 的 content.js。
 *
 * 覆盖：
 *  - 响应体提取纯函数（extractResponseBody / extractFetchResponseBody）
 *  - 消息组装纯函数（buildXhrCompleteData / buildFetchCompleteData）
 *  - postMessage 协议（postToContent 的 source 标记 / 载荷 / 容错）
 *  - 真实加载 inject.js，验证 XHR/fetch 劫持确实触发 postMessage
 *
 * vitest environment: "node" — window / XMLHttpRequest / fetch 均需手动 mock
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const INJECT_SRC = readFileSync(resolve(__dirname, "../../inject.js"), "utf-8");

// ════════════════════════════════════════════════════════
//  Mock 层
// ════════════════════════════════════════════════════════

// FormData / Document 供 inject.js 的 send 包装器做 instanceof 判断
class FormDataMock {
  constructor() { this._entries = []; }
  append(k, v) { this._entries.push([k, v]); }
  *entries() { yield* this._entries; }
}
class DocumentMock {}

function makeWindow() {
  const posted = [];
  return {
    posted,
    postMessage: vi.fn((msg) => posted.push(msg)),
  };
}

function makeXHRMock() {
  const instances = [];
  class XMLHttpRequest {
    constructor() {
      this._listeners = {};
      this.status = 0;
      this.responseType = "";
      this.responseText = "";
      instances.push(this);
    }
    open() {}
    send() {}
    addEventListener(type, fn) {
      (this._listeners[type] = this._listeners[type] || []).push(fn);
    }
    // 测试辅助：触发事件（模拟请求完成）
    _emit(type) {
      (this._listeners[type] || []).forEach((fn) => fn.call(this));
    }
  }
  return { XMLHttpRequest, instances };
}

function makeFetchMock(bodyText, status = 200) {
  return vi.fn(() =>
    Promise.resolve({
      status,
      clone() {
        return { text: () => Promise.resolve(bodyText) };
      },
    })
  );
}

// 在全局注入 mock 并真实执行 inject.js 源码（间接 eval → 全局作用域）
function installInject({ window, XMLHttpRequest, fetch }) {
  // inject.js 读的是 window.fetch（页面主世界的 fetch 挂在 window 上）
  window.fetch = fetch;
  globalThis.window = window;
  globalThis.XMLHttpRequest = XMLHttpRequest;
  globalThis.fetch = fetch;
  globalThis.FormData = FormDataMock;
  globalThis.Document = DocumentMock;
  (0, eval)(INJECT_SRC);
}

// ════════════════════════════════════════════════════════
//  从 inject.js 提取的可测试纯函数（与源码同步）
// ════════════════════════════════════════════════════════

function extractResponseBody(xhr) {
  try {
    const rt = xhr.responseType;
    let raw = null;
    if (rt === "" || rt === "text" || rt == null) {
      raw = xhr.responseText;
    } else if (xhr.response != null) {
      if (xhr.response instanceof ArrayBuffer) {
        raw = new TextDecoder("utf-8").decode(new Uint8Array(xhr.response));
      } else if (typeof xhr.response === "string") {
        raw = xhr.response;
      } else {
        raw = String(xhr.response);
      }
    }
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return raw.substring(0, 2000); }
  } catch {
    return null;
  }
}

function extractFetchResponseBody(body) {
  if (!body) return null;
  try { return JSON.parse(body); } catch { return body.substring(0, 2000); }
}

function buildXhrCompleteData(m, xhr, initiatedAt) {
  return {
    url: m.url,
    method: m.method,
    statusCode: xhr.status,
    duration: m.duration,
    requestBody: m.requestBody,
    responseBody: extractResponseBody(xhr),
    stack: m.stack,
    timeStamp: initiatedAt,
  };
}

function buildFetchCompleteData(url, method, resp, body, init, initiatedAt, duration) {
  return {
    url,
    method,
    statusCode: resp.status,
    duration,
    requestBody: init && init.body ? String(init.body) : null,
    responseBody: extractFetchResponseBody(body),
    timeStamp: initiatedAt,
  };
}

// postToContent 的协议逻辑（与源码同步）：带 source 标记，容错不抛
function postToContent(window, type, data) {
  try {
    window.postMessage({ source: "rm-inject", type, data }, "*");
  } catch (e) {
    // 静默
  }
}

// resolveUrl（与源码同步）：相对 URL → 绝对 URL，依赖全局 location
function resolveUrl(u) {
  try {
    return new URL(u, location.href).href;
  } catch (e) {
    return u;
  }
}

// ════════════════════════════════════════════════════════
//  extractResponseBody 测试（响应体提取纯函数）
// ════════════════════════════════════════════════════════

describe("extractResponseBody", () => {
  it("responseType 为空 + JSON responseText → 解析为对象", () => {
    const xhr = { responseType: "", responseText: '{"code":0,"data":[1,2]}' };
    expect(extractResponseBody(xhr)).toEqual({ code: 0, data: [1, 2] });
  });

  it("responseType=text + JSON responseText → 解析为对象", () => {
    const xhr = { responseType: "text", responseText: '{"ok":true}' };
    expect(extractResponseBody(xhr)).toEqual({ ok: true });
  });

  it("responseType 未定义时当作 text 处理", () => {
    const xhr = { responseText: '{"x":1}' };
    expect(extractResponseBody(xhr)).toEqual({ x: 1 });
  });

  it("非 JSON 字符串 → 原样返回", () => {
    const xhr = { responseType: "", responseText: "<html>not json</html>" };
    expect(extractResponseBody(xhr)).toBe("<html>not json</html>");
  });

  it("超长非 JSON 字符串截断到 2000", () => {
    const xhr = { responseType: "", responseText: "a".repeat(3000) };
    expect(extractResponseBody(xhr).length).toBe(2000);
  });

  it("responseType=arraybuffer + response 为 ArrayBuffer → 解码后解析", () => {
    const bytes = [123, 34, 97, 34, 58, 49, 125]; // '{"a":1}'
    const xhr = { responseType: "arraybuffer", response: new Uint8Array(bytes).buffer };
    expect(extractResponseBody(xhr)).toEqual({ a: 1 });
  });

  it("responseType=blob + response 为字符串 → 返回字符串", () => {
    const xhr = { responseType: "blob", response: "plain text body" };
    expect(extractResponseBody(xhr)).toBe("plain text body");
  });

  it("responseType=document + response 为对象 → String 转换", () => {
    const xhr = { responseType: "document", response: { toString: () => "[object Document]" } };
    expect(extractResponseBody(xhr)).toBe("[object Document]");
  });

  it("response 为 null → 返回 null", () => {
    const xhr = { responseType: "arraybuffer", response: null };
    expect(extractResponseBody(xhr)).toBeNull();
  });

  it("responseText 为空字符串 → 返回 null", () => {
    const xhr = { responseType: "", responseText: "" };
    expect(extractResponseBody(xhr)).toBeNull();
  });

  it("访问 responseText 抛异常时返回 null（不崩溃）", () => {
    const xhr = {
      responseType: "arraybuffer",
      get responseText() { throw new Error("InvalidStateError"); },
      response: null,
    };
    expect(() => extractResponseBody(xhr)).not.toThrow();
    expect(extractResponseBody(xhr)).toBeNull();
  });
});

// ════════════════════════════════════════════════════════
//  extractFetchResponseBody 测试
// ════════════════════════════════════════════════════════

describe("extractFetchResponseBody", () => {
  it("JSON 字符串 → 解析为对象", () => {
    expect(extractFetchResponseBody('{"items":[1,2]}')).toEqual({ items: [1, 2] });
  });

  it("非 JSON 字符串 → 原样返回", () => {
    expect(extractFetchResponseBody("hello world")).toBe("hello world");
  });

  it("超长字符串截断到 2000", () => {
    expect(extractFetchResponseBody("x".repeat(3000)).length).toBe(2000);
  });

  it("空字符串 → null", () => {
    expect(extractFetchResponseBody("")).toBeNull();
  });

  it("null → null", () => {
    expect(extractFetchResponseBody(null)).toBeNull();
  });

  it("undefined → null", () => {
    expect(extractFetchResponseBody(undefined)).toBeNull();
  });
});

// ════════════════════════════════════════════════════════
//  buildXhrCompleteData 测试
// ════════════════════════════════════════════════════════

describe("buildXhrCompleteData", () => {
  it("组装完整消息 data，timeStamp 为发起时间 initiatedAt", () => {
    const m = { url: "https://api.example.com/data", method: "POST", duration: 120, requestBody: { a: 1 }, stack: "at foo" };
    const xhr = { status: 200, responseType: "", responseText: '{"code":0}' };
    const data = buildXhrCompleteData(m, xhr, 1700000000000);
    expect(data.url).toBe("https://api.example.com/data");
    expect(data.method).toBe("POST");
    expect(data.statusCode).toBe(200);
    expect(data.duration).toBe(120);
    expect(data.requestBody).toEqual({ a: 1 });
    expect(data.responseBody).toEqual({ code: 0 });
    expect(data.stack).toBe("at foo");
    expect(data.timeStamp).toBe(1700000000000);
  });

  it("responseBody 通过 extractResponseBody 提取（responseType 非 text 兜底）", () => {
    const m = { url: "/api", method: "GET", duration: 50 };
    const bytes = [123, 34, 111, 107, 34, 58, 49, 125]; // '{"ok":1}'
    const xhr = { status: 200, responseType: "arraybuffer", response: new Uint8Array(bytes).buffer };
    expect(buildXhrCompleteData(m, xhr, 12345).responseBody).toEqual({ ok: 1 });
  });

  it("无响应体时 responseBody 为 null", () => {
    const m = { url: "/api", method: "GET", duration: 10 };
    const xhr = { status: 204, responseType: "", responseText: "" };
    const data = buildXhrCompleteData(m, xhr, 999);
    expect(data.responseBody).toBeNull();
    expect(data.statusCode).toBe(204);
  });
});

// ════════════════════════════════════════════════════════
//  buildFetchCompleteData 测试
// ════════════════════════════════════════════════════════

describe("buildFetchCompleteData", () => {
  it("组装完整消息 data，timeStamp 为发起时间", () => {
    const resp = { status: 200 };
    const init = { method: "POST", body: '{"q":"test"}' };
    const data = buildFetchCompleteData("https://api.example.com/s", "POST", resp, '{"result":[]}', init, 1700000000000, 88);
    expect(data.url).toBe("https://api.example.com/s");
    expect(data.method).toBe("POST");
    expect(data.statusCode).toBe(200);
    expect(data.duration).toBe(88);
    expect(data.requestBody).toBe('{"q":"test"}');
    expect(data.responseBody).toEqual({ result: [] });
    expect(data.timeStamp).toBe(1700000000000);
  });

  it("body 为 null 时 responseBody 为 null（读取失败兜底）", () => {
    const resp = { status: 500 };
    const data = buildFetchCompleteData("/api/fail", "GET", resp, null, null, 111, 5);
    expect(data.responseBody).toBeNull();
    expect(data.requestBody).toBeNull();
    expect(data.statusCode).toBe(500);
  });

  it("无 init 时 requestBody 为 null", () => {
    const resp = { status: 200 };
    const data = buildFetchCompleteData("/api", "GET", resp, "plain", undefined, 222, 3);
    expect(data.requestBody).toBeNull();
    expect(data.responseBody).toBe("plain");
  });
});

// ════════════════════════════════════════════════════════
//  postToContent 协议测试（source 标记 / 载荷 / 容错）
// ════════════════════════════════════════════════════════

describe("postToContent 协议", () => {
  it("消息携带 source:'rm-inject' 标记，供 content.js 识别", () => {
    const win = makeWindow();
    postToContent(win, "XHR_COMPLETE", { url: "/a" });
    expect(win.postMessage).toHaveBeenCalledTimes(1);
    expect(win.posted[0].source).toBe("rm-inject");
  });

  it("消息原样携带 type 和 data", () => {
    const win = makeWindow();
    const data = { url: "/api", method: "GET", statusCode: 200 };
    postToContent(win, "FETCH_COMPLETE", data);
    expect(win.posted[0].type).toBe("FETCH_COMPLETE");
    expect(win.posted[0].data).toEqual(data);
  });

  it("postMessage 抛异常（结构化克隆失败）时不向外抛", () => {
    const win = { postMessage: vi.fn(() => { throw new Error("DataCloneError"); }) };
    expect(() => postToContent(win, "XHR_COMPLETE", { fn: () => {} })).not.toThrow();
  });
});

// ════════════════════════════════════════════════════════
//  resolveUrl 测试（URL 归一化，保证与 webRequest 的绝对 URL 可合并）
// ════════════════════════════════════════════════════════

describe("resolveUrl", () => {
  beforeEach(() => {
    globalThis.location = { href: "http://127.0.0.1:8765/page/sub" };
  });
  afterEach(() => {
    delete globalThis.location; // 防止泄漏影响后续集成测试
  });

  it("把前导斜杠相对路径解析为绝对 URL", () => {
    expect(resolveUrl("/api/users")).toBe("http://127.0.0.1:8765/api/users");
  });

  it("把无前导斜杠相对路径按当前目录解析", () => {
    expect(resolveUrl("api/users")).toBe("http://127.0.0.1:8765/page/api/users");
  });

  it("绝对 URL 保持不变", () => {
    expect(resolveUrl("https://api.example.com/x?q=1")).toBe("https://api.example.com/x?q=1");
  });

  it("协议相对 URL 补全协议", () => {
    expect(resolveUrl("//cdn.example.com/a.js")).toBe("http://cdn.example.com/a.js");
  });

  it("location 不可用时原样返回（容错，不抛异常）", () => {
    delete globalThis.location;
    expect(resolveUrl("/api/x")).toBe("/api/x");
  });
});

// ════════════════════════════════════════════════════════
//  集成：真实加载 inject.js，验证劫持确实触发 postMessage
// ════════════════════════════════════════════════════════

describe("inject.js 劫持集成", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("劫持后的 XHR 在 loadend 时 postMessage XHR_COMPLETE（含响应体）", () => {
    const win = makeWindow();
    const { XMLHttpRequest } = makeXHRMock();
    installInject({ window: win, XMLHttpRequest, fetch: makeFetchMock("") });

    const xhr = new XMLHttpRequest();
    xhr.open("GET", "https://api.example.com/users");
    xhr.send();
    // 模拟响应到达
    xhr.status = 200;
    xhr.responseType = "";
    xhr.responseText = '{"users":[1,2]}';
    xhr._emit("loadend");

    expect(win.posted.length).toBe(1);
    expect(win.posted[0].source).toBe("rm-inject");
    expect(win.posted[0].type).toBe("XHR_COMPLETE");
    expect(win.posted[0].data.url).toBe("https://api.example.com/users");
    expect(win.posted[0].data.method).toBe("GET");
    expect(win.posted[0].data.statusCode).toBe(200);
    expect(win.posted[0].data.responseBody).toEqual({ users: [1, 2] });
  });

  it("劫持后的 XHR 能记录 requestBody（字符串 body）", () => {
    const win = makeWindow();
    const { XMLHttpRequest } = makeXHRMock();
    installInject({ window: win, XMLHttpRequest, fetch: makeFetchMock("") });

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/submit");
    xhr.send('{"name":"tom"}');
    xhr.status = 201;
    xhr.responseText = '{"id":1}';
    xhr._emit("loadend");

    expect(win.posted[0].data.requestBody).toBe('{"name":"tom"}');
    expect(win.posted[0].data.responseBody).toEqual({ id: 1 });
  });

  it("劫持后的 fetch 成功后 postMessage FETCH_COMPLETE（含响应体）", async () => {
    const win = makeWindow();
    const { XMLHttpRequest } = makeXHRMock();
    installInject({ window: win, XMLHttpRequest, fetch: makeFetchMock('{"ok":true}') });

    const resp = await win.fetch("/api/data", { method: "GET" });
    // 等 clone().text().then(...) 微任务执行完
    await new Promise((r) => setTimeout(r, 0));

    expect(resp.status).toBe(200); // 原响应不被消费
    expect(win.posted.length).toBe(1);
    expect(win.posted[0].type).toBe("FETCH_COMPLETE");
    expect(win.posted[0].data.url).toBe("/api/data");
    expect(win.posted[0].data.responseBody).toEqual({ ok: true });
  });

  it("fetch 失败时 postMessage FETCH_ERROR 且继续抛出异常", async () => {
    const win = makeWindow();
    const { XMLHttpRequest } = makeXHRMock();
    const failingFetch = vi.fn(() => Promise.reject(new Error("network down")));
    installInject({ window: win, XMLHttpRequest, fetch: failingFetch });

    await expect(win.fetch("/api/boom")).rejects.toThrow("network down");
    await new Promise((r) => setTimeout(r, 0));

    expect(win.posted.length).toBe(1);
    expect(win.posted[0].type).toBe("FETCH_ERROR");
    expect(win.posted[0].data.error).toBe("network down");
  });

  it("重复加载不会二次劫持（__rmInjectInstalled 守卫）", () => {
    const win = makeWindow();
    const { XMLHttpRequest } = makeXHRMock();
    installInject({ window: win, XMLHttpRequest, fetch: makeFetchMock("") });
    const hijackedFetch = win.fetch;

    // 在同一个 window 上再次执行源码，应被守卫拦截
    (0, eval)(INJECT_SRC);
    expect(win.fetch).toBe(hijackedFetch); // fetch 未被再次包装
  });

  it("相对 URL 被解析为绝对 URL（与 webRequest 捕获的 URL 对齐，保证可合并）", async () => {
    globalThis.location = { href: "http://127.0.0.1:8765/" };
    try {
      const win = makeWindow();
      const { XMLHttpRequest } = makeXHRMock();
      installInject({ window: win, XMLHttpRequest, fetch: makeFetchMock('{"ok":1}') });

      // fetch 相对路径
      await win.fetch("/api/data");
      await new Promise((r) => setTimeout(r, 0));
      expect(win.posted[0].type).toBe("FETCH_COMPLETE");
      expect(win.posted[0].data.url).toBe("http://127.0.0.1:8765/api/data");

      // XHR 相对路径
      const xhr = new XMLHttpRequest();
      xhr.open("GET", "/api/users");
      xhr.send();
      xhr.status = 200;
      xhr.responseText = "{}";
      xhr._emit("loadend");
      const xhrMsg = win.posted[win.posted.length - 1];
      expect(xhrMsg.type).toBe("XHR_COMPLETE");
      expect(xhrMsg.data.url).toBe("http://127.0.0.1:8765/api/users");
    } finally {
      delete globalThis.location;
    }
  });
});
