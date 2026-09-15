const { test } = require('node:test');
const assert = require('node:assert');
const config = require('../../src-tauri/tauri.conf.json');

// fetch() is governed by connect-src, falling back to default-src when absent.
function connectSources(csp) {
  const directive = csp['connect-src'] ?? csp['default-src'] ?? '';
  return directive.split(/\s+/).filter(Boolean);
}

// Tauri invokes commands by fetching ipc://localhost (Linux, macOS) or
// http://ipc.localhost (Windows). A CSP that blocks both still works through
// the slower postMessage fallback, but logs a warning and an unhandled
// rejection for every call made before the fallback engages.
test('CSP lets the webview fetch the Tauri IPC custom protocol', () => {
  const sources = connectSources(config.app.security.csp);
  assert.ok(sources.includes('ipc:'), `connect sources lack ipc: (${sources.join(' ')})`);
  assert.ok(
    sources.includes('http://ipc.localhost'),
    `connect sources lack http://ipc.localhost (${sources.join(' ')})`
  );
});
