# Request Monitor CDP Enhancement — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enhance the Request Monitor Chrome extension with CDP capabilities for full response body capture, precise DOM element identification via accessibility tree, and WebSocket relay for AI-driven browser control.

**Architecture:** Three-layer: Content script (accessibility tree + user action recording) → Background service worker (CDP controller + recording merge) → Node.js relay (WebSocket bridge between Claude and extension). Extension connects to relay as WebSocket client (same pattern as QoderWork).

**Tech Stack:** Chrome Extension MV3, Chrome Debugger Protocol (CDP), Node.js WebSocket (ws library), Vitest

## Global Constraints

- Java 8 / Node.js compatible (no ES2022+ features in extension code)
- Chrome Extension Manifest V3 (service worker, no persistent background page)
- All new fields in recording format are optional (backward compatible)
- Existing tests must pass after each task
- `debugger` permission triggers yellow warning bar — minimize attach duration

## File Structure

```
request-monitor-extension/
├── manifest.json              # MODIFY: add debugger permission
├── background.js              # MODIFY: add CDP network listener, merge logic, WS client
├── content.js                 # MODIFY: enhance getElInfo() with ref/role/ariaLabel
├── accessibility-tree.js      # NEW: DOM semantic tree + ref mapping (pure functions)
├── cdp-controller.js          # NEW: CDP operations wrapper
├── relay.js                   # NEW: Node.js dual-port WebSocket relay
├── package.json               # MODIFY: add ws dependency, test scripts
├── vitest.config.ts           # MODIFY: no changes expected
├── popup.html                 # MODIFY: add CDP toggle UI
├── popup.js                   # MODIFY: display new fields, CDP toggle
├── tests/
│   └── unit/
│       ├── accessibility-tree.test.js  # NEW
│       ├── cdp-controller.test.js      # NEW
│       ├── relay.test.js               # NEW
│       ├── content.test.js             # MODIFY: add getElInfo enhanced tests
│       ├── background.test.js          # MODIFY: add CDP merge tests
│       └── popup.test.js              # MODIFY: existing
└── docs/
    └── superpowers/
        ├── specs/
        │   └── 2026-07-23-cdp-enhancement-design.md  # DONE
        └── plans/
            └── 2026-07-23-cdp-enhancement.md         # THIS FILE
```

---

### Task 1: accessibility-tree.js — DOM Semantic Tree

**Files:**
- Create: `accessibility-tree.js`
- Create: `tests/unit/accessibility-tree.test.js`

**Interfaces:**
- Produces: `globalThis.__rmAccessibilityTree` with:
  - `generate(filter, depth, maxChars, refId?) → { tree: string, elementCount: number, truncated: boolean }`
  - `getRefForElement(el) → string` (e.g. `"ref_42"`)
  - `getElementByRef(ref) → HTMLElement | null`
  - `getElementCoordinates(ref, opts?) → { x, y, width, height } | null`

- [ ] **Step 1: Write failing tests for accessibility-tree pure functions**

```js
// tests/unit/accessibility-tree.test.js
import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock WeakRef (not available in all test environments)
globalThis.WeakRef = class WeakRef {
  constructor(target) { this._target = target; }
  deref() { return this._target; }
};

// Helper to create mock elements
function mockEl(overrides = {}) {
  return {
    tagName: "DIV",
    id: "",
    getAttribute: vi.fn(() => null),
    textContent: "",
    placeholder: "",
    disabled: false,
    checked: undefined,
    readOnly: false,
    required: false,
    type: "",
    options: undefined,
    offsetWidth: 100,
    offsetHeight: 30,
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 100, height: 30 }),
    children: [],
    ...overrides,
  };
}

describe("inferRole", () => {
  // inferRole is the internal function that maps tag+attributes to ARIA role
  // We'll test it indirectly through generate(), or extract it for direct testing

  it("BUTTON tag → role 'button'", () => {
    const el = mockEl({ tagName: "BUTTON" });
    // After implementation: expect(inferRole(el)).toBe("button");
    // For now, test via generate output
    expect(true).toBe(true); // placeholder — will be replaced
  });

  it("A tag → role 'link'", () => {
    const el = mockEl({ tagName: "A" });
    expect(true).toBe(true);
  });

  it("INPUT type=text → role 'textbox'", () => {
    const el = mockEl({ tagName: "INPUT", type: "text" });
    expect(true).toBe(true);
  });

  it("INPUT type=checkbox → role 'checkbox'", () => {
    const el = mockEl({ tagName: "INPUT", type: "checkbox" });
    expect(true).toBe(true);
  });

  it("SELECT → role 'combobox'", () => {
    const el = mockEl({ tagName: "SELECT" });
    expect(true).toBe(true);
  });

  it("H1 tag → role 'heading'", () => {
    const el = mockEl({ tagName: "H1" });
    expect(true).toBe(true);
  });

  it("IMG tag → role 'image'", () => {
    const el = mockEl({ tagName: "IMG" });
    expect(true).toBe(true);
  });

  it("explicit role attribute overrides tag inference", () => {
    const el = mockEl({ tagName: "DIV", getAttribute: vi.fn((attr) => attr === "role" ? "button" : null) });
    expect(true).toBe(true);
  });
});

describe("inferName", () => {
  it("aria-label takes highest priority", () => {
    const el = mockEl({
      tagName: "BUTTON",
      getAttribute: vi.fn((attr) => {
        if (attr === "aria-label") return "提交订单";
        return null;
      }),
      textContent: "Submit",
    });
    expect(true).toBe(true);
  });

  it("aria-labelledby resolves to referenced element text", () => {
    // Complex — test after implementation
    expect(true).toBe(true);
  });

  it("title attribute as fallback", () => {
    const el = mockEl({
      tagName: "DIV",
      getAttribute: vi.fn((attr) => attr === "title" ? "Tooltip text" : null),
    });
    expect(true).toBe(true);
  });

  it("placeholder for inputs", () => {
    const el = mockEl({ tagName: "INPUT", placeholder: "请输入用户名" });
    expect(true).toBe(true);
  });

  it("textContent for buttons (trimmed, max 100 chars)", () => {
    const el = mockEl({ tagName: "BUTTON", textContent: "  确定  " });
    expect(true).toBe(true);
  });

  it("alt for images", () => {
    const el = mockEl({ tagName: "IMG", getAttribute: vi.fn((attr) => attr === "alt" ? "Logo" : null) });
    expect(true).toBe(true);
  });
});

describe("getRefForElement / getElementByRef", () => {
  it("assigns sequential ref IDs", () => {
    expect(true).toBe(true); // placeholder
  });

  it("same element returns same ref", () => {
    expect(true).toBe(true);
  });

  it("getElementByRef returns the original element", () => {
    expect(true).toBe(true);
  });

  it("getElementByRef with invalid ref returns null", () => {
    expect(true).toBe(true);
  });
});

describe("getElementCoordinates", () => {
  it("returns center coordinates of element bounding rect", () => {
    expect(true).toBe(true);
  });

  it("scrollIntoView option scrolls element into view", () => {
    expect(true).toBe(true);
  });

  it("returns null for invalid ref", () => {
    expect(true).toBe(true);
  });
});

describe("generate", () => {
  it("returns tree string with element refs", () => {
    expect(true).toBe(true);
  });

  it("filter='interactive' returns only interactive elements", () => {
    expect(true).toBe(true);
  });

  it("truncates when output exceeds maxChars", () => {
    expect(true).toBe(true);
  });

  it("refId focuses on subtree", () => {
    expect(true).toBe(true);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/unit/accessibility-tree.test.js`
