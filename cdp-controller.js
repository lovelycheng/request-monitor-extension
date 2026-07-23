// cdp-controller.js
// CDP operations wrapper for Request Monitor extension
// Runs in service worker context (MV3)

const MODIFIER_MAP = {
  alt: 1, ctrl: 2, control: 2, meta: 4, cmd: 4, command: 4, shift: 8,
};

function parseModifiers(str) {
  if (!str || typeof str !== "string") return 0;
  return str.toLowerCase().split("+").reduce(function (acc, key) {
    return acc | (MODIFIER_MAP[key.trim()] || 0);
  }, 0);
}

var KEY_MAP = {
  enter: "Enter", return: "Enter", tab: "Tab", backspace: "Backspace",
  delete: "Delete", escape: "Escape", esc: "Escape", space: " ",
  arrowup: "ArrowUp", arrowdown: "ArrowDown", arrowleft: "ArrowLeft",
  arrowright: "ArrowRight", home: "Home", end: "End",
  pageup: "PageUp", pagedown: "PageDown",
};

var KEY_CODES = {
  Enter: 13, Tab: 9, Backspace: 8, Delete: 46, Escape: 27, " ": 32,
  ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39,
  Home: 36, End: 35, PageUp: 33, PageDown: 34,
};

function CDPController() {
  this._attached = new Set();
  this._networkBuffers = new Map();
  this._consoleBuffers = new Map();
  this._networkCallbacks = new Map();

  var self = this;

  if (typeof chrome !== "undefined" && chrome.debugger) {
    if (chrome.debugger.onEvent) {
      chrome.debugger.onEvent.addListener(function (source, method, params) {
        self._handleEvent(source.tabId, method, params);
      });
    }

    if (chrome.debugger.onDetach) {
      chrome.debugger.onDetach.addListener(function (source) {
        if (source.tabId) self._cleanup(source.tabId);
      });
    }
  }
}

// Lifecycle

CDPController.prototype.attach = function (tabId) {
  var self = this;
  if (self._attached.has(tabId)) return Promise.resolve(true);

  return chrome.debugger.attach({ tabId: tabId }, "1.3")
    .then(function () {
      return chrome.debugger.sendCommand({ tabId: tabId }, "Network.enable");
    })
    .then(function () {
      return chrome.debugger.sendCommand({ tabId: tabId }, "Page.enable");
    })
    .then(function () {
      return chrome.debugger.sendCommand({ tabId: tabId }, "Runtime.enable");
    })
    .then(function () {
      self._attached.add(tabId);
      self._networkBuffers.set(tabId, []);
      self._consoleBuffers.set(tabId, []);
      return true;
    })
    .catch(function (e) {
      console.warn("[RM CDP] attach failed for tab", tabId, e && e.message);
      return false;
    });
};

CDPController.prototype.detach = function (tabId) {
  var self = this;
  if (!self._attached.has(tabId)) return Promise.resolve();

  return chrome.debugger.detach({ tabId: tabId })
    .catch(function () {})
    .then(function () {
      self._cleanup(tabId);
    });
};

CDPController.prototype.isAttached = function (tabId) {
  return this._attached.has(tabId);
};

CDPController.prototype._cleanup = function (tabId) {
  this._attached.delete(tabId);
  this._networkBuffers.delete(tabId);
  this._consoleBuffers.delete(tabId);
  this._networkCallbacks.delete(tabId);
};

// Network

CDPController.prototype.getResponseBody = function (tabId, requestId) {
  return chrome.debugger.sendCommand(
    { tabId: tabId }, "Network.getResponseBody", { requestId: requestId }
  ).then(function (result) {
    return { body: result.body, base64: result.base64Encoded };
  });
};

// Screenshot

CDPController.prototype.screenshot = function (tabId, quality) {
  quality = quality || 60;
  return chrome.debugger.sendCommand(
    { tabId: tabId }, "Page.captureScreenshot",
    { format: "jpeg", quality: quality, captureBeyondViewport: false, fromSurface: true }
  ).then(function (result) {
    return result.data;
  });
};

CDPController.prototype.screenshotRegion = function (tabId, rect) {
  return chrome.debugger.sendCommand(
    { tabId: tabId }, "Page.captureScreenshot",
    {
      format: "jpeg", quality: 60,
      clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1 },
      captureBeyondViewport: false, fromSurface: true,
    }
  ).then(function (result) {
    return result.data;
  });
};

// Input

CDPController.prototype.click = function (tabId, x, y, modifiers) {
  var mods = parseModifiers(modifiers);
  return chrome.debugger.sendCommand(
    { tabId: tabId }, "Input.dispatchMouseEvent",
    { type: "mouseMoved", x: x, y: y, modifiers: mods }
  ).then(function () {
    return chrome.debugger.sendCommand(
      { tabId: tabId }, "Input.dispatchMouseEvent",
      { type: "mousePressed", x: x, y: y, button: "left", clickCount: 1, modifiers: mods }
    );
  }).then(function () {
    return chrome.debugger.sendCommand(
      { tabId: tabId }, "Input.dispatchMouseEvent",
      { type: "mouseReleased", x: x, y: y, button: "left", clickCount: 1, modifiers: mods }
    );
  });
};

