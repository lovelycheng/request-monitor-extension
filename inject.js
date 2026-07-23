(function () {
  "use strict";

  // ════════════════════════════════════════════════════
  //  inject.js — 运行在页面 MAIN world（manifest "world": "MAIN"）
  //
  //  为什么需要 MAIN world：
  //  content script 默认跑在 isolated world，那里的 window.fetch /
  //  XMLHttpRequest.prototype 是独立副本，劫持它们拦截不到页面 JS
  //  发起的请求。只有 MAIN world 才能碰到页面真正使用的原型。
  //
  //  MAIN world 没有任何 chrome.* API，抓到的数据只能通过
  //  window.postMessage 发给 isolated world 的 content.js，
  //  由 content.js 转发给 background（见 content.js 的桥接逻辑）。
  // ════════════════════════════════════════════════════

  // 防止重复注入（例如 all_frames + 动态注入并存时）
  if (window.__rmInjectInstalled) return;
  window.__rmInjectInstalled = true;

  // ── 发往 content.js 的消息通道 ──────────────────────
  // source 标记用于让 content.js 区分插件消息和页面自身的 postMessage
  function postToContent(type, data) {
    try {
      window.postMessage({ source: "rm-inject", type, data }, "*");
    } catch (e) {
      // postMessage 结构化克隆失败（如 data 含不可克隆对象）时静默
    }
  }

  // ── URL 归一化 ─────────────────────────────────────
  // 页面常用相对路径发请求（如 fetch("/api/x")），而 background 的
  // webRequest 捕获的是绝对 URL。两边 URL 不一致会导致 persistRequest
  // 的合并匹配失败，responseBody 无法并入主记录。这里统一解析成绝对 URL。
  function resolveUrl(u) {
    try {
      return new URL(u, location.href).href;
    } catch (e) {
      return u;
    }
  }

  // ── 响应体提取（纯函数） ───────────────────────────
  // responseType 非 text 时 responseText 不可访问，用 response 兜底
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

  // ════════════════════════════════════════════════════
  //  网络拦截：XHR / fetch
  //  消息携带发起时间 initiatedAt，对齐 background 的 webRequest
  //  合并窗口，避免慢请求(>2s)合并失败导致 responseBody 丢失。
  // ════════════════════════════════════════════════════

  // ── XMLHttpRequest ──────────────────────────────────
  const XHR = XMLHttpRequest.prototype;
  const origXHROpen = XHR.open;
  XHR.open = function (method, url) {
    this._monitor = { method, url: resolveUrl(url) };
    return origXHROpen.apply(this, arguments);
  };
  const origXHRSend = XHR.send;
  XHR.send = function (body) {
    const m = this._monitor;
    if (m) {
      m.requestBody = body instanceof FormData ? Object.fromEntries(body.entries()) : body instanceof Document ? "XML Document" : typeof body === "string" ? body : body;
      const initiatedAt = Date.now();
      m.start = performance.now();
      this.addEventListener("loadend", function () {
        m.statusCode = this.status;
        m.duration = Math.round(performance.now() - m.start);
        postToContent("XHR_COMPLETE", buildXhrCompleteData(m, this, initiatedAt));
      });
    }
    return origXHRSend.apply(this, arguments);
  };

  // ── fetch ───────────────────────────────────────────
  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    const rawUrl = typeof input === "string" ? input : input.url;
    const url = resolveUrl(rawUrl);
    const method = (init && init.method) || "GET";
    const initiatedAt = Date.now();
    const start = performance.now();
    return origFetch.apply(this, arguments).then((resp) => {
      const clone = resp.clone();
      const dur = Math.round(performance.now() - start);
      clone.text().then((body) => {
        postToContent("FETCH_COMPLETE", buildFetchCompleteData(url, method, resp, body, init, initiatedAt, dur));
      }).catch(() => {
        // body 读取失败也要发消息（responseBody=null），避免请求记录丢失
        postToContent("FETCH_COMPLETE", buildFetchCompleteData(url, method, resp, null, init, initiatedAt, dur));
      });
      return resp;
    }).catch((err) => {
      postToContent("FETCH_ERROR", { url, method, error: err.message, timeStamp: initiatedAt });
      throw err;
    });
  };
})();
