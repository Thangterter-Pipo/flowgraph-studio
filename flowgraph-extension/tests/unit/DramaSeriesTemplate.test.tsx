// @vitest-environment happy-dom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BUILTIN_TEMPLATES, type WorkflowTemplate } from '../../src/ui/studio/workflowTemplates';
import {
  buildVnRealityDrama12Scene,
  VN_REALITY_DRAMA_TEMPLATE_ID,
} from '../../src/ui/studio/builtinTemplates/dramaSeriesWorkflowTemplates';
import { validateWorkflowGraph } from '../../src/ui/studio/studioGraphValidation';
import { planGraph } from '../../src/runtime/GraphPlanner';
import {
  checkDocumentedNodeCapability,
  isRetiredFlowModel,
} from '../../src/agent/knowledge/flowCapabilitySnapshot';
import { auditPrompt } from '../../src/ui/studio/promptSkills/promptRules';
import {
  extractTemplateVariables,
  resolveTemplateWithVariables,
} from '../../src/ui/studio/videoTemplateVariables';
import { TemplatesModal } from '../../src/ui/studio/TemplatesModal';

const VIDEO_KINDS = new Set(['i2v', 'reference', 't2v', 'interpolation']);
const MAX_PROMPT_CHARS = 1150;

function extractAllQuotedDialogues(prompt: string): string[] {
  const out: string[] = [];
  const re = /"((?:\\.|[^"\\])+)"|“([^”]+)”/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(prompt)) !== null) {
    const text = (m[1] ?? m[2] ?? '').trim();
    if (text) out.push(text);
  }
  return out;
}

