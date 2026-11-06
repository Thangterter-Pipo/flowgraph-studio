import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const swPath = resolve(root, 'dist/background/service-worker.js');
const sw = readFileSync(swPath, 'utf8');
console.log('SW_BYTES', sw.length);
console.log(sw.slice(0, 800));
console.log('---imports---');
const imports = [...sw.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
for (const rel of imports) {
  const abs = resolve(root, 'dist/background', rel);
  console.log(rel, '->', existsSync(abs) || existsSync(abs + '.js') ? 'OK' : 'MISSING');
}
console.log('---dist/background---');
console.log(readdirSync(resolve(root, 'dist/background')).join('\n'));
console.log('content script', existsSync(resolve(root, 'dist/content/flow-content-script.js')));
