import { variantsForNode, deriveRegistryConfig, videoResolutionOptions } from '../../ui/studio/flowModelRegistry';
export type Config=Record<string,string>;
export type QualityTarget='draft'|'standard'|'master';
const ratioCodes:Record<string,string>={'9:16':'PORTRAIT','16:9':'LANDSCAPE','1:1':'SQUARE'};
const imageRank:Record<QualityTarget,string[]>={
 draft:['🍌 Nano Banana 2 Lite','🍌 Nano Banana 2','🍌 Nano Banana Pro'],
 standard:[],
 master:['🍌 Nano Banana Pro','🍌 Nano Banana 2','🍌 Nano Banana 2 Lite'],
};
function videoPreferenceScore(familyName:string,qualityTarget:QualityTarget):number{
 if(qualityTarget==='master'){
  if(familyName==='Veo 3.1 - Lite')return 0;
  if(familyName==='Omni 1.2 Flash')return 1;
  return 2;
 }
 return familyName==='Omni 1.2 Flash'?0:familyName==='Veo 3.1 - Lite'?1:2;
}
export function chooseConfig(kind:string,ratio:string,tier:string,seconds?:number,qualityTarget:QualityTarget='standard'):Config|undefined{
 const seed:Config={aspectRatio:ratio,serviceTier:tier,batchCount:'1'};
 const candidates=variantsForNode(kind,seed).filter(v=>v.aspectRatios.includes(ratioCodes[ratio])&&(seconds===undefined||typeof v.durationSeconds==='number'&&v.durationSeconds>=seconds));
 if(kind==='t2i'&&imageRank[qualityTarget].length){
  const order=imageRank[qualityTarget];
  candidates.sort((a,b)=>{
   const ai=order.indexOf(a.familyName),bi=order.indexOf(b.familyName);
   return (ai<0?99:ai)-(bi<0?99:bi);
  });
 }else{
  candidates.sort((a,b)=>(a.durationSeconds??0)-(b.durationSeconds??0)||videoPreferenceScore(a.familyName,qualityTarget)-videoPreferenceScore(b.familyName,qualityTarget));
 }
 const v=candidates[0];if(!v)return;
 let resolution:string|undefined;
 if(seconds!==undefined){
  const allowedRes=videoResolutionOptions(kind,{...seed,model:v.familyName});
  resolution=qualityTarget==='draft'&&allowedRes.includes('360p')?'360p':'720p';
 }
 return deriveRegistryConfig(kind,{...seed,model:v.familyName,...(v.durationSeconds!==null?{duration:v.durationSeconds+' seconds'}:{}),...(resolution?{resolution}:{})});
}
