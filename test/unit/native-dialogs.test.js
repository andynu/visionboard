const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const JS_DIR = path.join(__dirname, '../../public/js');

// window.prompt() and window.confirm() draw browser chrome outside the app's
// styling, so naming and confirming go through app-dialog.js. Member calls such
// as appDialog.prompt( do not match.
const NATIVE_DIALOG_CALL = /(?:^|[^.\w$])(?:window\.)?(?:prompt|confirm)\s*\(/;
const COMMENT_LINE = /^\s*(?:\/\/|\/?\*)/;

test('no script in public/js calls window.prompt() or window.confirm()', () => {
  const offenders = [];
  for (const file of fs.readdirSync(JS_DIR).filter((name) => name.endsWith('.js'))) {
    fs.readFileSync(path.join(JS_DIR, file), 'utf8').split('\n').forEach((line, index) => {
      if (!COMMENT_LINE.test(line) && NATIVE_DIALOG_CALL.test(line)) {
        offenders.push(`${file}:${index + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepStrictEqual(offenders, []);
});