function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Built-in 12-Scene 9:16 Vietnamese Reality Drama Workflow Template', () => {
  const builtin = BUILTIN_TEMPLATES.find((t) => t.id === VN_REALITY_DRAMA_TEMPLATE_ID)!;

  it('is registered in BUILTIN_TEMPLATES with workflow taxonomy, dual 96s/120s presets, and honest uncaptured empty state', () => {
    expect(builtin).toBeDefined();
    expect(builtin.templateKind).toBe('workflow');
    expect(builtin.title).toContain('Drama Đời Thực Việt 9:16');
    expect(builtin.sample).toBeUndefined();
    expect(builtin.preview).toBeUndefined();

    expect(builtin.nodes).toHaveLength(39);
    expect(builtin.edges).toHaveLength(57);
    expect(builtin.nodes.length).toBeLessThan(100);

    expect(builtin.durationFormula).toBeDefined();
    expect(builtin.durationFormula?.mode).toBe('multi-scene-concat');
    expect(builtin.durationFormula?.shotCount).toBe(12);
    expect(builtin.durationFormula?.secondsPerShot).toBe(8);
    expect(builtin.durationFormula?.totalSeconds).toBe(96);
    expect(builtin.durationFormula?.extendStages).toBe(0);
    expect(builtin.durationFormula?.presets?.map((p) => p.totalDuration)).toEqual(['96s', '120s']);
    expect(builtin.durationFormula?.presets?.[0].label).toContain('Veo 3.1 Lite');
    expect(builtin.durationFormula?.presets?.[1].label).toContain('Omni 1.2 Flash');

    const extracted = extractTemplateVariables(builtin);
    for (const key of builtin.variables ?? []) {
      expect(extracted).toContain(key);
      expect(String(builtin.defaultValues?.[key] ?? '').trim().length, `missing default for ${key}`).toBeGreaterThan(0);
    }
  });

  it('passes GraphValidator with 0 errors, 0 PROMPT warnings, 0 cycles, non-overlapping layout, and Flow capability compliance', () => {
    const report = validateWorkflowGraph(builtin.nodes, builtin.edges, 'drama-series-test-proj');
    expect(report.valid, JSON.stringify(report.errors, null, 2)).toBe(true);
    expect(report.errors).toHaveLength(0);
    const promptWarnings = report.warnings.filter((w) => w.code.startsWith('PROMPT_'));
    expect(promptWarnings, JSON.stringify(promptWarnings, null, 2)).toHaveLength(0);

    const plan = planGraph(
      builtin.nodes.map((n) => ({ id: n.id, kind: n.data.kind })),
      builtin.edges.map((e) => ({
        ...e,
        sourceHandle: e.sourceHandle ?? undefined,
        targetHandle: e.targetHandle ?? undefined,
      })),
    );
    expect(plan.cycles).toEqual([]);

    const coords = new Set<string>();
    for (const n of builtin.nodes) {
      const pos = `${n.position.x},${n.position.y}`;
      expect(coords.has(pos), `overlapping node at ${pos}: ${n.id}`).toBe(false);
      coords.add(pos);

      const capBlock = checkDocumentedNodeCapability({ kind: n.data.kind, config: n.data.config });
      expect(capBlock, `capability block on ${n.id}: ${capBlock?.message}`).toBeNull();
    }
  });

  it('enforces 2026-12-09 active models (Nano Banana 2 + Veo 3.1 - Lite 8s default, Omni 1.2 Flash 10s variant) with zero retired models or extend', () => {
    expect(builtin.nodes.some((n) => n.data.kind === 'extend')).toBe(false);

    const t2iNodes = builtin.nodes.filter((n) => n.data.kind === 't2i');
    expect(t2iNodes).toHaveLength(6); // 3 Hero Refs + 3 Keyframes (S01, S08, S09)
    for (const n of t2iNodes) {
      expect(n.data.config.model).toBe('🍌 Nano Banana 2');
      expect(n.data.config.model).not.toMatch(/Nano Banana Pro/i);
      expect(n.data.config.usageKey).toBe('NARWHAL');
      expect(n.data.config.aspectRatio).toBe('9:16');
    }

    const videoNodes = builtin.nodes.filter((n) => VIDEO_KINDS.has(n.data.kind));
    expect(videoNodes).toHaveLength(12);
    for (const n of videoNodes) {
      expect(n.data.config.model).toBe('Veo 3.1 - Lite');
      expect(isRetiredFlowModel(n.data.config.model)).toBe(false);
      expect(n.data.config.duration).toBe('8 seconds');
      expect(n.data.config.aspectRatio).toBe('9:16');
      expect(n.data.config.resolution).toBe('720p');
      expect(n.data.config.usageKey).toBe(n.data.kind === 'i2v' ? 'veo_3_1_i2v_lite' : 'veo_3_1_r2v_lite');
    }

    // Factory fail-closed guard + automatic Omni selection for secondsPerShot: 10
    expect(() =>
      buildVnRealityDrama12Scene({ model: 'Veo 3.1 - Lite', secondsPerShot: 10 }),
    ).toThrow(/Veo 3\.1 - Lite/i);
    const inferredOmni120 = buildVnRealityDrama12Scene({ secondsPerShot: 10 });
    expect(
      inferredOmni120.nodes
        .filter((n) => VIDEO_KINDS.has(n.data.kind))
        .every((n) => n.data.config.model === 'Omni 1.2 Flash' && n.data.config.duration === '10 seconds'),
    ).toBe(true);

    // 120s (12 x 10s) Omni 1.2 Flash factory variant
    const omni120 = buildVnRealityDrama12Scene({ model: 'Omni 1.2 Flash', secondsPerShot: 10 });
    expect(omni120.durationFormula?.totalSeconds).toBe(120);
    expect(omni120.durationFormula?.secondsPerShot).toBe(10);
    expect(omni120.defaultValues?.['thời_lượng']).toBe('120s');
    const omniVideos = omni120.nodes.filter((n) => VIDEO_KINDS.has(n.data.kind));
    expect(omniVideos).toHaveLength(12);
    for (const n of omniVideos) {
      expect(n.data.config.model).toBe('Omni 1.2 Flash');
      expect(n.data.config.duration).toBe('10 seconds');
      expect(n.data.config.usageKey).toBe(n.data.kind === 'i2v' ? 'abra_i2v_10s' : 'abra_r2v_10s');
      expect(checkDocumentedNodeCapability({ kind: n.data.kind, config: n.data.config })).toBeNull();
    }
    const omniConcat = omni120.nodes.find((n) => n.data.kind === 'videoConcat');
    expect(omniConcat?.data.config.expectedDurationSeconds).toBe('120');
    const omniReport = validateWorkflowGraph(omni120.nodes, omni120.edges, 'drama-omni-120s');
    expect(omniReport.valid, JSON.stringify(omniReport.errors, null, 2)).toBe(true);
  });

  it('enforces <= 3 references per node, i2v Start XOR Refs, S10->S11 videoLastFrame bridge, and ordered 12-clip videoConcat -> download', () => {
    for (const n of builtin.nodes) {
      const incoming = builtin.edges.filter((e) => e.target === n.id);
      const refEdges = incoming.filter((e) => e.targetHandle === 'references');
      expect(refEdges.length, `${n.id} exceeds 3 references`).toBeLessThanOrEqual(3);

      if (n.data.kind === 'i2v') {
        const hasStart = incoming.some((e) => e.targetHandle === 'image');
        const hasRefs = refEdges.length > 0;
        expect(hasStart && hasRefs, `${n.id} violates Start XOR Refs`).toBe(false);
        expect(hasStart, `${n.id} should use Start frame input`).toBe(true);
      }

      if (n.data.kind === 'reference') {
        expect(refEdges.length, `${n.id} reference node requires 1..3 refs`).toBeGreaterThanOrEqual(1);
      }
    }

    // Continuous S10 -> videoLastFrame -> S11 bridge
    const lfNode = builtin.nodes.find((n) => n.id === 'vd12-s11-lastframe');
    expect(lfNode?.data.kind).toBe('videoLastFrame');
    expect(builtin.edges.some((e) => e.source === 'vd12-s10-video' && e.target === 'vd12-s11-lastframe')).toBe(true);
    expect(
      builtin.edges.some(
        (e) => e.source === 'vd12-s11-lastframe' && e.target === 'vd12-s11-video' && e.targetHandle === 'image',
      ),
    ).toBe(true);

    // Ordered S01..S12 concat -> download
    const concat = builtin.nodes.find((n) => n.id === 'vd12-concat')!;
    expect(concat.data.kind).toBe('videoConcat');
    expect(concat.data.config.expectedClipCount).toBe('12');
    expect(concat.data.config.expectedDurationSeconds).toBe('96');
    expect(concat.data.config.transition).toBe('cut');
    expect(concat.data.config.fps).toBe('24');
    expect(concat.data.config.audioCrossfadeSeconds).toBe('0.2');
    expect(concat.data.config.normalizeAudioLoudness).toBe('true');

    const concatSources = builtin.edges
      .filter((e) => e.target === 'vd12-concat' && e.targetHandle === 'videos')
      .map((e) => e.source);
    expect(concatSources).toEqual(
      Array.from({ length: 12 }, (_, idx) => `vd12-s${String(idx + 1).padStart(2, '0')}-video`),
    );

    expect(
      builtin.edges.some(
        (e) => e.source === 'vd12-concat' && e.sourceHandle === 'video' && e.target === 'vd12-download',
      ),
    ).toBe(true);
  });

  it('passes strict prompt hygiene and NamDrama 12-scene dialogue rules across all 18 prompts (raw and default-resolved)', () => {
    const resolved = resolveTemplateWithVariables(builtin, builtin.defaultValues ?? {});
    const rawPromptNodes = builtin.nodes.filter((n) => n.data.kind === 'prompt');
    const resolvedPromptNodes = resolved.nodes.filter((n) => n.data.kind === 'prompt');
    expect(rawPromptNodes).toHaveLength(18); // 3 char refs + 3 keyframes + 12 video scenes

    for (let i = 0; i < rawPromptNodes.length; i += 1) {
      const rawNode = rawPromptNodes[i];
      const resNode = resolvedPromptNodes[i];
      const rawText = String(rawNode.data.config.prompt ?? '');
      const resText = String(resNode.data.config.prompt ?? '');

      expect(rawText.length, `${rawNode.id} raw prompt > ${MAX_PROMPT_CHARS} chars`).toBeLessThanOrEqual(
        MAX_PROMPT_CHARS,
      );
      expect(resText.length, `${resNode.id} resolved prompt (${resText.length}) > ${MAX_PROMPT_CHARS} chars`).toBeLessThanOrEqual(
        MAX_PROMPT_CHARS,
      );

      for (const [label, text] of [
        ['raw', rawText],
        ['resolved', resText],
      ] as const) {
        expect(text.startsWith('NO TEXT IN THE IMAGE.'), `${rawNode.id} (${label}) missing text policy`).toBe(true);
        expect(text, `${rawNode.id} (${label}) contains em-dash`).not.toContain('\u2014');
        expect(text, `${rawNode.id} (${label}) contains ambiguous "hoặc"`).not.toMatch(/\bhoặc\b/i);
        expect(text, `${rawNode.id} (${label}) contains ambiguous prop slash`).not.toContain('/');
        expect(text, `${rawNode.id} (${label}) missing real optical lens`).toMatch(/\b(?:35mm|50mm|85mm)\s+lens\b/i);
        expect(text, `${rawNode.id} (${label}) has night/daylight contradiction`).not.toMatch(/\bnight\b.*\bdaylight\b/i);

        const issues = auditPrompt(text, { requireTextPolicy: true });
        expect(issues, `${rawNode.id} (${label}) audit issues: ${JSON.stringify(issues)}`).toEqual([]);
      }
    }

    // Scene-specific video prompt checks (S01..S12)
    const multiCharScenes = new Set(['s02', 's03', 's04', 's06', 's07', 's08', 's09', 's10', 's11']);
    for (let idx = 1; idx <= 12; idx += 1) {
      const code = `s${String(idx).padStart(2, '0')}`;
      const sceneNode = resolvedPromptNodes.find((n) => n.id === `vd12-${code}-prompt`)!;
      const text = String(sceneNode.data.config.prompt ?? '');

      expect(text, `${code} must forbid BGM`).toMatch(/no background music/i);
      expect(text, `${code} must forbid subtitles`).toMatch(/no subtitles/i);
      if (multiCharScenes.has(code)) {
        expect(text, `${code} multi-character shot must keep silent listener lips closed`).toMatch(
          /closed (?:lips|mouth)|lips (?:closed|pressed shut)/i,
        );
      }

      const dialogues = extractAllQuotedDialogues(text);
      expect(dialogues, `${code} must contain exactly 1 spoken Vietnamese utterance`).toHaveLength(1);
      const dialogue = dialogues[0];
      expect(dialogue, `${code} dialogue must contain Vietnamese diacritics`).toMatch(/[ăâđêôơưàáạảãèéẹẻẽìíịỉĩòóọỏõùúụủũỳýỵỷỹ]/i);
      expect(dialogue, `${code} dialogue must contain zero digits`).not.toMatch(/\d/);
      const wc = countWords(dialogue);
      expect(wc, `${code} dialogue "${dialogue}" word count ${wc} outside 12..16`).toBeGreaterThanOrEqual(12);
      expect(wc, `${code} dialogue "${dialogue}" word count ${wc} outside 12..16`).toBeLessThanOrEqual(16);
      expect(dialogue, `${code} dialogue should end with expressive punctuation`).toMatch(/(?:!|\?!)$/);

      if (code === 's12') {
        expect(dialogue, 'S12 must be a two-clause comma-antithesis moral maxim ending in !').toMatch(
          /^[^,]+,\s+nhưng\s+[^!]+!$/i,
        );
      }
    }
  });

  it('keeps default 96s on Veo 3.1 - Lite (8s), upgrades 120s to Omni 1.2 Flash (10s), guards plan-gated durations, and never mutates BUILTIN_TEMPLATES', () => {
    const builtinSnapshotBefore = JSON.stringify(builtin);

    // Default 96s stays Veo 3.1 - Lite at 8 seconds (12 * 8 = 96s)
    const defaultResolved = resolveTemplateWithVariables(builtin, builtin.defaultValues ?? {});
    const defaultVideos = defaultResolved.nodes.filter((n) => VIDEO_KINDS.has(n.data.kind));
    expect(defaultVideos).toHaveLength(12);
    let defaultSum = 0;
    for (const n of defaultVideos) {
      expect(n.data.config.model).toBe('Veo 3.1 - Lite');
      expect(n.data.config.duration).toBe('8 seconds');
      expect(n.data.config.usageKey).toBe(n.data.kind === 'i2v' ? 'veo_3_1_i2v_lite' : 'veo_3_1_r2v_lite');
      expect(checkDocumentedNodeCapability({ kind: n.data.kind, config: n.data.config })).toBeNull();
      defaultSum += Number.parseInt(n.data.config.duration, 10);
    }
    expect(defaultSum).toBe(96);
    expect(defaultResolved.nodes.find((n) => n.id === 'vd12-concat')!.data.config.expectedDurationSeconds).toBe('96');

    // 120s override upgrades all 12 clips to Omni 1.2 Flash at 10 seconds (12 * 10 = 120s)
    const customResolved = resolveTemplateWithVariables(builtin, {
      'chủ_đề': 'Quán bún bò sáng và bài học tôn trọng người lao động',
      'nhân_vật': 'Bà Lan, 58-year-old vendor in a faded teal shirt and brown canvas apron',
      'bối_cảnh': 'a bright corner Hue beef noodle stall with wooden stools and morning steam',
      'thời_lượng': '120s',
      'tỷ_lệ': '9:16',
    });

    const pRefPrompt = customResolved.nodes.find((n) => n.id === 'vd12-char-p-prompt')!.data.config.prompt;
    expect(pRefPrompt).toContain('Bà Lan');
    const s01Prompt = customResolved.nodes.find((n) => n.id === 'vd12-s01-prompt')!.data.config.prompt;
    expect(s01Prompt).toContain('Hue beef noodle stall');
    // Zero unresolved template tokens and zero prompt lint issues across all 18 prompts
    for (const pNode of customResolved.nodes.filter((n) => n.data.kind === 'prompt')) {
      const txt = String(pNode.data.config.prompt ?? '');
      expect(txt, `unresolved variable token in ${pNode.id}`).not.toMatch(/\{[^}]+\}/);
      expect(auditPrompt(txt, { requireTextPolicy: true })).toEqual([]);
    }

    const customVideos = customResolved.nodes.filter((n) => VIDEO_KINDS.has(n.data.kind));
    expect(customVideos).toHaveLength(12);
    let customSum = 0;
    for (const n of customVideos) {
      expect(n.data.config.model).toBe('Omni 1.2 Flash');
      expect(n.data.config.duration).toBe('10 seconds');
      expect(n.data.config.usageKey).toBe(n.data.kind === 'i2v' ? 'abra_i2v_10s' : 'abra_r2v_10s');
      expect(n.data.config.aspectRatio).toBe('9:16');
      expect(checkDocumentedNodeCapability({ kind: n.data.kind, config: n.data.config })).toBeNull();
      customSum += Number.parseInt(n.data.config.duration, 10);
    }
    expect(customSum).toBe(120);

    const concat = customResolved.nodes.find((n) => n.id === 'vd12-concat')!;
    expect(concat.data.config.expectedDurationSeconds).toBe('120');

    const report = validateWorkflowGraph(customResolved.nodes, customResolved.edges, 'drama-custom-proj');
    expect(report.valid, JSON.stringify(report.errors, null, 2)).toBe(true);

    // Plan-gated duration (144s -> 12s/clip, planGated on Omni 11-15s) must NOT silently upgrade into plan-gated tier
    const planGatedResolved = resolveTemplateWithVariables(builtin, { 'thời_lượng': '144s' });
    const planGatedVideos = planGatedResolved.nodes.filter((n) => VIDEO_KINDS.has(n.data.kind));
    const planGatedActualSum = planGatedVideos.reduce(
      (sum, n) => sum + Number.parseInt(n.data.config.duration, 10),
      0,
    );
    expect(planGatedVideos.every((n) => n.data.config.model === 'Veo 3.1 - Lite' && n.data.config.duration === '8 seconds')).toBe(true);
    expect(planGatedActualSum).toBe(96);
    expect(planGatedResolved.nodes.find((n) => n.id === 'vd12-concat')!.data.config.expectedDurationSeconds).toBe('96');

    // Malformed clipDurationsSeconds on a Stitch node must be stripped cleanly
    for (const badTrim of ['[8,8,0]', '["abc",8]', '{"duration":96}']) {
      const clonedForTrim: WorkflowTemplate = JSON.parse(JSON.stringify(builtin));
      const concatNode = clonedForTrim.nodes.find((n) => n.id === 'vd12-concat')!;
      concatNode.data.config.clipDurationsSeconds = badTrim;
      const cleaned = resolveTemplateWithVariables(clonedForTrim, { 'thời_lượng': '96s' });
      expect(
        cleaned.nodes.find((n) => n.id === 'vd12-concat')!.data.config.clipDurationsSeconds,
        `malformed trim ${badTrim} should be deleted`,
      ).toBeUndefined();
    }

    // Zero mutation of shared BUILTIN_TEMPLATES entry
    expect(JSON.stringify(builtin)).toBe(builtinSnapshotBefore);
  });

  it('preserves all 16 legacy built-in templates without unintended model hijacking or mutation', () => {
    const legacyTemplates = BUILTIN_TEMPLATES.filter((t) => t.id !== VN_REALITY_DRAMA_TEMPLATE_ID);
    expect(legacyTemplates).toHaveLength(16);

    for (const tpl of legacyTemplates) {
      const before = JSON.stringify(tpl);
      const originalVideoModels = tpl.nodes
        .filter((n) => VIDEO_KINDS.has(n.data.kind))
        .map((n) => ({ id: n.id, model: n.data.config.model }));
      const resolved = resolveTemplateWithVariables(tpl, tpl.defaultValues ?? {});

      expect(resolved.nodes).toHaveLength(tpl.nodes.length);
      expect(resolved.edges).toHaveLength(tpl.edges.length);
      for (const orig of originalVideoModels) {
        const resNode = resolved.nodes.find((n) => n.id === orig.id);
        expect(
          resNode?.data.config.model,
          `legacy template ${tpl.id} node ${orig.id} should preserve model ${orig.model}`,
        ).toBe(orig.model);
      }
      expect(JSON.stringify(tpl), `legacy template ${tpl.id} was mutated`).toBe(before);
    }
  });

  it('renders cleanly in TemplatesModal under Quy trình, supports 96s -> 120s -> 96s round-trip, and applies consistent graphs', () => {
    const onApply = vi.fn((_tpl: WorkflowTemplate) => true);
    const onClose = vi.fn();
    const { container } = render(
      <TemplatesModal isOpen onClose={onClose} onApplyTemplate={onApply} />,
    );

    const workflowTab = [...container.querySelectorAll<HTMLButtonElement>('.tpl-category-filters .tpl-cat-btn')].find(
      (b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim().startsWith('Quy trình'),
    );
    expect(workflowTab).toBeDefined();
    fireEvent.click(workflowTab!);

    const card = [...container.querySelectorAll<HTMLElement>('.tpl-card-showcase')].find(
      (el) => el.querySelector('h3')?.textContent === builtin.title,
    );
    expect(card, 'Drama template card should render under Quy trình').toBeDefined();
    expect(card!.textContent).toContain('39 node');
    expect(card!.textContent).toContain('57 dây nối');

    // Select card, toggle 120s -> back to 96s -> back to 120s
    fireEvent.click(card!);
    const preset96Btn = screen.getByRole('button', { name: /96s \(12×8s · Veo 3\.1 Lite\)/ });
    const preset120Btn = screen.getByRole('button', { name: /120s \(12×10s · Omni 1\.2 Flash\)/ });

    // Round-trip: 120s -> 96s returns cleanly to Veo 3.1 - Lite 8s
    fireEvent.click(preset120Btn);
    expect(preset120Btn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(preset96Btn);
    expect(preset96Btn.getAttribute('aria-pressed')).toBe('true');

    const applyBtn = card!.querySelector<HTMLButtonElement>('button.tpl-launch-btn');
    expect(applyBtn?.disabled).toBe(false);
    fireEvent.click(applyBtn!);

    expect(onApply).toHaveBeenCalledTimes(1);
    const applied96 = onApply.mock.calls[0]?.[0];
    expect(applied96?.id).toBe(VN_REALITY_DRAMA_TEMPLATE_ID);
    const applied96Videos = applied96!.nodes.filter((n) => VIDEO_KINDS.has(n.data.kind));
    expect(applied96Videos).toHaveLength(12);
    expect(applied96Videos.every((n) => n.data.config.model === 'Veo 3.1 - Lite' && n.data.config.duration === '8 seconds')).toBe(true);
    expect(applied96!.nodes.find((n) => n.id === 'vd12-concat')!.data.config.expectedDurationSeconds).toBe('96');

    // Switch back to 120s and apply Omni 1.2 Flash 10s graph
    fireEvent.click(preset120Btn);
    expect(preset120Btn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(applyBtn!);

    expect(onApply).toHaveBeenCalledTimes(2);
    const applied120 = onApply.mock.calls[1]?.[0];
    const applied120Videos = applied120!.nodes.filter((n) => VIDEO_KINDS.has(n.data.kind));
    expect(applied120Videos).toHaveLength(12);
    expect(applied120Videos.every((n) => n.data.config.model === 'Omni 1.2 Flash' && n.data.config.duration === '10 seconds')).toBe(true);
    expect(applied120!.nodes.find((n) => n.id === 'vd12-concat')!.data.config.expectedDurationSeconds).toBe('120');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
