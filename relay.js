// relay.js — Dual-port WebSocket relay
// Usage: node relay.js [--claude-port 9222] [--ext-port 9223]

const { WebSocketServer } = require("ws");

function createRelay(opts) {
  opts = opts || {};
  const claudePort = opts.claudePort || 9222;
  const extPort = opts.extPort || 9223;
  const commandTimeout = opts.commandTimeout || 30000;

  let extensionWs = null;
  let claudeWs = null;
  const pendingRequests = new Map(); // id -> { timer }

  // ── Extension side (port 9223) ──────────────────────
  var wssExt = new WebSocketServer({ port: extPort, host: "127.0.0.1" });
  wssExt.on("connection", function (ws) {
    extensionWs = ws;

    ws.on("message", function (data) {
      var msg;
      try { msg = JSON.parse(data); } catch (e) { return; }

      // Response from extension -> forward to Claude (only if pending request exists)
      if (typeof msg.id === "number") {
        var entry = pendingRequests.get(msg.id);
        if (!entry) return; // Drop unsolicited responses
        clearTimeout(entry.timer);
        pendingRequests.delete(msg.id);
        if (claudeWs && claudeWs.readyState === 1) {
          claudeWs.send(JSON.stringify(msg));
        }
      }
    });

    ws.on("close", function () {
      extensionWs = null;
      // Fail all pending requests
      var entries = Array.from(pendingRequests.entries());
      pendingRequests.clear();
      for (var i = 0; i < entries.length; i++) {
        var id = entries[i][0];
        var req = entries[i][1];
        clearTimeout(req.timer);
        if (claudeWs && claudeWs.readyState === 1) {
          claudeWs.send(JSON.stringify({
            id: id,
            error: { code: "EXTENSION_DISCONNECTED", message: "Extension disconnected" }
          }));
        }
      }
    });
  });

  // ── Claude side (port 9222) ─────────────────────────
  var wssClaude = new WebSocketServer({ port: claudePort, host: "127.0.0.1" });
  wssClaude.on("connection", function (ws) {
    claudeWs = ws;

    ws.on("message", function (data) {
      var msg;
      try { msg = JSON.parse(data); } catch (e) { return; }

      // Handle ping locally
      if (msg.method === "ping") {
        ws.send(JSON.stringify({ id: msg.id, result: { pong: true } }));
        return;
      }

      // No extension connected
      if (!extensionWs || extensionWs.readyState !== 1) {
        ws.send(JSON.stringify({
          id: msg.id,
          error: { code: "NO_EXTENSION", message: "No extension connected. Open Chrome with the Request Monitor extension." }
        }));
        return;
      }

      // Timeout after commandTimeout ms
      var capturedId = msg.id;
      var timer = setTimeout(function () {
        pendingRequests.delete(capturedId);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({
            id: capturedId,
            error: { code: "TIMEOUT", message: "Extension did not respond" }
          }));
        }
      }, commandTimeout);
      pendingRequests.set(capturedId, { timer: timer });

      // Forward to extension
      extensionWs.send(JSON.stringify(msg));
    });

    ws.on("close", function () {
      claudeWs = null;
    });
  });

  return {
    claudeServer: wssClaude,
    extServer: wssExt,
    close: function () {
      // Terminate all connected clients so wss.close() doesn't hang
      wssClaude.clients.forEach(function (c) { c.terminate(); });
      wssExt.clients.forEach(function (c) { c.terminate(); });
      wssClaude.close();
      wssExt.close();
    }
  };
}

// Run as standalone if executed directly
if (require.main === module) {
  var args = process.argv;
  function getArg(name, fallback) {
    var idx = args.indexOf(name);
    return idx >= 0 && idx + 1 < args.length ? parseInt(args[idx + 1]) : fallback;
  }
  var claudePort = getArg("--claude-port", 9222);
  var extPort = getArg("--ext-port", 9223);

  createRelay({ claudePort: claudePort, extPort: extPort });
  console.log("[Relay] Claude-side WebSocket on ws://localhost:" + claudePort);
  console.log("[Relay] Extension-side WebSocket on ws://localhost:" + extPort);
  console.log("[Relay] Waiting for connections...");
}

module.exports = { createRelay };