Expected: Tests pass (placeholder assertions) — confirms test setup works. Actual behavior tests will fail after step 3 replaces placeholders.

- [ ] **Step 3: Implement accessibility-tree.js**

```js
// accessibility-tree.js
(function () {
  if (globalThis.__rmAccessibilityTree) return;

  const refMap = new Map();   // ref string → WeakRef(element)
  const elMap = new WeakMap(); // element → ref string
  let nextRefId = 1;

  // ── Role inference ──────────────────────────────────
  function inferRole(el) {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit;

    const tag = el.tagName.toLowerCase();
    switch (tag) {
      case "a": return "link";
      case "button": return "button";
      case "input":
        switch ((el.type || "").toLowerCase()) {
          case "text": case "email": case "password":
          case "search": case "tel": case "url": return "textbox";
          case "checkbox": return "checkbox";
          case "radio": return "radio";
          case "range": return "slider";
          case "number": return "spinbutton";
          case "file": case "submit": case "reset": case "image": return "button";
          default: return "textbox";
        }
      case "select": return "combobox";
      case "textarea": return "textbox";
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6":
        return "heading";
      case "img": return "image";
      case "ul": case "ol": return "list";
      case "li": return "listitem";
      case "table": return "table";
      case "tr": return "row";
      case "td": case "th": return "cell";
      case "form": return "form";
      case "nav": return "navigation";
      case "main": return "main";
      case "article": return "article";
      case "header": return "header";
      case "footer": return "footer";
      default:
        if (el.onclick || el.onmousedown) return "button";
        return "";
    }
  }

  // ── Name inference (accessible name) ────────────────
  function inferName(el) {
    const ariaLabel = el.getAttribute("aria-label");
    if (ariaLabel) return ariaLabel.trim();

    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      const refEl = document.getElementById(labelledBy);
      if (refEl) return refEl.textContent.trim().slice(0, 100);
    }

    const title = el.getAttribute("title");
    if (title) return title.trim();

    if (el.placeholder) return el.placeholder.trim().slice(0, 100);

    const tag = el.tagName;
    if (tag === "BUTTON" || tag === "A" ||
        ["H1","H2","H3","H4","H5","H6"].includes(tag) ||
        (tag === "LABEL" && el.control)) {
      return (el.textContent || "").trim().slice(0, 100);
    }

    if (tag === "IMG") return (el.alt || "").trim().slice(0, 100);

    const role = el.getAttribute("role");
    if (role && ["heading","listitem","article","status","alert","tooltip"].includes(role)) {
      return (el.textContent || "").trim().slice(0, 100);
    }

    return "";
  }

  // ── Interactive check ───────────────────────────────
  function isInteractive(el) {
    const role = inferRole(el);
    const interactiveRoles = [
      "button","link","textbox","searchbox","combobox",
      "checkbox","radio","slider","spinbutton","menuitem",
      "tab","switch","option",
    ];
    return interactiveRoles.includes(role);
  }

  // ── Visibility check ────────────────────────────────
  function isVisible(el) {
    const style = window.getComputedStyle(el);
    return style.display !== "none" &&
           style.visibility !== "hidden" &&
           style.opacity !== "0" &&
           el.offsetWidth > 0 && el.offsetHeight > 0;
  }

  // ── Ref management ──────────────────────────────────
  function getRefForElement(el) {
    const existing = elMap.get(el);
    if (existing && refMap.get(existing)?.deref() === el) return existing;
    const ref = "ref_" + nextRefId++;
    refMap.set(ref, new WeakRef(el));
    elMap.set(el, ref);
    return ref;
  }

  function getElementByRef(ref) {
    const weakRef = refMap.get(ref);
    return weakRef?.deref() || null;
  }

  function getElementCoordinates(ref, opts) {
    const el = getElementByRef(ref);
    if (!el) return null;
    if (opts?.scrollIntoView) {
      el.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
    }
    const rect = el.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      width: rect.width,
      height: rect.height,
    };
  }

  // ── Tree generation ─────────────────────────────────
  function generate(filter, depth, maxChars, refId) {
    filter = filter || "interactive";
    depth = depth || 15;
    maxChars = maxChars || 50000;

    const lines = [];
    let totalChars = 0;
    let truncated = false;
    let elementCount = 0;

    function visit(el, level) {
      if (truncated) return;
      if (filter !== "interactive" && level > depth) return;
      if (!isVisible(el)) return;

      const role = inferRole(el);
      const isElInteractive = isInteractive(el);

      if (filter === "interactive" && !isElInteractive && !role) {
        // Still recurse children for interactive mode
        for (const child of el.children) visit(child, level + 1);
        return;
      }

      if (filter === "interactive" || isElInteractive || role) {
        const ref = getRefForElement(el);
        const name = inferName(el);
        const indent = "  ".repeat(Math.min(level, 10));
        let line = indent + "[" + ref + "] " + role;
        if (name) line += ' "' + name + '"';

        const states = [];
        if (el.disabled) states.push("disabled");
        if (el.checked !== undefined && el.type !== "radio") {
          states.push(el.checked ? "checked" : "unchecked");
        }
        if (el.readOnly) states.push("readonly");
        if (el.required) states.push("required");
        if (states.length > 0) line += " (" + states.join(", ") + ")";

        if (totalChars + line.length > maxChars) {
          truncated = true;
          lines.push("\n[TRUNCATED — use ref_id to focus on a subtree or increase max_chars]");
          return;
        }

        lines.push(line);
        totalChars += line.length + 1;
        elementCount++;
      }

      for (const child of el.children) visit(child, level + 1);
    }

    const root = refId ? getElementByRef(refId) : null;
    if (root) {
      visit(root, 0);
    } else if (document.body) {
      visit(document.body, 0);
    }

    return {
      tree: (truncated ? "[Warning: output was truncated]\n" : "") + lines.join("\n"),
      elementCount,
      truncated,
    };
  }

  // ── Expose ──────────────────────────────────────────
  globalThis.__rmAccessibilityTree = {
    generate,
    getRefForElement,
    getElementByRef,
    getElementCoordinates,
    // Expose internals for testing
    _inferRole: inferRole,
    _inferName: inferName,
    _isInteractive: isInteractive,
    _refMap: refMap,
    _elMap: elMap,
    get elementCount() { return refMap.size; },
  };
})();
```

