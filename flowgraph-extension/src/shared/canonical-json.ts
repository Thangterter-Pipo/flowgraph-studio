const MAX_CANONICAL_JSON_DEPTH = 64;

function serializeCanonical(value: unknown, seen: WeakSet<object>, depth: number): string {
  if (depth > MAX_CANONICAL_JSON_DEPTH) {
    throw new TypeError('canonicalJson: độ sâu vượt quá giới hạn cho phép');
  }
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return JSON.stringify(value);
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError('canonicalJson: số không hợp lệ');
      return JSON.stringify(value);
    case 'object': {
      const obj = value as object;
      if (seen.has(obj)) {
        throw new TypeError('canonicalJson: cấu trúc vòng lặp không được hỗ trợ');
      }
      seen.add(obj);
      try {
        if (Array.isArray(value)) {
          return `[${value.map((item) => serializeCanonical(item, seen, depth + 1)).join(',')}]`;
        }
        const entries = Object.entries(value as Record<string, unknown>)
          .filter(([, v]) => v !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${serializeCanonical(v, seen, depth + 1)}`).join(',')}}`;
      } finally {
        seen.delete(obj);
      }
    }
    default:
      throw new TypeError(`canonicalJson: kiểu ${typeof value} không được hỗ trợ`);
  }
}

/** JSON ổn định: key sắp xếp, bỏ undefined, từ chối NaN/Infinity/hàm/vòng lặp. Dùng cho hash và nhận diện lời gọi lặp. */
export function canonicalJson(value: unknown): string {
  return serializeCanonical(value, new WeakSet<object>(), 0);
}