CDPController.prototype.type = function (tabId, text) {
  var chain = Promise.resolve();
  for (var i = 0; i < text.length; i++) {
    (function (char) {
      var code = char.charCodeAt(0);
      chain = chain.then(function () {
        return chrome.debugger.sendCommand(
          { tabId: tabId }, "Input.dispatchKeyEvent",
          { type: "keyDown", key: char, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code }
        );
      }).then(function () {
        return chrome.debugger.sendCommand(
          { tabId: tabId }, "Input.dispatchKeyEvent",
          { type: "char", key: char, text: char, unmodifiedText: char, windowsVirtualKeyCode: code }
        );
      }).then(function () {
        return chrome.debugger.sendCommand(
          { tabId: tabId }, "Input.dispatchKeyEvent",
          { type: "keyUp", key: char, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code }
        );
      });
    })(text[i]);
  }
  return chain;
};

CDPController.prototype.key = function (tabId, keyStr, modifiers) {
  var mods = parseModifiers(modifiers);
  var parts = keyStr.toLowerCase().split("+").map(function (s) { return s.trim(); });
  var mainKey = parts[parts.length - 1];
  var resolvedKey = KEY_MAP[mainKey] || mainKey;
  var keyCode = KEY_CODES[resolvedKey] || resolvedKey.charCodeAt(0);

  return chrome.debugger.sendCommand(
    { tabId: tabId }, "Input.dispatchKeyEvent",
    { type: "keyDown", key: resolvedKey, modifiers: mods, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode }
  ).then(function () {
    return chrome.debugger.sendCommand(
      { tabId: tabId }, "Input.dispatchKeyEvent",
      { type: "keyUp", key: resolvedKey, modifiers: mods, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode }
    );
  });
};

CDPController.prototype.hover = function (tabId, x, y) {
  return chrome.debugger.sendCommand(
    { tabId: tabId }, "Input.dispatchMouseEvent",
    { type: "mouseMoved", x: x, y: y }
  );
};

// DOM / JS

CDPController.prototype.evaluate = function (tabId, expression) {
  return chrome.debugger.sendCommand(
    { tabId: tabId }, "Runtime.evaluate",
    { expression: expression, returnByValue: true, awaitPromise: true }
  ).then(function (result) {
    if (result.exceptionDetails) {
      var desc = (result.exceptionDetails.exception && result.exceptionDetails.exception.description)
        || result.exceptionDetails.text;
      throw new Error(desc || "JavaScript execution error");
    }
    return result.result && result.result.value;
  });
};

// Event Buffers

CDPController.prototype._handleEvent = function (tabId, method, params) {
  // Notify registered callback (used by background.js for mergeCDPResponse)
  var cb = this._networkCallbacks.get(tabId);
  if (cb) {
    try { cb({ method: method, params: params }); } catch (e) { /* ignore */ }
  }

  if (method === "Network.requestWillBeSent") {
    var buf = this._networkBuffers.get(tabId);
    if (buf) {
      buf.push({
        requestId: params.requestId,
        url: params.request && params.request.url,
        method: params.request && params.request.method,
        type: params.type,
        timestamp: params.timestamp,
        headers: params.request && params.request.headers,
      });
    }
  } else if (method === "Network.responseReceived") {
    var buf2 = this._networkBuffers.get(tabId);
    if (buf2) {
      for (var i = 0; i < buf2.length; i++) {
        if (buf2[i].requestId === params.requestId) {
          buf2[i].statusCode = params.response && params.response.status;
          buf2[i].responseHeaders = params.response && params.response.headers;
          buf2[i].mimeType = params.response && params.response.mimeType;
          break;
        }
      }
    }
  } else if (method === "Runtime.consoleAPICalled") {
    var cBuf = this._consoleBuffers.get(tabId);
    if (cBuf) {
      var argStr = "";
      if (params.args) {
        argStr = params.args.map(function (a) {
          return a.value != null ? a.value : (a.description || "");
        }).join(" ");
      }
      cBuf.push({
        type: params.type,
        args: argStr,
        timestamp: params.timestamp,
      });
    }
  }

  // Notify network callbacks
  if (method && method.indexOf("Network.") === 0) {
    var cb = this._networkCallbacks.get(tabId);
    if (cb) {
      cb({ method: method, params: params });
    }
  }
};

CDPController.prototype.onNetworkEvent = function (tabId, callback) {
  this._networkCallbacks.set(tabId, callback);
};

CDPController.prototype.getNetworkBuffer = function (tabId) {
  return this._networkBuffers.get(tabId) || [];
};

CDPController.prototype.getConsoleBuffer = function (tabId) {
  return this._consoleBuffers.get(tabId) || [];
};

CDPController.prototype.clearBuffer = function (tabId) {
  this._networkBuffers.set(tabId, []);
  this._consoleBuffers.set(tabId, []);
};

// Export for both module and service worker contexts
if (typeof module !== "undefined" && module.exports) {
  module.exports = { CDPController: CDPController, parseModifiers: parseModifiers, KEY_MAP: KEY_MAP };
}