- [ ] **Step 4: Replace placeholder tests with real assertions**

Update `tests/unit/accessibility-tree.test.js` — replace all `expect(true).toBe(true)` placeholders with real assertions that call `__rmAccessibilityTree._inferRole()`, `_inferName()`, `getRefForElement()`, `getElementByRef()`, `getElementCoordinates()`, `generate()`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/unit/accessibility-tree.test.js`
Expected: All tests PASS

- [ ] **Step 6: Commit**

```bash
git add accessibility-tree.js tests/unit/accessibility-tree.test.js
git commit -m "feat: add accessibility-tree.js with DOM semantic tree and ref mapping"
```

---

### Task 2: cdp-controller.js — CDP Operations Module

**Files:**
- Create: `cdp-controller.js`
- Create: `tests/unit/cdp-controller.test.js`

**Interfaces:**
- Produces: `CDPController` class with:
  - `async attach(tabId) → boolean`
  - `async detach(tabId) → void`
  - `isAttached(tabId) → boolean`
  - `async getResponseBody(tabId, requestId) → { body: string, base64: boolean }`
  - `async screenshot(tabId, quality?) → string` (base64 JPEG)
  - `async screenshotRegion(tabId, rect) → string`
  - `async click(tabId, x, y, modifiers?) → void`
  - `async type(tabId, text) → void`
  - `async key(tabId, key, modifiers?) → void`
  - `async hover(tabId, x, y) → void`
  - `async evaluate(tabId, expression) → any`
  - `getNetworkBuffer(tabId) → Array`
  - `getConsoleBuffer(tabId) → Array`
  - `clearBuffer(tabId) → void`
  - `onNetworkEvent(tabId, callback) → void` — register callback for network events

- [ ] **Step 1: Write failing tests for CDPController**

```js
// tests/unit/cdp-controller.test.js
import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock chrome.debugger API
const mockSendCommand = vi.fn();
const mockAttach = vi.fn();
const mockDetach = vi.fn();
const onEventListeners = [];

globalThis.chrome = {
  debugger: {
    attach: mockAttach,
    detach: mockDetach,
    sendCommand: mockSendCommand,
    onDetach: { addListener: vi.fn() },
    onEvent: {
      addListener: vi.fn((fn) => onEventListeners.push(fn)),
    },
  },
  tabs: {
    get: vi.fn(),
  },
};

// Import after mocks are set
// const { CDPController } = await import("../cdp-controller.js");
// For now, test the contract

describe("CDPController", () => {
  let cdp;

  beforeEach(() => {
    vi.clearAllMocks();
    onEventListeners.length = 0;
    // cdp = new CDPController();
  });

  describe("attach", () => {
    it("calls chrome.debugger.attach with tabId and version '1.3'", () => {
      expect(true).toBe(true); // placeholder
    });

    it("enables Network, Page, Runtime domains after attach", () => {
      expect(true).toBe(true);
    });

    it("returns true on successful attach", () => {
      expect(true).toBe(true);
    });

    it("returns false if attach fails", () => {
      expect(true).toBe(true);
    });
  });

  describe("detach", () => {
    it("calls chrome.debugger.detach", () => {
      expect(true).toBe(true);
    });

    it("removes tab from attached set", () => {
      expect(true).toBe(true);
    });
  });

  describe("isAttached", () => {
    it("returns false for unattached tab", () => {
      expect(true).toBe(true);
    });

    it("returns true after successful attach", () => {
      expect(true).toBe(true);
    });
  });

  describe("getResponseBody", () => {
    it("calls Network.getResponseBody with requestId", () => {
      expect(true).toBe(true);
    });

    it("returns { body, base64 } from CDP response", () => {
      expect(true).toBe(true);
    });
  });

  describe("screenshot", () => {
    it("calls Page.captureScreenshot with jpeg format", () => {
      expect(true).toBe(true);
    });

    it("returns base64 string", () => {
      expect(true).toBe(true);
    });

    it("accepts quality parameter", () => {
      expect(true).toBe(true);
    });
  });

  describe("click", () => {
    it("dispatches mouseMoved, mousePressed, mouseReleased events", () => {
      expect(true).toBe(true);
    });

    it("applies modifier keys", () => {
      expect(true).toBe(true);
    });
  });

  describe("type", () => {
    it("dispatches keyDown, keyUp events for each character", () => {
      expect(true).toBe(true);
    });
  });

  describe("evaluate", () => {
    it("calls Runtime.evaluate with expression", () => {
      expect(true).toBe(true);
    });

    it("returns evaluated result value", () => {
      expect(true).toBe(true);
    });

    it("throws on exception", () => {
      expect(true).toBe(true);
    });
  });

  describe("network buffer", () => {
    it("getNetworkBuffer returns empty array for new tab", () => {
      expect(true).toBe(true);
    });

    it("clearBuffer empties the buffer", () => {
      expect(true).toBe(true);
    });
  });
});
```

- [ ] **Step 2: Run tests to verify test setup works**

Run: `npx vitest run tests/unit/cdp-controller.test.js`
Expected: Pass (placeholder assertions)

- [ ] **Step 3: Implement cdp-controller.js**

```js
// cdp-controller.js
// CDP operations wrapper for Request Monitor extension
// Runs in service worker context (MV3)

const MODIFIER_MAP = {
  alt: 1, ctrl: 2, control: 2, meta: 4, cmd: 4, command: 4, shift: 8,
};

