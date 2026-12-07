import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import Module from 'node:module';

const cwd=process.cwd();
const outputDir=path.resolve(cwd,'../films/ho_may_rung_neon_60s');
const out=path.join(outputDir,'Professional_Film_60s_Workflow.json');
const result=await build({
 entryPoints:[path.resolve(cwd,'src/ui/studio/ProfessionalFilmWorkflow.ts')],
 bundle:true, platform:'node',format:'cjs',
 packages:'external',write:false, logLevel:'error',
});
const compiled=new Module(path.resolve(cwd,'.temporary-film-workflow.cjs'));
compiled.filename=path.resolve(cwd,'.temporary-film-workflow.cjs');
compiled.paths=Module._nodeModulePaths(cwd);
compiled._compile(result.outputFiles[0].text,compiled.filename);
const template=compiled.exports.buildProfessionalFilm60();
const overview={
 title:template.title,
 durationTargetSeconds:60,
 shotCount:6,
 nodes:template.nodes.length,
 edges:template.edges.length,
 assembly: '6 x 10s native-audio clips => videoConcat cut => WebM rough cut',
 warning:'User must inspect shots, continuity, audio and MP4 export separately. Template is not an E2E production pass.',
};
fs.mkdirSync(outputDir,{recursive:true});
fs.writeFileSync(out,JSON.stringify({template,overview},null,2),'utf8');
console.log(JSON.stringify({saved:out,overview},null,2));
