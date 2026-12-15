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
    '<script src="compat.js"></script>',
    '<script src="kitkat-shims.js"></script>\n<script src="polyfills-kitkat.js"></script>\n<script src="compat.js"></script>',
  );

  out = out.replace('<script src="cq-units.js"></script>\n', '');

  out = out.replace(
    '<script type="module" src="main.js"></script>',
    '<script src="main.bundle.js"></script>',
  );

  return out;
}
