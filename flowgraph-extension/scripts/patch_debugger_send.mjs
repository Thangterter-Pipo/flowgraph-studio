import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const p = resolve(dirname(fileURLToPath(import.meta.url)), '../src/background/service-worker.ts');
const original = readFileSync(p, 'utf8');

// Protect the resilient helper body so we don't recurse.
const START = 'async function debuggerSendCommand(';
const startIdx = original.indexOf(START);
if (startIdx < 0) throw new Error('debuggerSendCommand not found');
const afterStart = original.indexOf('{', startIdx);
let depth = 0;
let endIdx = -1;
for (let i = afterStart; i < original.length; i += 1) {
  const ch = original[i];
  if (ch === '{') depth += 1;
  else if (ch === '}') {
    depth -= 1;
    if (depth === 0) {
      endIdx = i + 1;
      break;
    }
  }
}
if (endIdx < 0) throw new Error('could not find end of debuggerSendCommand');

const head = original.slice(0, startIdx);
const helper = original.slice(startIdx, endIdx);
const tail = original.slice(endIdx);

const before = ((head + tail).match(/chrome\.debugger\.sendCommand/g) || []).length;
const patchedTail = (head + tail).replace(/chrome\.debugger\.sendCommand/g, 'debuggerSendCommand');
// head was included in patchedTail incorrectly — rebuild
const patchedHead = head.replace(/chrome\.debugger\.sendCommand/g, 'debuggerSendCommand');
const patchedRest = tail.replace(/chrome\.debugger\.sendCommand/g, 'debuggerSendCommand');
const out = patchedHead + helper + patchedRest;
const afterChrome = (out.match(/chrome\.debugger\.sendCommand/g) || []).length;
const afterHelperCalls = (out.match(/debuggerSendCommand\(/g) || []).length;
writeFileSync(p, out);
console.log(JSON.stringify({ replacedOutsideHelper: before, chromeLeft: afterChrome, helperCalls: afterHelperCalls }));
