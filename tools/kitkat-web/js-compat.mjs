import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import esbuild from 'esbuild';
import babel from '@babel/core';

function compileRegexPattern(sourceWithUnicodeFlag) {
  const res = babel.transformSync(`var _re = ${sourceWithUnicodeFlag};`, {
    babelrc: false,
    configFile: false,
    compact: true,
    presets: [['@babel/preset-env', { targets: { chrome: '30' }, modules: false }]],
  });
  const m = /=\s*\/([\s\S]+)\/[a-z]*\s*;?\s*$/.exec(res.code.trim());
  if (!m) throw new Error(`Failed to downlevel unicode regex: ${sourceWithUnicodeFlag}`);
  return m[1];
}

const EMOJI_SUFFIX_ES5 = compileRegexPattern('/\\uFE0F?(?![\\u{1F3FB}-\\u{1F3FF}\\u200D\\p{M}])/gu');
const MENTION_SUFFIX_ES5 = compileRegexPattern('/(?=$|[^\\p{L}\\p{N}_])/iu');

/**
 * Patches main.js in-memory during bundling so CSS Grid placements also call
 * window.__pbPlaceGridCell(...) when CSS Grid is unsupported (Chromium 30/33),
 * and dynamic RegExp constructors don't pass ES2018 'gu' flags/escapes.
 */
