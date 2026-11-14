import {weights,type Check,type Dimension,type BenchmarkScore} from '../types';
export const check=(id:string,dimension:Dimension,ok:boolean,detail:string):Check=>({id,dimension,ok,detail});
export function score(checks:Check[]):BenchmarkScore{
 const dimensions={} as Record<Dimension,number>;
 for(const d of Object.keys(weights) as Dimension[]){const rows=checks.filter(x=>x.dimension===d);dimensions[d]=rows.length?Math.round(weights[d]*100*rows.filter(x=>x.ok).length/rows.length)/100:0;}
 const total=Math.round(Object.values(dimensions).reduce((a,b)=>a+b,0)*100)/100;
 return {total,dimensions,passed:total>=80&&checks.every(x=>x.ok),checks};
}
