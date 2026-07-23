# browser-test

AI-driven browser testing via Request Monitor extension + CDP.

## Prerequisites
- Same as record-browser

## Available Actions (JSON-RPC via WebSocket ws://localhost:9222)
- `{ "method": "navigate", "params": { "tabId": N, "url": "..." } }` — open URL
- `{ "method": "click", "params": { "tabId": N, "x": 100, "y": 200 } }` — click coordinates
- `{ "method": "type", "params": { "tabId": N, "text": "..." } }` — type text
- `{ "method": "press_key", "params": { "tabId": N, "key": "Enter" } }` — press key
- `{ "method": "screenshot", "params": { "tabId": N, "quality": 60 } }` — screenshot
- `{ "method": "evaluate", "params": { "tabId": N, "expression": "document.title" } }` — run JS
- `{ "method": "get_requests", "params": { "limit": 50 } }` — get recorded requests

## Workflow
1. Connect to relay
2. Navigate to target URL
3. Use screenshots + evaluate to understand page state
4. Execute test steps (click, type, press_key)
5. Verify results via screenshots and evaluate
6. Generate test report with screenshots and assertions

## Assertion Patterns
- Page title: `evaluate("document.title")`
- Element exists: `evaluate("!!document.querySelector('.class')")`
- Element text: `evaluate("document.querySelector('.class').textContent")`
- Request count: `get_requests()` then check length
- Response status: check `statusCode` in recorded requests
