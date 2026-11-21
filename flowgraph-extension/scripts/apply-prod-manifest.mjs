// Applies public/manifest.prod.json to dist/manifest.json and removes manifest.prod.json from dist/.
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const prodSrc = resolve(root, 'public', 'manifest.prod.json');
const distManifest = resolve(root, 'dist', 'manifest.json');
const distProdCopy = resolve(root, 'dist', 'manifest.prod.json');

if (!existsSync(prodSrc)) {
  console.error('[build:prod] Missing public/manifest.prod.json');
  process.exit(1);
}
if (!existsSync(resolve(root, 'dist'))) {
  console.error('[build:prod] dist/ directory not found. Run npm run build first.');
  process.exit(1);
}

copyFileSync(prodSrc, distManifest);
if (existsSync(distProdCopy)) {
  rmSync(distProdCopy, { force: true });
}
console.log('[build:prod] Applied public/manifest.prod.json -> dist/manifest.json');
