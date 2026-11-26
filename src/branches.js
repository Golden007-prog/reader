/**
 * Branches (#27): a version of a document that says, in its front matter,
 * what it's a branch of and the text it started from,
 * `branch-of: story.md@1a2b3c4d5e6f`, so it can be merged back, and so an
 * export of it carries where it came from.
 *
 * The text it started from is kept in `.reader/bases/<hash>.md`, for a
 * merge to compare the main version with; a branch's own keys, `branch-of`,
 * `mode` and `live-until`, are left out when it's merged.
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
