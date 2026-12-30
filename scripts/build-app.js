// Baut www/ für die App: die Website unverändert, dazu die Bibliotheken als Dateien statt aus dem Netz (jsDelivr)
// und app/native.js. Die Website selbst braucht diesen Schritt nicht.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const path = (p) => new URL(p, root);
const read = (p) => readFile(path(p), 'utf8');
const { version } = JSON.parse(await read('package.json'));

await rm(path('www'), { recursive: true, force: true });
await mkdir(path('www/vendor'), { recursive: true });
for (const p of ['index.html', 'css', 'js', 'icons']) await cp(path(p), path(`www/${p}`), { recursive: true });

const bundle = (options) => build({ bundle: true, minify: true, target: 'es2022', absWorkingDir: fileURLToPath(root), logLevel: 'warning', ...options });

/** Ersetzt in einer Datei die jsDelivr-Adresse durch die mitgelieferte Datei – nur, wenn die Version übereinstimmt. */
async function useLocal(file, pkg, urlPath, local) {
  const installed = JSON.parse(await read(`node_modules/${pkg}/package.json`)).version;
  const url = `https://cdn.jsdelivr.net/npm/${pkg}@${installed}/${urlPath}`;
  const text = await read(`www/${file}`);
  if (!text.includes(url)) throw new Error(`${file}: ${url} nicht gefunden. Version in package.json und ${file} müssen gleich sein.`);
  await writeFile(path(`www/${file}`), text.replaceAll(url, local));
}

await cp(path('node_modules/leaflet/dist/leaflet.js'), path('www/vendor/leaflet.js'));
await cp(path('node_modules/leaflet/dist/leaflet.css'), path('www/vendor/leaflet.css'));
await cp(path('node_modules/leaflet/dist/images'), path('www/vendor/images'), { recursive: true });
await useLocal('index.html', 'leaflet', 'dist/leaflet.css', 'vendor/leaflet.css');
await useLocal('index.html', 'leaflet', 'dist/leaflet.js', 'vendor/leaflet.js');
await cp(path('node_modules/protomaps-leaflet/dist/protomaps-leaflet.js'), path('www/vendor/protomaps-leaflet.js'));
await useLocal('index.html', 'protomaps-leaflet', 'dist/protomaps-leaflet.js', 'vendor/protomaps-leaflet.js');

for (const [file, pkg, out] of [['js/cloud.js', '@supabase/supabase-js', 'supabase.js'], ['js/qr.js', 'qrcode-generator', 'qrcode.js']]) {
  await bundle({ entryPoints: [pkg], format: 'esm', outfile: `www/vendor/${out}` });
  await useLocal(file, pkg, '+esm', `../vendor/${out}`);
}

await cp(path('app/veraltet.html'), path('www/veraltet.html'));
const liveTest = String(process.env.LIVE === '1');
await writeFile(path('www/fahrt.html'), (await read('app/fahrt.html')).replace('__LIVE_TEST__', liveTest));
await bundle({ entryPoints: ['app/native.js'], format: 'iife', outfile: 'www/native.js', define: { __APP_VERSION__: JSON.stringify(version), __LIVE_TEST__: liveTest } });
const main = '<script type="module" src="js/main.js"></script>';
const html = await read('www/index.html');
if (!html.includes(main)) throw new Error('index.html: js/main.js nicht gefunden');
await writeFile(path('www/index.html'), html.replace(main, `<script src="native.js" defer></script>\n  ${main}`));

console.log(`www/ für App-Version ${version} gebaut`);
