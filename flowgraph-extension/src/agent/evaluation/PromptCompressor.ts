import { normalizeComposerPrompt,FLOW_PROMPT_SAFE_LIMIT } from '../../shared/generationPreflight';
import type { VisionFinding } from '../visionQcReview';
export type CompressionResult={prompt:string;method:'unchanged'|'deduplicated'|'spicy-panic-profile';requiresReview:true};
/** Lossless whitespace/dedup first. Domain profile only matches the exact standardized lock vocabulary;
 * other long briefs remain blocked rather than guessing which creative instructions to discard. */
export function compressRepairPrompt(original:string,proposed:string,findings:VisionFinding[]):CompressionResult|undefined{
 const normalized=normalizeComposerPrompt(proposed);
 if(normalized.length<=FLOW_PROMPT_SAFE_LIMIT)return {prompt:normalized,method:'unchanged',requiresReview:true};
 const source=normalizeComposerPrompt(original);
 const sentences=normalized.split(/(?<=[.!?])\s+/);
 const unique=sentences.filter((v,i)=>sentences.indexOf(v)===i).join(' ');
 if(unique.length<=FLOW_PROMPT_SAFE_LIMIT&&unique!==normalized)return {prompt:unique,method:'deduplicated',requiresReview:true};
 const all=[/SCENE 3.+SPICY PANIC/i,/BIMO is an Indonesian man aged 27/i,/NAYA is an Indonesian woman aged 26/i,/mustard-yellow T-shirt/i,/coral-pink T-shirt/i,/navy shorts/i,/cream trousers/i,/black sandals/i,/cream sandals/i,/small gold hoop earrings/i,/thin necklace/i,/camera-left/i,/camera-right/i,/small white bowl of thick glossy red sambal/i,/large drumstick/i,/picked up only by his LEFT hand/i,/1.7.3.3s/i,/Naya.+without dipping yet/i,/stylized 3D animation/i,/no spoken words/i];
 const defects=findings.map(f=>f.observation+' '+f.suggestion).join(' ');
 if(!all.every(re=>re.test(source))||![/chicken/i,/glass/i,/sambal/i].every(re=>re.test(defects))||findings.some(f=>f.category!=='action'))return;
 const prompt="SCENE 3 SPICY PANIC 4s 9:16 24fps, cinematic stylized 3D comedy, warm pendant light, beige Indonesian dining room, wooden table, soft shadows/DOF. Bimo LEFT: Indonesian man 27, brown skin/eyes, messy black curls, round face, stubble, mustard tee, navy shorts, black sandals. Naya RIGHT: Indonesian woman 26, brown skin/eyes, dark-brown messy high bun, coral tee, cream loose pants/sandals, gold hoops, thin necklace. Same faces/body/outfits/axis. EXACTLY 1 white bowl glossy red sambal at center; no platter. Bimo RIGHT holds large bitten drumstick, broad red coating; Naya RIGHT holds small bitten lightly coated chicken throughout. Only Bimo LEFT handles sole clear glass beside him. After his bite: 0-1.2s medium two-shot/reaction CU, wide eyes, flushed cheeks, LEFT fans mouth; 1.2-1.7s stops fanning/reaches; 1.7-3.3s LEFT lifts/gulps water; 3.3-4s lowers glass, keeps it, holds chicken RIGHT. Naya calm, prepares next dip but never dips. Room tone, playful percussion, gulps. No speech/text/logo/watermark, extra props, hand swaps, distorted fingers, fire/smoke/sparkles, photoreal/flat 2D.";
 if(prompt.length>FLOW_PROMPT_SAFE_LIMIT)return;
 return {prompt,method:'spicy-panic-profile',requiresReview:true};
}
