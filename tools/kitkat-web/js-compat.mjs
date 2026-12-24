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

  // 4. Pre-merge all locale-*.js packs in exact index.html order into one fast JSON.parse payload
  const indexHtml = fs.readFileSync(path.join(wwwSrcDir, 'index.html'), 'utf8');
  const localeScripts = [...indexHtml.matchAll(/<script src="(locale-[^"]+\.js)"><\/script>/g)].map((m) => m[1]);
  const localeCtx = { window: null, self: null, globalThis: null, console };
  localeCtx.window = localeCtx;
  localeCtx.self = localeCtx;
  localeCtx.globalThis = localeCtx;
  vm.createContext(localeCtx);
  for (const name of localeScripts) {
    const raw = fs.readFileSync(path.join(wwwSrcDir, name), 'utf8');
    vm.runInContext(raw, localeCtx, { filename: name });
  }
  const mergedJson = JSON.stringify(localeCtx.window.PhoneBoxLocaleData || {});
  const mergedLiteral = JSON.stringify(mergedJson).replace(/</g, '\\u003c');
  fs.writeFileSync(path.join(outDir, 'locales.bundle.js'), `window.PhoneBoxLocaleData=JSON.parse(${mergedLiteral});\n`, 'utf8');

  // 5. Transpile standalone classic scripts (compat.js, i18n.js, icons.js)
  const entries = fs.readdirSync(wwwSrcDir);
  for (const name of entries) {
    if (!name.endsWith('.js')) continue;
    if (name.startsWith('locale-') || name === 'main.js' || name === 'grid.js' || name === 'registry.js' ||
        name === 'appearance.js' || name === 'battery-reminder.js' || name === 'browser.js' ||
        name === 'theme-depth.js' || name === 'tones.js' || name === 'cq-units.js') {
      continue;
    }
    const raw = fs.readFileSync(path.join(wwwSrcDir, name), 'utf8');
    const transpiled = transpileToChrome30(raw, name);
    fs.writeFileSync(path.join(outDir, name), transpiled, 'utf8');
  }
}