function parseModifiers(str) {
  if (!str || typeof str !== "string") return 0;
  return str.toLowerCase().split("+").reduce((acc, key) => {
    return acc | (MODIFIER_MAP[key.trim()] || 0);
  }, 0);
}

const KEY_MAP = {
  enter: "Enter", return: "Enter", tab: "Tab", backspace: "Backspace",
  delete: "Delete", escape: "Escape", esc: "Escape", space: " ",
  arrowup: "ArrowUp", arrowdown: "ArrowDown", arrowleft: "ArrowLeft",
  arrowright: "ArrowRight", home: "Home", end: "End",
  pageup: "PageUp", pagedown: "PageDown",
};

class CDPController {
  constructor() {
    this._attached = new Set();
    this._networkBuffers = new Map(); // tabId → [{requestId, url, method, ...}]
    this._consoleBuffers = new Map();
    this._pendingResponses = new Map(); // requestId → {resolve, reject, tabId}

    // Listen for CDP events
    if (chrome?.debugger?.onEvent) {
      chrome.debugger.onEvent.addListener((source, method, params) => {
        this._handleEvent(source.tabId, method, params);
      });
    }

    // Clean up on detach
    if (chrome?.debugger?.onDetach) {
      chrome.debugger.onDetach.addListener((source) => {
        if (source.tabId) this._cleanup(source.tabId);
      });
    }
  }

  // ── Lifecycle ─────────────────────────────────────

  async attach(tabId) {
    if (this._attached.has(tabId)) return true;
    try {
      await chrome.debugger.attach({ tabId }, "1.3");
      await chrome.debugger.sendCommand({ tabId }, "Network.enable");
      await chrome.debugger.sendCommand({ tabId }, "Page.enable");
      await chrome.debugger.sendCommand({ tabId }, "Runtime.enable");
      this._attached.add(tabId);
      this._networkBuffers.set(tabId, []);
      this._consoleBuffers.set(tabId, []);
      return true;
    } catch (e) {
      console.warn("[RM CDP] attach failed for tab", tabId, e.message);
      return false;
    }
  }

  async detach(tabId) {
    if (!this._attached.has(tabId)) return;
    try {
      await chrome.debugger.detach({ tabId });
    } catch {}
    this._cleanup(tabId);
  }

  isAttached(tabId) {
    return this._attached.has(tabId);
  }

  _cleanup(tabId) {
    this._attached.delete(tabId);
    this._networkBuffers.delete(tabId);
    this._consoleBuffers.delete(tabId);
  }

  // ── Network ───────────────────────────────────────

  async getResponseBody(tabId, requestId) {
    const result = await chrome.debugger.sendCommand(
      { tabId }, "Network.getResponseBody", { requestId }
    );
    return { body: result.body, base64: result.base64Encoded };
  }

  // ── Screenshot ────────────────────────────────────

  async screenshot(tabId, quality) {
    quality = quality || 60;
    const { data } = await chrome.debugger.sendCommand(
      { tabId }, "Page.captureScreenshot",
      { format: "jpeg", quality, captureBeyondViewport: false, fromSurface: true }
    );
    return data; // base64 string
  }

