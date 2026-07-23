/**
 * relay.js integration tests
 * Covers: command routing (Claude -> Extension -> response), local ping handling,
 *         NO_EXTENSION error, EXTENSION_DISCONNECTED error, timeout
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { WebSocket } from "ws";
import { createRelay } from "../../relay.js";

let relay;
let usedPorts;

// Find two free ports by starting servers on port 0
async function allocatePorts() {
  return new Promise(function (resolve) {
    var net = require("net");
    var server1 = net.createServer();
    server1.listen(0, function () {
      var p1 = server1.address().port;
      server1.close(function () {
        var server2 = net.createServer();
        server2.listen(0, function () {
          var p2 = server2.address().port;
          server2.close(function () {
            resolve([p1, p2]);
          });
        });
      });
    });
  });
}

// Helper: connect a WebSocket client, return { ws, messages }
function connectClient(port) {
  return new Promise(function (resolve, reject) {
    var ws = new WebSocket("ws://127.0.0.1:" + port);
    var messages = [];
    ws.on("message", function (data) {
      messages.push(JSON.parse(data.toString()));
    });
    ws.on("open", function () {
      resolve({ ws: ws, messages: messages });
    });
    ws.on("error", function (err) {
      reject(err);
    });
  });
}

// Helper: wait for a message matching a predicate (up to timeout ms)
function waitForMessage(client, predicate, timeout) {
  timeout = timeout || 2000;
  return new Promise(function (resolve, reject) {
    // Check already-received messages
    for (var i = 0; i < client.messages.length; i++) {
      if (predicate(client.messages[i])) {
        return resolve(client.messages[i]);
      }
    }
    var timer;
    var handler = function (data) {
      var msg = JSON.parse(data.toString());
      if (predicate(msg)) {
        clearTimeout(timer);
        client.ws.removeListener("message", handler);
        resolve(msg);
      }
    };
    client.ws.on("message", handler);
    timer = setTimeout(function () {
      client.ws.removeListener("message", handler);
      reject(new Error("waitForMessage timed out"));
    }, timeout);
  });
}

beforeEach(async function () {
  usedPorts = await allocatePorts();
  relay = createRelay({
    claudePort: usedPorts[0],
    extPort: usedPorts[1],
    commandTimeout: 500 // short timeout for tests
  });
});

afterEach(async function () {
  if (relay) relay.close();
  // Give servers time to fully close
  await new Promise(function (resolve) { setTimeout(resolve, 100); });
});

describe("relay command routing", function () {
  it("routes command from Claude to Extension and response back", async function () {
    var claude = await connectClient(usedPorts[0]);
    var ext = await connectClient(usedPorts[1]);

    // Claude sends command
    claude.ws.send(JSON.stringify({ id: 1, method: "screenshot", params: { tabId: 42 } }));

    // Extension receives it
    var extReceived = await waitForMessage(ext, function (m) { return m.id === 1; });
    expect(extReceived.method).toBe("screenshot");
    expect(extReceived.params).toEqual({ tabId: 42 });

    // Extension sends response
    ext.ws.send(JSON.stringify({ id: 1, result: { screenshot: "base64data" } }));

    // Claude receives response
    var claudeResponse = await waitForMessage(claude, function (m) { return m.id === 1 && m.result; });
    expect(claudeResponse.result).toEqual({ screenshot: "base64data" });

    claude.ws.close();
    ext.ws.close();
  });

  it("routes error response from Extension back to Claude", async function () {
    var claude = await connectClient(usedPorts[0]);
    var ext = await connectClient(usedPorts[1]);

    claude.ws.send(JSON.stringify({ id: 2, method: "click", params: { x: 10, y: 20 } }));

    await waitForMessage(ext, function (m) { return m.id === 2; });

    ext.ws.send(JSON.stringify({ id: 2, error: { code: "TAB_NOT_FOUND", message: "Tab 42 not found" } }));

    var resp = await waitForMessage(claude, function (m) { return m.id === 2 && m.error; });
    expect(resp.error.code).toBe("TAB_NOT_FOUND");
    expect(resp.error.message).toBe("Tab 42 not found");

    claude.ws.close();
    ext.ws.close();
  });
});

describe("relay ping handling", function () {
  it("handles ping locally without forwarding to extension", async function () {
    var claude = await connectClient(usedPorts[0]);
    var ext = await connectClient(usedPorts[1]);

    claude.ws.send(JSON.stringify({ id: 10, method: "ping" }));

    // Claude receives pong
    var resp = await waitForMessage(claude, function (m) { return m.id === 10; });
    expect(resp.result).toEqual({ pong: true });

    // Extension should NOT receive the ping (no message with id 10)
    // Give a moment to ensure no message arrives
    await new Promise(function (r) { setTimeout(r, 200); });
    var extGotPing = ext.messages.some(function (m) { return m.id === 10; });
    expect(extGotPing).toBe(false);

    claude.ws.close();
    ext.ws.close();
  });
});

describe("relay NO_EXTENSION error", function () {
  it("returns NO_EXTENSION error when no extension is connected", async function () {
    var claude = await connectClient(usedPorts[0]);
    // No extension connected

    claude.ws.send(JSON.stringify({ id: 5, method: "screenshot" }));

    var resp = await waitForMessage(claude, function (m) { return m.id === 5 && m.error; });
    expect(resp.error.code).toBe("NO_EXTENSION");

    claude.ws.close();
  });
});

describe("relay EXTENSION_DISCONNECTED error", function () {
  it("fails pending requests when extension disconnects", async function () {
    var claude = await connectClient(usedPorts[0]);
    var ext = await connectClient(usedPorts[1]);

    // Claude sends command
    claude.ws.send(JSON.stringify({ id: 7, method: "evaluate", params: { expression: "1+1" } }));

    // Wait for extension to receive it
    await waitForMessage(ext, function (m) { return m.id === 7; });

    // Extension disconnects without responding
    ext.ws.close();

    // Claude should receive disconnection error
    var resp = await waitForMessage(claude, function (m) { return m.id === 7 && m.error; });
    expect(resp.error.code).toBe("EXTENSION_DISCONNECTED");

    claude.ws.close();
  });
});

describe("relay timeout", function () {
  it("returns TIMEOUT error when extension does not respond", async function () {
    var claude = await connectClient(usedPorts[0]);
    var ext = await connectClient(usedPorts[1]);

    // Claude sends command but extension ignores it (no response)
    claude.ws.send(JSON.stringify({ id: 9, method: "screenshot" }));

    // Wait for extension to receive it
    await waitForMessage(ext, function (m) { return m.id === 9; });

    // Don't send a response — wait for timeout (500ms set in beforeEach)
    var resp = await waitForMessage(claude, function (m) { return m.id === 9 && m.error; }, 2000);
    expect(resp.error.code).toBe("TIMEOUT");

    claude.ws.close();
    ext.ws.close();
  });
});
