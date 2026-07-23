/**
 * cdp-controller.js unit tests
 * Covers: attach/detach lifecycle, sendCommand calls, modifier parsing,
 *         network/console buffer management, error handling
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock chrome.debugger API — set before importing module
const mockAttach = vi.fn();
const mockDetach = vi.fn();
const mockSendCommand = vi.fn();
const onEventListeners = [];
const onDetachListeners = [];

globalThis.chrome = {
  debugger: {
    attach: mockAttach,
    detach: mockDetach,
    sendCommand: mockSendCommand,
    onDetach: { addListener: vi.fn((fn) => onDetachListeners.push(fn)) },
    onEvent: { addListener: vi.fn((fn) => onEventListeners.push(fn)) },
  },
};

const { CDPController, parseModifiers, KEY_MAP } = await import("../../cdp-controller.js");

describe("parseModifiers", () => {
  it("returns 0 for empty/null/undefined", () => {
    expect(parseModifiers("")).toBe(0);
    expect(parseModifiers(null)).toBe(0);
    expect(parseModifiers(undefined)).toBe(0);
  });

  it("single modifier: alt=1, ctrl=2, meta=4, shift=8", () => {
    expect(parseModifiers("alt")).toBe(1);
    expect(parseModifiers("ctrl")).toBe(2);
    expect(parseModifiers("meta")).toBe(4);
    expect(parseModifiers("shift")).toBe(8);
  });

  it("compound modifiers combine with bitwise OR", () => {
    expect(parseModifiers("ctrl+shift")).toBe(10);  // 2 | 8
    expect(parseModifiers("ctrl+alt")).toBe(3);      // 2 | 1
    expect(parseModifiers("ctrl+shift+alt")).toBe(11); // 2 | 8 | 1
    expect(parseModifiers("meta+shift")).toBe(12);   // 4 | 8
  });

  it("case insensitive", () => {
    expect(parseModifiers("CTRL+SHIFT")).toBe(10);
    expect(parseModifiers("Alt")).toBe(1);
  });

  it("whitespace tolerant", () => {
    expect(parseModifiers("ctrl + shift")).toBe(10);
    expect(parseModifiers("  ctrl+  alt  ")).toBe(3);
  });

  it("aliases: control=2, cmd=4, command=4", () => {
    expect(parseModifiers("control")).toBe(2);
    expect(parseModifiers("cmd")).toBe(4);
    expect(parseModifiers("command")).toBe(4);
  });

  it("ignores unknown keys", () => {
    expect(parseModifiers("ctrl+unknown")).toBe(2);
    expect(parseModifiers("foo")).toBe(0);
  });
});

describe("KEY_MAP", () => {
  it("maps common key names", () => {
    expect(KEY_MAP.enter).toBe("Enter");
    expect(KEY_MAP.backspace).toBe("Backspace");
    expect(KEY_MAP.escape).toBe("Escape");
    expect(KEY_MAP.esc).toBe("Escape");
    expect(KEY_MAP.space).toBe(" ");
    expect(KEY_MAP.tab).toBe("Tab");
  });

  it("maps arrow keys", () => {
    expect(KEY_MAP.arrowup).toBe("ArrowUp");
    expect(KEY_MAP.arrowdown).toBe("ArrowDown");
    expect(KEY_MAP.arrowleft).toBe("ArrowLeft");
    expect(KEY_MAP.arrowright).toBe("ArrowRight");
  });
});

describe("CDPController", () => {
  let cdp;

  beforeEach(() => {
    vi.clearAllMocks();
    onEventListeners.length = 0;
    onDetachListeners.length = 0;
    cdp = new CDPController();
  });

  // ── attach ────────────────────────────────────────

  describe("attach", () => {
    it("calls chrome.debugger.attach with tabId and version '1.3'", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);

      await cdp.attach(42);

      expect(mockAttach).toHaveBeenCalledWith({ tabId: 42 }, "1.3");
    });

    it("enables Network, Page, Runtime domains after attach", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);

      await cdp.attach(42);

      const calls = mockSendCommand.mock.calls;
      expect(calls[0]).toEqual([{ tabId: 42 }, "Network.enable"]);
      expect(calls[1]).toEqual([{ tabId: 42 }, "Page.enable"]);
      expect(calls[2]).toEqual([{ tabId: 42 }, "Runtime.enable"]);
    });

    it("returns true on successful attach", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);

      const result = await cdp.attach(42);
      expect(result).toBe(true);
    });

    it("returns false if attach fails", async () => {
      mockAttach.mockRejectedValue(new Error("cannot attach"));

      const result = await cdp.attach(42);
      expect(result).toBe(false);
    });

    it("skips re-attach if already attached", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);

      await cdp.attach(42);
      mockAttach.mockClear();
      mockSendCommand.mockClear();

      const result = await cdp.attach(42);
      expect(result).toBe(true);
      expect(mockAttach).not.toHaveBeenCalled();
      expect(mockSendCommand).not.toHaveBeenCalled();
    });

    it("initializes network and console buffers on attach", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);

      await cdp.attach(10);

      expect(cdp.getNetworkBuffer(10)).toEqual([]);
      expect(cdp.getConsoleBuffer(10)).toEqual([]);
    });
  });

  // ── detach ────────────────────────────────────────

  describe("detach", () => {
    it("calls chrome.debugger.detach", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);
      mockDetach.mockResolvedValue(undefined);

      await cdp.attach(42);
      await cdp.detach(42);

      expect(mockDetach).toHaveBeenCalledWith({ tabId: 42 });
    });

    it("removes tab from attached set", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);
      mockDetach.mockResolvedValue(undefined);

      await cdp.attach(42);
      expect(cdp.isAttached(42)).toBe(true);

      await cdp.detach(42);
      expect(cdp.isAttached(42)).toBe(false);
    });

    it("no-op for unattached tab", async () => {
      mockDetach.mockResolvedValue(undefined);

      await cdp.detach(999);
      expect(mockDetach).not.toHaveBeenCalled();
    });

    it("cleans up buffers on detach", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);
      mockDetach.mockResolvedValue(undefined);

      await cdp.attach(42);
      expect(cdp.getNetworkBuffer(42)).toEqual([]);

      await cdp.detach(42);
      expect(cdp.getNetworkBuffer(42)).toEqual([]);
    });
  });

  // ── isAttached ────────────────────────────────────

  describe("isAttached", () => {
    it("returns false for unattached tab", () => {
      expect(cdp.isAttached(42)).toBe(false);
    });

    it("returns true after successful attach", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);

      await cdp.attach(42);
      expect(cdp.isAttached(42)).toBe(true);
    });
  });

  // ── getResponseBody ───────────────────────────────

  describe("getResponseBody", () => {
    it("calls Network.getResponseBody with requestId", async () => {
      mockSendCommand.mockResolvedValue({ body: '{"ok":true}', base64Encoded: false });

      await cdp.getResponseBody(42, "req-123");

      expect(mockSendCommand).toHaveBeenCalledWith(
        { tabId: 42 }, "Network.getResponseBody", { requestId: "req-123" }
      );
    });

    it("returns { body, base64 } from CDP response", async () => {
      mockSendCommand.mockResolvedValue({ body: "hello", base64Encoded: true });

      const result = await cdp.getResponseBody(42, "req-1");

      expect(result).toEqual({ body: "hello", base64: true });
    });
  });

  // ── screenshot ────────────────────────────────────

  describe("screenshot", () => {
    it("calls Page.captureScreenshot with jpeg format", async () => {
      mockSendCommand.mockResolvedValue({ data: "base64data" });

      await cdp.screenshot(42);

      expect(mockSendCommand).toHaveBeenCalledWith(
        { tabId: 42 }, "Page.captureScreenshot",
        { format: "jpeg", quality: 60, captureBeyondViewport: false, fromSurface: true }
      );
    });

    it("returns base64 string", async () => {
      mockSendCommand.mockResolvedValue({ data: "abc123base64" });

      const result = await cdp.screenshot(42);
      expect(result).toBe("abc123base64");
    });

    it("accepts quality parameter", async () => {
      mockSendCommand.mockResolvedValue({ data: "img" });

      await cdp.screenshot(42, 90);

      expect(mockSendCommand).toHaveBeenCalledWith(
        { tabId: 42 }, "Page.captureScreenshot",
        expect.objectContaining({ quality: 90 })
      );
    });
  });

  // ── screenshotRegion ──────────────────────────────

  describe("screenshotRegion", () => {
    it("calls Page.captureScreenshot with clip rect", async () => {
      mockSendCommand.mockResolvedValue({ data: "region-img" });

      const rect = { x: 10, y: 20, width: 300, height: 200 };
      await cdp.screenshotRegion(42, rect);

      expect(mockSendCommand).toHaveBeenCalledWith(
        { tabId: 42 }, "Page.captureScreenshot",
        expect.objectContaining({
          clip: { x: 10, y: 20, width: 300, height: 200, scale: 1 },
        })
      );
    });
  });

  // ── click ─────────────────────────────────────────

  describe("click", () => {
    it("dispatches mouseMoved, mousePressed, mouseReleased events", async () => {
      mockSendCommand.mockResolvedValue(undefined);

      await cdp.click(42, 100, 200);

      const calls = mockSendCommand.mock.calls;
      expect(calls[0]).toEqual([
        { tabId: 42 }, "Input.dispatchMouseEvent",
        { type: "mouseMoved", x: 100, y: 200, modifiers: 0 },
      ]);
      expect(calls[1]).toEqual([
        { tabId: 42 }, "Input.dispatchMouseEvent",
        { type: "mousePressed", x: 100, y: 200, button: "left", clickCount: 1, modifiers: 0 },
      ]);
      expect(calls[2]).toEqual([
        { tabId: 42 }, "Input.dispatchMouseEvent",
        { type: "mouseReleased", x: 100, y: 200, button: "left", clickCount: 1, modifiers: 0 },
      ]);
    });

    it("applies modifier keys", async () => {
      mockSendCommand.mockResolvedValue(undefined);

      await cdp.click(42, 50, 60, "ctrl+shift");

      expect(mockSendCommand).toHaveBeenCalledWith(
        { tabId: 42 }, "Input.dispatchMouseEvent",
        expect.objectContaining({ type: "mouseMoved", modifiers: 10 })
      );
      expect(mockSendCommand).toHaveBeenCalledWith(
        { tabId: 42 }, "Input.dispatchMouseEvent",
        expect.objectContaining({ type: "mousePressed", modifiers: 10 })
      );
    });
  });

  // ── type ──────────────────────────────────────────

  describe("type", () => {
    it("dispatches keyDown, char, keyUp events for each character", async () => {
      mockSendCommand.mockResolvedValue(undefined);

      await cdp.type(42, "ab");

      const calls = mockSendCommand.mock.calls;
      // 'a' = 3 calls, 'b' = 3 calls => 6 total
      expect(calls.length).toBe(6);

      // 'a' keyDown
      expect(calls[0]).toEqual([
        { tabId: 42 }, "Input.dispatchKeyEvent",
        { type: "keyDown", key: "a", windowsVirtualKeyCode: 97, nativeVirtualKeyCode: 97 },
      ]);
      // 'a' char
      expect(calls[1]).toEqual([
        { tabId: 42 }, "Input.dispatchKeyEvent",
        { type: "char", key: "a", text: "a", unmodifiedText: "a", windowsVirtualKeyCode: 97 },
      ]);
      // 'a' keyUp
      expect(calls[2]).toEqual([
        { tabId: 42 }, "Input.dispatchKeyEvent",
        { type: "keyUp", key: "a", windowsVirtualKeyCode: 97, nativeVirtualKeyCode: 97 },
      ]);
      // 'b' keyDown
      expect(calls[3]).toEqual([
        { tabId: 42 }, "Input.dispatchKeyEvent",
        { type: "keyDown", key: "b", windowsVirtualKeyCode: 98, nativeVirtualKeyCode: 98 },
      ]);
    });
  });

  // ── key ───────────────────────────────────────────

  describe("key", () => {
    it("dispatches keyDown and keyUp for mapped key", async () => {
      mockSendCommand.mockResolvedValue(undefined);

      await cdp.key(42, "enter");

      const calls = mockSendCommand.mock.calls;
      expect(calls.length).toBe(2);
      expect(calls[0]).toEqual([
        { tabId: 42 }, "Input.dispatchKeyEvent",
        { type: "keyDown", key: "Enter", modifiers: 0, windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 },
      ]);
      expect(calls[1]).toEqual([
        { tabId: 42 }, "Input.dispatchKeyEvent",
        { type: "keyUp", key: "Enter", modifiers: 0, windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 },
      ]);
    });

    it("resolves modifier keys from modifiers parameter", async () => {
      mockSendCommand.mockResolvedValue(undefined);

      await cdp.key(42, "a", "ctrl");

      expect(mockSendCommand).toHaveBeenCalledWith(
        { tabId: 42 }, "Input.dispatchKeyEvent",
        expect.objectContaining({ key: "a", modifiers: 2 })
      );
    });

    it("extracts main key from compound key string (e.g. ctrl+a -> a)", async () => {
      mockSendCommand.mockResolvedValue(undefined);

      // "ctrl+a" means main key is "a" (last segment), modifiers from 3rd param
      await cdp.key(42, "ctrl+a", "ctrl");

      expect(mockSendCommand).toHaveBeenCalledWith(
        { tabId: 42 }, "Input.dispatchKeyEvent",
        expect.objectContaining({ key: "a", modifiers: 2 })
      );
    });
  });

  // ── hover ─────────────────────────────────────────

  describe("hover", () => {
    it("dispatches mouseMoved only", async () => {
      mockSendCommand.mockResolvedValue(undefined);

      await cdp.hover(42, 150, 250);

      expect(mockSendCommand).toHaveBeenCalledTimes(1);
      expect(mockSendCommand).toHaveBeenCalledWith(
        { tabId: 42 }, "Input.dispatchMouseEvent",
        { type: "mouseMoved", x: 150, y: 250 }
      );
    });
  });

  // ── evaluate ──────────────────────────────────────

  describe("evaluate", () => {
    it("calls Runtime.evaluate with expression", async () => {
      mockSendCommand.mockResolvedValue({ result: { value: 42 } });

      await cdp.evaluate(42, "1 + 1");

      expect(mockSendCommand).toHaveBeenCalledWith(
        { tabId: 42 }, "Runtime.evaluate",
        { expression: "1 + 1", returnByValue: true, awaitPromise: true }
      );
    });

    it("returns evaluated result value", async () => {
      mockSendCommand.mockResolvedValue({ result: { value: "hello" } });

      const val = await cdp.evaluate(42, "'hello'");
      expect(val).toBe("hello");
    });

    it("returns undefined when result has no value", async () => {
      mockSendCommand.mockResolvedValue({ result: {} });

      const val = await cdp.evaluate(42, "void 0");
      expect(val).toBeUndefined();
    });

    it("throws on exception with description", async () => {
      mockSendCommand.mockResolvedValue({
        exceptionDetails: { exception: { description: "ReferenceError: foo is not defined" } },
      });

      await expect(cdp.evaluate(42, "foo")).rejects.toThrow("ReferenceError: foo is not defined");
    });

    it("throws on exception with text fallback", async () => {
      mockSendCommand.mockResolvedValue({
        exceptionDetails: { text: "SyntaxError" },
      });

      await expect(cdp.evaluate(42, "===")).rejects.toThrow("SyntaxError");
    });
  });

  // ── network/console buffer ────────────────────────

  describe("network buffer", () => {
    it("getNetworkBuffer returns empty array for new tab", () => {
      expect(cdp.getNetworkBuffer(999)).toEqual([]);
    });

    it("Network.requestWillBeSent populates buffer", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);
      await cdp.attach(10);

      // Simulate CDP event
      onEventListeners[0](
        { tabId: 10 },
        "Network.requestWillBeSent",
        {
          requestId: "r1",
          request: { url: "https://api.example.com/data", method: "POST", headers: {} },
          type: "XHR",
          timestamp: 12345,
        }
      );

      const buf = cdp.getNetworkBuffer(10);
      expect(buf.length).toBe(1);
      expect(buf[0].requestId).toBe("r1");
      expect(buf[0].url).toBe("https://api.example.com/data");
      expect(buf[0].method).toBe("POST");
    });

    it("Network.responseReceived enriches existing entry", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);
      await cdp.attach(10);

      onEventListeners[0]({ tabId: 10 }, "Network.requestWillBeSent", {
        requestId: "r1",
        request: { url: "https://api.example.com/data", method: "POST" },
      });

      onEventListeners[0]({ tabId: 10 }, "Network.responseReceived", {
        requestId: "r1",
        response: { status: 200, headers: {}, mimeType: "application/json" },
      });

      const buf = cdp.getNetworkBuffer(10);
      expect(buf[0].statusCode).toBe(200);
      expect(buf[0].mimeType).toBe("application/json");
    });

    it("clearBuffer empties the buffer", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);
      await cdp.attach(10);

      onEventListeners[0]({ tabId: 10 }, "Network.requestWillBeSent", {
        requestId: "r1",
        request: { url: "https://x.com", method: "GET" },
      });
      expect(cdp.getNetworkBuffer(10).length).toBe(1);

      cdp.clearBuffer(10);
      expect(cdp.getNetworkBuffer(10)).toEqual([]);
      expect(cdp.getConsoleBuffer(10)).toEqual([]);
    });
  });

  describe("console buffer", () => {
    it("Runtime.consoleAPICalled populates console buffer", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);
      await cdp.attach(10);

      onEventListeners[0]({ tabId: 10 }, "Runtime.consoleAPICalled", {
        type: "log",
        args: [{ type: "string", value: "hello world" }],
        timestamp: 9999,
      });

      const buf = cdp.getConsoleBuffer(10);
      expect(buf.length).toBe(1);
      expect(buf[0].type).toBe("log");
      expect(buf[0].args).toBe("hello world");
      expect(buf[0].timestamp).toBe(9999);
    });

    it("console args with non-string values use description fallback", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);
      await cdp.attach(10);

      onEventListeners[0]({ tabId: 10 }, "Runtime.consoleAPICalled", {
        type: "error",
        args: [{ type: "object", description: "Error: fail" }],
        timestamp: 10000,
      });

      const buf = cdp.getConsoleBuffer(10);
      expect(buf[0].args).toBe("Error: fail");
    });

    it("getConsoleBuffer returns empty array for unknown tab", () => {
      expect(cdp.getConsoleBuffer(999)).toEqual([]);
    });
  });

  // ── onNetworkEvent callback ───────────────────────

  describe("onNetworkEvent", () => {
    it("registers callback that receives Network events", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);
      await cdp.attach(10);

      const cb = vi.fn();
      cdp.onNetworkEvent(10, cb);

      onEventListeners[0]({ tabId: 10 }, "Network.requestWillBeSent", {
        requestId: "r1",
        request: { url: "https://x.com", method: "GET" },
      });

      expect(cb).toHaveBeenCalledWith({
        method: "Network.requestWillBeSent",
        params: expect.objectContaining({ requestId: "r1" }),
      });
    });

    it("fires callback for all CDP events (caller filters by method)", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);
      await cdp.attach(10);

      const cb = vi.fn();
      cdp.onNetworkEvent(10, cb);

      onEventListeners[0]({ tabId: 10 }, "Runtime.consoleAPICalled", {
        type: "log",
        args: [],
      });

      expect(cb).toHaveBeenCalledWith({
        method: "Runtime.consoleAPICalled",
        params: { type: "log", args: [] },
      });
    });
  });

  // ── onDetach cleanup ──────────────────────────────

  describe("onDetach cleanup", () => {
    it("cleans up state when chrome.debugger.onDetach fires", async () => {
      mockAttach.mockResolvedValue(undefined);
      mockSendCommand.mockResolvedValue(undefined);
      await cdp.attach(55);

      expect(cdp.isAttached(55)).toBe(true);

      // Simulate external detach
      onDetachListeners[0]({ tabId: 55 });

      expect(cdp.isAttached(55)).toBe(false);
      expect(cdp.getNetworkBuffer(55)).toEqual([]);
    });
  });
});
