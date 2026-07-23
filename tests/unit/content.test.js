/**
 * content.js 单元测试
 * 覆盖：buildSelector / getElInfo / sendToBackground / 事件监听过滤逻辑
 *
 * vitest environment: "node" — 所有 DOM API 需手动 mock
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

// ════════════════════════════════════════════════════════
//  Mock 层
// ════════════════════════════════════════════════════════

const mockQuerySelectorAll = vi.fn(() => []);

globalThis.document = {
  querySelectorAll: mockQuerySelectorAll,
  body: { tagName: "BODY", id: "", name: "", classList: [], parentElement: null },
  documentElement: {
    tagName: "HTML",
    id: "",
    name: "",
    classList: [],
    parentElement: null,
  },
};

globalThis.CSS = {
  escape: vi.fn((str) => {
    // 简化版 CSS.escape（测试足够）
    return String(str).replace(/[!"#$%&'()*+,./:;<=>?@[\\\]^`{|}~]/g, "\\$&");
  }),
};

globalThis.chrome = {
  runtime: {
    sendMessage: vi.fn(() => Promise.resolve()),
  },
};

// ════════════════════════════════════════════════════════
//  从 content.js 提取的可测试函数（与源码同步）
// ════════════════════════════════════════════════════════

function buildSelector(el) {
  if (!el || el === document.body || el === document.documentElement) return null;

  // 优先级: id > name > unique class > nth-child path
  if (
    el.id &&
    !/^\d/.test(el.id) &&
    document.querySelectorAll("#" + CSS.escape(el.id)).length === 1
  ) {
    return "#" + CSS.escape(el.id);
  }

  if (el.name && document.querySelectorAll(`[name="${el.name}"]`).length === 1) {
    return `[name="${el.name}"]`;
  }

  if (el.getAttribute && el.getAttribute("aria-label")) {
    const sel = `[aria-label="${el.getAttribute("aria-label")}"]`;
    if (document.querySelectorAll(sel).length === 1) return sel;
  }

  if (el.getAttribute && el.getAttribute("data-testid")) {
    const sel = `[data-testid="${el.getAttribute("data-testid")}"]`;
    if (document.querySelectorAll(sel).length === 1) return sel;
  }

  if (el.placeholder) {
    return `[placeholder="${el.placeholder}"]`;
  }

  // 文本按钮/链接
  if (["BUTTON", "A", "SPAN", "DIV"].includes(el.tagName)) {
    const text = (el.textContent || "").trim().substring(0, 30);
    if (text && text.length > 0) {
      const sel = `${el.tagName.toLowerCase()}:has-text("${text}")`;
      return sel;
    }
  }

  // class 路径
  const classes = Array.from(el.classList || [])
    .filter((c) => c && !/^\d/.test(c))
    .slice(0, 3);
  if (classes.length > 0) {
    const sel =
      el.tagName.toLowerCase() +
      "." +
      classes.map((c) => CSS.escape(c)).join(".");
    if (document.querySelectorAll(sel).length === 1) return sel;
  }

  // nth-child 路径（最后手段）
  const path = [];
  let cur = el;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    let part = cur.tagName.toLowerCase();
    if (cur.id) {
      path.unshift("#" + CSS.escape(cur.id));
      break;
    }
    const parent = cur.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children || []).filter(
        (c) => c.tagName === cur.tagName
      );
      if (siblings.length > 1) {
        part +=
          ":nth-child(" +
          (Array.from(parent.children || []).indexOf(cur) + 1) +
          ")";
      }
    }
    path.unshift(part);
    cur = cur.parentElement;
  }
  return path.join(" > ");
}

function inferRoleFromEl(el) {
  var explicit = el.getAttribute && el.getAttribute("role");
  if (explicit) return explicit;
  var tag = (el.tagName || "").toLowerCase();
  switch (tag) {
    case "button": return "button";
    case "a": return "link";
    case "input": return "textbox";
    case "select": return "combobox";
    case "textarea": return "textbox";
    default: return "";
  }
}

function getElInfo(el) {
  var tree = typeof globalThis.__rmAccessibilityTree !== "undefined" ? globalThis.__rmAccessibilityTree : null;
  return {
    selector: buildSelector(el),
    tag: el.tagName,
    id: el.id || null,
    name: el.name || null,
    className:
      el.className && typeof el.className === "string"
        ? el.className.substring(0, 100)
        : null,
    type: el.type || null,
    placeholder: el.placeholder || null,
    text: (el.textContent || "").trim().substring(0, 60),
    href: el.href || null,
    value: el.value !== undefined ? String(el.value).substring(0, 200) : null,
    ref: tree ? tree.getRefForElement(el) : null,
    role: inferRoleFromEl(el),
    ariaLabel: el.getAttribute ? el.getAttribute("aria-label") : null,
    boundingRect: el.getBoundingClientRect ? (function() { var r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })() : null,
  };
}

function sendToBackground(data) {
  chrome.runtime.sendMessage(data).catch((err) => {
    console.error("[RM] sendMessage failed:", err.message);
  });
}

// ════════════════════════════════════════════════════════
//  响应体提取纯函数（与 content.js 同步）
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

// 从 click 事件监听器中提取的判断逻辑
function isClickable(el) {
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  const isInteractive = !!(
    tag === "BUTTON" ||
    tag === "A" ||
    tag === "INPUT" ||
    tag === "SELECT" ||
    tag === "TEXTAREA" ||
    tag === "LABEL" ||
    ((tag === "SPAN" || tag === "DIV") &&
      (el.onclick ||
        (el.getAttribute && el.getAttribute("onclick")) ||
        (el.getAttribute && el.getAttribute("role") === "button") ||
        (el.classList && el.classList.contains && el.classList.contains("btn")) ||
        (el.closest && el.closest("button,a,[role=button]"))))
  );
  return isInteractive;
}

function isNonInteractiveContainerTag(tag) {
  return [
    "HTML", "BODY", "MAIN", "HEADER", "FOOTER", "NAV",
    "UL", "OL", "LI", "P", "TR", "TD", "TH", "TABLE",
    "SECTION", "ARTICLE",
  ].includes(tag);
}

function shouldCaptureClick(el, isTrusted) {
  if (!isTrusted) return false;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;

  if (isNonInteractiveContainerTag(tag)) return false;

  if (
    !isClickable(el) &&
    tag !== "SVG" &&
    !(el.closest && el.closest("button,a,input,select,textarea,[role=button]"))
  )
    return false;

  return true;
}

function getClickRealTarget(el) {
  return (
    (el.closest && el.closest("button,a,input,select,textarea,[role=button]")) ||
    el
  );
}

function shouldCaptureInput(el, isTrusted) {
  if (!isTrusted) return false;
  if (!el || !["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return false;
  return true;
}

function shouldCaptureSubmit(form, isTrusted) {
  if (!isTrusted) return false;
  if (!form || !form.tagName || form.tagName !== "FORM") return false;
  return true;
}

// ════════════════════════════════════════════════════════
//  Helper: create mock element
// ════════════════════════════════════════════════════════

function el(overrides = {}) {
  const elem = {
    tagName: "DIV",
    id: "",
    name: "",
    className: "",
    classList: {
      _items: [],
      contains: function (c) {
        return this._items.includes(c);
      },
      [Symbol.iterator]: function* () {
        yield* this._items;
      },
    },
    type: undefined,
    placeholder: "",
    textContent: "",
    href: null,
    value: undefined,
    parentElement: null,
    children: [],
    onclick: null,
    getAttribute: vi.fn(() => null),
    closest: vi.fn(() => null),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
    ...overrides,
  };

  // 确保 classList 正确初始化
  if (overrides._classItems) {
    elem.classList._items = overrides._classItems;
  }

  return elem;
}

// ════════════════════════════════════════════════════════
//  buildSelector 测试
// ════════════════════════════════════════════════════════

describe("buildSelector", () => {
  beforeEach(() => {
    mockQuerySelectorAll.mockReset();
    mockQuerySelectorAll.mockReturnValue([]);
    CSS.escape.mockClear();
  });

  // ── 边界 / 空值 ──────────────────────────────────────

  it("null 元素返回 null", () => {
    expect(buildSelector(null)).toBeNull();
  });

  it("document.body 返回 null", () => {
    expect(buildSelector(document.body)).toBeNull();
  });

  it("document.documentElement 返回 null", () => {
    expect(buildSelector(document.documentElement)).toBeNull();
  });

  it("undefined 元素返回 null", () => {
    expect(buildSelector(undefined)).toBeNull();
  });

  // ── id 选择器 ────────────────────────────────────────

  it("唯一 id → #id 选择器", () => {
    mockQuerySelectorAll.mockReturnValue([{}]); // length 1
    const elem = el({ tagName: "BUTTON", id: "login-btn" });
    expect(buildSelector(elem)).toBe("#login-btn");
  });

  it("id 以数字开头 → 跳过 id，走后续 fallback", () => {
    // 数字开头的 id 不可用于 CSS selector
    mockQuerySelectorAll.mockReturnValue([{}]); // class 路径会命中
    const elem = el({
      tagName: "DIV",
      id: "123abc",
      textContent: "Click Me",
    });
    const result = buildSelector(elem);
    // 不应使用 #123abc（CSS 选择器不允许数字开头）
    expect(result).not.toContain("#123abc");
    // 应使用 :has-text
    expect(result).toContain(":has-text");
  });

  it("非唯一 id（重复）→ 跳过 id", () => {
    mockQuerySelectorAll.mockReturnValue([{}, {}]); // length 2
    const elem = el({ tagName: "BUTTON", id: "dup-id", textContent: "OK" });
    const result = buildSelector(elem);
    expect(result).not.toBe("#dup-id");
    expect(result).toContain(":has-text");
  });

  // ── name 选择器 ──────────────────────────────────────

  it("唯一 name → [name=...] 选择器", () => {
    mockQuerySelectorAll.mockReturnValue([{}]);
    const elem = el({ tagName: "INPUT", name: "username" });
    expect(buildSelector(elem)).toBe('[name="username"]');
  });

  it("非唯一 name → 跳过 name", () => {
    mockQuerySelectorAll.mockReturnValue([{}, {}]);
    const elem = el({
      tagName: "INPUT",
      name: "dup-name",
      placeholder: "搜索",
    });
    expect(buildSelector(elem)).toBe('[placeholder="搜索"]');
  });

  // ── aria-label ───────────────────────────────────────

  it("唯一 aria-label → [aria-label=...] 选择器", () => {
    mockQuerySelectorAll.mockReturnValue([{}]);
    const elem = el({
      tagName: "BUTTON",
      getAttribute: vi.fn((attr) =>
        attr === "aria-label" ? "关闭" : null
      ),
    });
    expect(buildSelector(elem)).toBe('[aria-label="关闭"]');
  });

  it("非唯一 aria-label → 跳过", () => {
    mockQuerySelectorAll.mockReturnValue([{}, {}]);
    const elem = el({
      tagName: "BUTTON",
      getAttribute: vi.fn((attr) =>
        attr === "aria-label" ? "关闭" : null
      ),
      textContent: "X",
    });
    const result = buildSelector(elem);
    expect(result).not.toBe('[aria-label="关闭"]');
    expect(result).toContain(":has-text");
  });

  // ── data-testid ──────────────────────────────────────

  it("唯一 data-testid → [data-testid=...] 选择器", () => {
    mockQuerySelectorAll.mockReturnValue([{}]);
    const elem = el({
      tagName: "DIV",
      getAttribute: vi.fn((attr) =>
        attr === "data-testid" ? "coupon-card" : null
      ),
    });
    expect(buildSelector(elem)).toBe('[data-testid="coupon-card"]');
  });

  it("非唯一 data-testid → 跳过", () => {
    mockQuerySelectorAll.mockReturnValue([{}, {}]);
    const elem = el({
      tagName: "DIV",
      getAttribute: vi.fn((attr) =>
        attr === "data-testid" ? "card" : null
      ),
      textContent: "Hello",
    });
    const result = buildSelector(elem);
    expect(result).not.toContain("data-testid");
  });

  // ── placeholder ──────────────────────────────────────

  it("placeholder → [placeholder=...] 选择器", () => {
    const elem = el({ tagName: "INPUT", placeholder: "请输入用户名" });
    expect(buildSelector(elem)).toBe('[placeholder="请输入用户名"]');
  });

  it("中文 placeholder 正确处理", () => {
    const elem = el({ tagName: "INPUT", placeholder: "搜索关键词" });
    expect(buildSelector(elem)).toBe('[placeholder="搜索关键词"]');
  });

  // ── :has-text ────────────────────────────────────────

  it("BUTTON 文本 → :has-text 选择器", () => {
    const elem = el({ tagName: "BUTTON", textContent: "提交订单" });
    expect(buildSelector(elem)).toBe('button:has-text("提交订单")');
  });

  it("A 标签文本 → :has-text 选择器", () => {
    const elem = el({ tagName: "A", textContent: "忘记密码" });
    expect(buildSelector(elem)).toBe('a:has-text("忘记密码")');
  });

  it("SPAN 文本 → :has-text 选择器", () => {
    const elem = el({ tagName: "SPAN", textContent: "立即购买" });
    expect(buildSelector(elem)).toBe('span:has-text("立即购买")');
  });

  it("DIV 文本 → :has-text 选择器", () => {
    const elem = el({ tagName: "DIV", textContent: "确定" });
    expect(buildSelector(elem)).toBe('div:has-text("确定")');
  });

  it("文本超过 30 字符截断", () => {
    const longText = "这是一段非常长的文本内容用于测试截断功能确保不超过30个字符限制";
    const elem = el({ tagName: "BUTTON", textContent: longText });
    const result = buildSelector(elem);
    // :has-text 中的文本不应超过 30 字符
    const match = result.match(/:has-text\("(.+)"\)/);
    expect(match).not.toBeNull();
    expect(match[1].length).toBeLessThanOrEqual(30);
    expect(longText.startsWith(match[1])).toBe(true);
  });

  it("空白文本不生成 :has-text", () => {
    const elem = el({
      tagName: "BUTTON",
      textContent: "   ",
      classList: { _items: ["btn-primary"], contains: () => true, [Symbol.iterator]: function* () { yield "btn-primary"; } },
    });
    mockQuerySelectorAll.mockReturnValue([{}]);
    const result = buildSelector(elem);
    // 空白文本被 trim 后为空，不应生成 :has-text
    expect(result).not.toContain(":has-text");
  });

  it("文本中有双引号时保留原样（已知: 未转义可能导致 selector 无效）", () => {
    // 当前实现不转义双引号，selector 可能无效。这是已知缺陷。
    const elem = el({ tagName: "BUTTON", textContent: 'He said "Hello"' });
    const result = buildSelector(elem);
    // 引号直接嵌入，不加转义
    expect(result).toContain(':has-text("He said "Hello"")');
  });

  it("非文本标签不生成 :has-text", () => {
    // INPUT 不在 [BUTTON, A, SPAN, DIV] 中
    const elem = el({ tagName: "INPUT", type: "text", placeholder: "email" });
    expect(buildSelector(elem)).toBe('[placeholder="email"]');
  });

  // ── class 路径 ───────────────────────────────────────

  it("唯一 class 组合选择器", () => {
    mockQuerySelectorAll.mockReturnValue([{}]);
    const elem = el({
      tagName: "BUTTON",
      classList: {
        _items: ["btn", "primary"],
        contains: () => true,
        [Symbol.iterator]: function* () { yield "btn"; yield "primary"; },
      },
    });
    expect(buildSelector(elem)).toBe("button.btn.primary");
  });

  it("class 超过 3 个时截取前 3", () => {
    mockQuerySelectorAll.mockReturnValue([{}]);
    const elem = el({
      tagName: "DIV",
      classList: {
        _items: ["a", "b", "c", "d", "e"],
        contains: () => true,
        [Symbol.iterator]: function* () { yield "a"; yield "b"; yield "c"; yield "d"; yield "e"; },
      },
    });
    const result = buildSelector(elem);
    const classCount = (result.match(/\./g) || []).length;
    expect(classCount).toBeLessThanOrEqual(3);
  });

  it("跳过数字开头的 class 名", () => {
    mockQuerySelectorAll.mockReturnValue([{}]);
    const elem = el({
      tagName: "DIV",
      classList: {
        _items: ["1st", "valid"],
        contains: () => true,
        [Symbol.iterator]: function* () { yield "1st"; yield "valid"; },
      },
    });
    const result = buildSelector(elem);
    expect(result).not.toContain("1st");
    expect(result).toContain("valid");
  });

  it("非唯一 class 组合 → 回退 nth-child", () => {
    // class 不唯一，回退到 nth-child
    mockQuerySelectorAll.mockReturnValue([{}, {}]); // 不唯一
    const parentEl = el({ tagName: "DIV", children: [] });
    const elem = el({
      tagName: "SPAN",
      classList: {
        _items: ["highlight"],
        contains: () => true,
        [Symbol.iterator]: function* () { yield "highlight"; },
      },
      parentElement: parentEl,
    });
    parentEl.children = [elem];
    const result = buildSelector(elem);
    // 应回退到 nth-child 路径
    expect(result).toContain("span");
    expect(result).not.toContain(".highlight");
  });

  // ── nth-child 路径 ───────────────────────────────────

  it("无 id/name/class 时生成 nth-child 路径", () => {
    const parentEl = el({ tagName: "DIV", children: [] });
    const elem = el({ tagName: "SPAN", parentElement: parentEl });
    parentEl.children = [elem];
    const result = buildSelector(elem);
    expect(result).toBe("div > span");
  });

  it("同标签兄弟元素添加 nth-child 索引", () => {
    const parentEl = el({ tagName: "UL", children: [] });
    const li1 = el({ tagName: "LI", parentElement: parentEl });
    const li2 = el({ tagName: "LI", parentElement: parentEl });
    parentEl.children = [li1, li2];
    // 测试第二个 li
    expect(buildSelector(li2)).toBe("ul > li:nth-child(2)");
    // 测试第一个 li
    expect(buildSelector(li1)).toBe("ul > li:nth-child(1)");
  });

  it("祖先有 id 时路径从该祖先开始", () => {
    mockQuerySelectorAll.mockReturnValue([{}]);
    const grandParent = el({ tagName: "DIV", id: "container" });
    const parentEl = el({
      tagName: "FORM",
      parentElement: grandParent,
      children: [],
    });
    const elem = el({ tagName: "INPUT", parentElement: parentEl });
    parentEl.children = [elem];
    grandParent.children = [parentEl];
    const result = buildSelector(elem);
    // 路径从 #container 开始并在此处终止
    expect(result).toContain("#container");
    expect(result).toContain("input");
  });

  it("深层嵌套生成完整 nth-child 路径", () => {
    // parentElement 为 null 时 while 终止
    const div1 = el({ tagName: "DIV", parentElement: null, children: [] });
    const div2 = el({ tagName: "DIV", parentElement: div1, children: [] });
    const span = el({ tagName: "SPAN", parentElement: div2 });
    div1.children = [div2];
    div2.children = [span];
    const result = buildSelector(span);
    expect(result).toBe("div > div > span");
  });

  // ── SVG 元素 ──────────────────────────────────────────

  it("SVG 元素 class 路径正常处理", () => {
    mockQuerySelectorAll.mockReturnValue([{}]);
    const elem = el({
      tagName: "svg",
      classList: {
        _items: ["icon"],
        contains: () => true,
        [Symbol.iterator]: function* () { yield "icon"; },
      },
    });
    expect(buildSelector(elem)).toBe("svg.icon");
  });

  it("SVG 元素无属性时回退 nth-child", () => {
    const parentEl = el({ tagName: "DIV", children: [] });
    const elem = el({ tagName: "path", parentElement: parentEl });
    parentEl.children = [elem];
    const result = buildSelector(elem);
    expect(result).toBe("div > path");
  });
});

// ════════════════════════════════════════════════════════
//  getElInfo 测试
// ════════════════════════════════════════════════════════

describe("getElInfo", () => {
  beforeEach(() => {
    mockQuerySelectorAll.mockReset();
    mockQuerySelectorAll.mockReturnValue([]);
  });

  it("标准 INPUT 元素提取完整信息", () => {
    mockQuerySelectorAll.mockReturnValue([{}]);
    const elem = el({
      tagName: "INPUT",
      id: "email",
      name: "email",
      className: "form-control required",
      type: "email",
      placeholder: "请输入邮箱",
      value: "test@example.com",
    });
    const info = getElInfo(elem);
    expect(info.tag).toBe("INPUT");
    expect(info.id).toBe("email");
    expect(info.name).toBe("email");
    expect(info.className).toBe("form-control required");
    expect(info.type).toBe("email");
    expect(info.placeholder).toBe("请输入邮箱");
    expect(info.value).toBe("test@example.com");
    expect(info.selector).toBe("#email");
  });

  it("A 标签包含 href", () => {
    const elem = el({
      tagName: "A",
      textContent: "点击这里",
      href: "https://example.com/page",
    });
    const info = getElInfo(elem);
    expect(info.href).toBe("https://example.com/page");
  });

  it("className 超过 100 字符截断", () => {
    const longClass = "a".repeat(150);
    const elem = el({ tagName: "DIV", className: longClass });
    const info = getElInfo(elem);
    expect(info.className.length).toBe(100);
  });

  it("textContent 超过 60 字符截断", () => {
    const longText = "x".repeat(100);
    const elem = el({ tagName: "SPAN", textContent: longText });
    const info = getElInfo(elem);
    expect(info.text.length).toBe(60);
  });

  it("value 超过 200 字符截断", () => {
    const longValue = "y".repeat(300);
    const elem = el({ tagName: "INPUT", value: longValue });
    const info = getElInfo(elem);
    expect(info.value.length).toBe(200);
  });

  it("SVG 元素（className 为对象）返回 null className", () => {
    const elem = el({
      tagName: "svg",
      className: { baseVal: "icon", animVal: "icon" }, // SVGAnimatedString
    });
    const info = getElInfo(elem);
    expect(info.className).toBeNull();
    expect(info.tag).toBe("svg");
  });

  it("缺少的字段返回 null", () => {
    const elem = el({ tagName: "DIV" });
    const info = getElInfo(elem);
    expect(info.id).toBeNull();
    expect(info.name).toBeNull();
    expect(info.className).toBeNull();
    expect(info.type).toBeNull();
    expect(info.placeholder).toBeNull();
    expect(info.href).toBeNull();
    expect(info.value).toBeNull();
  });

  it("value 为空字符串时返回空字符串（非 null）", () => {
    const elem = el({ tagName: "INPUT", value: "" });
    const info = getElInfo(elem);
    expect(info.value).toBe("");
  });

  it("value 为 undefined 时返回 null", () => {
    const elem = el({ tagName: "BUTTON" }); // button 没有 value
    const info = getElInfo(elem);
    expect(info.value).toBeNull();
  });

  it("text 去除前后空白", () => {
    const elem = el({ tagName: "SPAN", textContent: "  你好世界  " });
    const info = getElInfo(elem);
    expect(info.text).toBe("你好世界");
  });
});

// ════════════════════════════════════════════════════════
//  getElInfo enhanced fields 测试（ref/role/ariaLabel/boundingRect）
// ════════════════════════════════════════════════════════

describe("getElInfo enhanced fields", () => {
  beforeEach(() => {
    mockQuerySelectorAll.mockReset();
    mockQuerySelectorAll.mockReturnValue([]);
    globalThis.__rmAccessibilityTree = {
      getRefForElement: vi.fn((elem) => "ref_" + (elem.id || "unknown")),
    };
  });

  it("includes ref from accessibility tree", () => {
    const elem = el({ tagName: "BUTTON", id: "submit" });
    const info = getElInfo(elem);
    expect(info.ref).toBe("ref_submit");
  });

  it("includes ariaLabel when present", () => {
    const elem = el({
      tagName: "BUTTON",
      getAttribute: vi.fn((attr) => attr === "aria-label" ? "提交" : null),
    });
    const info = getElInfo(elem);
    expect(info.ariaLabel).toBe("提交");
  });

  it("includes role from tag inference", () => {
    const elem = el({ tagName: "BUTTON" });
    const info = getElInfo(elem);
    expect(info.role).toBe("button");
  });

  it("role from explicit attribute overrides tag", () => {
    const elem = el({
      tagName: "DIV",
      getAttribute: vi.fn((attr) => attr === "role" ? "button" : null),
    });
    const info = getElInfo(elem);
    expect(info.role).toBe("button");
  });

  it("includes boundingRect with x/y/width/height", () => {
    const elem = el({
      tagName: "BUTTON",
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 100, height: 30 }),
    });
    const info = getElInfo(elem);
    expect(info.boundingRect).toEqual({ x: 10, y: 20, width: 100, height: 30 });
  });

  it("ariaLabel is null when not present", () => {
    const elem = el({
      tagName: "DIV",
      getAttribute: vi.fn(() => null),
    });
    const info = getElInfo(elem);
    expect(info.ariaLabel).toBeNull();
  });

  it("ref is null when accessibility tree not available", () => {
    delete globalThis.__rmAccessibilityTree;
    const elem = el({ tagName: "BUTTON" });
    const info = getElInfo(elem);
    expect(info.ref).toBeNull();
  });
});

// ════════════════════════════════════════════════════════
//  sendToBackground 测试
// ════════════════════════════════════════════════════════

describe("sendToBackground", () => {
  beforeEach(() => {
    chrome.runtime.sendMessage.mockReset();
    chrome.runtime.sendMessage.mockResolvedValue(undefined);
  });

  it("调用 chrome.runtime.sendMessage", () => {
    const data = { type: "USER_CLICK", data: { tag: "BUTTON" } };
    sendToBackground(data);
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(data);
  });

  it("rejection 时不会抛出异常", async () => {
    chrome.runtime.sendMessage.mockRejectedValue(
      new Error("Extension context invalidated")
    );
    // 不应抛出异常
    expect(() => {
      sendToBackground({ type: "TEST" });
    }).not.toThrow();
    // 等待 promise rejection 处理
    await new Promise((r) => setTimeout(r, 50));
  });

  it("rejection 时打印错误日志", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    chrome.runtime.sendMessage.mockRejectedValue(new Error("disconnected"));
    sendToBackground({ type: "TEST" });
    await new Promise((r) => setTimeout(r, 50));
    expect(spy).toHaveBeenCalled();
    expect(spy.mock.calls[0][0]).toContain("[RM] sendMessage failed:");
    spy.mockRestore();
  });
});

// ════════════════════════════════════════════════════════
//  Click 事件监听逻辑测试
// ════════════════════════════════════════════════════════

describe("click handler 过滤逻辑", () => {
  it("isTrusted=false 不捕获", () => {
    const elem = el({ tagName: "BUTTON" });
    expect(shouldCaptureClick(elem, false)).toBe(false);
  });

  it("null target 不捕获", () => {
    expect(shouldCaptureClick(null, true)).toBe(false);
  });

  it("无 tagName 不捕获", () => {
    const elem = el({ tagName: "" });
    expect(shouldCaptureClick(elem, true)).toBe(false);
  });

  it("HTML 标签不捕获", () => {
    expect(shouldCaptureClick(el({ tagName: "HTML" }), true)).toBe(false);
  });

  it("BODY 标签不捕获", () => {
    expect(shouldCaptureClick(el({ tagName: "BODY" }), true)).toBe(false);
  });

  it("P 标签不捕获（非交互容器）", () => {
    expect(shouldCaptureClick(el({ tagName: "P" }), true)).toBe(false);
  });

  it("TD 标签不捕获", () => {
    expect(shouldCaptureClick(el({ tagName: "TD" }), true)).toBe(false);
  });

  it("SECTION 标签不捕获", () => {
    expect(shouldCaptureClick(el({ tagName: "SECTION" }), true)).toBe(false);
  });

  it("NAV 标签不捕获", () => {
    expect(shouldCaptureClick(el({ tagName: "NAV" }), true)).toBe(false);
  });

  it("BUTTON 标签捕获", () => {
    expect(shouldCaptureClick(el({ tagName: "BUTTON" }), true)).toBe(true);
  });

  it("A 标签捕获", () => {
    expect(shouldCaptureClick(el({ tagName: "A" }), true)).toBe(true);
  });

  it("INPUT 标签捕获", () => {
    expect(shouldCaptureClick(el({ tagName: "INPUT" }), true)).toBe(true);
  });

  it("SELECT 标签捕获", () => {
    expect(shouldCaptureClick(el({ tagName: "SELECT" }), true)).toBe(true);
  });

  it("TEXTAREA 标签捕获", () => {
    expect(shouldCaptureClick(el({ tagName: "TEXTAREA" }), true)).toBe(true);
  });

  it("LABEL 标签捕获", () => {
    expect(shouldCaptureClick(el({ tagName: "LABEL" }), true)).toBe(true);
  });

  it("SPAN 无交互属性不捕获", () => {
    const elem = el({ tagName: "SPAN" });
    expect(shouldCaptureClick(elem, true)).toBe(false);
  });

  it("SPAN role=button 捕获", () => {
    const elem = el({
      tagName: "SPAN",
      getAttribute: vi.fn((attr) =>
        attr === "role" ? "button" : null
      ),
    });
    expect(shouldCaptureClick(elem, true)).toBe(true);
  });

  it("SPAN onclick 属性捕获", () => {
    const elem = el({
      tagName: "SPAN",
      onclick: () => {},
    });
    expect(shouldCaptureClick(elem, true)).toBe(true);
  });

  it("SPAN class 含 btn 捕获", () => {
    const elem = el({
      tagName: "SPAN",
      classList: {
        _items: ["btn"],
        contains: (c) => c === "btn",
        [Symbol.iterator]: function* () { yield "btn"; },
      },
    });
    expect(shouldCaptureClick(elem, true)).toBe(true);
  });

  it("SPAN 被 button 包裹时捕获（closest 回退）", () => {
    const btnWrapper = el({ tagName: "BUTTON" });
    const elem = el({
      tagName: "SPAN",
      closest: vi.fn(() => btnWrapper),
    });
    expect(shouldCaptureClick(elem, true)).toBe(true);
  });

  it("SVG 元素即使非交互也捕获", () => {
    const elem = el({ tagName: "SVG" });
    // SVG 即使没有交互属性也会被捕获（特殊通道）
    expect(isClickable(elem)).toBe(false);
    // 但 shouldCaptureClick 中 SVG 是豁免的
    const tag = elem.tagName;
    const isInteractive = isClickable(elem);
    const skipContainer = isNonInteractiveContainerTag(tag);
    // SVG 不在非交互容器列表中，且 SVG !== false 时不会触发 !isInteractive && tag !== "SVG"
    expect(skipContainer).toBe(false);
    // tag !== "SVG" 为 false，所以 && 短路，允许通过
    expect(shouldCaptureClick(elem, true)).toBe(true);
  });

  it("DIV 无任何交互属性不捕获", () => {
    const elem = el({ tagName: "DIV" });
    expect(shouldCaptureClick(elem, true)).toBe(false);
  });

  it("DIV 嵌套在 button 内捕获", () => {
    const btnParent = el({ tagName: "BUTTON" });
    const elem = el({
      tagName: "DIV",
      closest: vi.fn((sel) => {
        if (sel.includes("button")) return btnParent;
        return null;
      }),
    });
    expect(shouldCaptureClick(elem, true)).toBe(true);
  });

  // ── getClickRealTarget ────────────────────────────────

  it("getClickRealTarget: 点击 button 直接返回 button", () => {
    const elem = el({ tagName: "BUTTON" });
    elem.closest = vi.fn(() => elem);
    expect(getClickRealTarget(elem)).toBe(elem);
  });

  it("getClickRealTarget: 点击 button 内 SPAN 返回 button", () => {
    const btn = el({ tagName: "BUTTON" });
    const span = el({
      tagName: "SPAN",
      closest: vi.fn((sel) => {
        if (sel.includes("button")) return btn;
        return null;
      }),
    });
    expect(getClickRealTarget(span)).toBe(btn);
  });

  it("getClickRealTarget: 独立 DIV 返回自身", () => {
    const elem = el({ tagName: "DIV" });
    elem.closest = vi.fn(() => null);
    expect(getClickRealTarget(elem)).toBe(elem);
  });
});

// ════════════════════════════════════════════════════════
//  Input 事件监听逻辑测试
// ════════════════════════════════════════════════════════

describe("input handler 过滤逻辑", () => {
  it("isTrusted=false 不捕获", () => {
    expect(shouldCaptureInput(el({ tagName: "INPUT" }), false)).toBe(false);
  });

  it("DIV 标签 input 事件不捕获", () => {
    expect(shouldCaptureInput(el({ tagName: "DIV" }), true)).toBe(false);
  });

  it("SPAN 标签 input 事件不捕获", () => {
    expect(shouldCaptureInput(el({ tagName: "SPAN" }), true)).toBe(false);
  });

  it("null 元素不捕获", () => {
    expect(shouldCaptureInput(null, true)).toBe(false);
  });

  it("INPUT 标签捕获", () => {
    expect(shouldCaptureInput(el({ tagName: "INPUT" }), true)).toBe(true);
  });

  it("TEXTAREA 标签捕获", () => {
    expect(shouldCaptureInput(el({ tagName: "TEXTAREA" }), true)).toBe(true);
  });

  it("SELECT 标签捕获", () => {
    expect(shouldCaptureInput(el({ tagName: "SELECT" }), true)).toBe(true);
  });
});

// ════════════════════════════════════════════════════════
//  Submit 事件监听逻辑测试
// ════════════════════════════════════════════════════════

describe("submit handler 过滤逻辑", () => {
  it("isTrusted=false 不捕获", () => {
    expect(shouldCaptureSubmit(el({ tagName: "FORM" }), false)).toBe(false);
  });

  it("非 FORM 标签不捕获", () => {
    expect(shouldCaptureSubmit(el({ tagName: "DIV" }), true)).toBe(false);
  });

  it("null 不捕获", () => {
    expect(shouldCaptureSubmit(null, true)).toBe(false);
  });

  it("FORM 标签捕获", () => {
    expect(shouldCaptureSubmit(el({ tagName: "FORM" }), true)).toBe(true);
  });

  it("无 tagName 不捕获", () => {
    expect(shouldCaptureSubmit(el({ tagName: "" }), true)).toBe(false);
  });
});

// ════════════════════════════════════════════════════════
//  isClickable 辅助函数测试
// ════════════════════════════════════════════════════════

describe("isClickable", () => {
  it("null 返回 false", () => {
    expect(isClickable(null)).toBe(false);
  });

  it("无 tagName 返回 false", () => {
    expect(isClickable(el({ tagName: "" }))).toBe(false);
  });

  it("BUTTON 返回 true", () => {
    expect(isClickable(el({ tagName: "BUTTON" }))).toBe(true);
  });

  it("A 返回 true", () => {
    expect(isClickable(el({ tagName: "A" }))).toBe(true);
  });

  it("DIV 无属性返回 false", () => {
    expect(isClickable(el({ tagName: "DIV" }))).toBe(false);
  });

  it("DIV with onclick 返回 true", () => {
    expect(isClickable(el({ tagName: "DIV", onclick: () => {} }))).toBe(true);
  });

  it("DIV with role=button 返回 true", () => {
    const elem = el({
      tagName: "DIV",
      getAttribute: vi.fn((attr) =>
        attr === "role" ? "button" : null
      ),
    });
    expect(isClickable(elem)).toBe(true);
  });

  it("DIV with class btn 返回 true", () => {
    const elem = el({
      tagName: "DIV",
      classList: {
        _items: ["btn", "large"],
        contains: (c) => c === "btn" || c === "large",
        [Symbol.iterator]: function* () { yield "btn"; yield "large"; },
      },
    });
    expect(isClickable(elem)).toBe(true);
  });
});

// ════════════════════════════════════════════════════════
//  isNonInteractiveContainerTag 测试
// ════════════════════════════════════════════════════════

describe("isNonInteractiveContainerTag", () => {
  it("所有容器标签返回 true", () => {
    const tags = [
      "HTML", "BODY", "MAIN", "HEADER", "FOOTER", "NAV",
      "UL", "OL", "LI", "P", "TR", "TD", "TH", "TABLE",
      "SECTION", "ARTICLE",
    ];
    for (const tag of tags) {
      expect(isNonInteractiveContainerTag(tag)).toBe(true);
    }
  });

  it("非容器标签返回 false", () => {
    expect(isNonInteractiveContainerTag("BUTTON")).toBe(false);
    expect(isNonInteractiveContainerTag("A")).toBe(false);
    expect(isNonInteractiveContainerTag("DIV")).toBe(false);
    expect(isNonInteractiveContainerTag("SPAN")).toBe(false);
    expect(isNonInteractiveContainerTag("INPUT")).toBe(false);
    expect(isNonInteractiveContainerTag("SVG")).toBe(false);
  });
});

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

  it("非 JSON 字符串 → 截断到 2000 字符", () => {
    const xhr = { responseType: "", responseText: "<html>not json</html>" };
    const result = extractResponseBody(xhr);
    expect(typeof result).toBe("string");
    expect(result).toBe("<html>not json</html>");
  });

  it("超长非 JSON 字符串截断到 2000", () => {
    const long = "a".repeat(3000);
    const xhr = { responseType: "", responseText: long };
    const result = extractResponseBody(xhr);
    expect(result.length).toBe(2000);
  });

  it("responseType=arraybuffer + response 为 ArrayBuffer → 解码后解析", () => {
    // '{"a":1}' 的 UTF-8 字节
    const bytes = [123, 34, 97, 34, 58, 49, 125];
    const buf = new Uint8Array(bytes).buffer;
    const xhr = { responseType: "arraybuffer", response: buf };
    expect(extractResponseBody(xhr)).toEqual({ a: 1 });
  });

  it("responseType=blob + response 为字符串 → 返回截断字符串", () => {
    const xhr = { responseType: "blob", response: "plain text body" };
    const result = extractResponseBody(xhr);
    expect(result).toBe("plain text body");
  });

  it("responseType=document + response 为对象 → String 转换", () => {
    const xhr = { responseType: "document", response: { toString: () => "[object Document]" } };
    const result = extractResponseBody(xhr);
    expect(typeof result).toBe("string");
    expect(result).toBe("[object Document]");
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

  it("非 JSON 字符串 → 截断到 2000", () => {
    expect(extractFetchResponseBody("hello world")).toBe("hello world");
  });

  it("超长字符串截断到 2000", () => {
    const long = "x".repeat(3000);
    expect(extractFetchResponseBody(long).length).toBe(2000);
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
    const initiatedAt = 1700000000000;
    const data = buildXhrCompleteData(m, xhr, initiatedAt);
    expect(data.url).toBe("https://api.example.com/data");
    expect(data.method).toBe("POST");
    expect(data.statusCode).toBe(200);
    expect(data.duration).toBe(120);
    expect(data.requestBody).toEqual({ a: 1 });
    expect(data.responseBody).toEqual({ code: 0 });
    expect(data.stack).toBe("at foo");
    expect(data.timeStamp).toBe(initiatedAt);
  });

  it("responseBody 通过 extractResponseBody 提取（responseType 非 text 兜底）", () => {
    const m = { url: "/api", method: "GET", duration: 50 };
    const bytes = [123, 34, 111, 107, 34, 58, 49, 125]; // '{"ok":1}'
    const xhr = { status: 200, responseType: "arraybuffer", response: new Uint8Array(bytes).buffer };
    const data = buildXhrCompleteData(m, xhr, 12345);
    expect(data.responseBody).toEqual({ ok: 1 });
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
    expect(data.timeStamp).toBe(111);
  });

  it("无 init 时 requestBody 为 null", () => {
    const resp = { status: 200 };
    const data = buildFetchCompleteData("/api", "GET", resp, "plain", undefined, 222, 3);
    expect(data.requestBody).toBeNull();
    expect(data.responseBody).toBe("plain");
  });
});
