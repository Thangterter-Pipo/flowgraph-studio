import { node, type FlowEdge, type FlowNode } from './model';
import type { WorkflowTemplate } from './workflowTemplates';
import { portsForKind } from './ports';
import { validateGraph } from '../../runtime/GraphValidator';
import { registryModelResolver } from '../../runtime/registryModelResolver';
import { supportedKinds } from '../../runtime/executors';

export type FilmBeat = { title: string; keyframe: string; motion: string };
export type Film60Spec = {
  title: string;
  characterBible: string;
  environmentBible: string;
  beats: readonly FilmBeat[];
};

const HERO = 'ONE same adult Bengal cyber tiger in all shots: realistic orange fur and crisp black stripes, graphite-black mechanical armor across shoulders, mechanical LEFT front leg, CYAN glowing scar over LEFT eye, BLUE circular reactor core in chest. Never swap left/right or duplicate the adult. One small NON-ROBOTIC orange tiger cub. Realistic feline anatomy, same scale and fur markings.';
const WORLD = 'Same futuristic rain-soaked bioluminescent forest in all shots: turquoise vines, blue mushrooms, violet mist, wet reflective ground, dark trees and ruined laboratory. Cinematic blue-purple color grade, 16:9, no text or logos. Consistent time progression from rainy night to dawn.';

export const TIGER_FILM_60: Film60Spec = {
  title: 'HỔ MÁY — TRÁI TIM RỪNG NEON · 60s',
  characterBible: HERO,
  environmentBible: WORLD,
  beats: [
    { title: 'Mở đầu', keyframe: 'Wide forest landscape with single cyber tiger entering wet path, distant research station; low crane angle and blue mushrooms.', motion: '10s: One slowly descending crane shot follows the adult cyber tiger walking naturally along the rainy jungle path until it stops and lifts its head toward a distant distressed cry. Rain, insects and wet paws on mud only, no music, no jump cuts.' },
    { title: 'Phát hiện', keyframe: 'Low medium shot: same adult cyber tiger approaches tiny orange cub trapped behind bent glowing abandoned laboratory cage bars.', motion: '10s: One slow sideways dolly reveals the frightened tiger cub behind the bent bars while the adult carefully lowers its head with concern. Whimper, steady rain and a faint electric hum only, no music.' },
    { title: 'Đe dọa', keyframe: 'Low angle, three BLACK hunter drones with narrow RED searchlight beams high in wet jungle, adult cyborg tiger shielding cub.', motion: '10s: Three drones descend through the trees and the adult tiger steps its body between the red scan beams and the cub. One slow push-in. Drone motors, beeping scans and rain only, no music.' },
    { title: 'Truy đuổi', keyframe: 'Dynamic side view of SAME cybernetic adult tiger sprinting away from cub while drones pursue along turquoise forest path.', motion: '10s: The adult cyber tiger sprints along the turquoise forest path to lure the drones away from the cub, physically plausible foot strikes. One continuous lateral tracking shot. Splashing paws and drone motors only, no music.' },
    { title: 'Hy sinh và hồi sinh', keyframe: 'Emotional medium shot of same adult cyber tiger protecting small cub under hanging vines, shoulder armor and blue reactor visible.', motion: '10s: The cub touches the dimmed robotic paw and glowing vines re-energize the blue chest core as the adult slowly rises. One slow push-in. Rain, soft crackle of vines and a calm exhale only, no music, no graphic violence.' },
    { title: 'Bình minh', keyframe: 'Very wide back three-quarter shot of same cyber tiger and rescued cub heading toward golden dawn beyond wet turquoise forest.', motion: '10s: The adult tiger and the rescued cub walk side by side away from the ruined lab toward the golden dawn as clouds part. One graceful crane-up pull-back. Birdsong and wind only, no music, no credits or text.' },
  ],
};

const colors = { PROMPT: '#9a52f8', IMAGE: '#4e9fff', VIDEO: '#3ad39c' } as const;
function link(id: string, source: string, sourceHandle: string, target: string, targetHandle: string, type: keyof typeof colors): FlowEdge {
  return { id, source, sourceHandle, target, targetHandle, type: 'default', animated: false, style: { stroke: colors[type] } };
}

