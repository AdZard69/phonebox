import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformIndexHtmlForKitkat } from '../html-compat.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexSrc = fs.readFileSync(path.resolve(__dirname, '../../../android/app/src/main/assets/www/index.html'), 'utf8');

test('transformIndexHtmlForKitkat wires ES5 bundle, shims, and kitkat-grid.css', () => {
  const out = transformIndexHtmlForKitkat(indexSrc);
  assert.ok(out.includes('<link rel="stylesheet" href="kitkat-grid.css">'));
  assert.ok(out.includes('<script src="kitkat-shims.js"></script>'));
  assert.ok(out.includes('<script src="polyfills-kitkat.js"></script>'));
  assert.ok(out.includes('<script src="locales.bundle.js"></script>'));
  assert.ok(out.includes('<script src="icons.js"></script>'));
  assert.ok(out.includes('<script src="main.bundle.js"></script>'));
  assert.ok(!/<script(?:\s+defer)?\s+src="locale-/.test(out));
  assert.ok(!out.includes('recoverPanel'));
  assert.ok(!out.includes("import('panel:main.js')"));
  assert.ok(!out.includes('window.__pbLocalePacks'));
  assert.ok(out.includes('window.__pbStage="main"'));
  assert.ok(out.includes('window.onerror = function'));
  assert.ok(!out.includes('type="module"'));
  assert.ok(!out.includes('cq-units.js'));
  assert.ok(!out.includes('window.__pbTooOld = true'));
  assert.ok(out.includes('KitKat build: WebView version gate omitted'));
});
