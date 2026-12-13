import { readFilmBible, type FilmBible, type FilmBiblePatch } from '../filmBible';

// Compare persisted JSON data structurally, independent of object key order.
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
      a.every((value, index) => same(value, b[index]));
  }
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length &&
    keys.every(key => Object.prototype.hasOwnProperty.call(right, key) && same(left[key], right[key]));
}
const ENTRY_SECTIONS = ['characters', 'locations', 'shots', 'decisions'] as const;
type EntrySection = typeof ENTRY_SECTIONS[number];
const VALID_ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const isEntrySection = (value: unknown): value is EntrySection =>
  ENTRY_SECTIONS.includes(value as EntrySection);

function stableId(section: EntrySection, raw: string): string {
  // A deterministic suffix prevents different localized names from collapsing
  // to the same ASCII slug. Persisted collisions are still rejected.
  let hash = 2166136261;
  const source = section + ':' + raw;
  for (let i = 0; i < source.length; i++) hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
  const slug = raw.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '').slice(0, 40 - section.length - 9) || 'entry';
  return section.slice(0, -1) + '_' + slug + '_' + (hash >>> 0).toString(16).padStart(8, '0');
}

/** Per-director-run revision journal. Only rebase against our own observed commits.
 * Unknown revisions, external changes and overlapping writes remain fail-closed.
 * ID recovery is limited to unambiguous new entries and aliases committed in this
 * journal. The storage layer still performs its own CAS and strict validation.
 */
export class FilmBibleTransaction {
  private snapshots = new Map<number, FilmBible>();
  private aliases = new Map<string, string>();
  private latest?: FilmBible;

  reset(): void {
    this.snapshots.clear();
    this.aliases.clear();
    this.latest = undefined;
  }

  observe(bible: FilmBible, committed = false): void {
    if (!committed && this.latest && !same(this.latest, bible)) this.reset();
    this.latest = structuredClone(bible);
    this.snapshots.set(bible.revision, this.latest);
    if (this.snapshots.size > 32) this.snapshots.delete(this.snapshots.keys().next().value!);
  }

  rememberId(original: Record<string, unknown>, effective: Record<string, unknown>): void {
    if (isEntrySection(original.section) && typeof original.id === 'string' &&
        typeof effective.id === 'string' && original.id !== effective.id && VALID_ID.test(effective.id)) {
      if (this.aliases.size < 120) this.aliases.set(JSON.stringify([original.section, original.id]), effective.id);
    }
  }

  private repairId(current: FilmBible, args: Record<string, unknown>): Record<string, unknown> {
    if (!isEntrySection(args.section) || args.overrideIntentLock === true ||
        args.allowLockedOverride === true || args.creativeBriefLock !== undefined) return args;
    if (typeof args.id === 'string' && VALID_ID.test(args.id)) return args;
    if (args.id !== undefined && (typeof args.id !== 'string' || !args.id.trim() || args.id.length > 256)) return args;
    const section = args.section;
    const previousAlias = typeof args.id === 'string'
      ? this.aliases.get(JSON.stringify([section, args.id])) : undefined;
    if (previousAlias) {
      return current[section].some(e => e.id === previousAlias) ? { ...args, id: previousAlias } : args;
    }
    const fields = args.fields;
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return args;
    const { name, description } = fields as Record<string, unknown>;
    if (typeof name !== 'string' || !name.trim() || name.length > 120 ||
        typeof description !== 'string' || !description.trim() || description.length > 1600) return args;
    // A matching display name might be an existing entry, not a new entity.
    if (current[section].some(e => e.name.trim() === name.trim())) return args;
    const id = stableId(section, typeof args.id === 'string' ? args.id : name);
    if (ENTRY_SECTIONS.some(s => current[s].some(e => e.id === id))) return args;
    return { ...args, id };
  }

  prepare(projectId: string, original: Record<string, unknown>): Record<string, unknown> {
    const current = readFilmBible(projectId);
    if (this.latest && !same(current, this.latest)) this.reset();
    if (Array.isArray(original.patches) && original.patches.length > 0) {
      const repairedPatches = original.patches.map((item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? this.repairId(current, item as Record<string, unknown>)
          : item,
      );
      return { ...original, patches: repairedPatches };
    }
    const args = this.repairId(current, original);
    const expected = args.expectedRevision;
    if (expected === current.revision) return args;
    if (typeof expected !== 'number' || !Number.isSafeInteger(expected) || !this.latest ||
        !same(current, this.latest)) return original;
    const base = this.snapshots.get(expected);
    if (!base || base.projectId !== projectId || expected >= current.revision ||
        !same(base.creativeBriefLock, current.creativeBriefLock) || base.genreId !== current.genreId ||
        args.genreId !== undefined || args.creativeBriefLock !== undefined ||
        args.overrideIntentLock === true || args.allowLockedOverride === true) return original;
    const patch = args as unknown as FilmBiblePatch;
    if (!patch.fields || typeof patch.fields !== 'object' || Array.isArray(patch.fields)) return original;
    if (patch.section === 'project' || patch.section === 'style') {
      const before = base[patch.section] as Record<string, unknown>;
      const after = current[patch.section] as Record<string, unknown>;
      if (!Object.keys(patch.fields).every(key => same(before[key], after[key]))) return original;
    } else if (isEntrySection(patch.section)) {
      const section = patch.section;
      if (typeof patch.id !== 'string' || !VALID_ID.test(patch.id)) return original;
      // Whole-entry comparison also protects merged DNA and delete/recreate.
      if (!same(base[section].find(e => e.id === patch.id), current[section].find(e => e.id === patch.id))) return original;
    } else return original;
    return { ...args, expectedRevision: current.revision };
  }
}
