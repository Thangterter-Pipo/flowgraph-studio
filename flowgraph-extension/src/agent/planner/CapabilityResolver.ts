import { variantsForNode, deriveRegistryConfig } from '../../ui/studio/flowModelRegistry';
export type Config=Record<string,string>;
const ratioCodes:Record<string,string>={'9:16':'PORTRAIT','16:9':'LANDSCAPE','1:1':'SQUARE'};
export function chooseConfig(kind:string,ratio:string,tier:string,seconds?:number):Config|undefined{
 const seed:Config={aspectRatio:ratio,serviceTier:tier,batchCount:'1'};
 const candidates=variantsForNode(kind,seed).filter(v=>v.aspectRatios.includes(ratioCodes[ratio])&&(seconds===undefined||typeof v.durationSeconds==='number'&&v.durationSeconds>=seconds));
 candidates.sort((a,b)=>(a.durationSeconds??0)-(b.durationSeconds??0)||Number(b.familyName==='Omni 1.2 Flash')-Number(a.familyName==='Omni 1.2 Flash'));
 const v=candidates[0];if(!v)return;
 return deriveRegistryConfig(kind,{...seed,model:v.familyName,...(v.durationSeconds!==null?{duration:v.durationSeconds+' seconds'}:{}),...(seconds!==undefined?{resolution:'720p'}:{})});
}
