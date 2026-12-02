import type { FlowEdge, FlowNode } from '../ui/studio/model';
import { isStitchArtifact, loadStitchArtifact } from '../runtime/stitch/StitchArtifactStore';
import { prepareMaster, downloadMaster, type MasterReceipt, type LocalStem } from '../runtime/post/MasterDelivery';
import { evaluateContinueSafety } from './policies/RecoveryPolicy';
import { runNodeSignatures, type RunReceipt } from '../ui/studio/workflowRunMode';

export type DirectorAudioAttachment = { id: string; file: File };
type Snapshot = { projectId: string; nodes: FlowNode[]; edges: FlowEdge[] };

function isStemRole(value: unknown): value is LocalStem['role'] {
  return value === 'voice' || value === 'music' || value === 'ambience' || value === 'foley';
}

export class DirectorMasterTools {
  private receipt?: { value: MasterReceipt; nodeId: string; identity: string; id: string; verified: boolean };
  private busy = false;

  constructor(
    private snapshot: () => Snapshot,
    private attachments: () => readonly DirectorAudioAttachment[],
  ) {}

  private verifiedStitchNodes(s: Snapshot): FlowNode[] {
    return s.nodes.filter(
      (n) =>
        n.data.kind === 'videoConcat' &&
        n.data.status === 'success' &&
        n.data.result?.projectId === s.projectId &&
        isStitchArtifact(n.data.result.mediaId),
    );
  }

  private source(s: Snapshot, id: unknown): FlowNode {
    const list = this.verifiedStitchNodes(s);
    const n = id === undefined && list.length === 1 ? list[0] : list.find((candidate) => candidate.id === id);
    if (!n) throw Error('MASTER_SELECT_VERIFIED_STITCH');
    const safety = evaluateContinueSafety(s.projectId, s.nodes, s.edges);
    // Local Stitch outputs are intentionally not reusable provider media in
    // Continue. For master delivery validate the exact local result and its
    // execution receipt, then require every direct input to be reusable.
    const receipt = n.data.runReceipt as RunReceipt | undefined;
    const output = receipt?.outputs?.video;
    const value = output && !Array.isArray(output) ? output.value : undefined;
    const incoming = s.edges.filter((e) => e.target === n.id);
    if (
      !safety.runtime.reuse.includes(n.id) &&
      (safety.allowed !== true ||
        !incoming.length ||
        receipt?.signature !== runNodeSignatures(s.nodes, s.edges, s.projectId).get(n.id) ||
        !output ||
        Array.isArray(output) ||
        output.type !== 'video' ||
        !value ||
        typeof value !== 'object' ||
        !('mediaId' in value) ||
        value.mediaId !== n.data.result?.mediaId ||
        !('projectId' in value) ||
        value.projectId !== s.projectId ||
        !('mimeType' in value) ||
        value.mimeType !== 'video/webm' ||
        incoming.some((e) => !safety.runtime.reuse.includes(e.source)))
    ) {
      throw Error('MASTER_STITCH_RECEIPT_NOT_REUSABLE');
    }
    return n;
  }

  private identity(s: Snapshot, n: FlowNode): string {
    return JSON.stringify([s.projectId, n.id, n.data.result?.mediaId, n.data.runReceipt, n.data.config, s.edges]);
  }

