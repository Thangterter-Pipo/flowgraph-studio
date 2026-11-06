import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIAG_DIR = path.resolve(__dirname, '..');

// Read all mmd files
const files = fs.readdirSync(DIAG_DIR).filter(f => f.endsWith('.mmd'));
for (const f of files) {
  const content = fs.readFileSync(path.join(DIAG_DIR, f), 'utf8');
  console.log(`=== ${f} (${content.length} chars) ===`);
  console.log(content.trim());
}
