/* global process, console, URL */
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const args=process.argv.slice(2);
const modeArgs=args.filter(x=>x.startsWith('--mode='));
const mode=modeArgs[0]?.slice(7)??'mock';
const dirs=args.filter(x=>x.startsWith('--cassette-dir='));
const record=args.includes('--record'),overwrite=args.includes('--overwrite');
if(!['mock','replay','live'].includes(mode)||modeArgs.length>1||dirs.length>1||args.some(x=>!x.startsWith('--mode=')&&!x.startsWith('--cassette-dir=')&&!['--record','--overwrite'].includes(x))||(mode==='replay'&&record)||(overwrite&&!record)){
 console.error('Usage: npm run test:ai-eval -- --mode=mock|replay|live [--record] [--cassette-dir=PATH] [--overwrite]');process.exit(2);
}
if(mode==='live'&&process.env.EVAL_ALLOW_LIVE!=='1'){console.error('Live gateway disabled. Explicit EVAL_ALLOW_LIVE=1 required.');process.exit(2);}
if(mode==='live'&&(!process.env.EVAL_GATEWAY_URL?.trim()||!process.env.EVAL_GATEWAY_TOKEN?.trim()||!process.env.EVAL_MODEL?.trim())){console.error('Live gateway configuration incomplete.');process.exit(2);}
const directory=path.resolve(root,dirs[0]?.slice(15)||('evidence/ai-evaluation/cassettes/'+(mode==='live'?'live':'mock')));
// Recorded model responses stay in the ignored evidence directory. Never
// implicitly stage or export a live transcript.
const evidence=path.resolve(root,'evidence','ai-evaluation');
const relative=path.relative(evidence,directory);
if(relative.startsWith('..')||path.isAbsolute(relative)||!relative){console.error('Cassette directory must be under evidence/ai-evaluation.');process.exit(2);}
// Reject a redirected cassette location before live requests or writes.
for(let current=directory;;current=path.dirname(current)){
 if(fs.existsSync(current)&&fs.lstatSync(current).isSymbolicLink()){console.error('Symlinked cassette path is not supported.');process.exit(2);}
 if(current===evidence)break;
}
const result=spawnSync(process.execPath,[path.join(root,'node_modules','vitest','vitest.mjs'),'run','tests/unit/DirectorEvaluationPhase3.test.ts','tests/unit/DirectorEvaluationStreaming.test.ts','--maxWorkers=1','--minWorkers=1'],{cwd:root,stdio:'inherit',env:{...process.env,EVAL_PHASE3_RUN:'1',EVAL_PHASE3_MODE:mode,EVAL_PHASE3_RECORD:record?'1':'0',EVAL_PHASE3_OVERWRITE:overwrite?'1':'0',EVAL_PHASE3_CASSETTES:directory}});
if(result.error)throw result.error;
process.exitCode=result.status??1;
