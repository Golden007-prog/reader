/**
 * Branches (#27): a version of a document that says, in its front matter,
 * what it's a branch of and the text it started from,
 * `branch-of: story.md@1a2b3c4d5e6f`, so it can be merged back, and so an
 * export of it carries where it came from.
 *
 * The text it started from is kept in `.reader/bases/<hash>.md`, for a
 * merge to compare the main version with; a branch's own keys, `branch-of`,
 * `mode` and `live-until`, are left out when it's merged.
 *
 * `live-until: 2026-11-27` (or `2026-11-27 18:00`) serves a branch in
 * `mode: commenting` as a live review page until then (src/review.js), read
 * as `open-until:` is: a day alone is to the end of that day, by this
 * machine's clock.
 */

import crypto from 'node:crypto';
import { frontMatter } from '../static/markdown.js';

/** The keys a branch has for itself, which a merge leaves out. */
export const BRANCH_KEYS = ['branch-of', 'mode', 'live-until'];

/** A text's short hash, as `branch-of` names it. */
export const shortHash = (text) => crypto.createHash('sha256').update(String(text)).digest('hex').slice(0, 12);

const split = (text) => {
  const s = String(text);
  return { lines: s.split(/\r?\n/), eol: /\r\n/.test(s) ? '\r\n' : '\n' };
};

/**
 * `text` with each of `entries`, `{ key: value }`, set in its front matter:
 * a key it has is written over, at its place; one it hasn't goes at its
 * end; and front matter is made, `---`, when there's none. A value of null
 * takes the key out.
 */
export function setKeys(text, entries) {
  const { lines, eol } = split(text);
  const m = frontMatter(lines);
  const body = m ? lines.slice(m.end) : lines;
  const inner = m ? lines.slice(1, m.end - 1) : [];
  const open = m ? lines[0] : '---';
  const close = m ? lines[m.end - 1] : '---';
  const left = new Map(Object.entries(entries));
  const out = [];
  for (const l of inner) {
    const k = /^([^\s:][^:]*?)[ \t]*:/.exec(l)?.[1]?.toLowerCase();
    if (k != null && left.has(k)) {
      const v = left.get(k);
      left.delete(k);
      if (v != null) out.push(`${k}: ${v}`);
      continue;
    }
    out.push(l);
  }
  for (const [k, v] of left) if (v != null) out.push(`${k}: ${v}`);
  if (!out.length) return (m ? body : lines).join(eol);
  return [open, ...out, close, ...body].join(eol);
}

/** `text` without the keys a branch has for itself. */
export const dropBranchKeys = (text) => setKeys(text, Object.fromEntries(BRANCH_KEYS.map((k) => [k, null])));

/** The mode `text`'s front matter says it's in, `commenting` (gh-324), or null. */
export function modeOf(text) {
  const v = frontMatter(split(text).lines)?.meta?.mode;
  return typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : null;
}

/** What `text` says it's a branch of, `{ file, hash }`, or null. */
export function branchOf(text) {
  const m = frontMatter(split(text).lines);
  const v = m?.meta?.['branch-of'];
  const at = typeof v === 'string' ? /^(.+)@([0-9a-f]{6,64})$/.exec(v.trim()) : null;
  return at ? { file: at[1], hash: at[2] } : null;
}

const WHEN = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/;

/**
 * A time as `open-until:` writes it, `2026-11-27` or `2026-11-27 18:00`, as
 * ms by this machine's clock: the time given, or the start of the next day
 * for a day alone; null when it isn't one.
 */
export function untilTime(written) {
  const m = WHEN.exec(String(written ?? '').trim().replace(/^(["'])(.*)\1$/, '$2'));
  if (!m) return null;
  const [year, month, day] = m.slice(1, 4).map(Number);
  const hour = m[4] == null ? null : Number(m[4]);
  const minute = m[5] == null ? 0 : Number(m[5]);
  if (hour != null && (hour > 23 || minute > 59)) return null;
  const d = new Date(0);
  d.setFullYear(year, month - 1, day);
  if (d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  if (hour == null) d.setDate(day + 1);
  d.setHours(hour ?? 0, minute, 0, 0);
  return d.getTime();
}

/**
 * Whether `text`, a branch, is a live review page at `now`: null when it
 * says no `live-until`; else `{ until, at, live, why }`, `until` as written,
 * `at` when it ends (null if it can't be read), and `why` it isn't live
 * when it isn't: no `mode: commenting`, a time that can't be read, or past.
 */
export function liveOf(text, now = Date.now()) {
  const meta = frontMatter(split(text).lines)?.meta;
  const until = typeof meta?.['live-until'] === 'string' ? meta['live-until'].trim() : null;
  if (!until) return null;
  const at = untilTime(until);
  const why = modeOf(text) !== 'commenting' ? 'it needs mode: commenting to be served'
    : at == null ? `its live-until can't be read: ${until}`
      : now >= at ? 'its live-until has passed'
        : null;
  return { until, at, live: !why, why };
}

/** When `text`'s `open-until:` closes it, in ms, or null. */
export function openUntilOf(text) {
  const v = frontMatter(split(text).lines)?.meta?.['open-until'];
  return typeof v === 'string' ? untilTime(v) : null;
}
