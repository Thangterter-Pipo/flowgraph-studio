import { node, type FlowEdge, type FlowNode } from './model';
import type { WorkflowTemplate } from './workflowTemplates';
import { validateGraph } from '../../runtime/GraphValidator';
import { portsForKind } from './ports';
import { registryModelResolver } from '../../runtime/registryModelResolver';
import { supportedKinds } from '../../runtime/executors';

/** Video generation and edit duration are intentionally different. */
export interface CookingStage {
  id: string;
  title: string;
  seconds: number;
  onScreenText: string;
  spokenGuide: string;
  cameraAndAction: string;
}
export interface CookingShortsSpec {
  slug: string;
  title: string;
  ingredients: readonly string[];
  styleBible: string;
  stages: readonly CookingStage[];
}

export const EGG_FRIED_RICE_SHORTS: CookingShortsSpec = {
  slug: 'com-chien-trung-40s',
  title: 'CƠM CHIÊN TRỨNG — 40 GIÂY',
  ingredients: [
    '200 g cơm nguội tơi (khoảng 1 bát)',
    '2 quả trứng gà',
    '2 nhánh hành lá thái nhỏ',
    '1 tép tỏi băm',
    '1 thìa canh dầu ăn (15 ml)',
    '1 thìa cà phê nước tương (5 ml)',
    'Ít muối và tiêu tùy khẩu vị',
  ],
  styleBible: [
    'ONE consistent bright clean contemporary Vietnamese home kitchen.',
    'Pale beige stone countertop, dark cast-iron wok, walnut chopping board, white ceramic ingredient bowls, warm natural window light.',
    'Only one adult cook visible through two hands, clean bare hands, no jewelry, neutral dark-blue apron.',
    'Photoreal professional food commercial cinematography, ultra detailed appetizing steam, authentic ingredient colors, realistic physics.',
    'Vertical 9:16 full-frame composition, all key cooking action within central safe 70%, no letterbox.',
    'NO on-screen text, NO subtitles, NO watermark or logos, NO extra fingers, NO changing utensils, NO ingredient substitutions.',
    'Keep continuity of quantity: one bowl of cold rice, exactly two eggs, one wok. Edible-looking food, properly cooked.',
    'Use native realistic kitchen sounds: knife chops, ceramic bowl, egg sizzling, wok stirring, heat; no speech to avoid inconsistent generated voices.',
  ].join(' '),
  stages: [
    {
      id:'hook', title:'Thành phẩm hấp dẫn', seconds:3,
      onScreenText:'CƠM CHIÊN TRỨNG • 40 GIÂY',
      spokenGuide:'Cơm chiên trứng thơm, dễ làm!',
      cameraAndAction:'Macro hero beauty shot of a full bowl of golden, fluffy cooked egg fried rice in a white ceramic bowl. Visible small egg curds and fine green scallions; steamy rice, lacquered wood spoon gently scoops once. Shallow depth of field, warm side window light, slow push-in. The plated meal is already completed in this preview shot.',
    },
    {
      id:'ingredients', title:'Đong nguyên liệu', seconds:5,
      onScreenText:'Cơm nguội 200g • 2 trứng • Hành • Tỏi',
      spokenGuide:'Có cơm nguội, hai trứng, hành lá, tỏi và gia vị.',
      cameraAndAction:'Overhead flat-lay showing exactly one 200g white bowl of cold separated cooked rice, two whole raw chicken eggs, two fresh scallions, one clove garlic, tiny clear glass bowls of soy sauce and a little cooking oil, neatly arranged on walnut cutting board. One pair of human hands brings each item into frame one by one, not changing their quantities.',
    },
    {
      id:'prep', title:'Sơ chế', seconds:6,
      onScreenText:'Đánh trứng • Băm tỏi • Thái hành',
      spokenGuide:'Đánh đều hai quả trứng, băm một tép tỏi và thái nhỏ hành lá.',
      cameraAndAction:'Fixed clean overhead food tutorial composition: cook cracks exactly two eggs into a white bowl and whisks briskly, then makes quick precise cuts through one garlic clove and two green onion stalks on a walnut board, maintaining stable two human hands and a safe sharp knife. One fluid 10 second kitchen preparation sequence, no teleporting and no duplicate bowls.',
    },
    {
      id:'egg', title:'Xào trứng', seconds:6,
      onScreenText:'Rưới trứng vào cơm • Đảo nhanh',
      spokenGuide:'Phi tỏi, cho cơm, rưới trứng và đảo nhanh tay.',
      cameraAndAction:'Medium macro angle at a dark cast-iron wok on a stove, warm window light. A tablespoon of oil shimmers, the cook briefly stirs chopped garlic, adds cold cooked rice then pours two beaten eggs over the rice. The cook stirs with one wooden spatula until soft golden egg curds evenly coat the rice grains, no burning, realistic steam and hand movements. Keep a consistent wok and wooden tool.',
    },
    {
      id:'rice', title:'Đảo cơm', seconds:9,
      onScreenText:'Đảo cơm và trứng tơi đều trên lửa vừa',
      spokenGuide:'Đảo liên tục để trứng bám đều từng hạt cơm, không để vón cục.',
      cameraAndAction:'Long appetizing cooking shot: the SAME wok already contains 200g rice lightly coated in egg, chef stirs energetically with wooden spatula in a satisfying circular motion. Distinct fluffy rice grains break apart with believable physics, gentle steam and soft sizzling; camera starts side macro and makes one smooth dolly to near overhead framing. No uncooked rice or extra eggs.',
    },
    {
      id:'season', title:'Nêm gia vị', seconds:7,
      onScreenText:'1 thìa cà phê nước tương • Hành lá • Tiêu',
      spokenGuide:'Nêm nước tương, thêm hành lá và chút tiêu, đảo đều thêm một phút.',
      cameraAndAction:'SAME wok with already golden fried rice, warm professional food commercial light. Cook drizzles a SINGLE teaspoon of soy sauce around the wok edge, adds chopped green scallions and tiny pinch of black pepper, tosses continuously and evenly with wooden spatula. Close steam plume, rich appetizing aroma implied, distinct grains and bright green garnish. Do not pour a bottle of sauce or add unrelated ingredients.',
    },
    {
      id:'plate', title:'Bày ra đĩa', seconds:4,
      onScreenText:'DỌN RA ĐĨA • ĂN NÓNG NGON NHẤT!',
      spokenGuide:'Xúc ra bát, ăn nóng ngon nhất!',
      cameraAndAction:'Satisfied ending: same human hands transfer finished fluffy golden egg fried rice from SAME wok into one clean white ceramic bowl, lightly garnish with already chopped scallions, place bowl onto beige stone countertop. Camera smooth short push-in to tasty steam, then one spoon gently scoops a bite; no face, no forks, no extra garnish, no text.',
    },
  ],
};

