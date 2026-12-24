import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildKitkatJs, patchBasicJsForKitkat, patchMainJsForKitkat, transpileToChrome30 } from '../js-compat.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const wwwSrc = path.resolve(__dirname, '../../../android/app/src/main/assets/www');
const runtimeDir = path.resolve(__dirname, '../runtime');

test('patchMainJsForKitkat injects grid cell fallback in layout and overview', () => {
  const sample = `
    night: { enabled: true, start: '00:30' },
    box.style.gridArea = \`\${at.y + 1} / \${at.x + 1} / span \${at.h} / span \${at.w}\`;
    b.style.gridArea = \`\${at.y + 1} / \${at.x + 1} / span \${at.h} / span \${at.w}\`;
  `;
  const patched = patchMainJsForKitkat(sample);
  assert.match(patched, /__pbPlaceGridCell\(box, at\.x, at\.y, at\.w, at\.h, layout\.cols, layout\.rows, 3\)/);
  assert.match(patched, /__pbPlaceGridCell\(b, at\.x, at\.y, at\.w, at\.h, g\.cols, g\.rows\)/);
  assert.match(patched, /night: \{ enabled: false,/);
});

test('patchBasicJsForKitkat lays out shortcuts and processes uniform grids', () => {
  const sample = `
    box.append(grid);
    return { update: () => applyToggles(box) };
        grid.appendChild(e); // keeps the order
      }
  `;
  const patched = patchBasicJsForKitkat(sample);
  assert.match(patched, /__pbPlaceUniformGrid\(grid, Math\.min\(cols, list\.length\), Math\.ceil\(list\.length \/ cols\), 3\)/);
  assert.match(patched, /__pbPlaceUniformGrid\(grid, cols, rows, 3\)/);
});

test('transpileToChrome30 strips arrow functions, optional chaining, and const/let', () => {
  const es5 = transpileToChrome30('const f = (x) => x?.a ?? 1;', 'sample.js');
  assert.ok(!es5.includes('=>'));
  assert.ok(!es5.includes('?.'));
  assert.ok(!es5.includes('??'));
  assert.ok(!/\bconst\b/.test(es5));
});

test('transpileToChrome30 preserves non-array iterable spreads such as Set', () => {
  const es5 = transpileToChrome30('const items = [...new Set([1, 2])];', 'spread.js');
  assert.ok(!es5.includes('[].concat('), 'Set spread must not compile to [].concat(set)');
  assert.match(es5, /_toConsumableArray/);
});

test('buildKitkatJs bundles real main.js and transpiles standalone scripts cleanly', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-kitkat-js-'));
  try {
    await buildKitkatJs(wwwSrc, out, runtimeDir);
    const bundle = fs.readFileSync(path.join(out, 'main.bundle.js'), 'utf8');
    assert.ok(bundle.length > 50_000);
    assert.ok(bundle.includes('__pbPlaceGridCell'));
    assert.ok(!/\bexport\s+/.test(bundle));
    assert.ok(!/new RegExp\([^;]*['"][guisvdy]*u[guisvdy]*['"]\)/.test(bundle), 'main.bundle.js must not construct RegExp with u flag');
    assert.ok(fs.existsSync(path.join(out, 'polyfills-kitkat.js')));
    assert.ok(fs.existsSync(path.join(out, 'locales.bundle.js')));
    assert.ok(fs.existsSync(path.join(out, 'i18n.js')));
    assert.ok(fs.existsSync(path.join(out, 'icons.js')));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