/** A reusable character-locked film production graph, not six disconnected clip prompts. */
export function buildProfessionalFilm60(spec: Film60Spec = TIGER_FILM_60): WorkflowTemplate {
  if (!spec.title.trim() || !spec.characterBible.trim() || !spec.environmentBible.trim() || spec.beats.length !== 6 ||
      spec.beats.some(b => !b.title.trim() || !b.keyframe.trim() || !b.motion.trim())) {
    throw new Error('Film 60s requires a title, character/world Bible, and exactly 6 complete story beats.');
  }
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const prefix = 'film60';
  const shared = spec.characterBible + '\n' + spec.environmentBible +
    '\nMaintain exact character design, props, scale, lighting, and left/right orientation across shots. ONE coherent photoreal film.';

  nodes.push(node(prefix + '-hero-prompt', 'prompt', 80, 80, {
    title: '00 · Character & World Bible',
    subtitle: 'Identity, style and universe',
    config: { prompt: shared + '\nCreate ONE full-body three-quarter hero image of the adult tiger, exact mechanical left leg and glowing core. Forest behind. No contact sheets or text.' },
  }));
  nodes.push(node(prefix + '-hero-image', 't2i', 430, 80, {
    title: '00 · Hero Identity Image',
    subtitle: 'Reference used by every shot keyframe',
    config: { model: '🍌 Nano Banana 2', aspectRatio: '16:9', batchCount: '1', promptSource: 'Input', serviceTier: 'SERVICE_TIER_INTERMEDIATE' },
  }));
  edges.push(link(prefix + '-hero', prefix + '-hero-prompt', 'prompt', prefix + '-hero-image', 'prompt', 'PROMPT'));

  spec.beats.forEach((beat, i) => {
    const n = i + 1;
    const key = prefix + '-s' + n;
    const y = 330 + i * 330;
    const picturePrompt = key + '-keyframe-prompt';
    const picture = key + '-keyframe';
    const motionPrompt = key + '-motion-prompt';
    const video = key + '-video';

    nodes.push(node(picturePrompt, 'prompt', 80, y, {
      title: String(n).padStart(2, '0') + ' · ' + beat.title,
      subtitle: 'Film keyframe direction',
      config: { prompt: 'FILM ' + spec.title.replace(/\s*[—–]\s*/g, ', ') + ' / SHOT ' + n + '/6. Frame ONE. ' + shared +
        '\nKEYFRAME COMPOSITION: ' + beat.keyframe +
        '\nMatch the attached hero image strictly for actor identity and blue-purple visual style. No grid, no text.' },
    }));
    nodes.push(node(picture, 't2i', 430, y, {
      title: String(n).padStart(2, '0') + ' · Start Keyframe',
      subtitle: 'T2I with Hero Reference',
      config: { model: '🍌 Nano Banana 2', aspectRatio: '16:9', batchCount: '1', promptSource: 'Input', serviceTier: 'SERVICE_TIER_INTERMEDIATE' },
    }));
    nodes.push(node(motionPrompt, 'prompt', 800, y - 75, {
      title: String(n).padStart(2, '0') + ' · Camera / Action / Audio',
      subtitle: 'Native audio and intentional pacing',
      config: { prompt: 'SHOT ' + n + '/6. Preserve exact character from keyframe and shared environment. ' +
        beat.motion + '\nSingle continuous shot, unique narrative action, no sudden cuts, no new characters, no titles, no narration, no subtitles.' },
    }));
    nodes.push(node(video, 'i2v', 1180, y, {
      title: String(n).padStart(2, '0') + ' · Omni I2V · 10s',
      subtitle: beat.title,
      config: { model: 'Omni 1.1 Flash', duration: '10 seconds', targetResolution: '720p', aspectRatio: '16:9',
        serviceTier: 'SERVICE_TIER_INTERMEDIATE', batchCount: '1', promptSource: 'Input' },
    }));
    edges.push(link(key + '-p-img', picturePrompt, 'prompt', picture, 'prompt', 'PROMPT'));
    edges.push(link(key + '-hero-ref', prefix + '-hero-image', 'image', picture, 'references', 'IMAGE'));
    edges.push(link(key + '-img-video', picture, 'image', video, 'image', 'IMAGE'));
    edges.push(link(key + '-p-video', motionPrompt, 'prompt', video, 'prompt', 'PROMPT'));
    // The insertion order of the inputs is the editorial order, not generation completion order.
    edges.push(link(key + '-video-stitch', video, 'video', prefix + '-stitch', 'videos', 'VIDEO'));
  });

  nodes.push(node(prefix + '-stitch', 'videoConcat', 1630, 1150, {
    title: '07 · 6 Clips → 60s Film Timeline',
    subtitle: 'Ordered hard cuts + native clip audio',
    config: { transition: 'cut', fps: '24', expectedClipCount: '6', expectedDurationSeconds: '60', outputName: 'Film60_RoughCut.webm' },
  }));
  nodes.push(node(prefix + '-output', 'download', 2050, 1150, {
    title: '08 · Export Film Rough Cut',
    subtitle: 'WebM preview — separate FFmpeg MP4 master',
    config: { format: 'Original media', fileName: 'Ho_May_60s_RoughCut.webm' },
  }));
  edges.push(link(prefix + '-final', prefix + '-stitch', 'video', prefix + '-output', 'media', 'VIDEO'));

  const preflight = validateGraph(nodes.map(n => ({
    id: n.id, kind: n.data.kind, config: n.data.config,
    inputs: portsForKind(n.data.kind).inputs, outputs: portsForKind(n.data.kind).outputs,
  })), edges, {
    activeProject: { projectId: 'preflight-project' },
    supportedKinds,
    modelResolver: registryModelResolver,
  });
  if (!preflight.valid) throw new Error('Film graph preflight failed: ' + preflight.errors.map(e => e.code + ': ' + e.message).join('; '));

  return {
    id: 'tpl-professional-film60-character-lock',
    title: spec.title,
    description: 'Quy trình phim ngắn 60s hoàn chỉnh: khóa nhân vật gốc → 6 khung hình chủ đạo → 6 clip 10s I2V có âm thanh gốc → ghép timeline hoàn chỉnh. Tùy biến nhanh Nhân vật, Bối cảnh, Câu chuyện và Công thức thời lượng.',
    category: 'cinematic',
    templateKind: 'workflow',
    tags: ['Film60', 'CharacterLock', '6Scenes', 'Omni', 'NativeAudio', 'Narrative'],
    variables: ['nhân_vật', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': 'Hổ máy Bengal trưởng thành (giáp vai đen, chân trước trái cơ khí, lõi ngực xanh) và hổ con cam',
      'bối_cảnh': 'Rừng phát quang sinh học dưới mưa đêm và phòng thí nghiệm bỏ hoang',
      'câu_chuyện': 'Hổ máy phát hiện hổ con bị nhốt, đánh lạc hướng đội drone săn đuổi, hy sinh chắn tia năng lượng và cùng hổ con tiến về bình minh',
      'phong_cách_hình_ảnh': 'Cinematic photoreal, blue-purple neon forest grade',
      'thời_lượng': '60s',
      'tỷ_lệ': '16:9',
    },
    durationFormula: {
      mode: 'multi-scene-concat',
      shotCount: 6,
      secondsPerShot: 10,
      totalSeconds: 60,
      extendStages: 0,
      formulaLabel: '6 cảnh × 10s = 60s (Khóa nhân vật)',
      presets: [
        { label: '30s (6×5s)', totalDuration: '30s', formula: '6 cảnh × 5s = 30s' },
        { label: '48s (6×8s)', totalDuration: '48s', formula: '6 cảnh × 8s = 48s' },
        { label: '60s (6×10s)', totalDuration: '60s', formula: '6 cảnh × 10s = 60s' },
      ],
    },
    preview: {
      kind: 'video',
      src: 'template-previews/tpl-professional-film60-character-lock.mp4',
      poster: 'template-previews/tpl-professional-film60-character-lock.jpg',
      alt: 'Hổ Máy — Trái Tim Rừng Neon 60s',
      aspect: '16/9',
    },
    nodes, edges,
  };
}
