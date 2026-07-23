# record-browser

Record browser interactions and generate optimized Playwright scripts.

## Prerequisites
- Node.js installed
- Relay running: `node relay.js` (from the request-monitor-extension directory)
- Chrome with Request Monitor extension loaded

## Workflow
1. Ask user to start the relay (`node relay.js`) if not running
2. Connect to relay WebSocket at ws://localhost:9222
3. Send `attach` command for the target tab
4. Tell user: "Recording started. Operate the browser now. Say 'stop recording' when done."
5. Poll `get_requests` periodically to collect recordings
6. On "stop recording": send `detach`, collect final data
7. Analyze recordings and generate optimized Playwright script
8. Present script to user with explanations

## Tool Commands (JSON-RPC via WebSocket)
- `{ "method": "attach", "params": { "tabId": N } }` — start CDP recording
- `{ "method": "detach", "params": { "tabId": N } }` — stop recording
- `{ "method": "get_requests", "params": { "limit": 100 } }` — get recorded requests
- `{ "method": "screenshot", "params": { "tabId": N } }` — capture current state

## Script Generation Priority
1. Semantic locators: `page.getByRole("button", { name: "..." })`
2. CSS selectors: `page.locator("#id")`
3. Text fallback: `page.getByText("...")`
