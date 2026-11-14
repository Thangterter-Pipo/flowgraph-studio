import s0 from './creative/intent-analysis/skill';
import s1 from './creative/screenwriting/skill';
import s2 from './creative/storytelling/skill';
import s3 from './creative/creative-direction/skill';
import s4 from './pre-production/character-consistency/skill';
import s5 from './pre-production/subject-consistency/skill';
import s6 from './pre-production/environment-design/skill';
import s7 from './pre-production/visual-development/skill';
import s8 from './pre-production/storyboard/skill';
import s9 from './pre-production/shot-planning/skill';
import s10 from './production/cinematography/skill';
import s11 from './production/lighting/skill';
import s12 from './production/acting-performance/skill';
import s13 from './production/motion-continuity/skill';
import s14 from './production/prompt-engineering/skill';
import s15 from './production/model-selection/skill';
import s16 from './post-production/transition-planning/skill';
import s17 from './post-production/video-editing/skill';
import s18 from './post-production/audio-design/skill';
import s19 from './post-production/color-grading/skill';
import s20 from './post-production/master-delivery/skill';
import s21 from './engineering/workflow-planning/skill';
import s22 from './engineering/graph-compilation/skill';
import s23 from './engineering/graph-validation/skill';
import s24 from './engineering/quality-control/skill';
import s25 from './engineering/error-diagnosis/skill';
import s26 from './engineering/self-healing/skill';
export const skillRegistry = {
  'intent-analysis': { department: 'creative', version: '1.0.0', instruction: s0 },
  'screenwriting': { department: 'creative', version: '1.0.0', instruction: s1 },
  'storytelling': { department: 'creative', version: '1.0.0', instruction: s2 },
  'creative-direction': { department: 'creative', version: '1.0.0', instruction: s3 },
  'character-consistency': { department: 'pre-production', version: '1.0.0', instruction: s4 },
  'subject-consistency': { department: 'pre-production', version: '1.0.0', instruction: s5 },
  'environment-design': { department: 'pre-production', version: '1.0.0', instruction: s6 },
  'visual-development': { department: 'pre-production', version: '1.0.0', instruction: s7 },
  'storyboard': { department: 'pre-production', version: '1.0.0', instruction: s8 },
  'shot-planning': { department: 'pre-production', version: '1.0.0', instruction: s9 },
  'cinematography': { department: 'production', version: '1.0.0', instruction: s10 },
  'lighting': { department: 'production', version: '1.0.0', instruction: s11 },
  'acting-performance': { department: 'production', version: '1.0.0', instruction: s12 },
  'motion-continuity': { department: 'production', version: '1.0.0', instruction: s13 },
  'prompt-engineering': { department: 'production', version: '1.0.0', instruction: s14 },
  'model-selection': { department: 'production', version: '1.0.0', instruction: s15 },
  'transition-planning': { department: 'post-production', version: '1.0.0', instruction: s16 },
  'video-editing': { department: 'post-production', version: '1.0.0', instruction: s17 },
  'audio-design': { department: 'post-production', version: '1.0.0', instruction: s18 },
  'color-grading': { department: 'post-production', version: '1.0.0', instruction: s19 },
  'master-delivery': { department: 'post-production', version: '1.0.0', instruction: s20 },
  'workflow-planning': { department: 'engineering', version: '1.0.0', instruction: s21 },
  'graph-compilation': { department: 'engineering', version: '1.0.0', instruction: s22 },
  'graph-validation': { department: 'engineering', version: '1.0.0', instruction: s23 },
  'quality-control': { department: 'engineering', version: '1.0.0', instruction: s24 },
  'error-diagnosis': { department: 'engineering', version: '1.0.0', instruction: s25 },
  'self-healing': { department: 'engineering', version: '1.0.0', instruction: s26 },
} as const;
export type SkillId = keyof typeof skillRegistry;
export function isSkillId(id: unknown): id is SkillId { return typeof id === 'string' && Object.prototype.hasOwnProperty.call(skillRegistry,id); }
