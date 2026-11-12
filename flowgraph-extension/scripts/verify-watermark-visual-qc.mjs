import { spawnSync } from 'node:child_process';
import { writeFile, readFile } from 'node:fs/promises';
import sharp from 'sharp';

const root = 'E:/Flow_veo/evidence';
const rawFrame = (file) => {
  const r = spawnSync('ffmpeg', ['-v','error','-ss','1','-i',file,'-frames:v','1','-f','image2pipe','-vcodec','png','pipe:1'], {maxBuffer:50*1024*1024});
  if (r.status!==0) throw Error('ffmpeg failed: '+String(r.stderr));
  return r.stdout;
};
const decode = async (input) => {
  const x=await sharp(input).removeAlpha().raw().toBuffer({resolveWithObject:true});
  return x;
};
const compare = async (source, output, logoSize) => {
  const a=await decode(source), b=await decode(output);
  if(a.info.width!==b.info.width||a.info.height!==b.info.height)throw Error('mismatched dimensions');
  const {width,height,channels}=a.info;
  let sumIn=0,countIn=0,sumOut=0,countOut=0,changedIn=0,changedOut=0;
  const x0=width-logoSize-30, y0=height-logoSize-30;
  for(let y=0;y<height;y++) for(let x=0;x<width;x++){
    const logoZone=x>=x0&&y>=y0;
    const idx=(y*width+x)*channels;
    const delta=(Math.abs(a.data[idx]-b.data[idx])+Math.abs(a.data[idx+1]-b.data[idx+1])+Math.abs(a.data[idx+2]-b.data[idx+2]))/3;
    if(logoZone){sumIn+=delta;countIn++;if(delta>5)changedIn++}
    else {sumOut+=delta;countOut++;if(delta>5)changedOut++}
  }
  return {dimensions:[width,height],region:[x0,y0,width,height],meanAbsDifferenceInRegion:Math.round(sumIn/countIn*100)/100,meanAbsDifferenceOutside:Math.round(sumOut/countOut*100)/100,regionRatio:Math.round((sumIn/countIn)/(sumOut/countOut||1e-6)*100)/100,changedPixelsRegion:changedIn,changedPixelsOutside:changedOut};
};
const before=rawFrame('C:/Users/thang/Downloads/flowgraph-real-ai-video-e2e.mp4');
const after=rawFrame('C:/Users/thang/Downloads/flowgraph-real-ai-video-e2e_gwr_video_mvp.mp4');
await writeFile(root+'/GWR_VIDEO_BEFORE_FRAME.png',before);
await writeFile(root+'/GWR_VIDEO_AFTER_FRAME.png',after);
const video=await compare(before,after,100);
const image=await compare(await readFile(root+'/gwr-demo-before.webp'),await readFile(root+'/gwr-demo-before-watermark-clean.png'),120);
const report={at:new Date().toISOString(),video,image,interpretation:'Pixel difference is evidence of processing, not a guarantee of visually perfect watermark removal.'};
await writeFile(root+'/GWR_VISUAL_QC_REPORT.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));