import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import Module from 'node:module';
const cwd=process.cwd();
const output=path.resolve(cwd,'../films/com_chien_trung_40s');
fs.mkdirSync(output,{recursive:true});
const es=await build({entryPoints:[path.resolve(cwd,'src/ui/studio/CookingShortsWorkflow.ts')],
 bundle:true,platform:'node',format:'cjs',packages:'external',write:false,logLevel:'error'});
const mod=new Module(path.resolve(cwd,'.cooking-workflow.cjs'));
mod.filename=path.resolve(cwd,'.cooking-workflow.cjs');
mod.paths=Module._nodeModulePaths(cwd);
mod._compile(es.outputFiles[0].text,mod.filename);
const spec=mod.exports.EGG_FRIED_RICE_SHORTS;
const workflow=mod.exports.buildCookingShortsWorkflow(spec);
const secs=spec.stages.reduce((s,x)=>s+x.seconds,0);
const stages=spec.stages.map((s,i)=>({
 index:i+1,id:s.id,title:s.title,
 start:spec.stages.slice(0,i).reduce((sum,x)=>sum+x.seconds,0),
 durationSeconds:s.seconds, generatedDurationSeconds:10,
 onScreenText:s.onScreenText,spokenGuide:s.spokenGuide,
 outputFile:'stage_'+String(i+1).padStart(2,'0')+'_'+s.id+'.mp4',
}));
const manifest={title:spec.title,slug:spec.slug,aspectRatio:'9:16',targetSeconds:secs,
 generation:{model:'Omni 1.1 Flash',clips:stages.length,secondsEach:10,estimatedCreditsFromLocalRegistry:15*stages.length},
 ingredients:spec.ingredients,stages,acceptance:{
 minClips:stages.length,portrait:true,requireAudio:true,requireValidMedia:true,
 expectedFinalSeconds:secs,subtitles:true,masterFormat:'mp4'
}};
fs.writeFileSync(path.join(output,'CookingShorts_Workflow.json'),JSON.stringify({template:workflow,manifest},null,2));
fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify(manifest,null,2));
console.log(JSON.stringify({workflowNodes:workflow.nodes.length,edges:workflow.edges.length,duration:secs,stages,output},null,2));
