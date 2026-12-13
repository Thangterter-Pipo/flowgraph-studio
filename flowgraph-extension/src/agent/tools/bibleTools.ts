import type { FlowEdge, FlowNode } from '../../ui/studio/model';
import type { AgentTool } from '../types';
import { loadDirectorSkills, MAX_SKILL_CHARS } from '../context/ContextComposer';
import type { SkillId } from '../skills/registry';
import { readFilmBible, updateFilmBible, updateFilmBibleBatch, type FilmBibleBatchPatchItem, type FilmBiblePatch } from '../filmBible';
import {
  readCreativeBriefLock,
  validateCanonAgainstIntentLock,
  type CreativeBriefLock,
} from '../brief/CreativeBriefLock';
import { readQualityGateReceipts } from '../evaluation/GateVerdictTypes';
import { inspectProductionState } from '../memory/ProductionStateStore';
import { loadCustomSkills, saveCustomSkill } from '../skills/CustomSkillStore';
import { createStoryVariation, createStoryVariationBatch, saveStoryDna } from '../story/UniversalStoryEngine';
import { analyzeYoutubeVideo } from '../youtube/YoutubeVideoAnalyzer';
import {
  buildTemplateNodesFromPromptTemplate,
  cloneAsCustomTemplate,
  deleteCustomTemplate,
  loadAllTemplates,
  saveCustomTemplate,
  updateCustomTemplate,
} from '../../ui/studio/workflowTemplates';
import {
  extractEditableTemplateSlots,
  extractVariablesFromText,
  type VideoTemplateValues,
} from '../../ui/studio/videoTemplateVariables';
import { studioAgentToolsByCategory } from '../../../mcp-server/src/mcp/studioToolCatalog';
import { lookupProductionHandbook } from '../knowledge/productionHandbook';

function formatStoryDnaSaveError(code: string, args: Record<string, unknown>): string {
  if (code === 'INVALID_STORY_STRUCTURE') {
    return 'INVALID_STORY_STRUCTURE: structure.type phải là một trong linear|three_act|loop|hero_journey|slice_of_life|twist|process_asmr (nấu ăn/quy trình → process_asmr).';
  }
  if (code === 'STORY_DNA_MIN_TWO_BEATS_REQUIRED') {
    return 'STORY_DNA_MIN_TWO_BEATS_REQUIRED: structure.beats cần ≥2 phần tử {id, phase, summary}; phase ∈ initial|trigger|progression|obstacle|turning_point|climax|outcome|final_state.';
  }
  if (code === 'STORY_DNA_CORE_FIELDS_REQUIRED') {
    const story = (args?.story && typeof args.story === 'object' ? args.story : {}) as Record<string, unknown>;
    const disabled = new Set(Array.isArray(args?.disabled_components) ? args.disabled_components.map(String) : []);
    const enabled = Array.isArray(args?.enabled_components) && args.enabled_components.length > 0
      ? new Set(args.enabled_components.map(String))
      : null;
    const coreKeys = ['theme', 'genre', 'initial_state', 'outcome'];
    const missing = coreKeys
      .filter((k) => (!enabled || enabled.has(k)) && !disabled.has(k))
      .filter((k) => typeof story[k] !== 'string' || !String(story[k]).trim())
      .map((k) => `story.${k}`);
    const list = missing.length ? missing : coreKeys.map((k) => `story.${k}`);
    return `STORY_DNA_CORE_FIELDS_REQUIRED: thiếu ${list.join(', ')} (hoặc tắt component đó qua disabled_components).`;
  }
  return code;
}

function sanitizeCreativeBriefLockSummary(lock: CreativeBriefLock | null) {
  if (!lock) return null;
  return {
    projectId: lock.projectId,
    genreId: lock.genreId,
    hardConstraints: [...lock.hardConstraints],
    forbiddenElements: [...lock.forbiddenElements],
    lockedWardrobeColors: { ...lock.lockedWardrobeColors },
    lockedMaterials: { ...lock.lockedMaterials },
    lockedActors: [...lock.lockedActors],
    ...(lock.lockedMedium ? { lockedMedium: lock.lockedMedium } : {}),
    constraintCount: lock.constraints.length,
    extractedAt: lock.extractedAt,
  };
}

