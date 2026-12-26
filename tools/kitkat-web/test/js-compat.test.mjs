import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildKitkatJs, patchBasicJsForKitkat, patchControlsJsForKitkat, patchLyricsJsForKitkat, patchMainJsForKitkat, transpileToChrome30 } from '../js-compat.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const wwwSrc = path.resolve(__dirname, '../../../android/app/src/main/assets/www');
const runtimeDir = path.resolve(__dirname, '../runtime');

test('patchMainJsForKitkat injects grid cell fallback in layout, reflow, and overview', () => {
  const sample = `
    night: { enabled: true, start: '00:30' },
    document.documentElement.style.setProperty('--pb-rows', String(designed.rows));
    const layout = pageLayout(p, viewport, designed);
    const grid = grids[pi];
    box.style.gridArea = \`\${at.y + 1} / \${at.x + 1} / span \${at.h} / span \${at.w}\`;
    box.dataset.wid = w.id;
    place(box);
    m.ctx.box.style.gridArea = \`\${a.y + 1} / \${x + 1} / span \${a.h} / span \${a.w}\`;
    b.style.gridArea = \`\${at.y + 1} / \${at.x + 1} / span \${at.h} / span \${at.w}\`;
  `;
  const patched = patchMainJsForKitkat(sample);
  assert.match(patched, /window\.__pbDesignRows = designed\.rows;/);
  assert.match(patched, /grid\.__pbCols = layout\.cols; grid\.__pbRows = layout\.rows;/);
  assert.match(patched, /__pbPlaceGridCell\(box, at\.x, at\.y, at\.w, at\.h,/);
  assert.match(patched, /__pbPlaceGridCell\(m\.ctx\.box, x, a\.y, a\.w, a\.h,/);
  assert.match(patched, /__pbPlaceGridCell\(b, at\.x, at\.y, at\.w, at\.h, g\.cols, g\.rows\)/);
  assert.match(patched, /night: \{ enabled: false,/);
});

test('patchMainJsForKitkat enables 1x solid-fill charts, single-page switching, and throttled timers', () => {
  const sample = `
    const dpr = window.devicePixelRatio || 1;
    const grad = g.createLinearGradient(0, 0, 0, hh);
    grad.addColorStop(0, s.color + (white ? '18' : '55'));
    grad.addColorStop(1, s.color + '00');
    g.fillStyle = grad;
    return ringOn() && curPage < n ? new Set([(curPage + n - 1) % n, curPage, (curPage + 1) % n]) : new Set([curPage - 1, curPage, curPage + 1]);
    if (sub || curPage >= mainCount) instant = true;
    [...pager.children].forEach((sec, n) => sec.classList.toggle('sub-on', n === subOpen));
    pager.scrollLeft = sub ? 0 : slotOf(i) * pageWidth();
    const p = subOpen >= 0 ? subOpen : Math.min(mainCount - 1, pageAt(Math.round(pager.scrollLeft / pageWidth())));
    if (ta !== 'auto' && ta !== 'manipulation' && !/pan-(x|left|right)/.test(ta)) return false;
    if (dt < 700 && Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
    }, enabled ? E_INK_REFRESH_MS : 250);
export async function safeFetch(url, opts = {}) {
  try {
    const appOld = u ? (mine ? olderVersion(mine, u.latest) : !!u.app) : false;
    if (Math.abs(along(e) - scrubFrom.a) <= 10) return;
    return \`hsl(\${x} 70% 65%)\`;
  export const setAmbient = (rgb) => document.documentElement.style.setProperty('--ambient', (artTint && rgb) || DEFAULT_AMBIENT);
  export function emo(e, cls = '') { const n = emojiIcon(e); return n ? icon(n, cls) : document.createTextNode(e == null ? '' : String(e)); }
  export function keyButton(s, { cover = false, label = true } = {}) {
    b.style.setProperty('--k', s.color || '#6b7280');
    b.querySelector('.k-label').textContent = s.label;
  `;
  const patched = patchMainJsForKitkat(sample);
  assert.match(patched, /const dpr = 1;/);
  assert.ok(!patched.includes('createLinearGradient'));
  assert.match(patched, /__pbColorAlpha/);
  assert.match(patched, /if \(window\.__pbSinglePage\) return new Set\(\[curPage\]\)/);
  assert.match(patched, /pb-active/);
  assert.match(patched, /if \(ta && ta !== 'auto'/);
  assert.match(patched, /window\.__pbFastMs \|\| 250/);
  assert.match(patched, /open-meteo.*http:\/\//s);
  assert.match(patched, /const appOld = false;/);
  assert.match(patched, /<= 24/);
  assert.match(patched, /hsl\(\$\{x\}, 70%, 65%\)/);
  assert.match(patched, /__pbApplyKeyColor/);
  assert.match(patched, /__PB_EMO_COL/);
});

test('patchBasicJsForKitkat lays out shortcuts and processes uniform grids', () => {
  const sample = `
    box.append(grid);
    return { update: () => applyToggles(box) };
        grid.appendChild(e); // keeps the order
      }
    const val = h('b', null, '—'), unit = h('small'), sub = h('div', 't-sub', ' ');
        val.textContent = v;
        unit.textContent = u;
        if (o.metric === 'swap') lbl.textContent = load == null ? tp(m.label) : \`\${tp(m.label)} (\${Math.round(load)}%)\`;
        sub.replaceChildren(h('bdi', null, m.sub?.(s) || ' '));
  `;
  const patched = patchBasicJsForKitkat(sample);
  assert.match(patched, /__pbPlaceUniformGrid\(grid, Math\.min\(cols, list\.length\), Math\.ceil\(list\.length \/ cols\), 3\)/);
  assert.match(patched, /__pbPlaceUniformGrid\(grid, cols, rows, 3\)/);
  assert.match(patched, /subBdi\.textContent !== nsub/);
  assert.ok(!patched.includes('sub.replaceChildren'));

  const extra = patchBasicJsForKitkat(`
    img.addEventListener('load', () => { if (!artKey) return; img.classList.add('on'); setArtColor(averageColor(img), img); });
  const st = Q_STYLE[baseProviderId(p.id)] || { color: '#94a3b8', logo: '●' };
  const card = h('div', 'q-card' + (limits.length >= 4 ? ' q-card-compact' : ''));
  card.style.setProperty('--q', document.body.dataset.theme === 'white' ? st.light || 'var(--muted)' : st.color);
  if (flex) card.style.flex = flex;
  card.appendChild(h('div', 'q-head', h('span', 'q-logo', st.logo), h('span', 'q-name', p.name), h('span', 'q-plan', p.id === 'ollama' ? quotaText(p.plan) : p.plan),
    p.updatedAt ? h('span', 'q-upd', fmtDur(clockNow() - p.updatedAt) + ' ago') : null));
    dial.innerHTML = ringSvg(shownPct, pacePos); // numbers only
    try { fmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); } catch (_) {}
      box.classList.toggle('brk', kind !== 'focus');
      box.classList.toggle('long', kind === 'long');
      box.classList.toggle('run', !!st.endsAt);
  `);
  assert.match(extra, /__pbFitMediaLayout/);
  assert.match(extra, /__qCol/);
  assert.match(extra, /__qPlan/);
  assert.match(extra, /__fg\.style\.stroke/);
  assert.match(extra, /hour12: false/);
  assert.match(extra, /__pbTintCard\(box, phase,/);

  const lyrics = patchLyricsJsForKitkat("part.match(new RegExp(`(?:${SPACELESS.source})+|(?:(?!${SPACELESS.source})[\\\\s\\\\S])+`, 'gu'))");
  assert.ok(!lyrics.includes("'gu'"));
  assert.match(lyrics, /`, 'g'\)/);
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
    assert.match(bundle, /(var|function)\s+__pbApplyKeyColor\b/, 'main.bundle.js must define __pbApplyKeyColor before calling it');
    assert.match(bundle, /window\.__pbSinglePage\s*&&\s*mainCount\s*>\s*1/, 'main.bundle.js must inject Chrome 30 single-page swipe turn');
    assert.match(bundle, /window\.__pbSinglePage\s*&&\s*Math\.abs\([^)]*swipeStartX\)\s*>\s*6/, 'main.bundle.js must prevent native Chromium 30 touchcancel on horizontal swipe');
    assert.ok(!/\bexport\s+/.test(bundle));
    assert.ok(!/new RegExp\([^;]*['"][guisvdy]*u[guisvdy]*['"]\)/.test(bundle), 'main.bundle.js must not construct RegExp with u flag');
    assert.match(bundle, /var\s+__qCol\b/, 'main.bundle.js must define __qCol when patching quotaCard');
    assert.ok(bundle.includes('__qHead') && bundle.includes('__qPlan.style.color'), 'main.bundle.js must patch quotaCard header colors');
    assert.match(bundle, /__pbTintCard\(box,\s*head\d*\s*\?\s*head\d*\.firstChild\s*:\s*null/, 'main.bundle.js must wire W.chart card tint with optional header guard');
    assert.ok(bundle.includes('__pbSyncRangeFill'), 'main.bundle.js must wire __pbSyncRangeFill for range sliders');
    assert.ok(bundle.includes('__pbMountFlipClock') && bundle.includes('__pbUpdateFlipClock'), 'main.bundle.js must wire split-flap flip clock helper');
    assert.ok(bundle.includes('pb-clock-only'), 'main.bundle.js must mark dedicated Clock-only widgets');
    assert.ok(!bundle.includes('PB_TS') && !bundle.includes('PB_END') && !bundle.includes('PB_DIAG'), 'main.bundle.js must not ship temporary swipe debug logs');
    assert.ok(!bundle.includes('METRICS[keys[0]]') || bundle.includes('typeof metrics'), 'main.bundle.js must not call raw METRICS[keys[0]] in W.chart');
    assert.ok(patchControlsJsForKitkat("input.style.setProperty('--p', (hi > lo ? Math.max(0, Math.min(100, (input.value - lo) / (hi - lo) * 100)) : 0) + '%');").includes('__pbSyncRangeFill'));
    assert.ok(fs.existsSync(path.join(out, 'polyfills-kitkat.js')));
    assert.ok(fs.existsSync(path.join(out, 'locales.bundle.js')));
    assert.ok(fs.readFileSync(path.join(out, 'locales.bundle.js'), 'utf8').length < 400_000, 'locales.bundle.js should inline only English for fast KitKat startup');
    assert.ok(fs.existsSync(path.join(out, 'locales', 'tr.json')));
    assert.ok(fs.existsSync(path.join(out, 'i18n.js')));
    assert.ok(fs.existsSync(path.join(out, 'icons.js')));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