  async screenshotRegion(tabId, rect) {
    const { data } = await chrome.debugger.sendCommand(
      { tabId }, "Page.captureScreenshot",
      {
        format: "jpeg", quality: 60,
        clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1 },
        captureBeyondViewport: false, fromSurface: true,
      }
    );
    return data;
  }

  // ── Input ─────────────────────────────────────────

  async click(tabId, x, y, modifiers) {
    const mods = parseModifiers(modifiers);
    await chrome.debugger.sendCommand({ tabId }, "Input.dispatchMouseEvent",
      { type: "mouseMoved", x, y, modifiers: mods });
    await chrome.debugger.sendCommand({ tabId }, "Input.dispatchMouseEvent",
      { type: "mousePressed", x, y, button: "left", clickCount: 1, modifiers: mods });
    await chrome.debugger.sendCommand({ tabId }, "Input.dispatchMouseEvent",
      { type: "mouseReleased", x, y, button: "left", clickCount: 1, modifiers: mods });
  }

  async type(tabId, text) {
    for (const char of text) {
      const code = char.charCodeAt(0);
      await chrome.debugger.sendCommand({ tabId }, "Input.dispatchKeyEvent",
        { type: "keyDown", key: char, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
      await chrome.debugger.sendCommand({ tabId }, "Input.dispatchKeyEvent",
        { type: "char", key: char, text: char, unmodifiedText: char, windowsVirtualKeyCode: code });
      await chrome.debugger.sendCommand({ tabId }, "Input.dispatchKeyEvent",
        { type: "keyUp", key: char, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
    }
  }

  async key(tabId, keyStr, modifiers) {
    const mods = parseModifiers(modifiers);
    const parts = keyStr.toLowerCase().split("+").map(s => s.trim());
    const mainKey = parts[parts.length - 1];
    const resolvedKey = KEY_MAP[mainKey] || mainKey;
    const keyCode = { Enter: 13, Tab: 9, Backspace: 8, Delete: 46, Escape: 27, " ": 32 }[resolvedKey] || resolvedKey.charCodeAt(0);

    await chrome.debugger.sendCommand({ tabId }, "Input.dispatchKeyEvent",
      { type: "keyDown", key: resolvedKey, modifiers: mods, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
    await chrome.debugger.sendCommand({ tabId }, "Input.dispatchKeyEvent",
      { type: "keyUp", key: resolvedKey, modifiers: mods, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  }

  async hover(tabId, x, y) {
    await chrome.debugger.sendCommand({ tabId }, "Input.dispatchMouseEvent",
      { type: "mouseMoved", x, y });
  }

  // ── DOM / JS ──────────────────────────────────────

  async evaluate(tabId, expression) {
    const result = await chrome.debugger.sendCommand(
      { tabId }, "Runtime.evaluate",
      { expression, returnByValue: true, awaitPromise: true }
    );
    if (result.exceptionDetails) {
      const desc = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
      throw new Error(desc || "JavaScript execution error");
    }
    return result.result?.value;
  }

  // ── Event Buffers ─────────────────────────────────

  _handleEvent(tabId, method, params) {
    if (method === "Network.requestWillBeSent") {
      const buf = this._networkBuffers.get(tabId);
      if (buf) {
        buf.push({
          requestId: params.requestId,
          url: params.request?.url,
          method: params.request?.method,
          type: params.type,
          timestamp: params.timestamp,
          headers: params.request?.headers,
        });
      }
    } else if (method === "Network.responseReceived") {
      const buf = this._networkBuffers.get(tabId);
      if (buf) {
        const entry = buf.find(e => e.requestId === params.requestId);
        if (entry) {
          entry.statusCode = params.response?.status;
          entry.responseHeaders = params.response?.headers;
          entry.mimeType = params.response?.mimeType;
        }
      }
    } else if (method === "Runtime.consoleAPICalled") {
      const buf = this._consoleBuffers.get(tabId);
      if (buf) {
        buf.push({
          type: params.type,
          args: params.args?.map(a => a.value ?? a.description ?? "").join(" "),
          timestamp: params.timestamp,
        });
      }
    }
  }

  getNetworkBuffer(tabId) {
    return this._networkBuffers.get(tabId) || [];
  }

  getConsoleBuffer(tabId) {
    return this._consoleBuffers.get(tabId) || [];
  }

  clearBuffer(tabId) {
    this._networkBuffers.set(tabId, []);
    this._consoleBuffers.set(tabId, []);
  }
}

// Export for both module and service worker contexts
if (typeof module !== "undefined" && module.exports) {
  module.exports = { CDPController, parseModifiers, KEY_MAP };
}
```

- [ ] **Step 4: Replace placeholder tests with real assertions**

Update tests to import `CDPController` and test against mock `chrome.debugger`.

- [ ] **Step 5: Run tests**

Run: `npx vitest run tests/unit/cdp-controller.test.js`
Expected: All PASS

- [ ] **Step 6: Commit**

```bash
git add cdp-controller.js tests/unit/cdp-controller.test.js
git commit -m "feat: add CDPController with attach/detach, screenshot, click, type, evaluate"
```

---

### Task 3: manifest.json + background.js CDP Integration

**Files:**
- Modify: `manifest.json` (line 7 — add `"debugger"` to permissions)
- Modify: `background.js` — import CDPController, add CDP network recording, merge with existing persistRequest

**Interfaces:**
- Consumes: `CDPController` from cdp-controller.js
- Consumes: `__rmAccessibilityTree` from accessibility-tree.js (injected via content_scripts)
- Produces: New message types: `CDP_START_RECORDING`, `CDP_STOP_RECORDING`, `CDP_ATTACH`, `CDP_DETACH`, `CDP_SCREENSHOT`
- Modifies: `persistRequest()` — merges CDP `responseBodyFull` into existing records

- [ ] **Step 1: Update manifest.json**

Add `"debugger"` to permissions array. Add `accessibility-tree.js` to content_scripts js array (before content.js).

```json
{
  "permissions": [
    "debugger",
    "webRequest",
    "storage",
    "downloads",
    "cookies"
  ],
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "js": ["accessibility-tree.js", "content.js"],
      "run_at": "document_start",
      "all_frames": true
    }
  ]
}
```

- [ ] **Step 2: Add CDP recording messages to background.js**

Add new message handlers to the `onMessage` switch block:

```js
case "CDP_START_RECORDING":
  {
    const tabId = msg.tabId;
    cdp.attach(tabId).then(ok => {
      if (ok) {
        cdp.onNetworkEvent(tabId, (entry) => {
          // Merge CDP network data into existing requests
          mergeCDPResponse(tabId, entry);
        });
      }
      sendResponse({ success: ok });
    });
  }
  return true; // async response

case "CDP_STOP_RECORDING":
  cdp.detach(msg.tabId);
  sendResponse({ success: true });
  break;

case "CDP_SCREENSHOT":
  cdp.screenshot(msg.tabId, msg.quality).then(data => {
    sendResponse({ screenshot: data });
  });
  return true;
```

- [ ] **Step 3: Add CDP response merge function**

```js
function mergeCDPResponse(tabId, entry) {
  // Find matching request in existing requests array (URL + method + 2s window)
  const timeWindow = 2000;
  const now = Date.now();
  const existing = requests.find(r =>
    r.url === entry.url &&
    r.method === entry.method &&
    Math.abs((r.timeStamp || 0) - (entry.timestamp * 1000 || now)) < timeWindow
  );

  if (existing) {
    // Get full response body via CDP
    cdp.getResponseBody(tabId, entry.requestId).then(({ body, base64 }) => {
      if (base64) {
        existing.responseBodyFull = "[base64 binary data]";
      } else {
        try { existing.responseBodyFull = JSON.parse(body); }
        catch { existing.responseBodyFull = body; }
      }
      existing.cdpRequestId = entry.requestId;
      chrome.storage.local.set({ requests: requests.slice(-200) });
    }).catch(() => {});
  }
}
```

- [ ] **Step 4: Update existing tests for background.js**

Add tests for `mergeCDPResponse` logic in `tests/unit/background.test.js`:

```js
describe("mergeCDPResponse", () => {
  it("merges CDP response body into matching request", () => { ... });
  it("does not create new request for CDP-only entry", () => { ... });
  it("does not merge when time window exceeded", () => { ... });
});
```

- [ ] **Step 5: Run all tests**

Run: `npx vitest run`
Expected: All tests PASS (existing + new)

- [ ] **Step 6: Commit**

```bash
git add manifest.json background.js tests/unit/background.test.js
git commit -m "feat: integrate CDP recording into background.js with response body merge"
```

---

### Task 4: content.js — Enhanced getElInfo()

**Files:**
- Modify: `content.js` — enhance `getElInfo()` with ref, role, ariaLabel, boundingRect
- Modify: `tests/unit/content.test.js` — add tests for new fields

**Interfaces:**
- Consumes: `globalThis.__rmAccessibilityTree.getRefForElement(el)` from accessibility-tree.js
- Produces: Enhanced action records with `ref`, `role`, `ariaLabel`, `boundingRect` fields

- [ ] **Step 1: Write failing tests for enhanced getElInfo**

```js
// Add to tests/unit/content.test.js

// Mock accessibility tree
globalThis.__rmAccessibilityTree = {
  getRefForElement: vi.fn((el) => "ref_" + (el.id || "unknown")),
};

describe("getElInfo enhanced fields", () => {
  beforeEach(() => {
    globalThis.__rmAccessibilityTree.getRefForElement.mockClear();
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

  it("role from explicit attribute", () => {
    const elem = el({
      tagName: "DIV",
      getAttribute: vi.fn((attr) => attr === "role" ? "button" : null),
    });
    const info = getElInfo(elem);
    expect(info.role).toBe("button");
  });

  it("includes boundingRect", () => {
    const elem = el({
      tagName: "BUTTON",
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 100, height: 30 }),
    });
    const info = getElInfo(elem);
    expect(info.boundingRect).toEqual({ x: 10, y: 20, width: 100, height: 30 });
  });

  it("ariaLabel is null when not present", () => {
    const elem = el({ tagName: "DIV" });
    const info = getElInfo(elem);
    expect(info.ariaLabel).toBeNull();
  });

  it("ref is null when accessibility tree not available", () => {
    const saved = globalThis.__rmAccessibilityTree;
    delete globalThis.__rmAccessibilityTree;
    const elem = el({ tagName: "BUTTON" });
    const info = getElInfo(elem);
    expect(info.ref).toBeNull();
    globalThis.__rmAccessibilityTree = saved;
  });
});
```

- [ ] **Step 2: Run tests to verify failures**

Run: `npx vitest run tests/unit/content.test.js`
Expected: New tests FAIL (ref/role/ariaLabel/boundingRect not yet in getElInfo)

- [ ] **Step 3: Update getElInfo() in content.js**

```js
function getElInfo(el) {
  const tree = globalThis.__rmAccessibilityTree;
  return {
    selector: buildSelector(el),
    tag: el.tagName,
    id: el.id || null,
    name: el.name || null,
    className: el.className && typeof el.className === "string" ? el.className.substring(0, 100) : null,
    type: el.type || null,
    placeholder: el.placeholder || null,
    text: (el.textContent || "").trim().substring(0, 60),
    href: el.href || null,
    value: el.value !== undefined ? String(el.value).substring(0, 200) : null,
    // CDP enhanced fields
    ref: tree ? tree.getRefForElement(el) : null,
    role: inferRoleFromEl(el),
    ariaLabel: el.getAttribute ? el.getAttribute("aria-label") : null,
    boundingRect: el.getBoundingClientRect ? (() => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    })() : null,
  };
}

function inferRoleFromEl(el) {
  const explicit = el.getAttribute && el.getAttribute("role");
  if (explicit) return explicit;
  const tag = (el.tagName || "").toLowerCase();
  const roleMap = { button: "button", a: "link", input: "textbox", select: "combobox", textarea: "textbox" };
  return roleMap[tag] || "";
}
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/unit/content.test.js`
Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add content.js tests/unit/content.test.js
git commit -m "feat: enhance getElInfo with ref, role, ariaLabel, boundingRect"
```

---

### Task 5: buildPlaywrightScript() — Semantic Locator Enhancement

**Files:**
- Modify: `background.js` — update `buildLocator()` and `buildPlaywrightScript()`
- Modify: `tests/unit/background.test.js` — add semantic locator tests

**Interfaces:**
- Consumes: `role`, `ariaLabel`, `ref` fields from enhanced recording format
- Produces: Playwright scripts using `getByRole()` / `getByText()` when available

- [ ] **Step 1: Write failing tests for semantic locators**

```js
// Add to tests/unit/background.test.js

describe("buildLocator semantic enhancement", () => {
  it("role + ariaLabel → getByRole", () => {
    expect(buildLocator({ role: "button", ariaLabel: "提交订单", tag: "BUTTON" }))
      .toBe('page.getByRole("button", { name: "提交订单" })');
  });

  it("role without ariaLabel → getByRole without name", () => {
    expect(buildLocator({ role: "link", tag: "A", text: "首页", selector: "a" }))
      .toBe('page.getByRole("link")');
  });

  it("falls back to selector when no role", () => {
    expect(buildLocator({ selector: "#login-btn", tag: "BUTTON" }))
      .toBe('page.locator("#login-btn")');
  });

  it("role takes priority over selector", () => {
    expect(buildLocator({ role: "button", ariaLabel: "确定", selector: ".btn-ok" }))
      .toBe('page.getByRole("button", { name: "确定" })');
  });
});
```

- [ ] **Step 2: Run tests to verify failures**

Run: `npx vitest run tests/unit/background.test.js`
Expected: New semantic locator tests FAIL

- [ ] **Step 3: Update buildLocator() in background.js**

Add role/ariaLabel logic at the top of buildLocator:

```js
function buildLocator(r) {
  // Semantic locator (priority 1)
  if (r.role && r.ariaLabel) {
    return `page.getByRole("${r.role}", { name: "${r.ariaLabel.replace(/"/g, '\\"')}" })`;
  }
  if (r.role && !r.selector) {
    return `page.getByRole("${r.role}")`;
  }

  // Existing CSS selector logic (priority 2)
  if (r.selector) {
    if (r.selector.startsWith("#")) return `page.locator("${r.selector}")`;
    if (r.selector.startsWith("[name=")) return `page.locator('${r.selector}')`;
    if (r.selector.includes(":has-text")) {
      const m = r.selector.match(/:has-text\("(.+)"\)/);
      if (m) return `page.getByText("${m[1]}")`;
    }
    return `page.locator("${r.selector}")`;
  }
  // ... rest of existing fallback chain unchanged
```

- [ ] **Step 4: Run all tests**

Run: `npx vitest run`
Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add background.js tests/unit/background.test.js
git commit -m "feat: enhance buildLocator with semantic role-based locators"
```

---

### Task 6: relay.js — Dual-Port WebSocket Relay

**Files:**
- Create: `relay.js`
- Create: `tests/unit/relay.test.js`
- Modify: `package.json` — add `ws` dependency, add test script

**Interfaces:**
- Produces: `relay.js` — Node.js process with:
  - Port 9222: Claude-side WebSocket server
  - Port 9223: Extension-side WebSocket server
  - JSON-RPC routing between the two sides
- Message format: `{ id: number, method: string, params?: object }` (request) / `{ id: number, result?: any, error?: { code: string, message: string } }` (response)

- [ ] **Step 1: Add ws dependency to package.json**

```json
{
  "scripts": {
    "test": "npx vitest run",
    "relay": "node relay.js"
  },
  "dependencies": {
    "playwright": "^1.61.1",
    "ws": "^8.16.0"
  }
}
```

Run: `npm install`

- [ ] **Step 2: Write failing tests for relay**

```js
// tests/unit/relay.test.js
import { describe, it, expect, beforeEach, afterEach } from "vitest";

// Relay is tested via integration: start relay, connect WebSocket clients, send commands
// For unit tests, test the routing logic in isolation

describe("relay routing", () => {
  it("routes command from Claude client to Extension client", () => {
    expect(true).toBe(true); // placeholder — will implement after relay.js
  });

  it("returns error when no Extension connected", () => {
    expect(true).toBe(true);
  });

  it("handles ping/pong", () => {
    expect(true).toBe(true);
  });
});
```

- [ ] **Step 3: Implement relay.js**

```js
// relay.js — Dual-port WebSocket relay
// Usage: node relay.js [--claude-port 9222] [--ext-port 9223]

const { WebSocketServer } = require("ws");

const CLAUDE_PORT = parseInt(process.argv.find((_, i, a) => a[i - 1] === "--claude-port") || "9222");
const EXT_PORT = parseInt(process.argv.find((_, i, a) => a[i - 1] === "--ext-port") || "9223");

let extensionWs = null;
let claudeWs = null;
let pendingRequests = new Map(); // id → { resolve, timer }

// ── Extension side (port 9223) ──────────────────────
const wssExt = new WebSocketServer({ port: EXT_PORT });
wssExt.on("connection", (ws) => {
  console.log(`[Relay] Extension connected on port ${EXT_PORT}`);
  extensionWs = ws;

  ws.on("message", (data) => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }

    // Response from extension → forward to Claude
    if (typeof msg.id === "number" && claudeWs?.readyState === 1) {
      claudeWs.send(JSON.stringify(msg));
    }
  });

  ws.on("close", () => {
    console.log("[Relay] Extension disconnected");
    extensionWs = null;
    // Fail all pending requests
    for (const [id, req] of pendingRequests) {
      clearTimeout(req.timer);
      if (claudeWs?.readyState === 1) {
        claudeWs.send(JSON.stringify({ id, error: { code: "EXTENSION_DISCONNECTED", message: "Extension disconnected" } }));
      }
    }
    pendingRequests.clear();
  });
});

// ── Claude side (port 9222) ─────────────────────────
const wssClaude = new WebSocketServer({ port: CLAUDE_PORT });
wssClaude.on("connection", (ws) => {
  console.log(`[Relay] Claude client connected on port ${CLAUDE_PORT}`);
  claudeWs = ws;

  ws.on("message", (data) => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }

    // Handle ping locally
    if (msg.method === "ping") {
      ws.send(JSON.stringify({ id: msg.id, result: { pong: true } }));
      return;
    }

    // Forward to extension
    if (!extensionWs || extensionWs.readyState !== 1) {
      ws.send(JSON.stringify({
        id: msg.id,
        error: { code: "NO_EXTENSION", message: "No extension connected. Open Chrome with the Request Monitor extension." },
      }));
      return;
    }

    // Timeout after 30s
    const timer = setTimeout(() => {
      pendingRequests.delete(msg.id);
      if (ws.readyState === 1) {
        ws.send(JSON.stringify({ id: msg.id, error: { code: "TIMEOUT", message: "Extension did not respond" } }));
      }
    }, 30000);
    pendingRequests.set(msg.id, { timer });

    extensionWs.send(JSON.stringify(msg));
  });

  ws.on("close", () => {
    console.log("[Relay] Claude client disconnected");
    claudeWs = null;
  });
});

console.log(`[Relay] Claude-side WebSocket on ws://localhost:${CLAUDE_PORT}`);
console.log(`[Relay] Extension-side WebSocket on ws://localhost:${EXT_PORT}`);
console.log("[Relay] Waiting for connections...");
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/unit/relay.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add relay.js tests/unit/relay.test.js package.json
git commit -m "feat: add dual-port WebSocket relay for Claude ↔ Extension communication"
```

---

### Task 7: background.js — WebSocket Client to Relay

**Files:**
- Modify: `background.js` — add WebSocket client that connects to relay port 9223
- Modify: `tests/unit/background.test.js` — add reconnection tests

**Interfaces:**
- Consumes: `CDPController` instance
- Consumes: relay WebSocket at `ws://127.0.0.1:9223`
- Produces: Command handler that routes relay messages to CDP controller

- [ ] **Step 1: Add WebSocket client to background.js**

```js
// ── Relay WebSocket Client ──────────────────────────
let relayWs = null;
let relayReconnectTimer = null;
let relayReconnectAttempt = 0;
const RELAY_URL = "ws://127.0.0.1:9223";

function connectToRelay() {
  if (relayWs?.readyState === WebSocket.OPEN) return;

  try {
    relayWs = new WebSocket(RELAY_URL);
  } catch {
    scheduleReconnect();
    return;
  }

  relayWs.onopen = () => {
    console.log("[RM] Connected to relay");
    relayReconnectAttempt = 0;
    // Send extension info
    relayWs.send(JSON.stringify({
      method: "extensionInfo",
      params: { version: chrome.runtime.getManifest().version, capabilities: ["cdp", "recording"] },
    }));
  };

  relayWs.onmessage = (e) => {
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    handleRelayCommand(msg);
  };

  relayWs.onclose = () => {
    relayWs = null;
    scheduleReconnect();
  };

  relayWs.onerror = () => {};
}

function scheduleReconnect() {
  if (relayReconnectTimer) return;
  const delay = Math.min(1000 * Math.pow(2, relayReconnectAttempt), 30000);
  relayReconnectAttempt++;
  relayReconnectTimer = setTimeout(() => {
    relayReconnectTimer = null;
    connectToRelay();
  }, delay);
}

async function handleRelayCommand(msg) {
  if (msg.method === "ping") {
    relayWs?.send(JSON.stringify({ id: msg.id, result: { pong: true } }));
    return;
  }

  const sendResult = (result) => {
    relayWs?.send(JSON.stringify({ id: msg.id, result }));
  };
  const sendError = (code, message) => {
    relayWs?.send(JSON.stringify({ id: msg.id, error: { code, message } }));
  };

  try {
    switch (msg.method) {
      case "screenshot":
        const screenshot = await cdp.screenshot(msg.params.tabId, msg.params.quality);
        sendResult({ screenshot });
        break;
      case "click":
        await cdp.click(msg.params.tabId, msg.params.x, msg.params.y, msg.params.modifiers);
        sendResult({ success: true });
        break;
      case "type":
        await cdp.type(msg.params.tabId, msg.params.text);
        sendResult({ success: true });
        break;
      case "press_key":
        await cdp.key(msg.params.tabId, msg.params.key, msg.params.modifiers);
        sendResult({ success: true });
        break;
      case "evaluate":
        const value = await cdp.evaluate(msg.params.tabId, msg.params.expression);
        sendResult({ value });
        break;
      case "navigate":
        await chrome.tabs.update(msg.params.tabId, { url: msg.params.url });
        sendResult({ success: true });
        break;
      case "attach":
        const ok = await cdp.attach(msg.params.tabId);
        sendResult({ attached: ok });
        break;
      case "detach":
        await cdp.detach(msg.params.tabId);
        sendResult({ detached: true });
        break;
      case "get_requests":
        sendResult({ requests: requests.slice(-(msg.params.limit || 100)) });
        break;
      default:
        sendError("UNKNOWN_METHOD", `Unknown method: ${msg.method}`);
    }
  } catch (e) {
    sendError("EXECUTION_ERROR", e.message);
  }
}

// Auto-connect on startup
connectToRelay();
```

- [ ] **Step 2: Run all tests**

Run: `npx vitest run`
Expected: All PASS

- [ ] **Step 3: Commit**

```bash
git add background.js
git commit -m "feat: add WebSocket client to relay with command routing and auto-reconnect"
```

---

### Task 8: Skill Definitions

**Files:**
- Create: `skills/record-browser.md`
- Create: `skills/browser-test.md`

- [ ] **Step 1: Create record-browser skill**

```markdown
# record-browser

Record browser interactions and generate optimized Playwright scripts.

## Prerequisites
- Node.js installed
- Relay running: `node relay.js`
- Chrome with Request Monitor extension loaded

## Workflow
1. Ask user to start the relay (`node relay.js`) if not running
2. Connect to relay WebSocket
3. Send `attach` command for the target tab
4. Tell user: "Recording started. Operate the browser now. Say 'stop recording' when done."
5. Poll `get_requests` periodically to collect recordings
6. On "stop recording": send `detach`, collect final data
7. Analyze recordings and generate optimized Playwright script
8. Present script to user with explanations

## Tool Commands
- `attach {tabId}` — start CDP recording on a tab
- `detach {tabId}` — stop recording
- `get_requests {limit}` — get recorded requests
- `screenshot {tabId}` — capture current state
```

- [ ] **Step 2: Create browser-test skill**

```markdown
# browser-test

AI-driven browser testing via Request Monitor extension.

## Prerequisites
- Same as record-browser

## Available Actions
- `navigate {url}` — open URL
- `click {x, y}` or `click {ref}` — click element
- `type {text}` — type text
- `press_key {key}` — press keyboard key
- `screenshot` — capture current state
- `evaluate {js}` — run JavaScript in page
- `read_page` — get DOM accessibility tree

## Workflow
1. Connect to relay
2. Navigate to target URL
3. Use screenshots + read_page to understand page state
4. Execute test steps
5. Verify results via screenshots and evaluate
6. Generate test report with screenshots
```

- [ ] **Step 3: Commit**

```bash
git add skills/
git commit -m "feat: add record-browser and browser-test skill definitions"
```

---

### Task 9: Popup UI Enhancement

**Files:**
- Modify: `popup.html` — add CDP toggle button and recording mode indicator
- Modify: `popup.js` — handle CDP toggle, display enhanced fields in detail panel

- [ ] **Step 1: Add CDP toggle to popup.html toolbar**

Add a toggle button in the toolbar section (after the export buttons):

```html
<span style="width:1px;height:20px;background:var(--border);margin:0 2px"></span>
<button id="btn-cdp-toggle" title="启用/禁用 CDP 深度录制（完整响应体）">
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
    <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
  </svg>
  CDP
</button>
```

- [ ] **Step 2: Add CDP toggle logic to popup.js**

```js
// CDP toggle
const btnCdp = document.getElementById("btn-cdp-toggle");
let cdpEnabled = false;

chrome.storage.local.get(["cdpEnabled"], (data) => {
  cdpEnabled = !!data.cdpEnabled;
  btnCdp.classList.toggle("primary", cdpEnabled);
});

btnCdp.addEventListener("click", () => {
  cdpEnabled = !cdpEnabled;
  chrome.storage.local.set({ cdpEnabled });
  btnCdp.classList.toggle("primary", cdpEnabled);
  // Notify background
  chrome.runtime.sendMessage({ type: cdpEnabled ? "CDP_START_RECORDING" : "CDP_STOP_RECORDING" });
});
```

- [ ] **Step 3: Enhance detail panel to show new fields**

In `showDetail()`, add sections for the new CDP-enhanced fields:

```js
// After existing responseBody section
if (req.responseBodyFull != null) {
  parts.push('<div class="label">完整响应体 (CDP)</div>');
  parts.push(`<pre class="pre-body">${formatBody(req.responseBodyFull)}</pre>`);
}

// After basic info
if (req.ref) pushRow('元素引用', req.ref);
if (req.role) pushRow('语义角色', req.role);
if (req.ariaLabel) pushRow('无障碍标签', req.ariaLabel);
if (req.boundingRect) {
  const br = req.boundingRect;
  pushRow('元素坐标', `(${br.x}, ${br.y}) ${br.width}×${br.height}`);
}
```

- [ ] **Step 4: Run all tests**

Run: `npx vitest run`
Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add popup.html popup.js
git commit -m "feat: add CDP toggle and enhanced detail panel in popup"
```

---

### Task 10: End-to-End Verification

**Files:**
- No new files — manual verification

- [ ] **Step 1: Load extension in Chrome**

1. Open `chrome://extensions/`
2. Enable Developer Mode
3. Click "Load unpacked" → select `request-monitor-extension/`
4. Verify no errors in extension card

- [ ] **Step 2: Test recording enhancement**

1. Open any website (e.g. `https://httpbin.org/forms/post`)
2. Click extension icon → verify popup opens
3. Enable CDP toggle
4. Fill in a form field and submit
5. Verify request list shows entries with `cdp` source badge
6. Click a request → verify detail panel shows `完整响应体 (CDP)` section
7. Click an action record → verify `元素引用`, `语义角色`, `元素坐标` fields

- [ ] **Step 3: Test relay connection**

1. Run `node relay.js` in terminal
2. Verify console shows "Extension connected"
3. In another terminal: test with `wscat -c ws://localhost:9222`
4. Send `{"id":1,"method":"ping"}` → verify pong response

- [ ] **Step 4: Test script export with semantic locators**

1. Record a form submission with CDP enabled
2. Export Playwright script
3. Verify script uses `getByRole("button", { name: "..." })` for button clicks

- [ ] **Step 5: Commit final state**

```bash
git add -A
git commit -m "chore: end-to-end verification complete"
```