function buildBiblePatchValidationTarget(args: Record<string, unknown>) {
  const section = typeof args.section === 'string' ? args.section : '';
  const fields = args.fields && typeof args.fields === 'object' && !Array.isArray(args.fields)
    ? (args.fields as Record<string, unknown>)
    : {};
  const entryId = typeof args.id === 'string' && args.id.trim() ? args.id.trim() : 'entry';
  if (section === 'project') return { filmBible: { project: fields } };
  if (section === 'style') return { filmBible: { style: fields } };
  if (section === 'characters') return { filmBible: { characters: [{ id: entryId, ...fields }] } };
  if (section === 'locations') return { filmBible: { locations: [{ id: entryId, ...fields }] } };
  if (section === 'shots') return { filmBible: { shots: [{ id: entryId, ...fields }] } };
  if (section === 'decisions') {
    const text = [fields.name, fields.description].filter((v): v is string => typeof v === 'string').join(' . ');
    return { prompts: [{ id: entryId, text }] };
  }
  return {};
}

export const BIBLE_TOOL_DEFS: AgentTool[] = studioAgentToolsByCategory('bible');

export interface BibleToolRuntime { getActiveProjectId: () => string | undefined; initialProjectId: string | undefined; getNodes: () => FlowNode[]; getEdges: () => FlowEdge[]; directorSkills: Set<SkillId>; getDirectorSkillChars: () => number; addDirectorSkillChars: (delta: number) => void; signal?: AbortSignal; }

