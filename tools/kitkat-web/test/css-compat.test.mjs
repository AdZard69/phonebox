import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildKitkatCss, collectRootVars, convertHexAlphaToRgba, downlevelSelector, resolveCssVars, transformCssForKitkat } from '../css-compat.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const wwwSrc = path.resolve(__dirname, '../../../android/app/src/main/assets/www');
const runtimeDir = path.resolve(__dirname, '../runtime');

test('convertHexAlphaToRgba rewrites 8-digit and 4-digit hex colors', () => {
  assert.equal(convertHexAlphaToRgba('background:#ffffff00;border:#f008'), 'background:rgba(255,255,255,0);border:rgba(255,0,0,0.533)');
});

test('resolveCssVars recursively resolves custom properties and fallbacks', () => {
  const vars = { '--card-rgb': '255, 255, 255', '--card-alpha': '.045', '--card': 'rgba(var(--card-rgb), var(--card-alpha))' };
  assert.equal(resolveCssVars('var(--card)', vars), 'rgba(255, 255, 255, .045)');
  assert.equal(resolveCssVars('var(--missing, #123)', vars), '#123');
});

test('downlevelSelector expands :is() and multi-selector :not()', () => {
  assert.equal(downlevelSelector('.w:is(.a, .b):not(.c, .d)'), '.w.a:not(.c):not(.d), .w.b:not(.c):not(.d)');
  assert.equal(downlevelSelector('body .w :is(button:not(.k-cover), select)'), 'body .w button:not(.k-cover), body .w select');
});

test('transformCssForKitkat adds -webkit- prefixes, resolves clamp/env, and adds flex gap fallback', () => {
  const vars = collectRootVars(':root { --bg: #06080b; --line: rgba(255,255,255,.08); }');
  const out = transformCssForKitkat('.card { display: flex; flex-direction: column; gap: 8px; padding: max(10px, env(safe-area-inset-top)); background: var(--bg); border-radius: clamp(10px, 7cqmin, 20px); transform: scale(1); }', vars);
  assert.ok(out.includes('-webkit-flex'));
  assert.ok(out.includes('-webkit-transform: scale(1)'));
  assert.ok(out.includes('background: #06080b'));
  assert.ok(out.includes('border-radius: 15px'));
  assert.ok(out.includes('padding: 10px'));
  assert.ok(out.includes('.card > * + *'));
  assert.ok(out.includes('margin-top: 8px'));

  const fbOut = transformCssForKitkat('.q-pct { font-size: 24px; font-size: max(12px, calc(min(100cqw, 100cqh) * .21)); } @supports (font-size: 1cqh) { .clock { font-size: calc(.6 * 12cqh); } } @supports not (height: 1cqh) { .art-wrap { width: 120px; height: 120px; } }', vars);
  assert.match(fbOut, /font-size:\s*24px/);
  assert.ok(!fbOut.includes('12px'));
  assert.ok(!fbOut.includes('@supports'));
  assert.match(fbOut, /\.art-wrap\s*\{\s*width:\s*120px;\s*height:\s*120px;/);
});

test('buildKitkatCss converts all panel stylesheets and copies kitkat-grid.css', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-kitkat-css-'));
  try {
    buildKitkatCss(wwwSrc, out, runtimeDir);
    const style = fs.readFileSync(path.join(out, 'style.css'), 'utf8');
    const controls = fs.readFileSync(path.join(out, 'controls.css'), 'utf8');
    const appearance = fs.readFileSync(path.join(out, 'appearance.css'), 'utf8');
    const styleNoComments = style.replace(/\/\*[\s\S]*?\*\//g, '');
    const appearanceNoComments = appearance.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!controls.includes('#ffffff08'));
    assert.ok(!controls.includes('clamp('));
    assert.ok(!styleNoComments.includes('clamp('));
    assert.ok(!appearanceNoComments.includes(':is('));
    assert.ok(style.includes('-webkit-flex'));
    assert.ok(fs.existsSync(path.join(out, 'widgets/numpad/widget.css')));
    assert.ok(fs.existsSync(path.join(out, 'kitkat-grid.css')));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
