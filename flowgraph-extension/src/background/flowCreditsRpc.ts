// flowCreditsRpc.ts — Parse Google Flow's batchexecute `nzlxg` credits payload.
// Live-verified payload: [["wrb.fr","nzlxg","[104,1,2,2,null,104,[1796327426,744343000]]",...]]

export interface ParsedFlowCredits {
  credits: number;
  resetAt?: string;
}

function extractRpcJsonPayload(rawText: string, rpcId: string): string | null {
  const cleaned = String(rawText ?? '').replace(/^\)\]\}'\s*/, '');
  if (!cleaned.trim()) return null;

  const visit = (node: unknown): string | null => {
    if (!Array.isArray(node)) return null;
    if (node[0] === 'wrb.fr' && node[1] === rpcId && typeof node[2] === 'string') {
      return node[2];
    }
    for (const child of node) {
      const found = visit(child);
      if (found !== null) return found;
    }
    return null;
  };

  for (const line of cleaned.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('[')) continue;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const hit = visit(parsed);
      if (hit !== null) return hit;
    } catch {
      // Skip non-JSON chunk length frames.
    }
  }
  return null;
}

export function parseFlowCreditsBatchexecuteResponse(rawText: string): ParsedFlowCredits | null {
  const innerJson = extractRpcJsonPayload(rawText, 'nzlxg');
  if (!innerJson) return null;
  try {
    const inner = JSON.parse(innerJson) as unknown;
    if (!Array.isArray(inner)) return null;
    const rawBalance = typeof inner[0] === 'number'
      ? inner[0]
      : typeof inner[5] === 'number'
        ? inner[5]
        : NaN;
    if (!Number.isFinite(rawBalance) || rawBalance < 0) return null;

    const resetEpochSec = Array.isArray(inner[6]) && typeof inner[6][0] === 'number'
      ? inner[6][0]
      : undefined;
    const resetAt = resetEpochSec !== undefined && Number.isFinite(resetEpochSec) && resetEpochSec > 1_000_000_000
      ? new Date(resetEpochSec * 1000).toISOString()
      : undefined;

    return {
      credits: Math.floor(rawBalance),
      resetAt,
    };
  } catch {
    return null;
  }
}

export function formatCreditsResetLabel(resetAtIso?: string): string | undefined {
  if (!resetAtIso) return undefined;
  const date = new Date(resetAtIso);
  if (!Number.isFinite(date.getTime())) return undefined;
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const day = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
  return `Đặt lại lúc ${time} · ${day}`;
}