  private parseStems(raw: unknown): LocalStem[] {
    if (!Array.isArray(raw) || raw.length > 4) throw Error('MASTER_INVALID_STEMS');
    const used = new Set<string>();
    const roles = new Set<LocalStem['role']>();
    const availableAttachments = this.attachments();
    return raw.map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw Error('MASTER_INVALID_STEM');
      const stem = item as Record<string, unknown>;
      const attachment =
        typeof stem.attachmentId === 'string'
          ? availableAttachments.find((a) => a.id === stem.attachmentId)
          : undefined;
      if (
        !attachment ||
        used.has(attachment.id) ||
        !isStemRole(stem.role) ||
        roles.has(stem.role) ||
        typeof stem.gainDb !== 'number' ||
        !Number.isFinite(stem.gainDb) ||
        stem.gainDb < -60 ||
        stem.gainDb > 12 ||
        typeof stem.loop !== 'boolean'
      ) {
        throw Error('MASTER_INVALID_STEM');
      }
      used.add(attachment.id);
      roles.add(stem.role);
      return { role: stem.role, file: attachment.file, gainDb: stem.gainDb, loop: stem.loop, offsetSeconds: 0 };
    });
  }

  async execute(name: string, args: Record<string, unknown>, signal?: AbortSignal) {
    if (this.busy) return { success: false, error: 'MASTER_BUSY' };
    this.busy = true;
    try {
      const s = this.snapshot();
      if (signal?.aborted) throw Error('MASTER_CANCELLED');
      if (name === 'get_master_sources') {
        return {
          success: true,
          sources: this.verifiedStitchNodes(s).map((n) => ({
            nodeId: n.id,
            title: n.data.title,
            mediaId: n.data.result?.mediaId,
          })),
          audioAttachments: this.attachments().map((a) => ({ id: a.id, name: a.file.name, size: a.file.size })),
          format: 'WebM',
          note: 'Local files only; no external music generation.',
        };
      }
      if (name === 'prepare_master') {
        this.receipt = undefined;
        const n = this.source(s, args.nodeId);
        const identity = this.identity(s, n);
        const stems = this.parseStems(args.stems ?? []);
        const value = await prepareMaster({
          projectId: s.projectId,
          sourceMediaId: n.data.result!.mediaId!,
          fps: Number(n.data.config.fps ?? 24),
          stems,
          nativeGainDb: 0,
          duckMusicDb: -9,
          normalizeLoudness: true,
          signal,
        });
        const now = this.snapshot();
        if (signal?.aborted || identity !== this.identity(now, this.source(now, n.id))) {
          throw Error('MASTER_SOURCE_CHANGED');
        }
        const id = crypto.randomUUID();
        this.receipt = { value, nodeId: n.id, identity, id, verified: false };
        return {
          success: true,
          masterId: id,
          receipt: value,
          downloadReady: value.loudnessTargetMet === true,
          note: 'Technical master only; not creative QC. No provider generation.',
        };
      }
      const saved = this.receipt;
      if (!saved || args.masterId !== saved.id || saved.identity !== this.identity(s, this.source(s, saved.nodeId))) {
        throw Error('MASTER_STALE_OR_MISSING');
      }
      const v = saved.value;
      if (name === 'verify_master') {
        const artifact = await loadStitchArtifact(v.mediaId, s.projectId);
        const hash = Array.from(
          new Uint8Array(await crypto.subtle.digest('SHA-256', await artifact.blob.arrayBuffer())),
          (byte) => byte.toString(16).padStart(2, '0'),
        ).join('');
        if (
          signal?.aborted ||
          saved.identity !== this.identity(this.snapshot(), this.source(this.snapshot(), saved.nodeId)) ||
          hash !== v.sha256 ||
          artifact.blob.size !== v.bytes
        ) {
          throw Error('MASTER_VERIFICATION_FAILED');
        }
        saved.verified = v.loudnessTargetMet === true;
        return { success: true, receipt: v, downloadReady: saved.verified };
      }
      if (name !== 'download_master' || !saved.verified || v.loudnessTargetMet !== true) {
        throw Error('MASTER_NOT_READY');
      }
      this.receipt = undefined;
      const result = await downloadMaster(
        v,
        s.projectId,
        typeof args.filename === 'string' ? args.filename : 'FlowGraph-master',
        signal,
      );
      return { success: true, ...result, note: 'Actual browser download receipt.' };
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : 'MASTER_FAILED' };
    } finally {
      this.busy = false;
    }
  }
}
