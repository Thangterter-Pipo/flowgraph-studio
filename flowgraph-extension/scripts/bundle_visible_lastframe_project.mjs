import {build} from 'esbuild';
import {writeFileSync} from 'node:fs';
const result=await build({entryPoints:['tests/browser/visible_lastframe_project_workflow.ts'],bundle:true,write:false,format:'iife',platform:'browser',target:'chrome110',logLevel:'silent',define:{'process.env.NODE_ENV':'"production"'}});
writeFileSync('tests/ui-audit/visible_lastframe_harness.js',result.outputFiles[0].text);
console.log('HARNESS_READY',result.outputFiles[0].text.length);