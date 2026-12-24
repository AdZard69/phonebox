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
    /box\.style\.gridArea\s*=\s*`\$\{at\.y \+ 1\} \/ \$\{at\.x \+ 1\} \/ span \$\{at\.h\} \/ span \$\{at\.w\}`;/,
    "$&\n      if (window.__pbPlaceGridCell) window.__pbPlaceGridCell(box, at.x, at.y, at.w, at.h, layout.cols, layout.rows, 3);",
  );
  out = out.replace(
    /b\.style\.gridArea\s*=\s*`\$\{at\.y \+ 1\} \/ \$\{at\.x \+ 1\} \/ span \$\{at\.h\} \/ span \$\{at\.w\}`;/,
    "$&\n      if (window.__pbPlaceGridCell) window.__pbPlaceGridCell(b, at.x, at.y, at.w, at.h, g.cols, g.rows);",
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
    "    g.fillStyle = window.__pbColorAlpha ? window.__pbColorAlpha(s.color, white ? 0.1 : 0.22) : s.color;",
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
    '  if (dt < 700 && Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {',
    '  if (window.__pbSinglePage && mainCount > 1 && dt < 1200 && Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.25) {\n' +
    '    lastTouch = Date.now();\n' +
    '    goPage((curPage + (dx < 0 ? 1 : mainCount - 1)) % mainCount, true, true);\n' +
    '    return;\n' +
    '  }\n' +
    '  if (dt < 700 && Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {',
  );
  out = out.replace(
    '  }, enabled ? E_INK_REFRESH_MS : 250);',
    '  }, enabled ? E_INK_REFRESH_MS : (window.__pbFastMs || 250));',
  );
  return out;
}

export function patchPcJsForKitkat(source) {
  return source.replace(
    "(?=$|[^\\\\p{L}\\\\p{N}_])`, 'iu'",
    "` + " + JSON.stringify(MENTION_SUFFIX_ES5) + ", 'i'",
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
    '        grid.appendChild(e); // keeps the order\n      }\n      if (window.__pbPlaceUniformGrid) window.__pbPlaceUniformGrid(grid, cols, rows, 3);',
  );
  out = out.replace(
    "    const val = h('b', null, '—'), unit = h('small'), sub = h('div', 't-sub', ' ');",
    "    const subBdi = h('bdi', null, ' ');\n    const val = h('b', null, '—'), unit = h('small'), sub = h('div', 't-sub', subBdi);",
  );
  out = out.replace(
    "        val.textContent = v;\n        unit.textContent = u;\n        if (o.metric === 'swap') lbl.textContent = load == null ? tp(m.label) : `${tp(m.label)} (${Math.round(load)}%)`;\n        sub.replaceChildren(h('bdi', null, m.sub?.(s) || ' '));",
    "        if (val.textContent !== v) val.textContent = v;\n        if (unit.textContent !== u) unit.textContent = u;\n        if (o.metric === 'swap') { const nl = load == null ? tp(m.label) : `${tp(m.label)} (${Math.round(load)}%)`; if (lbl.textContent !== nl) lbl.textContent = nl; }\n        const nsub = m.sub?.(s) || ' ';\n        if (subBdi.textContent !== nsub) subBdi.textContent = nsub;",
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
      },
    }],
  });
  const mainEs5 = transpileToChrome30(mainBundleRes.outputFiles[0].text, 'main.bundle.js');
  fs.writeFileSync(path.join(outDir, 'main.bundle.js'), mainEs5, 'utf8');

  // 4. Resolve all locale-*.js packs + i18n.js at build time: inline only 'en' for instant cold boot
  // and emit per-language JSON packs under locales/<code>.json for lazy synchronous loading when needed.
  const indexHtml = fs.readFileSync(path.join(wwwSrcDir, 'index.html'), 'utf8');
  const localeScripts = [...indexHtml.matchAll(/<script src="(locale-[^"]+\.js)"><\/script>/g)].map((m) => m[1]);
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

  // 5. Transpile remaining standalone classic scripts (compat.js, icons.js)
  const entries = fs.readdirSync(wwwSrcDir);
  for (const name of entries) {
    if (!name.endsWith('.js')) continue;
    if (name.startsWith('locale-') || name === 'main.js' || name === 'i18n.js' || name === 'grid.js' ||
        name === 'registry.js' || name === 'appearance.js' || name === 'battery-reminder.js' ||
        name === 'browser.js' || name === 'theme-depth.js' || name === 'tones.js' || name === 'cq-units.js') {
      continue;
    }
    const raw = fs.readFileSync(path.join(wwwSrcDir, name), 'utf8');
    const transpiled = transpileToChrome30(raw, name);
    fs.writeFileSync(path.join(outDir, name), transpiled, 'utf8');
  }
}
