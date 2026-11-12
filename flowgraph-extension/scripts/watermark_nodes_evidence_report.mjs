import {readFile,writeFile,stat} from 'node:fs/promises';
import {createHash}from'node:crypto';
import {spawnSync}from'node:child_process';
import sharp from 'sharp';
const evidenceDir='E:/Flow_veo/evidence';
const files={
  imageInput:evidenceDir+'/gwr-demo-before.webp',
  imageOutput:'C:/Users/thang/Downloads/flowgraph-gemini-watermark-clean.png',
  videoInput:'C:/Users/thang/Downloads/flowgraph-real-ai-video-e2e.mp4',
  videoOutput:'C:/Users/thang/Downloads/flowgraph-video-watermark-clean.mp4',
};
async function info(path){
 const b=await readFile(path);
 return {path,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')};
}
const imageSource=await sharp(files.imageInput).ensureAlpha().raw().toBuffer({resolveWithObject:true});
const imageResult=await sharp(files.imageOutput).ensureAlpha().raw().toBuffer({resolveWithObject:true});
if(imageSource.info.width!==imageResult.info.width || imageSource.info.height!==imageResult.info.height)throw Error('Image resolution changed');
let changedInside=0,changedOutside=0,meanInside=0,meanOutside=0,nInside=0,nOutside=0;
for(let y=0;y<imageSource.info.height;y++)for(let x=0;x<imageSource.info.width;x++){
 const o=(y*imageSource.info.width+x)*4;
 const delta=(Math.abs(imageSource.data[o]-imageResult.data[o])+Math.abs(imageSource.data[o+1]-imageResult.data[o+1])+Math.abs(imageSource.data[o+2]-imageResult.data[o+2]))/3;
 if(x>=imageSource.info.width-150&&y>=imageSource.info.height-150){nInside++;meanInside+=delta;if(delta>5)changedInside++}
 else {nOutside++;meanOutside+=delta;if(delta>5)changedOutside++}
}
const ffprobe=path=>{
 const p=spawnSync('ffprobe',['-v','error','-show_entries','format=duration,size','-show_entries','stream=codec_name,width,height,nb_frames','-of','json',path],{encoding:'utf8'});
 if(p.status!==0)throw Error(p.stderr);
 return JSON.parse(p.stdout);
};
const report={at:new Date().toISOString(),projectId:'9952965e-0f72-465c-be42-1bdf0a383bb7',watermarkLibrary:'@pilio/gemini-watermark-remover@1.0.46',image:{
 sourceMediaId:'image-idb:c9f9ad66-c845-436f-88cf-5b688d35c7dc',
 cleanMediaId:'image-idb:27007cc5-0b5e-4dbb-a749-ae88175fd550',
 source:await info(files.imageInput),output:await info(files.imageOutput),
 dimensions:[imageSource.info.width,imageSource.info.height],
 changedPixelsInside:changedInside,changedPixelsOutside:changedOutside,
 meanAbsDiffInside:Number((meanInside/nInside).toFixed(3)),meanAbsDiffOutside:Number((meanOutside/nOutside).toFixed(3))
},video:{
 sourceMediaId:'stitch-idb:718b521a-5062-45c9-bff7-f3a873b32303',
 cleanMediaId:'stitch-idb:c5944568-4ccc-4994-aea4-1f851332a148',
 source:await info(files.videoInput),output:await info(files.videoOutput),
 sourceProbe:ffprobe(files.videoInput),outputProbe:ffprobe(files.videoOutput)
},caveat:'QC verifies real file processing and preserved streams; pixel-difference analysis does not prove complete visible removal in all content.'};
const path=evidenceDir+'/WATERMARK_NODES_E2E_REPORT.json';
await writeFile(path,JSON.stringify(report,null,2));
console.log(JSON.stringify({path,image:report.image,video:{source:report.video.source,output:report.video.output,videoFrames:report.video.outputProbe.streams.find(x=>x.codec_name==='h264')?.nb_frames,audioPackets:report.video.outputProbe.streams.find(x=>x.codec_name==='aac')?.nb_frames}},null,2));