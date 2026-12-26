import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildKitkatJs } from './js-compat.mjs';
import { buildKitkatCss } from './css-compat.mjs';
import { transformIndexHtmlForKitkat } from './html-compat.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const wwwSrcDir = path.join(repoRoot, 'android/app/src/main/assets/www');
const outDir = path.join(repoRoot, 'android/app/src/kitkat/assets/www');
const runtimeDir = path.join(__dirname, 'runtime');

export async function buildAll(src = wwwSrcDir, dest = outDir) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });

  await buildKitkatJs(src, dest, runtimeDir);
  buildKitkatCss(src, dest, runtimeDir);

  // Copy static assets (fonts, icons, manifest, storage-move.html) so WebViewAssetLoader never hits 404/null streams
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === 'index.html' || entry.name.endsWith('.js') || entry.name.endsWith('.css')) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'widgets') fs.cpSync(from, to, { recursive: true });
    } else {
      fs.copyFileSync(from, to);
    }
  }

  const indexRaw = fs.readFileSync(path.join(src, 'index.html'), 'utf8');
  fs.writeFileSync(path.join(dest, 'index.html'), transformIndexHtmlForKitkat(indexRaw), 'utf8');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildAll()
    .then(() => console.log(`Built KitKat web assets -> ${path.relative(repoRoot, outDir)}`))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
