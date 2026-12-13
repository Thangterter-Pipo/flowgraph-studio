export interface QualityShotSummary {
  briefIncomplete?: boolean;
  evidence?: string;
}

export interface QualityPlanSnapshot {
  success?: boolean;
  error?: unknown;
  totalShots?: number;
  currentReviews?: number;
  sampleGate?: string;
  shots?: QualityShotSummary[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseQualityPlanSnapshot(value: Record<string, unknown>): QualityPlanSnapshot {
  const rawShots = Array.isArray(value.shots) ? value.shots : undefined;
  const shots = rawShots?.map((shot) => {
    if (!isRecord(shot)) return { briefIncomplete: true };
    return {
      briefIncomplete: Boolean(shot.briefIncomplete),
      evidence: typeof shot.evidence === 'string' ? shot.evidence : undefined,
    };
  });
  return {
    success: typeof value.success === 'boolean' ? value.success : undefined,
    error: value.error,
    totalShots: typeof value.totalShots === 'number' ? value.totalShots : undefined,
    currentReviews: typeof value.currentReviews === 'number' ? value.currentReviews : undefined,
    sampleGate: typeof value.sampleGate === 'string' ? value.sampleGate : undefined,
    shots,
  };
}

const GATE_RESET_TOOLS = new Set([
  'run_autonomous_qc',
  'apply_selective_repair',
  'trigger_render',
  'update_node_config',
  'add_node',
  'import_chat_image',
  'generate_reference_image',
  'upload_media_to_canvas',
  'remove_node',
  'connect_nodes',
  'disconnect_edge',
  'clear_canvas',
  'build_workflow',
  'build_planned_video',
]);

export function productionIntent(text: string) {
  const t = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd');
  const explain = /^(?:tai sao|vi sao|giai thich|phan biet|what is|why|explain|how does)\b/.test(t.trim());
  const negative = explain || /^(?:khong (?:can |duoc )?(?:xuat|tai|download|render|qc)|only plan|chi lap phuong an)/.test(t);
  const masterNegated = /\b(?:khong|ko|dung|chua|no|without)\s+(?:can\s+|duoc\s+)?(?:xuat|export|download|tai)(?:\s+ban)?\s+master\b/.test(t);
  const master =
    !negative &&
    !masterNegated &&
    /(?:xuat|export|download|tai).{0,45}(?:master|phim hoan chinh)|master.{0,30}(?:hoan chinh|delivery)/.test(t);
  const qc =
    master ||
    (!negative &&
      /(?:kiem tra chat luong|visual qc|quality check|danh gia).{0,55}(?:toan bo|tat ca|all|scene|canh)/.test(t));
  return { qc, master };
}

/** New video/workflow creation, not inspection, script-only work, or targeted edits. */
export function requiresVideoBuild(text: string): boolean {
  const t = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').trim();
  if (/^(?:tai sao|vi sao|giai thich|what is|why|explain|kiem tra|inspect|review|phan tich|sua loi|khac phuc|debug|fix)\b/.test(t)) return false;
  if (/\b(?:chi|only|just)\s+(?:lap ke hoach|len kich ban|viet kich ban|plan|write (?:a )?script)\b/.test(t)
      && !/\b(?:dung workflow|build (?:the )?workflow|validate_graph)\b/.test(t)) return false;
  // Explicit graph assembly is not screenplay-driven production. Match known node kinds,
  // not arbitrary arrows or a generic mention of nodes in a creative brief.
  const nodeKind = '(?:prompt|t2i|t2v|i2v|text[ -]to[ -](?:image|video)|image[ -]to[ -]video|audio[ -]sync|composite|stitch|download|video[ -]?concat)';
  const explicitChain = new RegExp(`\\b${nodeKind}\\s*(?:->|→)\\s*${nodeKind}\\b`).test(t);
  const explicitNodes = new RegExp(`\\bnode\\s+${nodeKind}\\b[^;\\n]*?\\bnode\\s+${nodeKind}\\b`).test(t);
  const explicitTools = /\b(?:dung|su dung|goi|use|call|via)\s+`?(?:add_node|connect_nodes)\b/.test(t)
    || /\badd_node\b\s*(?:,|\+|and|va|->)\s*\bconnect_nodes\b/.test(t);
  if (explicitChain || explicitNodes || explicitTools) return false;
  if (/\b(?:tao|dung|lam|san xuat|create|build|make|produce|generate)\s+(?:cho\s+\w+\s+|mot\s+|a\s+|an\s+|the\s+|lai\s+){0,3}(?:video|phim|film|movie|clip|workflow)\b/.test(t)) return true;
  return false;
}

type BuildPhase = 'PLAN' | 'REVIEW' | 'BUILD' | 'VALIDATE' | 'COMPLETE';
/**
 * Media-staging tools that materialize user-attached or reference images onto the
 * canvas as `uploadImage` / pending anchor nodes so their `nodeId` can be passed
 * into `plan_video_workflow` via `entities[].referenceNodeId` during `PLAN`.
 */
const PREPLAN_MEDIA_STAGING_TOOLS = new Set([
  'import_chat_image', 'generate_reference_image', 'upload_media_to_canvas',
]);
const PREBUILD_GRAPH_TOOLS = new Set([
  'add_node', ...PREPLAN_MEDIA_STAGING_TOOLS,
  'update_node_config', 'connect_nodes', 'disconnect_edge', 'remove_node', 'clear_canvas',
  'apply_selective_repair', 'auto_layout',
]);

export class CompletionGate {
  readonly intent: ReturnType<typeof productionIntent>;
  quality?: QualityPlanSnapshot;
  qcBudgetExhausted = false;
  masterId?: string;
  verified = false;
  downloaded = false;
  readonly requiresBuild: boolean;
  private buildPhase: BuildPhase = 'PLAN';
  private planId?: string;

  constructor(text: string) {
    this.intent = productionIntent(text);
    this.requiresBuild = requiresVideoBuild(text);
  }

  get phase(): BuildPhase { return this.buildPhase; }

  buildNext(): string | undefined {
    if (!this.requiresBuild) return;
    switch (this.buildPhase) {
      case 'PLAN': return 'plan_video_workflow (create the complete intent; set autoBuild=true for one-shot build+validate)';
      case 'REVIEW': return 'plan_video_workflow (correct the review blockers and re-run)';
      case 'BUILD': return 'build_planned_video with planId=' + this.planId;
      case 'VALIDATE': return 'validate_graph (validate the committed canvas)';
      case 'COMPLETE': return;
    }
  }

  private observeBuild(name: string, result: Record<string, unknown>): void {
    if (!this.requiresBuild) return;
    if (name === 'plan_video_workflow') {
      this.planId = undefined;
      this.buildPhase = 'PLAN';
      if (result.success !== true || result.error) return;
      this.buildPhase = 'REVIEW';
      const report = isRecord(result.scriptReport) ? result.scriptReport : undefined;
      // UNVERIFIED is the existing legacy structural-review contract, not semantic PASS.
      if (result.buildable === true && result.selfReviewRequired === false
          && (report?.status === 'PASS' || report?.status === 'UNVERIFIED')
          && typeof result.planId === 'string' && result.planId.length > 0) {
        this.planId = result.planId;
        const buildRes = isRecord(result.buildResult) ? result.buildResult : undefined;
        const valRes = isRecord(result.validationResult) ? result.validationResult : undefined;
        if (result.autoBuilt === true && buildRes?.success === true && buildRes.changed === true && buildRes.validated === true) {
          this.buildPhase = valRes?.valid === true ? 'COMPLETE' : 'VALIDATE';
        } else {
          this.buildPhase = 'BUILD';
        }
      }
      return;
    }
    if (name === 'apply_workflow_template') {
      if (result.success === true && result.changed === true) {
        this.planId = undefined;
        this.buildPhase = result.validated === true ? 'COMPLETE' : 'VALIDATE';
      }
      return;
    }
    if (name === 'build_planned_video' || name === 'build_workflow') {
      if (this.buildPhase !== 'BUILD') return;
      if (result.success === true && result.changed === true && result.validated === true
          && result.planId === this.planId
          && (name === 'build_planned_video' || result.recovery === 'COMPILED_PLAN_APPLIED')) {
        this.buildPhase = 'VALIDATE';
      } else if (typeof result.error === 'string' && /STALE|REPLAN_REQUIRED/.test(result.error)) {
        this.planId = undefined;
        this.buildPhase = 'PLAN';
      }
      return;
    }
    if (name === 'validate_graph' && (this.buildPhase === 'VALIDATE' || this.buildPhase === 'COMPLETE')) {
      this.buildPhase = result.valid === true && !result.error ? 'COMPLETE' : 'VALIDATE';
    }
    if (result.success === true && result.changed !== false && PREBUILD_GRAPH_TOOLS.has(name) && name !== 'auto_layout'
        && (this.buildPhase === 'COMPLETE' || (this.buildPhase === 'REVIEW' && PREPLAN_MEDIA_STAGING_TOOLS.has(name)))) {
      this.planId = undefined;
      this.buildPhase = 'PLAN';
    }
  }

  observe(name: string, result: unknown): void {
    if (isRecord(result)) this.observeBuild(name, result);
    if (name === 'run_autonomous_qc' && isRecord(result) && result.error === 'QC_TURN_BUDGET_EXCEEDED') {
      this.qcBudgetExhausted = true;
      return;
    }
    if (!isRecord(result) || result.success === false || result.error) return;
    if (name === 'get_quality_action_plan') {
      this.quality = parseQualityPlanSnapshot(result);
    }
    if (GATE_RESET_TOOLS.has(name)) {
      const noNewReviews = name === 'run_autonomous_qc' && result.reviewedCount === 0;
      if (!noNewReviews) {
        this.quality = undefined;
      }
      this.masterId = undefined;
      this.verified = false;
      this.downloaded = false;
    }
    if (name === 'prepare_master' && result.downloadReady === true && typeof result.masterId === 'string') {
      this.masterId = result.masterId;
      this.verified = false;
      this.downloaded = false;
    }
    if (name === 'verify_master' && result.downloadReady === true && this.masterId) {
      this.verified = true;
    }
    if (
      name === 'download_master' &&
      this.verified &&
      Number.isSafeInteger(result.downloadId) &&
      Number(result.downloadId) > 0 &&
      typeof result.bytes === 'number' &&
      result.bytes > 0 &&
      typeof result.sha256 === 'string'
    ) {
      this.downloaded = true;
    }
  }

  next(): string | undefined {
    const build = this.buildNext();
    if (build) return build;
    if (!this.intent.qc) return;
    if (this.qcBudgetExhausted) return;
    if (!this.quality) return 'get_quality_action_plan';
    if (
      !this.quality.totalShots ||
      this.quality.currentReviews !== this.quality.totalShots ||
      this.quality.shots?.some((shot) => shot.briefIncomplete || shot.evidence !== 'CURRENT')
    ) {
      return 'run_autonomous_qc';
    }
    if (!this.intent.master) return;
    if (this.quality.sampleGate !== 'SAMPLED_ACCEPTABLE') {
      return 'resolve QC findings using selective repair and approval; do not export';
    }
    if (!this.masterId) return 'prepare_master';
    if (!this.verified) return 'verify_master';
    if (!this.downloaded) return 'download_master';
  }

  permits(name: string, args?: Record<string, unknown>): boolean {
    if (this.requiresBuild) {
      if (name === 'apply_workflow_template') return this.buildPhase === 'PLAN' || this.buildPhase === 'COMPLETE';
      if (name === 'build_planned_video') return this.buildPhase === 'BUILD' && args?.planId === this.planId;
      if (name === 'build_workflow') return this.buildPhase === 'BUILD' || this.buildPhase === 'VALIDATE' || this.buildPhase === 'COMPLETE';
      if (name === 'validate_graph') return this.buildPhase === 'VALIDATE' || this.buildPhase === 'COMPLETE';
      if (name === 'request_render_approval' || name === 'trigger_render') return this.buildPhase === 'COMPLETE';
      if (PREBUILD_GRAPH_TOOLS.has(name) && this.buildPhase !== 'COMPLETE') {
        if (PREPLAN_MEDIA_STAGING_TOOLS.has(name) && (this.buildPhase === 'PLAN' || this.buildPhase === 'REVIEW')) {
          return true;
        }
        return name === 'auto_layout' && this.buildPhase === 'VALIDATE';
      }
    }
    if (!this.intent.master) return true;
    if (name === 'prepare_master') return this.quality?.sampleGate === 'SAMPLED_ACCEPTABLE';
    if (name === 'verify_master' || name === 'download_master') {
      return (
        Boolean(this.masterId) &&
        args?.masterId === this.masterId &&
        (name !== 'download_master' || this.verified) &&
        this.quality?.sampleGate === 'SAMPLED_ACCEPTABLE'
      );
    }
    return true;
  }
}