export function patchMainJsForKitkat(source) {
  let out = source.replace(
    /document\.documentElement\.style\.setProperty\('--pb-rows', String\(designed\.rows\)\);/,
    "$& window.__pbDesignRows = designed.rows;",
  );
  out = out.replace(
    /const layout = pageLayout\(p, viewport, designed\);/,
    "$& grid.__pbCols = layout.cols; grid.__pbRows = layout.rows;",
  );
  out = out.replace(
    /const grid = grids\[pi\];/,
    "$& grid.__pbCols = layout.cols; grid.__pbRows = layout.rows;",
  );
  out = out.replace(
    /box\.style\.gridArea\s*=\s*`\$\{at\.y \+ 1\} \/ \$\{at\.x \+ 1\} \/ span \$\{at\.h\} \/ span \$\{at\.w\}`;\s*\n\s*box\.dataset\.wid = w\.id;[^\n]*\n\s*place\(box\);/,
    "$&\n  if (window.__pbPlaceGridCell) {\n    const __pbGrid = box.parentNode || box.parentElement;\n    window.__pbPlaceGridCell(box, at.x, at.y, at.w, at.h, cols || (__pbGrid && __pbGrid.__pbCols) || 12, (__pbGrid && __pbGrid.__pbRows) || window.__pbDesignRows || 6, 3);\n  }",
  );
  out = out.replace(
    /m\.ctx\.box\.style\.gridArea\s*=\s*`\$\{a\.y \+ 1\} \/ \$\{x \+ 1\} \/ span \$\{a\.h\} \/ span \$\{a\.w\}`;/,
    "$&\n    if (window.__pbPlaceGridCell) {\n      const __pbGrid = m.ctx.box.parentNode || m.ctx.box.parentElement;\n      window.__pbPlaceGridCell(m.ctx.box, x, a.y, a.w, a.h, m.ctx.cols || (__pbGrid && __pbGrid.__pbCols) || 12, (__pbGrid && __pbGrid.__pbRows) || window.__pbDesignRows || 6, 3);\n    }",
  );
  out = out.replace(
    /b\.style\.gridArea\s*=\s*`\$\{at\.y \+ 1\} \/ \$\{at\.x \+ 1\} \/ span \$\{at\.h\} \/ span \$\{at\.w\}`;/,
    "const __PB_OV_COL = { clock: '#38bdf8', media: '#fb7185', stat: '#2dd4bf', chart: '#a3e635', meters: '#a78bfa', quotas: '#38bdf8', sessions: '#d97757', github: '#a78bfa', processes: '#f472b6', shortcuts: '#f59e0b', forecast: '#38bdf8', weather: '#fbbf24', pomodoro: '#ef4444', note: '#facc15', worldclock: '#60a5fa', calendar: '#2dd4bf' };\n" +
    "      if (__PB_OV_COL[w.type]) b.style.color = __PB_OV_COL[w.type];\n" +
    "      $&\n" +
    "      if (window.__pbPlaceGridCell) window.__pbPlaceGridCell(b, at.x, at.y, at.w, at.h, g.cols, g.rows);",
  );
  out = out.replace(
    /s\.dataset\.icon\s*=\s*name;/,
    "s.setAttribute('data-icon', name);",
  );
  out = out.replace(
    "')\uFE0F?(?![\\u{1F3FB}-\\u{1F3FF}\\u200D\\p{M}])', 'gu'",
    "')' + " + JSON.stringify(EMOJI_SUFFIX_ES5) + ", 'g'",
  );
  // Match raw escape sequence in main.js source text
  out = out.replace(
    "')\\uFE0F?(?![\\\\u{1F3FB}-\\\\u{1F3FF}\\\\u200D\\\\p{M}])', 'gu'",
    "')' + " + JSON.stringify(EMOJI_SUFFIX_ES5) + ", 'g'",
  );
  // First-run LCD guard: do not auto-enter 2%-backlight night screen until paired config turns night mode on.
  out = out.replace(
    'night: { enabled: true,',
    'night: { enabled: false,',
  );
  // Chromium 30 lacks modern TLS 1.2/1.3 & Let's Encrypt ISRG Root X1 for Open-Meteo HTTPS; use plain HTTP endpoint.
  out = out.replace(
    'export async function safeFetch(url, opts = {}) {\n  try {',
    "export async function safeFetch(url, opts = {}) {\n  if (typeof url === 'string' && /^https:\\/\\/(?:api|air-quality-api|geocoding-api)\\.open-meteo\\.com\\//.test(url)) url = url.replace('https://', 'http://');\n  try {",
  );
  // Suppress incompatible upstream (>0.11.5, minSdk 21+) APK update prompts in KitKat flavor.
  out = out.replace(
    '  const appOld = u ? (mine ? olderVersion(mine, u.latest) : !!u.app) : false;',
    '  const appOld = false;',
  );
  // Give #dots taps more horizontal touch jitter tolerance on Chrome 30 capacitive screens before entering scrub mode.
  out = out.replace(
    '    if (Math.abs(along(e) - scrubFrom.a) <= 10) return;',
    '    if (Math.abs(along(e) - scrubFrom.a) <= 24) return;',
  );
  // Option A (1x canvas + valid Chrome 30 rgba fill instead of 8-digit hex linear gradient that throws SyntaxError).
  out = out.replace(
    '  const dpr = window.devicePixelRatio || 1;',
    '  const dpr = 1;',
  );
  out = out.replace(
    "    const grad = g.createLinearGradient(0, 0, 0, hh);\n    grad.addColorStop(0, s.color + (white ? '18' : '55'));\n    grad.addColorStop(1, s.color + '00');\n    g.fillStyle = grad;",
    "    g.fillStyle = window.__pbColorAlpha ? window.__pbColorAlpha(s.color, white ? 0.1 : 0.30) : s.color;",
  );
  // Skip redundant status bar DOM rebuilds + forced scrollWidth layout reflows when text/limits did not change.
  out = out.replace(
    "  const hadFocus = el.contains(document.activeElement) && document.activeElement.matches('[data-app-update]');",
    "  const __pbKey = [online, via, D.state?.host || '', bat?.textContent || '', waiting, mine, u?.latest || '', u?.agent || '', u?.wifiApk || '', appUpdateNote, el.clientWidth].concat(quotaProviders().map((q) => q.id + ':' + Math.round(q.limits?.[0]?.percent ?? -1))).join('|');\n" +
    "  if (el.__pbStatusKey === __pbKey) return;\n" +
    "  el.__pbStatusKey = __pbKey;\n" +
    "  const hadFocus = el.contains(document.activeElement) && document.activeElement.matches('[data-app-update]');",
  );
  // Single-page rendering + instant swipe navigation + throttled 1s fastTimer on Chromium 30.
  out = out.replace(
    '  return ringOn() && curPage < n ? new Set([(curPage + n - 1) % n, curPage, (curPage + 1) % n]) : new Set([curPage - 1, curPage, curPage + 1]);',
    '  if (window.__pbSinglePage) return new Set([curPage]);\n  return ringOn() && curPage < n ? new Set([(curPage + n - 1) % n, curPage, (curPage + 1) % n]) : new Set([curPage - 1, curPage, curPage + 1]);',
  );
  out = out.replace(
    "export const ringOn = () => cfg.display?.ringPages === true && mainCount >= 3 && scrollBehavior() === 'smooth';",
    "export const ringOn = () => !window.__pbSinglePage && cfg.display?.ringPages === true && mainCount >= 3 && scrollBehavior() === 'smooth';",
  );
  out = out.replace(
    '  if (sub || curPage >= mainCount) instant = true;',
    '  if (sub || curPage >= mainCount || window.__pbSinglePage) instant = true;',
  );
  out = out.replace(
    '    [...pager.children].forEach((sec, n) => sec.classList.toggle(\'sub-on\', n === subOpen));\n    pager.scrollLeft = sub ? 0 : slotOf(i) * pageWidth();',
    '    [...pager.children].forEach((sec, n) => { sec.classList.toggle(\'sub-on\', n === subOpen); sec.classList.toggle(\'pb-active\', !sub && n === i); });\n    if (!window.__pbSinglePage) pager.scrollLeft = sub ? 0 : slotOf(i) * pageWidth(); else window.__pbTargetPage = i;',
  );
  out = out.replace(
    '  const p = subOpen >= 0 ? subOpen : Math.min(mainCount - 1, pageAt(Math.round(pager.scrollLeft / pageWidth())));',
    '  const p = subOpen >= 0 ? subOpen : window.__pbSinglePage ? Math.min(mainCount - 1, Math.max(0, window.__pbTargetPage ?? 0)) : Math.min(mainCount - 1, pageAt(Math.round(pager.scrollLeft / pageWidth())));',
  );
  out = out.replace(
    "    if (ta !== 'auto' && ta !== 'manipulation' && !/pan-(x|left|right)/.test(ta)) return false;",
    "    if (ta && ta !== 'auto' && ta !== 'manipulation' && !/pan-(x|left|right)/.test(ta)) return false;",
  );
  out = out.replace(
    "pager.addEventListener('touchmove', (e) => {\n  if (!swipeTracking || e.touches.length !== 1) return;\n  if (heldDrag()) { swipeTracking = false; return; } // a scrub or a volume drag armed under this finger: no wrap\n  swipeLastX = e.touches[0].clientX; swipeLastY = e.touches[0].clientY;\n}, { passive: true });",
    "pager.addEventListener('touchmove', (e) => {\n" +
    "  if (!swipeTracking || e.touches.length !== 1) return;\n" +
    "  if (heldDrag()) { swipeTracking = false; return; }\n" +
    "  const __tx = e.touches[0].clientX, __ty = e.touches[0].clientY;\n" +
    "  swipeLastX = __tx; swipeLastY = __ty;\n" +
    "  if (window.__pbSinglePage && Math.abs(__tx - swipeStartX) > 6 && Math.abs(__tx - swipeStartX) > Math.abs(__ty - swipeStartY) && e.cancelable) e.preventDefault();\n" +
    "}, window.__pbSinglePage ? { passive: false } : { passive: true });",
  );
  out = out.replace(
    /if \((?:swipeCanTurn\(\) && )?dt < 700 && Math\.abs\(dx\) >= (?:40|swipeMinPx\(\)) && Math\.abs\(dx\) > Math\.abs\(dy\) \* 1\.3\) \{/,
    'if (window.__pbSinglePage && mainCount > 1 && dt < 1200 && Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.25) {\n' +
    '    lastTouch = Date.now();\n' +
    '    goPage((curPage + (dx < 0 ? 1 : mainCount - 1)) % mainCount, true, true);\n' +
    '    return;\n' +
    '  }\n' +
    '  $&',
  );
  out = out.replace(
    '  }, enabled ? E_INK_REFRESH_MS : 250);',
    '  }, enabled ? E_INK_REFRESH_MS : (window.__pbFastMs || 250));',
  );
  // Restore Chrome 30 color support: comma hsl(), semantic weather icon colors, shortcut & ambient colors.
  out = out.replace(
    '  return `hsl(${x} 70% 65%)`;',
    '  return `hsl(${x}, 70%, 65%)`;',
  );
  out = out.replace(
    "export const setAmbient = (rgb) => document.documentElement.style.setProperty('--ambient', (artTint && rgb) || DEFAULT_AMBIENT);",
    "export const setAmbient = (rgb) => {\n" +
    "  const __amb = (artTint && rgb) || DEFAULT_AMBIENT;\n" +
    "  document.documentElement.style.setProperty('--ambient', __amb);\n" +
    "  if (document.body && document.documentElement.classList.contains('pb-no-grid')) {\n" +
    "    document.body.style.backgroundImage = `radial-gradient(circle at 76% 26%, rgba(${__amb}, 0.24), rgba(${__amb}, 0.07) 42%, transparent 70%)`;\n" +
    "    document.querySelectorAll('.w-media .m-app').forEach((n) => { n.style.color = `rgb(${__amb})`; });\n" +
    "  }\n" +
    "};",
  );
  out = out.replace(
    "export function emo(e, cls = '') { const n = emojiIcon(e); return n ? icon(n, cls) : document.createTextNode(e == null ? '' : String(e)); }",
    "const __PB_EMO_COL = { sun: '#fbbf24', 'cloud-sun': '#fbbf24', sunrise: '#fb923c', moon: '#a5b4fc', 'cloud-rain': '#38bdf8', 'cloud-sun-rain': '#38bdf8', droplet: '#38bdf8', 'cloud-lightning': '#f59e0b', snowflake: '#bae6fd', flame: '#fb7185', 'circle-check': '#4ade80', 'circle-x': '#f87171', warn: '#fbbf24', cloudy: '#94a3b8', 'cloud-fog': '#94a3b8', sprout: '#4ade80', zap: '#facc15' };\n" +
    "export function emo(e, cls = '') { const n = emojiIcon(e); if (!n) return document.createTextNode(e == null ? '' : String(e)); const el = icon(n, cls); if (__PB_EMO_COL[n]) el.style.color = __PB_EMO_COL[n]; return el; }",
  );
  out = out.replace(
    /export function keyButton\([^\n]*\)\s*\{/,
    'const __pbApplyKeyColor = (b, icon, colorVal, coverUpload) => {\n' +
    '  const c = colorVal || \'#38bdf8\';\n' +
    '  if (coverUpload) { b.style.borderColor = \'\'; b.style.background = \'\'; if (icon) icon.style.color = \'\'; return; }\n' +
    '  b.style.borderColor = window.__pbColorAlpha ? window.__pbColorAlpha(c, 0.52) : c;\n' +
    '  b.style.background = window.__pbColorAlpha ? window.__pbColorAlpha(c, 0.15) : \'\';\n' +
    '  if (icon) icon.style.color = c;\n' +
    '};\n' +
    '$&',
  );
  out = out.replace(
    "  b.style.setProperty('--k', s.color || '#6b7280');",
    "  b.style.setProperty('--k', s.color || '#6b7280');\n  __pbApplyKeyColor(b, icon, s.color, cover && s.iconUpload === true);",
  );
  out = out.replace(
    "  b.querySelector('.k-label').textContent = s.label;",
    "  __pbApplyKeyColor(b, icon, s.color, cover && s.iconUpload === true);\n  b.querySelector('.k-label').textContent = s.label;",
  );
  return out;
}

export function patchPcJsForKitkat(source) {
  return source.replace(
    "(?=$|[^\\\\p{L}\\\\p{N}_])`, 'iu'",
    "` + " + JSON.stringify(MENTION_SUFFIX_ES5) + ", 'i'",
  );
}

export function patchLyricsJsForKitkat(source) {
  return source.replace(
    "new RegExp(`(?:${SPACELESS.source})+|(?:(?!${SPACELESS.source})[\\\\s\\\\S])+`, 'gu')",
    "new RegExp(`(?:${SPACELESS.source})+|(?:(?!${SPACELESS.source})[\\\\s\\\\S])+`, 'g')",
  );
}

export function patchControlsJsForKitkat(source) {
  return source.replace(
    "input.style.setProperty('--p', (hi > lo ? Math.max(0, Math.min(100, (input.value - lo) / (hi - lo) * 100)) : 0) + '%');",
    "const __pbP = hi > lo ? Math.max(0, Math.min(100, (input.value - lo) / (hi - lo) * 100)) : 0; input.style.setProperty('--p', __pbP + '%'); if (window.__pbSyncRangeFill) window.__pbSyncRangeFill(input, __pbP);",
  );
}

export function patchBasicJsForKitkat(source) {
  let out = source.replace(
    '    box.append(grid);\n    return { update: () => applyToggles(box) };',
    '    if (window.__pbPlaceUniformGrid) window.__pbPlaceUniformGrid(grid, Math.min(cols, list.length), Math.ceil(list.length / cols), 3);\n' +
    '    box.append(grid);\n' +
    '    return { update: () => applyToggles(box) };',
  );
  out = out.replace(
    '        grid.appendChild(e); // keeps the order\n      }',
    '        if (grid.__pbCursor == null) grid.__pbCursor = 0;\n        if (grid.children[grid.__pbCursor] !== e) grid.insertBefore(e, grid.children[grid.__pbCursor] || null);\n        grid.__pbCursor++;\n      }\n      grid.__pbCursor = 0;\n      if (window.__pbPlaceUniformGrid) window.__pbPlaceUniformGrid(grid, cols, rows, 3);',
  );
  out = out.replace(
    "      sum.textContent = box.clientWidth > 380 ? loadPart + t('w.procsSummary', { n: data.total, apps: data.groupCount ?? data.groups.length }) : loadPart + t('w.procsSummaryShort', { n: data.total });",
    "      sum.textContent = loadPart + t('w.procsSummaryShort', { n: data.total });",
  );
  out = out.replace(
    "    const val = h('b', null, '—'), unit = h('small'), sub = h('div', 't-sub', ' ');",
    "    const subBdi = h('bdi', null, ' ');\n    const val = h('b', null, '—'), unit = h('small'), sub = h('div', 't-sub', subBdi);",
  );
  out = out.replace(
    "        val.textContent = v;\n        unit.textContent = u;\n        if (o.metric === 'swap') lbl.textContent = load == null ? tp(m.label) : `${tp(m.label)} (${Math.round(load)}%)`;\n        sub.replaceChildren(h('bdi', null, m.sub?.(s) || ' '));",
    "        if (val.textContent !== v) val.textContent = v;\n        if (unit.textContent !== u) unit.textContent = u;\n        if (o.metric === 'swap') { const nl = load == null ? tp(m.label) : `${tp(m.label)} (${Math.round(load)}%)`; if (lbl.textContent !== nl) lbl.textContent = nl; }\n        const nsub = m.sub?.(s) || ' ';\n        if (subBdi.textContent !== nsub) subBdi.textContent = nsub;",
  );
  // Restore per-widget brand/metric colors where Chrome 30 cannot resolve var(--c) / var(--q) inline
  out = out.replace(
    "    box.append(canvas, lbl, h('div', 't-val', val, unit), sub);",
    "    box.append(canvas, lbl, h('div', 't-val', val, unit), sub);\n    if (window.__pbTintCard) window.__pbTintCard(box, lbl, c);",
  );
  out = out.replace(
    "      theme() { c = color(m.color); box.style.setProperty('--c', c); },",
    "      theme() { c = color(m.color); box.style.setProperty('--c', c); if (window.__pbTintCard) window.__pbTintCard(box, lbl, c); },",
  );
  out = out.replace(
    "    const head = h('div', 's-head', h('span', 's-label', label), h('span', 's-name', ''));\n    const main = h('div', 's-main');\n    const canvas = h('canvas');\n    box.append(head, main, canvas);",
    "    const head = h('div', 's-head', h('span', 's-label', label), h('span', 's-name', ''));\n    const main = h('div', 's-main');\n    const canvas = h('canvas');\n    box.append(head, main, canvas);\n    if (window.__pbTintCard) window.__pbTintCard(box, head.firstChild, color((single || (typeof metrics !== 'undefined' ? metrics : METRICS)[keys[0]]).color));",
  );
  out = out.replace(
    /theme\(\) \{ box\.style\.setProperty\('--c', color\(\(single \|\| (metrics|METRICS)\[keys\[0\]\]\)\.color\)\); \},/,
    "theme() { const __cc = color((single || $1[keys[0]]).color); box.style.setProperty('--c', __cc); if (window.__pbTintCard) window.__pbTintCard(box, head.firstChild, __cc); },",
  );
  out = out.replace(
    "    const meter = (name, txt, pct, c) => {\n      const e = h('div', 'meter', h('div', 'm-row', h('span', null, name), h('span', null, txt)), h('div', 'track', h('i')));\n      e.querySelector('i').style.width = Math.min(100, pct) + '%';\n      if (c) e.style.setProperty('--c', c);\n      return e;\n    };",
    "    if (window.__pbTintCard) window.__pbTintCard(box, head.firstChild, cssVar('--ram'));\n    const meter = (name, txt, pct, c) => {\n      const e = h('div', 'meter', h('div', 'm-row', h('span', null, name), h('span', null, txt)), h('div', 'track', h('i')));\n      const __bar = e.querySelector('i');\n      __bar.style.width = Math.min(100, pct) + '%';\n      __bar.style.background = c || cssVar('--ram');\n      if (c) e.style.setProperty('--c', c);\n      return e;\n    };",
  );
  out = out.replace(
    "meter(dk.name === '/' ? tp('DISK') : dk.name, Math.round((dk.usedGb / dk.totalGb) * 100) + '%', (dk.usedGb / dk.totalGb) * 100, '#94a3b8')",
    "meter(dk.name === '/' ? tp('DISK') : dk.name, Math.round((dk.usedGb / dk.totalGb) * 100) + '%', (dk.usedGb / dk.totalGb) * 100, cssVar('--up'))",
  );
  out = out.replace(
    /const st = Q_STYLE\[baseProviderId\(p\.id\)\] \|\| \{ color: '#94a3b8', logo: '●' \};\n  const card = h\('div', 'q-card' \+ \(limits\.length >= 4 \? ' q-card-compact' : ''\)[^\n]*\);\n  card\.style\.setProperty\('--q', document\.body\.dataset\.theme === 'white' \? st\.light \|\| 'var\(--muted\)' : st\.color\);\n  if \(flex\) card\.style\.flex = flex;/,
    "$&\n  const __qCol = document.body.dataset.theme === 'white' ? st.light || '#94a3b8' : st.color;\n  card.style.setProperty('--q', __qCol);\n  if (window.__pbTintCard) window.__pbTintCard(card, null, __qCol);",
  );
  out = out.replace(
    "  card.appendChild(h('div', 'q-head', h('span', 'q-logo', st.logo), h('span', 'q-name', p.name), h('span', 'q-plan', p.id === 'ollama' ? quotaText(p.plan) : p.plan),\n    p.updatedAt ? h('span', 'q-upd', fmtDur(clockNow() - p.updatedAt) + ' ago') : null));",
    "  const __qHead = h('div', 'q-head', h('span', 'q-logo', st.logo), h('span', 'q-name', p.name), h('span', 'q-plan', p.id === 'ollama' ? quotaText(p.plan) : p.plan),\n    p.updatedAt ? h('span', 'q-upd', fmtDur(clockNow() - p.updatedAt) + ' ago') : null);\n  __qHead.firstChild.style.color = __qCol;\n  const __qPlan = __qHead.querySelector('.q-plan');\n  if (__qPlan) {\n    __qPlan.style.color = __qCol;\n    if (window.__pbColorAlpha) __qPlan.style.background = window.__pbColorAlpha(__qCol, 0.16);\n  }\n  card.appendChild(__qHead);",
  );
  out = out.replace(
    '    dial.innerHTML = ringSvg(shownPct, pacePos); // numbers only',
    "    dial.innerHTML = ringSvg(shownPct, pacePos); // numbers only\n    const __fg = dial.querySelector('.fg');\n    if (__fg) __fg.style.stroke = (l.percent >= 95 || l.severity === 'critical') ? '#ef4444' : (l.percent >= 80 || l.severity === 'warning') ? '#f59e0b' : __qCol;",
  );
  out = out.replace(
    "      if (!data) return;\n      if (!data.groups.length) { sum.textContent = ''; grid.replaceChildren(h('div', 'empty', t('w.measuring'))); return; }",
    "      if (!data) return;\n      if (grid.__pbTouchUntil > Date.now()) return;\n      if (!data.groups.length) { sum.textContent = ''; grid.replaceChildren(h('div', 'empty', t('w.measuring'))); return; }",
  );
  out = out.replace(
    "    box.style.setProperty('--c', '#f472b6');\n    box.append(h('div', 'p-head', h('span', 's-label', t('w.processes')), sum, seg), grid);",
    "    box.style.setProperty('--c', '#f472b6');\n    const __pHead = h('div', 'p-head', h('span', 's-label', t('w.processes')), sum, seg);\n    __pHead.firstChild.style.color = '#f472b6';\n    if (grid.addEventListener) {\n      grid.addEventListener('touchstart', () => { grid.__pbTouchUntil = Date.now() + 900; }, true);\n      const __pClr = () => { grid.__pbTouchUntil = 0; };\n      grid.addEventListener('touchend', __pClr, true);\n      grid.addEventListener('touchcancel', __pClr, true);\n    }\n    box.append(__pHead, grid);",
  );
  // Media vertical thumbnail stacking + aspect-ratio fit without Chrome 30 squishing
  out = out.replace(
    "    img.addEventListener('load', () => { if (!artKey) return; img.classList.add('on'); setArtColor(averageColor(img), img); });",
    "    if (window.__pbFitMediaLayout) { window.__pbFitMediaLayout(box, img); setTimeout(() => window.__pbFitMediaLayout(box, img), 60); }\n" +
    "    img.addEventListener('load', () => { if (!artKey) return; img.classList.add('on'); if (window.__pbFitMediaLayout) window.__pbFitMediaLayout(box, img); setArtColor(averageColor(img), img); });",
  );
  out = out.replace(
    /img\.classList\.remove\('on'\);/g,
    "$& if (window.__pbFitMediaLayout) window.__pbFitMediaLayout(box, img);",
  );
  out = out.replace(
    "const paintVol = (v) => { vol.style.setProperty('--p', v + '%'); q('.vol-val').textContent = v; };",
    "const paintVol = (v) => { vol.style.setProperty('--p', v + '%'); if (window.__pbSyncRangeFill) window.__pbSyncRangeFill(vol, v); q('.vol-val').textContent = v; };",
  );
  // Sessions & GitHub & Calendar & Pomodoro color tinting + WorldClock Chrome 30 hour12 compatibility
  out = out.replace(
    "    box.style.setProperty('--c', '#d97757');",
    "    box.style.setProperty('--c', '#d97757');\n    if (window.__pbTintCard) window.__pbTintCard(box, head.firstChild, '#d97757');",
  );
  out = out.replace(
    "    box.append(h('div', 'w-head', h('span', 's-label', 'GitHub'), user, bell),",
    "    const __ghHead = h('div', 'w-head', h('span', 's-label', 'GitHub'), user, bell);\n    if (window.__pbTintCard) window.__pbTintCard(box, __ghHead.firstChild, '#a78bfa');\n    box.append(__ghHead,",
  );
  out = out.replace(
    "try { fmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); } catch (_) {}",
    "try { fmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); } catch (_) {}",
  );
  out = out.replace(
    "        box.replaceChildren(h('div', 'w-title', prev, name, next,\n          h('span', 'w-sub', tp('Week ') + weekNumber(now, firstDay))), grid);",
    "        const __calTitle = h('div', 'w-title', prev, name, next, h('span', 'w-sub', tp('Week ') + weekNumber(now, firstDay)));\n" +
    "        if (window.__pbTintCard) window.__pbTintCard(box, __calTitle.querySelector('.cal-month'), '#2dd4bf');\n" +
    "        box.replaceChildren(__calTitle, grid);",
  );
  out = out.replace(
    "      box.classList.toggle('brk', kind !== 'focus');\n      box.classList.toggle('long', kind === 'long');\n      box.classList.toggle('run', !!st.endsAt);",
    "      box.classList.toggle('brk', kind !== 'focus');\n      box.classList.toggle('long', kind === 'long');\n      box.classList.toggle('run', !!st.endsAt);\n      if (window.__pbTintCard) window.__pbTintCard(box, phase, kind === 'long' ? '#38bdf8' : kind === 'focus' ? '#ef4444' : '#22c55e');",
  );
  // Full-screen Clock-only scaling, clean centering, hidden seconds, and minute-only DOM writes
  out = out.replace(
    "W.clock = {\n  bare: true, needs: ['tick', 'state', 'weather', 'quotas', 'work'],\n  create(box, { o }) {",
    "W.clock = {\n  bare: true, needs: ['tick', 'state', 'weather', 'quotas', 'work'],\n  create(box, { o, at, w }) {",
  );
  out = out.replace(
    "    box.classList.toggle('no-colon-blink', o.blinkColon === false);",
    "    const __pbClockOnly = !status && !date && !wx;\n" +
    "    const __pbClockHero = !!((w && w.w >= 9 && w.h >= 5) || (at && at.w >= 9 && at.h >= 5));\n" +
    "    box.classList.toggle('no-colon-blink', o.blinkColon === false);\n" +
    "    box.classList.toggle('pb-clock-only', __pbClockOnly);\n" +
    "    box.classList.toggle('pb-clock-hero', __pbClockHero);\n" +
    "    if (__pbClockOnly && __pbClockHero && window.__pbMountFlipClock) window.__pbMountFlipClock(box);",
  );
  out = out.replace(
    "          mm.textContent = pad(now.getMinutes());",
    "          setText(mm, pad(now.getMinutes()));\n" +
    "          if (__pbClockOnly && __pbClockHero && window.__pbUpdateFlipClock) window.__pbUpdateFlipClock(box, hh.textContent, mm.textContent, ap.textContent);",
  );
  return out;
}

/**
 * Transpiles JS source down to Chromium 30 / ES5 syntax.
 */
export function transpileToChrome30(code, filename) {
  const res = babel.transformSync(code, {
    filename,
    sourceType: 'script',
    babelrc: false,
    configFile: false,
    compact: true,
    assumptions: {
      setSpreadProperties: true,
      iterableIsArray: false,
    },
    presets: [
      ['@babel/preset-env', {
        targets: { chrome: '30' },
        modules: false,
        loose: true,
      }],
    ],
  });
  return res.code;
}

export async function buildKitkatJs(wwwSrcDir, outDir, runtimeDir) {
  fs.mkdirSync(outDir, { recursive: true });

  // 1. Copy ES5 DOM shims directly
  fs.copyFileSync(path.join(runtimeDir, 'kitkat-shims.js'), path.join(outDir, 'kitkat-shims.js'));

  // 2. Bundle polyfills (core-js, regenerator-runtime, whatwg-fetch, URLSearchParams)
  const polyRes = await esbuild.build({
    entryPoints: [path.join(runtimeDir, 'polyfills.js')],
    bundle: true,
    write: false,
    format: 'iife',
    target: ['es5'],
    minify: true,
  });
  fs.writeFileSync(path.join(outDir, 'polyfills-kitkat.js'), polyRes.outputFiles[0].text, 'utf8');

  // 3. Bundle ES-module graph starting at main.js, then Babel-transpile to Chrome 30
  const mainEntry = path.resolve(wwwSrcDir, 'main.js');
  const pcEntry = path.resolve(wwwSrcDir, 'widgets', 'pc.js');
  const basicEntry = path.resolve(wwwSrcDir, 'widgets', 'basic.js');
  const lyricsEntry = path.resolve(wwwSrcDir, 'widgets', 'lyrics.js');
  const controlsEntry = path.resolve(wwwSrcDir, 'widgets', 'controls.js');
  const mainBundleRes = await esbuild.build({
    entryPoints: [mainEntry],
    bundle: true,
    write: false,
    format: 'iife',
    target: ['es2018'],
    plugins: [{
      name: 'kitkat-main-patch',
      setup(build) {
        build.onLoad({ filter: /[\\/]main\.js$/ }, async (args) => {
          if (path.resolve(args.path) !== mainEntry) return null;
          const raw = await fs.promises.readFile(args.path, 'utf8');
          return { contents: patchMainJsForKitkat(raw), loader: 'js' };
        });
        build.onLoad({ filter: /[\\/]widgets[\\/]pc\.js$/ }, async (args) => {
          if (path.resolve(args.path) !== pcEntry) return null;
          const raw = await fs.promises.readFile(args.path, 'utf8');
          return { contents: patchPcJsForKitkat(raw), loader: 'js' };
        });
        build.onLoad({ filter: /[\\/]widgets[\\/]basic\.js$/ }, async (args) => {
          if (path.resolve(args.path) !== basicEntry) return null;
          const raw = await fs.promises.readFile(args.path, 'utf8');
          return { contents: patchBasicJsForKitkat(raw), loader: 'js' };
        });
        build.onLoad({ filter: /[\\/]widgets[\\/]lyrics\.js$/ }, async (args) => {
          if (path.resolve(args.path) !== lyricsEntry) return null;
          const raw = await fs.promises.readFile(args.path, 'utf8');
          return { contents: patchLyricsJsForKitkat(raw), loader: 'js' };
        });
        build.onLoad({ filter: /[\\/]widgets[\\/]controls\.js$/ }, async (args) => {
          if (path.resolve(args.path) !== controlsEntry) return null;
          const raw = await fs.promises.readFile(args.path, 'utf8');
          return { contents: patchControlsJsForKitkat(raw), loader: 'js' };
        });
      },
    }],
  });
  const mainEs5 = transpileToChrome30(mainBundleRes.outputFiles[0].text, 'main.bundle.js');
  fs.writeFileSync(path.join(outDir, 'main.bundle.js'), mainEs5, 'utf8');

  // 4. Resolve all locale-*.js packs + i18n.js at build time: inline only 'en' for instant cold boot
  // and emit per-language JSON packs under locales/<code>.json for lazy synchronous loading when needed.
  const indexHtml = fs.readFileSync(path.join(wwwSrcDir, 'index.html'), 'utf8');
  const localeScripts = [];
  const seenLocales = new Set();
  for (const m of indexHtml.matchAll(/<script(?:\s+defer)?\s+src="(locale-[^"]+\.js)"><\/script>|['"](locale-[^'"]+\.js)['"]/g)) {
    const file = m[1] || m[2];
    if (!file || seenLocales.has(file)) continue;
    seenLocales.add(file);
    localeScripts.push(file);
  }
  const i18nCtx = {
    window: null,
    self: null,
    globalThis: null,
    document: { documentElement: {} },
    navigator: { languages: ['en'], language: 'en' },
    localStorage: { getItem: () => null, setItem() {} },
    console,
  };
  i18nCtx.window = i18nCtx;
  i18nCtx.self = i18nCtx;
  i18nCtx.globalThis = i18nCtx;
  vm.createContext(i18nCtx);
  for (const name of localeScripts) {
    const raw = fs.readFileSync(path.join(wwwSrcDir, name), 'utf8');
    vm.runInContext(raw, i18nCtx, { filename: name });
  }
  const i18nRaw = fs.readFileSync(path.join(wwwSrcDir, 'i18n.js'), 'utf8');
  vm.runInContext(i18nRaw, i18nCtx, { filename: 'i18n.js' });

  const resolvedI18n = i18nCtx.window.PhoneBoxI18n;
  const languages = [...resolvedI18n.LANGUAGES].map((l) => ({ ...l }));
  const localesDir = path.join(outDir, 'locales');
  fs.mkdirSync(localesDir, { recursive: true });
  for (const lang of languages) {
    const code = lang.code;
    if (code === 'en') continue;
    const pack = {
      strings: resolvedI18n.STRINGS[code] || {},
      catalog: resolvedI18n.CATALOG[code] || {},
      panel: resolvedI18n.PANEL[code] || {},
    };
    fs.writeFileSync(path.join(localesDir, `${code}.json`), JSON.stringify(pack), 'utf8');
  }
  const enBundle = {
    languages,
    locales: {
      en: {
        strings: resolvedI18n.STRINGS.en || {},
        catalog: resolvedI18n.CATALOG.en || {},
        panel: resolvedI18n.PANEL.en || {},
      },
    },
  };
  const enLiteral = JSON.stringify(JSON.stringify(enBundle)).replace(/</g, '\\u003c');
  fs.writeFileSync(path.join(outDir, 'locales.bundle.js'), `window.PhoneBoxLocaleData=JSON.parse(${enLiteral});\n`, 'utf8');
  fs.copyFileSync(path.join(runtimeDir, 'kitkat-i18n.js'), path.join(outDir, 'i18n.js'));

  // 5. Transpile remaining standalone classic scripts loaded by index.html (compat.js, icons.js)
  for (const m of indexHtml.matchAll(/<script(?:\s+defer)?\s+src="([^"]+\.js)"><\/script>/g)) {
    const name = m[1];
    if (name.startsWith('locale-') || name === 'main.js' || name === 'i18n.js' || name === 'cq-units.js') {
      continue;
    }
    const raw = fs.readFileSync(path.join(wwwSrcDir, name), 'utf8');
    const transpiled = transpileToChrome30(raw, name);
    fs.writeFileSync(path.join(outDir, name), transpiled, 'utf8');
  }
}
