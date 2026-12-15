import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const kitkatWww = path.resolve(__dirname, '../../../android/app/src/kitkat/assets/www');

test('every generated KitKat JS file parses and validates as ES5-compatible', () => {
  assert.ok(fs.existsSync(kitkatWww), 'run npm run build first');
  const jsFiles = fs.readdirSync(kitkatWww).filter((f) => f.endsWith('.js'));
  assert.ok(jsFiles.includes('main.bundle.js'));
  assert.ok(jsFiles.includes('polyfills-kitkat.js'));
  assert.ok(jsFiles.includes('kitkat-shims.js'));

  for (const file of jsFiles) {
    const code = fs.readFileSync(path.join(kitkatWww, file), 'utf8');
    // esbuild with target: 'es5' fails immediately if any syntax cannot be represented in ES5 without lowering
    const res = esbuild.transformSync(code, { loader: 'js', target: 'es5' });
    assert.ok(res.code.length > 0, `${file} produced empty output`);
  }
});
