/**
 * Merging a branch into the file it's a branch of (#27): the branch is the
 * writer's own, so all of it goes, but what it has only for itself, its
 * `::: unmerged` blocks (features/unmerged) and its own keys, `branch-of`,
 * `mode` and `live-until` (src/branches.js). Then the branch goes to the
 * trash, so a branch merges once.
 *
 * When the main version has changed since the branch started from it, the
 * two are merged line by line against the text the branch started from
 * (src/merge3.js): changes to different lines are taken together, and
 * changes to the same lines refuse the merge, naming them, as a picker
 * for those is for later.
 */

import path from 'node:path';
import { FEATURES } from '../features/index.js';
import { branchOf, dropBranchKeys, shortHash } from './branches.js';
import { merge3 } from './merge3.js';
import { PathError, ConflictError } from './content.js';

/** `text` without what's only in the branch, as the features that know say. */
export function merged(text) {
  let out = String(text);
  for (const f of FEATURES) if (typeof f.unmerge === 'function') out = f.unmerge(out);
  return dropBranchKeys(out);
}

/** `[start, end)`, counted from 0, as a person reads lines: "line 4", "lines 4 to 6", or "after line 3". */
function lines([start, end]) {
  if (end <= start) return `after line ${start}`;
  return end - start === 1 ? `line ${start + 1}` : `lines ${start + 1} to ${end}`;
}

/** Merges the branch at `rel` into its main version: `{ path, merged, trash }`. */
export function mergeInto(content, rel) {
  const { text } = content.read(rel);
  const of = branchOf(text);
  if (!of) throw new PathError(`${rel} doesn't say what it's a branch of`);
  const dir = path.posix.dirname(rel);
  const main = dir === '.' ? of.file : `${dir}/${of.file}`;
  if (main === rel) throw new PathError(`${rel} says it's a branch of itself`);
  let now;
  try {
    now = content.read(main);
  } catch {
    throw new PathError(`${main}, which ${rel} is a branch of, isn't there`);
  }
  let out = merged(text);
  if (shortHash(now.text) !== of.hash) {
    const base = content.base(of.hash);
    if (base == null) throw new ConflictError(`${main} has changed since ${rel} was branched from it, and the text it started from isn't kept, so they can't be merged`, now.mtime);
    const both = merge3(base, now.text, out);
    if (both.conflicts.length) {
      const where = both.conflicts.map((c) => lines(c.ours)).join(', ');
      throw new ConflictError(`${main} and ${rel} both changed ${where} of ${main}, so they can't be merged yet: choosing between them is for later`, now.mtime);
    }
    out = both.text;
  }
  content.write(main, out, { baseMtime: now.mtime, explicit: true });
  const { trash } = content.trash(rel);
  return { path: main, merged: rel, trash };
}
