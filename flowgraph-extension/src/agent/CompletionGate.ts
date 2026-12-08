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

export class CompletionGate {
  readonly intent: ReturnType<typeof productionIntent>;
  quality?: QualityPlanSnapshot;
  qcBudgetExhausted = false;
  masterId?: string;
  verified = false;
  downloaded = false;

  constructor(text: string) {
    this.intent = productionIntent(text);
  }

  observe(name: string, result: unknown): void {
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