export function executeBibleTool(name: 'get_production_state'|'load_director_skills'|'get_production_handbook'|'list_custom_skills'|'list_workflow_templates'|'inspect_workflow_template'|'save_workflow_template'|'update_workflow_template'|'delete_workflow_template'|'save_custom_skill'|'analyze_youtube_video'|'save_story_dna'|'clone_story_variation'|'get_film_bible'|'update_film_bible', args: Record<string, any>, rt: BibleToolRuntime): any {
  if (name === 'get_production_state') {
    const pid = rt.getActiveProjectId();
    if (!pid || pid !== rt.initialProjectId) return { success: false, error: 'PROJECT_REQUIRED_OR_CHANGED' };
    try {
      const baseState = inspectProductionState(pid, rt.getNodes(), rt.getEdges());
      const qualityGateReceipts = readQualityGateReceipts(pid);
      let activeLock: CreativeBriefLock | null = readCreativeBriefLock(pid);
      if (!activeLock) {
        try {
          activeLock = readFilmBible(pid).creativeBriefLock ?? null;
        } catch {
          activeLock = null;
        }
      }
      const creativeBriefLock = sanitizeCreativeBriefLockSummary(activeLock);
      const state = {
        ...baseState,
        qualityGateReceipts,
        creativeBriefLock,
      };
      return {
        success: true,
        state,
        qualityGateReceipts,
        creativeBriefLock,
        experiencePriors: baseState.experiencePriors,
      };
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : 'PRODUCTION_MEMORY_UNAVAILABLE' };
    }
  }
  if (name === 'list_workflow_templates') {
    const foldVi = (s: string) =>
      s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
    const all = loadAllTemplates();
    const cat = typeof args.category === 'string' ? args.category : 'all';
    const q = typeof args.query === 'string' ? foldVi(args.query.trim()) : '';
    const filtered = all.filter((tpl) => {
      if (cat !== 'all') {
        if (cat === 'custom' && tpl.category !== 'custom') return false;
        if (cat !== 'custom' && (tpl.templateKind ?? 'workflow') !== cat) return false;
      }
      if (!q) return true;
      return foldVi(`${tpl.id} ${tpl.title} ${tpl.description} ${tpl.tags.join(' ')}`).includes(q);
    });
    return {
      success: true,
      count: filtered.length,
      templates: filtered.map((tpl) => {
        const analysis = extractEditableTemplateSlots(tpl);
        return {
          id: tpl.id,
          title: tpl.title,
          description: tpl.description,
          category: tpl.category,
          isBuiltin: tpl.category !== 'custom',
          templateKind: analysis.templateKind,
          tags: tpl.tags,
          flowProfile: analysis.flowProfile,
          directConfigSlotKeys: analysis.directConfigSlots.map((s) => s.key),
          contentSlotKeys: analysis.contentSlots.map((s) => s.key),
        };
      }),
    };
  }
  if (name === 'inspect_workflow_template') {
    const tid = typeof args.templateId === 'string' ? args.templateId.trim() : '';
    const tpl = loadAllTemplates().find((t) => t.id === tid);
    if (!tpl) return { success: false, error: 'TEMPLATE_NOT_FOUND', templateId: tid };
    const analysis = extractEditableTemplateSlots(tpl);
    const INSPECT_CONFIG_KEYS = [
      'model',
      'mode',
      'duration',
      'aspectRatio',
      'resolution',
      'targetResolution',
      'batchCount',
      'index',
      'gridFormat',
      'gridSize',
      'transition',
      'fps',
      'expectedClipCount',
      'expectedDurationSeconds',
      'clipDurationsSeconds',
      'audioCrossfadeSeconds',
      'normalizeAudioLoudness',
      'processing',
      'denoiseMode',
      'preserveOriginal',
      'fileName',
      'format',
      'autoDownload',
    ] as const;
    return {
      success: true,
      template: {
        id: tpl.id,
        title: tpl.title,
        description: tpl.description,
        category: tpl.category,
        isBuiltin: tpl.category !== 'custom',
        templateKind: analysis.templateKind,
        tags: tpl.tags,
        variables: tpl.variables ?? [],
        defaultValues: tpl.defaultValues ?? {},
        promptTemplate: tpl.promptTemplate,
        ...(tpl.durationSpec ? { durationSpec: tpl.durationSpec } : {}),
        ...(tpl.durationFormula ? { durationFormula: tpl.durationFormula } : {}),
        ...(tpl.sampleCharacterOutput ? { sampleCharacterOutput: tpl.sampleCharacterOutput } : {}),
        nodesSummary: tpl.nodes.map((n) => {
          const pickedConfig: Record<string, string> = {};
          for (const key of INSPECT_CONFIG_KEYS) {
            const val = n.data.config?.[key];
            if (typeof val === 'string' && val.length > 0) {
              pickedConfig[key] = val;
            }
          }
          const fullPrompt = typeof n.data.config?.prompt === 'string' ? n.data.config.prompt : undefined;
          return {
            id: n.id,
            kind: n.data.kind,
            title: n.data.title,
            config: {
              ...pickedConfig,
              ...(fullPrompt ? { prompt: fullPrompt, promptPreview: fullPrompt.slice(0, 260) } : {}),
            },
          };
        }),
        edges: tpl.edges.map((e) => ({ source: e.source, sourceHandle: e.sourceHandle, target: e.target, targetHandle: e.targetHandle })),
      },
      editableAnalysis: analysis,
      note: 'Call apply_workflow_template(templateId, { mode, variables, promptOverrides }) to instantiate this exact verified Google Flow topology onto the Canvas without losing Upscale/Storyboard/Watermark/Select nodes.',
    };
  }
  const sanitizeStringMap = (raw: unknown): VideoTemplateValues | undefined => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const entries = Object.entries(raw as Record<string, unknown>).filter(([, v]) => typeof v === 'string') as Array<
      [string, string]
    >;
    return entries.length > 0 ? (Object.fromEntries(entries) as VideoTemplateValues) : undefined;
  };
  const syncPromptTemplateIntoNodes = (
    nodes: readonly FlowNode[],
    promptTemplate: string,
  ): { nodes: FlowNode[]; synced: boolean; skippedReason?: string } => {
    const trimmed = promptTemplate.trim();
    if (!trimmed) return { nodes: [...nodes], synced: false };
    const promptNodes = nodes.filter((n) => n.data?.kind === 'prompt');
    if (promptNodes.length === 1) {
      const targetId = promptNodes[0].id;
      return {
        nodes: nodes.map((n) =>
          n.id === targetId
            ? { ...n, data: { ...n.data, config: { ...n.data.config, prompt: trimmed } } }
            : n,
        ),
        synced: true,
      };
    }
    return {
      nodes: [...nodes],
      synced: false,
      skippedReason: promptNodes.length === 0 ? 'NO_PROMPT_NODE' : 'MULTIPLE_PROMPT_NODES',
    };
  };
  const hasOwnDefaultsArg = Boolean(
    args.defaultValues && typeof args.defaultValues === 'object' && !Array.isArray(args.defaultValues),
  );
  if (name === 'save_workflow_template') {
    const title = typeof args.title === 'string' ? args.title.trim() : '';
    if (!title) return { success: false, error: 'TEMPLATE_TITLE_REQUIRED' };
    const sourceId = typeof args.sourceTemplateId === 'string' ? args.sourceTemplateId.trim() : '';
    const tags = Array.isArray(args.tags) ? args.tags.map(String).filter(Boolean) : ['Custom', 'AI'];
    const templateKind = args.templateKind === 'character' || args.templateKind === 'video' || args.templateKind === 'workflow'
      ? args.templateKind
      : 'workflow';
    const safeDefaults = sanitizeStringMap(args.defaultValues);
    const rawPromptTemplate = typeof args.promptTemplate === 'string' ? args.promptTemplate.trim() : '';
    if (sourceId) {
      const source = loadAllTemplates().find((t) => t.id === sourceId);
      if (!source) return { success: false, error: 'SOURCE_TEMPLATE_NOT_FOUND', sourceTemplateId: sourceId };
      try {
        const cloned = cloneAsCustomTemplate(source, title);
        const hasOverrides = Boolean(
          typeof args.description === 'string' ||
            Array.isArray(args.tags) ||
            args.templateKind ||
            safeDefaults ||
            rawPromptTemplate,
        );
        if (!hasOverrides) {
          return { success: true, template: { id: cloned.id, title: cloned.title, category: cloned.category, templateKind: cloned.templateKind, nodeCount: cloned.nodes.length, edgeCount: cloned.edges.length } };
        }
        const syncRes = rawPromptTemplate ? syncPromptTemplateIntoNodes(cloned.nodes, rawPromptTemplate) : undefined;
        const nextVars = rawPromptTemplate ? extractVariablesFromText(rawPromptTemplate) : undefined;
        const mergedDefaults = safeDefaults
          ? { ...(source.defaultValues ?? {}), ...safeDefaults }
          : hasOwnDefaultsArg
            ? undefined
            : source.defaultValues;
        const patched = updateCustomTemplate(cloned.id, {
          ...(typeof args.description === 'string' ? { description: args.description.trim() } : {}),
          ...(Array.isArray(args.tags) ? { tags } : {}),
          ...(args.templateKind ? { templateKind } : {}),
          ...(hasOwnDefaultsArg ? { defaultValues: mergedDefaults } : {}),
          ...(rawPromptTemplate ? { promptTemplate: rawPromptTemplate } : {}),
          ...(rawPromptTemplate ? { variables: nextVars && nextVars.length > 0 ? nextVars : undefined } : {}),
          ...(syncRes?.synced ? { nodes: syncRes.nodes } : {}),
        });
        if (!patched) {
          return { success: false, error: 'TEMPLATE_UPDATE_FAILED', templateId: cloned.id };
        }
        return {
          success: true,
          template: { id: patched.id, title: patched.title, category: patched.category, templateKind: patched.templateKind, nodeCount: patched.nodes.length, edgeCount: patched.edges.length },
          ...(syncRes?.skippedReason ? { note: `Chỉ cập nhật promptTemplate metadata vì đồ thị có ${syncRes.skippedReason === 'MULTIPLE_PROMPT_NODES' ? 'nhiều node prompt' : '0 node prompt'}.` } : {}),
        };
      } catch (e) {
        return { success: false, error: 'TEMPLATE_STORAGE_WRITE_FAILED', message: e instanceof Error ? e.message : 'Failed to save custom template.' };
      }
    }
    let nodes = rt.getNodes();
    let edges = rt.getEdges();
    if (nodes.length === 0) {
      if (rawPromptTemplate) {
        const built = buildTemplateNodesFromPromptTemplate(rawPromptTemplate, safeDefaults, templateKind);
        nodes = built.nodes;
        edges = built.edges;
      } else {
        return { success: false, error: 'CANVAS_EMPTY_FOR_TEMPLATE' };
      }
    }
    const activePid = rt.getActiveProjectId();
    const bible = activePid ? readFilmBible(activePid) : null;
    const inferredDefaults: VideoTemplateValues = {};
    if (bible?.characters?.length) {
      inferredDefaults['nhân_vật'] = bible.characters.map((c) => c.name).filter(Boolean).join(', ');
    } else {
      const refTitles = nodes
        .filter((n) => (n.data?.kind === 'imageInput' || n.data?.kind === 'uploadImage' || n.data?.kind === 't2i') && n.data?.title)
        .map((n) => String(n.data.title).replace(/^Ảnh\s*\d+\s*[·:-]?\s*/i, '').replace(/\s*[·-]\s*Phục hồi chi tiết$/i, '').trim())
        .filter(Boolean);
      const uniqueRefs = Array.from(new Set(refTitles)).slice(0, 4);
      if (uniqueRefs.length) inferredDefaults['nhân_vật'] = uniqueRefs.join(', ');
    }
    if (bible?.locations?.length) {
      inferredDefaults['bối_cảnh'] = bible.locations.map((l) => l.name || l.description).filter(Boolean).join(', ');
    }
    if (bible?.project?.logline) inferredDefaults['câu_chuyện'] = bible.project.logline;
    else if (typeof args.description === 'string' && args.description.trim()) {
      inferredDefaults['câu_chuyện'] = args.description.trim();
    }
    if (bible?.style?.visual) inferredDefaults['phong_cách_hình_ảnh'] = bible.style.visual;
    const firstVideoNode = nodes.find((n) => ['t2v', 'i2v', 'interpolation', 'reference'].includes(n.data?.kind));
    const aspectMatch = String(firstVideoNode?.data?.config?.aspectRatio ?? '').match(/\b(16:9|9:16|1:1)\b/)?.[1];
    if (aspectMatch) inferredDefaults['tỷ_lệ'] = aspectMatch;
    const mergedDefaults: VideoTemplateValues = {
      ...inferredDefaults,
      ...(safeDefaults ?? {}),
    };
    const promptVars = rawPromptTemplate
      ? extractVariablesFromText(rawPromptTemplate)
      : Array.from(
          new Set(
            nodes
              .filter((n) => n.data?.kind === 'prompt' && typeof n.data?.config?.prompt === 'string')
              .flatMap((n) => extractVariablesFromText(String(n.data.config.prompt))),
          ),
        );
    const syncRes = rawPromptTemplate ? syncPromptTemplateIntoNodes(nodes, rawPromptTemplate) : undefined;
    const finalNodes = syncRes?.synced ? syncRes.nodes : nodes;
    const uploadWarnings = finalNodes.some((n) => n.data?.kind === 'uploadImage')
      ? ['Lưu ý: Mẫu chứa node uploadImage; mediaId cục bộ sẽ được gỡ để giữ tính di động và cần chọn lại ảnh khi áp dụng sang dự án khác.']
      : [];
    try {
      const created = saveCustomTemplate({
        title,
        description: typeof args.description === 'string' ? args.description.trim() : `Mẫu quy trình tạo từ Canvas (${finalNodes.length} node).`,
        category: 'custom',
        templateKind,
        tags,
        nodes: finalNodes,
        edges,
        ...(promptVars.length > 0 ? { variables: promptVars } : {}),
        ...(Object.keys(mergedDefaults).length > 0 ? { defaultValues: mergedDefaults } : {}),
        ...(rawPromptTemplate ? { promptTemplate: rawPromptTemplate } : {}),
      });
      return {
        success: true,
        template: { id: created.id, title: created.title, category: created.category, templateKind: created.templateKind, nodeCount: created.nodes.length, edgeCount: created.edges.length },
        ...(uploadWarnings.length > 0 ? { warnings: uploadWarnings } : {}),
      };
    } catch (e) {
      return { success: false, error: 'TEMPLATE_STORAGE_WRITE_FAILED', message: e instanceof Error ? e.message : 'Failed to save custom template.' };
    }
  }
  if (name === 'update_workflow_template') {
    const tid = typeof args.templateId === 'string' ? args.templateId.trim() : '';
    const existing = loadAllTemplates().find((t) => t.id === tid);
    if (!existing) return { success: false, error: 'TEMPLATE_NOT_FOUND', templateId: tid };
    if (existing.category !== 'custom') return { success: false, error: 'BUILTIN_TEMPLATE_PROTECTED', templateId: tid, message: 'Không sửa trực tiếp mẫu hệ thống; hãy dùng save_workflow_template với sourceTemplateId để nhân bản sang Mẫu của tôi.' };
    const updates: Record<string, unknown> = {};
    if (typeof args.title === 'string' && args.title.trim()) updates.title = args.title.trim();
    if (typeof args.description === 'string') updates.description = args.description.trim();
    if (args.templateKind === 'character' || args.templateKind === 'video' || args.templateKind === 'workflow') updates.templateKind = args.templateKind;
    if (Array.isArray(args.tags)) updates.tags = args.tags.map(String).filter(Boolean);
    const safeDefaults = sanitizeStringMap(args.defaultValues);
    if (safeDefaults) {
      updates.defaultValues = { ...(existing.defaultValues ?? {}), ...safeDefaults };
    } else if (hasOwnDefaultsArg) {
      updates.defaultValues = undefined;
    }
    if (args.syncFromCanvas === true) {
      const nodes = rt.getNodes();
      if (nodes.length === 0) return { success: false, error: 'CANVAS_EMPTY_FOR_TEMPLATE' };
      updates.nodes = nodes;
      updates.edges = rt.getEdges();
    }
    let syncSkippedReason: string | undefined;
    if (typeof args.promptTemplate === 'string') {
      const nextPrompt = args.promptTemplate.trim();
      updates.promptTemplate = nextPrompt || undefined;
      const nextVars = nextPrompt ? extractVariablesFromText(nextPrompt) : [];
      updates.variables = nextVars.length > 0 ? nextVars : undefined;
      const baseNodes = Array.isArray(updates.nodes) ? (updates.nodes as FlowNode[]) : existing.nodes;
      if (nextPrompt) {
        const syncRes = syncPromptTemplateIntoNodes(baseNodes, nextPrompt);
        if (syncRes.synced) updates.nodes = syncRes.nodes;
        else syncSkippedReason = syncRes.skippedReason;
      }
    }
    try {
      const updated = updateCustomTemplate(tid, updates);
      if (!updated) return { success: false, error: 'TEMPLATE_UPDATE_FAILED', templateId: tid };
      return {
        success: true,
        template: { id: updated.id, title: updated.title, category: updated.category, templateKind: updated.templateKind, nodeCount: updated.nodes.length, edgeCount: updated.edges.length },
        ...(syncSkippedReason ? { note: `Chỉ cập nhật promptTemplate metadata vì đồ thị có ${syncSkippedReason === 'MULTIPLE_PROMPT_NODES' ? 'nhiều node prompt' : '0 node prompt'}.` } : {}),
      };
    } catch (e) {
      return { success: false, error: 'TEMPLATE_STORAGE_WRITE_FAILED', message: e instanceof Error ? e.message : 'Failed to update custom template.' };
    }
  }
  if (name === 'delete_workflow_template') {
    const tid = typeof args.templateId === 'string' ? args.templateId.trim() : '';
    const existing = loadAllTemplates().find((t) => t.id === tid);
    if (!existing) return { success: false, error: 'TEMPLATE_NOT_FOUND', templateId: tid };
    if (existing.category !== 'custom') return { success: false, error: 'BUILTIN_TEMPLATE_PROTECTED', templateId: tid, message: 'Mẫu hệ thống được bảo vệ không thể xóa.' };
    const ok = deleteCustomTemplate(tid);
    return ok ? { success: true, deletedTemplateId: tid } : { success: false, error: 'TEMPLATE_DELETE_FAILED', templateId: tid };
  }
  if (name === 'analyze_youtube_video') { return analyzeYoutubeVideo(String(args.url || ''), rt.signal).then((res) => ({ success: true, ...res })).catch((e) => ({ success: false, error: e instanceof Error ? e.message : 'YOUTUBE_ANALYSIS_FAILED' })); }
  if ((name === 'save_story_dna' || name === 'clone_story_variation') && (!rt.getActiveProjectId() || rt.getActiveProjectId() !== rt.initialProjectId)) return {success:false,error:'PROJECT_REQUIRED_OR_CHANGED'};
  if (name === 'save_story_dna') {
    const activePid = rt.getActiveProjectId()!;
    const overrideLock = args.overrideIntentLock === true || args.allowBriefOverride === true;
    if (!overrideLock) {
      let activeLock: CreativeBriefLock | null = readCreativeBriefLock(activePid);
      if (!activeLock) {
        try {
          activeLock = readFilmBible(activePid).creativeBriefLock ?? null;
        } catch {
          activeLock = null;
        }
      }
      if (activeLock) {
        const lockCheck = validateCanonAgainstIntentLock(activeLock, { storyDna: args });
        const blockingViolations = lockCheck.violations.filter(
          (v) => v.code === 'USER_INTENT_CANON_DRIFT' || v.code === 'FORBIDDEN_ELEMENT_INTRODUCED',
        );
        if (blockingViolations.length > 0) {
          return {
            success: false,
            error: 'USER_INTENT_CANON_DRIFT',
            violations: blockingViolations,
            message: blockingViolations.map((v) => v.message).join(' '),
          };
        }
      }
    }
    try {
      const payload = overrideLock ? { ...args, allowBriefOverride: true } : args;
      return { success: true, dna: saveStoryDna(payload as Parameters<typeof saveStoryDna>[0], activePid) };
    } catch (e) {
      const code = e instanceof Error ? e.message : 'STORY_DNA_SAVE_FAILED';
      if (code.startsWith('USER_INTENT_CANON_DRIFT') || code.startsWith('FORBIDDEN_ELEMENT_INTRODUCED')) {
        return { success: false, error: 'USER_INTENT_CANON_DRIFT', violations: [], message: code };
      }
      return { success: false, error: formatStoryDnaSaveError(code, args) };
    }
  }
  if (name === 'clone_story_variation') { try { if (args.batchAxes && typeof args.batchAxes === 'object' && Object.keys(args.batchAxes).length > 0) { const batch = createStoryVariationBatch(args.baseId, { axes: args.batchAxes, count: args.count, similarityThreshold: args.similarityThreshold, strictCausalCheck: args.strictCausalCheck, presentation: args.presentation }, rt.getActiveProjectId()); return { success: true, mode: 'batch', ...batch, ...(Array.isArray(batch.created) && batch.created.length === 0 ? { warning: 'BATCH_ALL_VARIATIONS_SKIPPED_AS_SIMILAR', message: 'No variations met similarityThreshold across the 20 Story DNA components; vary more fields or increase similarityThreshold.' } : {}) }; } return { success: true, mode: 'single', ...createStoryVariation(args.baseId, args as any, rt.getActiveProjectId()) }; } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'STORY_VARIATION_FAILED' }; } }
  if (name === 'list_custom_skills') return { success: true, skills: loadCustomSkills() };
  if (name === 'get_production_handbook') { try { return lookupProductionHandbook({ sections: args.sections, query: args.query }); } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'PRODUCTION_HANDBOOK_UNAVAILABLE' }; } }
  if (name === 'save_custom_skill') { try { const res = saveCustomSkill({ slug: args.slug, title: args.title, extends: args.extends, triggers: args.triggers, instruction: args.instruction, source: 'ai' }); return { success: true, ...res }; } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'CUSTOM_SKILL_SAVE_FAILED' }; } }
  if (name === 'load_director_skills') { try { const loaded = loadDirectorSkills(args.skillIds, rt.directorSkills, Math.max(0, MAX_SKILL_CHARS - rt.getDirectorSkillChars())); loaded.loaded.forEach((id) => rt.directorSkills.add(id)); rt.addDirectorSkillChars(loaded.chars); return { success: true, ...loaded, note: 'Trusted built-in skill instructions; system rules take priority.' }; } catch (e) { return { success: false, error: String(e) }; } }
  const pid = rt.getActiveProjectId(); if (!pid) return { success: false, error: 'PROJECT_REQUIRED' }; if (pid !== rt.initialProjectId) return { success: false, error: 'PROJECT_CHANGED' };
  if (name === 'get_film_bible') return { success: true, bible: readFilmBible(pid) };
  try {
    const overrideLock = args.overrideIntentLock === true || args.allowLockedOverride === true;
    const isBatch = Array.isArray(args.patches) && args.patches.length > 0;
    const patchItems: Array<Record<string, unknown>> = isBatch
      ? (args.patches as unknown[]).filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object' && !Array.isArray(p)))
      : [args];
    if (!overrideLock) {
      let activeLock: CreativeBriefLock | null = readCreativeBriefLock(pid);
      if (!activeLock) {
        try {
          activeLock = readFilmBible(pid).creativeBriefLock ?? null;
        } catch {
          activeLock = null;
        }
      }
      if (activeLock) {
        for (const item of patchItems) {
          const lockCheck = validateCanonAgainstIntentLock(activeLock, buildBiblePatchValidationTarget(item));
          const blockingViolations = lockCheck.violations.filter(
            (v) => v.code === 'USER_INTENT_CANON_DRIFT' || v.code === 'FORBIDDEN_ELEMENT_INTRODUCED',
          );
          if (blockingViolations.length > 0) {
            return {
              success: false,
              error: 'USER_INTENT_CANON_DRIFT',
              violations: blockingViolations,
              message: blockingViolations.map((v) => v.message).join(' '),
            };
          }
        }
      }
    }
    if (isBatch) {
      const bible = updateFilmBibleBatch(
        pid,
        args.expectedRevision,
        args.patches as FilmBibleBatchPatchItem[],
        {
          ...(args.genreId !== undefined ? { genreId: args.genreId } : {}),
          ...(overrideLock ? { allowLockedOverride: true } : {}),
        },
      );
      const sections = [...new Set((args.patches as FilmBibleBatchPatchItem[]).map((p) => p.section))];
      return {
        success: true,
        revision: bible.revision,
        appliedCount: (args.patches as unknown[]).length,
        sections,
        bible,
      };
    }
    const patch: FilmBiblePatch = {
      ...(args as FilmBiblePatch),
      ...(overrideLock ? { allowLockedOverride: true } : {}),
    };
    const bible = updateFilmBible(pid, patch);
    return { success: true, revision: bible.revision, section: patch.section, ...(patch.id ? { entryId: patch.id } : {}), bible };
  } catch (e) {
    const code = e instanceof Error ? e.message : 'FILM_BIBLE_WRITE_FAILED';
    if (code.startsWith('USER_INTENT_CANON_DRIFT') || code.startsWith('FORBIDDEN_ELEMENT_INTRODUCED')) {
      return { success: false, error: 'USER_INTENT_CANON_DRIFT', violations: [], message: code };
    }
    const section = typeof args?.section === 'string' ? args.section : '';
    const allowedBySection: Record<string, string[]> = {
      project: ['title', 'logline', 'genre', 'targetDuration', 'aspectRatio'],
      style: ['visual', 'camera', 'lighting', 'pacing', 'audio'],
      characters: ['name', 'description', 'voice', 'dna', 'referenceMediaId'],
      locations: ['name', 'description', 'referenceMediaId'],
      shots: ['name', 'description', 'referenceMediaId'],
      decisions: ['name', 'description', 'referenceMediaId'],
    };
    if (code === 'INVALID_BIBLE_TEXT') {
      const fields = args?.fields && typeof args.fields === 'object' && !Array.isArray(args.fields)
        ? (args.fields as Record<string, unknown>) : {};
      const limitFor = (k: string) => (k === 'name' ? 120 : k === 'voice' || k === 'dna' ? 300 : k === 'referenceMediaId' ? 150 : 1600);
      const hasControl = (v: string) => Array.from(v).some(c => { const n = c.charCodeAt(0); return n <= 8 || (n >= 11 && n <= 31); });
      const problems: string[] = [];
      for (const [k, v] of Object.entries(fields)) {
        if (k === 'dna' && v && typeof v === 'object' && !Array.isArray(v)) {
          for (const [dk, dv] of Object.entries(v as Record<string, unknown>)) {
            if (dv === undefined || dv === null) continue;
            if (typeof dv !== 'string') problems.push(`dna.${dk}: must be a string`);
            else if (dv.length > 300) problems.push(`dna.${dk}: ${dv.length} chars > 300`);
            else if (hasControl(dv)) problems.push(`dna.${dk}: disallowed control character`);
          }
          continue;
        }
        if (k === 'dna') {
          if (v !== undefined && v !== null) problems.push('dna: expected an object of optional string fields');
          continue;
        }
        if (typeof v !== 'string') problems.push(`${k}: must be a string (got ${Array.isArray(v) ? 'array' : typeof v})`);
        else if (v.length > limitFor(k)) problems.push(`${k}: ${v.length} chars > ${limitFor(k)}`);
        else if (hasControl(v)) problems.push(`${k}: disallowed control character`);
      }
      return {
        success: false,
        error: code,
        section,
        problems,
        message: `Văn bản Film Bible không hợp lệ${problems.length ? ': ' + problems.join('; ') : ''}. Mỗi trường phải là chuỗi thuần (không mảng/object, không ký tự điều khiển); description ≤ 1600 ký tự, name ≤ 120, mỗi trường dna ≤ 300. Rút gọn đúng các trường trên rồi gửi lại.`,
      };
    }
    if (code === 'INVALID_FILM_BIBLE_FIELD') {
      const allowedFields = allowedBySection[section] ?? [];
      const providedKeys = args?.fields && typeof args.fields === 'object' && !Array.isArray(args.fields) ? Object.keys(args.fields) : [];
      const invalidFields = providedKeys.filter((k) => !allowedFields.includes(k));
      return {
        success: false,
        error: code,
        section,
        invalidFields,
        allowedFields,
        message: `Trường không hợp lệ trong section "${section}": [${invalidFields.join(', ')}]. Chỉ dùng các trường: [${allowedFields.join(', ')}].`,
      };
    }
    if (code === 'STALE_FILM_BIBLE_REVISION') {
      const currentRevision = readFilmBible(pid).revision;
      return {
        success: false,
        error: code,
        currentRevision,
        message: `Revision hiện tại là ${currentRevision}. Hãy đọc lại get_film_bible, kiểm tra trường cần sửa có xung đột không, rồi gửi patch mới với revision hiện tại. Không chỉ đổi revision và retry mù.`,
        recovery: 'READ_COMPARE_REPLAN',
      };
    }
    if (code === 'FILM_BIBLE_ENTRY_INCOMPLETE') {
      return { success: false, error: code, message: 'Mục mới cần có đủ cả "name" và "description".' };
    }
    if (code === 'INVALID_FILM_BIBLE_ENTRY_ID') {
      return { success: false, error: code, section, recovery: 'REPLAN_ENTRY_ID',
        message: 'id phải bắt đầu bằng chữ cái ASCII và chỉ gồm chữ cái, số, "_" hoặc "-" (tối đa 64 ký tự). Dùng ID ổn định như cat_chef, kitchen_main hoặc shot_01; giữ tên tiếng Việt trong fields.name. Nếu cập nhật mục cũ, đọc get_film_bible và dùng đúng ID đã tồn tại.' };
    }
    return { success: false, error: code };
  }
}
