/**
 * Transforms upstream assets/www/index.html for the KitKat (Chromium 30/33) bundle:
 *  - adds kitkat-grid.css
 *  - skips the Chromium 80+ gate & Play Store WebView update banner (cannot update WebView on Android 4.4)
 *  - injects kitkat-shims.js and polyfills-kitkat.js before compat.js
 *  - removes cq-units.js (relies on ResizeObserver + CSS custom properties)
 *  - replaces `<script type="module" src="main.js">` with classic `<script src="main.bundle.js">`
 */
export function transformIndexHtmlForKitkat(html) {
  let out = html;

  out = out.replace(
    '<link rel="stylesheet" href="safe-gfx.css">',
    '<link rel="stylesheet" href="safe-gfx.css">\n<link rel="stylesheet" href="kitkat-grid.css">',
  );

  // Skip the inline WebView version gate / Play Store update prompt on KitKat
  out = out.replace(
    /<script>\s*\(function \(\) \{\s*try \{\s*if \(\/\[\?&\]preview[\s\S]*?\}\)\(\);\s*<\/script>/,
    '<!-- KitKat build: WebView version gate omitted (Chromium 30/33 bundled with OS) -->',
  );

  out = out.replace(
    'window.addEventListener(\'error\', function (e) {',
    'window.onerror = function (msg, src, line, col, err) {\n' +
    '    var detail = err && err.stack ? \'\\n\' + err.stack : \'\';\n' +
    '    window.__pbFail(\'ONERR \' + msg + (src ? \'  \' + String(src).split(\'/\').pop() + \':\' + line : \'\') + detail);\n' +
    '  };\n' +
    '  window.addEventListener(\'error\', function (e) {',
  );

  out = out.replace(
    'window.__pbFail(\'the panel did not finish booting in \' + Math.round((now - bootStart) / 1000) + \'s\\nUA: \' + navigator.userAgent);',
    'window.__pbFail(\'the panel did not finish booting in \' + Math.round((now - bootStart) / 1000) + \'s (stage: \' + (window.__pbStage || \'init\') + \', ready: \' + document.readyState + \')\\nUA: \' + navigator.userAgent);',
  );

  // Remove Chromium 90+ importmap recovery script (#1919) whose ES2020+ syntax fails to parse on Chrome 30
  out = out.replace(
    /<script>\s*\(function \(\) \{\s*if \(!window\.Android[\s\S]*?window\.__pbRecover = recoverPanel;\s*\}\)\(\);\s*<\/script>\n?/,
    '',
  );

  out = out.replace(
    /<script(?:\s+defer)?\s+src="compat\.js"><\/script>/,
    '<script>window.__pbStage="shims";</script>\n<script src="kitkat-shims.js"></script>\n<script>window.__pbStage="polyfills";</script>\n<script src="polyfills-kitkat.js"></script>\n<script>window.__pbStage="locales";</script>\n<script src="compat.js"></script>\n<script src="locales.bundle.js"></script>',
  );

  // Remove dynamic per-language TEXTS/PACKS loader scripts; kitkat-i18n loads locales/<code>.json synchronously
  out = out.replace(
    /<script>\s*\/\/ (?:Per-language packs:|The panel's texts\.)[\s\S]*?<\/script>\n?/,
    '',
  );

  out = out.replace(/<script(?:\s+defer)?\s+src="locale-[^"]+\.js"><\/script>\n?/g, '');

  out = out.replace(/<script(?:\s+defer)?\s+src="cq-units\.js"><\/script>\n?/g, '');

  out = out.replace(
    /<script(?:\s+defer)?\s+src="i18n\.js"><\/script>/,
    '<script>window.__pbStage="i18n";</script>\n<script src="i18n.js"></script>',
  );

  out = out.replace(
    /<script>\s*\/\/ Load the per-language packs[\s\S]*?window\.__pbLocalesReady[\s\S]*?<\/script>\n?/,
    '',
  );

  out = out.replace(
    /<script(?:\s+defer)?\s+src="icons\.js"><\/script>/,
    '<script src="icons.js"></script>',
  );

  out = out.replace(
    '<script type="module" src="main.js"></script>',
    '<script>window.__pbStage="main";</script>\n<script src="main.bundle.js"></script>',
  );

  return out;
}