const total = (stages: readonly CookingStage[]) => stages.reduce((s,x)=>s+x.seconds,0);
function edge(id:string,source:string,sourceHandle:string,target:string,targetHandle:string,color:'violet'|'green'):FlowEdge {
  return {id,source,sourceHandle,target,targetHandle,type:'default',animated:false,style:{stroke:color==='violet'?'#9a52f8':'#3ad39c'}};
}

/** One reusable seven-stage vertical cooking tutorial with stage-weighted edits. */
export function buildCookingShortsWorkflow(spec:CookingShortsSpec=EGG_FRIED_RICE_SHORTS):WorkflowTemplate {
  if(!spec.slug.trim()||!spec.title.trim()||!spec.styleBible.trim()||!spec.ingredients.length) throw Error('Cooking short requires title, slug, ingredients and a style Bible.');
  if(spec.stages.length<3||spec.stages.length>18) throw Error('Cooking short requires 3–18 distinct stages.');
  if(new Set(spec.stages.map(s=>s.id)).size!==spec.stages.length) throw Error('Cooking stage IDs must be unique.');
  if(spec.stages.some(s=>!s.id.trim()||!s.title.trim()||!s.cameraAndAction.trim()||!s.onScreenText.trim()||!s.spokenGuide.trim()||
    !Number.isFinite(s.seconds)||s.seconds<0.5||s.seconds>10)) {
    throw Error('Cooking stages require complete content and 0.5–10 seconds of screen time.');
  }
  const duration=total(spec.stages);
  if(duration>180)throw Error('Cooking short may not exceed 180 seconds.');
  const nodes:FlowNode[]=[];
  const edges:FlowEdge[]=[];
  const prefix='cook-'+spec.slug;
  const stitchId=prefix+'-edit';
  spec.stages.forEach((stage,index)=>{
    const y=90+index*265;
    const promptId=prefix+'-p-'+stage.id;
    const videoId=prefix+'-v-'+stage.id;
    // Put the unique physical action FIRST: Google Flow displays/truncates
    // prompts, and a shared style Bible first made several clips have the same
    // 150-character prefix. That defeated exact media attribution across shots.
    // Never place shot numbers or caption wording in the generation prompt.
    const scenePrompt=[
      stage.cameraAndAction,
      'Immediately show the physical cooking action described above; one continuous shot, no montage, no camera cuts.',
      'The model source is ten seconds long. Complete the action before the first '+stage.seconds+' seconds; the editor will trim the rest.',
      'Keep visual continuity: '+spec.styleBible,
      'Native kitchen audio only, real sizzle/chopping/stirring, no synthetic dialogue or title music.',
      'Absolutely no graphic overlays, letters, subtitles, words, UI, or on-screen text. Graphics will be added during post-production.',
    ].join('\n');
    nodes.push(node(promptId,'prompt',70,y,{title:String(index+1).padStart(2,'0')+' · '+stage.title,subtitle:'Shot instruction',config:{prompt:scenePrompt}}));
    nodes.push(node(videoId,'t2v',520,y,{title:String(index+1).padStart(2,'0')+' · Cooking Video',subtitle:stage.seconds+'s edit from 10s video',config:{
      model:'Omni 1.1 Flash',usageKey:'veo_omni_flash_10s',duration:'10 seconds',aspectRatio:'9:16 (Portrait)',
      targetResolution:'720p',resolution:'720p',serviceTier:'SERVICE_TIER_INTERMEDIATE',batchCount:'1',nativeAudio:'Enabled',
    }}));
    edges.push(edge(prefix+'-prompts-'+stage.id,promptId,'prompt',videoId,'prompt','violet'));
    edges.push(edge(prefix+'-clips-'+stage.id,videoId,'video',stitchId,'videos','green'));
  });
  nodes.push(node(stitchId,'videoConcat',1110,800,{
    title:'Shorts Editor · '+duration+'s',subtitle:'Smart clip trim · Vertical 9:16 · 24fps',
    config:{transition:'cut',fps:'24',clipDurationsSeconds:JSON.stringify(spec.stages.map(s=>s.seconds)),
      expectedClipCount:String(spec.stages.length),expectedDurationSeconds:String(duration),
      outputName:spec.slug+'-roughcut.webm'},
  }));
  const end=prefix+'-output';
  nodes.push(node(end,'download',1530,800,{
    title:'Shorts Rough Cut · Export',subtitle:'WebM · MP4/SRT delivery later',
    config:{format:'Original media',fileName:spec.slug+'-roughcut.webm'},
  }));
  edges.push(edge(prefix+'-master',stitchId,'video',end,'media','green'));
  const report=validateGraph(nodes.map(n=>({
    id:n.id,kind:n.data.kind,config:n.data.config,
    inputs:portsForKind(n.data.kind).inputs,outputs:portsForKind(n.data.kind).outputs,
  })),edges,{activeProject:{projectId:'preflight-cooking'},supportedKinds,modelResolver:registryModelResolver});
  if(!report.valid)throw Error('Cooking Shorts graph is invalid: '+report.errors.map(e=>e.code+': '+e.message).join('; '));
  return {
    id:'tpl-professional-cooking-shorts-'+spec.slug,title:'Cooking Shorts · '+spec.title,
    description:spec.stages.length+' công đoạn nấu ăn dọc 9:16 ('+duration+'s cắt thông minh từ clip nguồn 10s, giữ âm thanh bếp thật). Có thể đổi nhanh món ăn, đầu bếp, bối cảnh bếp và công thức thời lượng.',
    category:'cinematic',templateKind:'workflow',tags:['Cooking','Food','Shorts','9:16','SmartTimeline','NativeAudio'],
    variables:['nhân_vật','bối_cảnh','câu_chuyện','phong_cách_hình_ảnh','thời_lượng','tỷ_lệ'],
    defaultValues:{
      'nhân_vật':'Đầu bếp gia đình tạp dề xanh đậm (quay cận đôi tay chế biến)',
      'bối_cảnh':'Căn bếp Việt hiện đại sáng sạch, mặt đá be, chảo gang đen và thớt gỗ óc chó',
      'câu_chuyện':spec.title+': '+spec.stages.map((s)=>s.title).join(' → '),
      'phong_cách_hình_ảnh':'Photoreal commercial food cinematography, warm window light',
      'thời_lượng':duration+'s',
      'tỷ_lệ':'9:16',
    },
    durationFormula:{
      mode:'multi-scene-concat',
      shotCount:spec.stages.length,
      secondsPerShot:10,
      totalSeconds:duration,
      extendStages:0,
      formulaLabel:spec.stages.length+' công đoạn cắt thông minh = '+duration+'s (từ '+spec.stages.length+'×10s)',
      presets:[
        {label:'35s (7×5s)',totalDuration:'35s',formula:'7 công đoạn × 5s = 35s'},
        {label:'40s (Cắt chuẩn)',totalDuration:'40s',formula:'7 công đoạn cắt nhịp = 40s'},
        {label:'56s (7×8s)',totalDuration:'56s',formula:'7 công đoạn × 8s = 56s'},
      ],
    },
    preview: {
      kind: 'video',
      src: 'template-previews/tpl-professional-cooking-shorts-egg-fried-rice.mp4',
      poster: 'template-previews/tpl-professional-cooking-shorts-egg-fried-rice.jpg',
      alt: 'Cơm Chiên Trứng 40s Cooking Shorts',
      aspect: '16/9',
    },
    nodes,edges,
  };
}
