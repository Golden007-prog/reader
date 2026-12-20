/**
 * A three-way merge of lines (#27): what a branch
 * changed since its base, and what the main version changed since, taken
 * together when they touch different lines, as git's merge does.
 *
 *   merge3(base, ours, theirs) -> { text, conflicts }
 *
 * Each side is compared with the base by its longest common run of lines.
 * A line all three keep is where they agree; between two of those, a
 * stretch only one side changed takes that side, one both changed the same
 * way takes it once, and one they changed differently is a conflict, kept
 * as ours in `text` and named in `conflicts` as `{ base, ours, theirs }`,
 * each `[start, end)` in its own lines, counted from 0.
 */

const split = (text) => String(text).split(/\r?\n/);

/** For each line of `a`, the line of `b` it's matched with in their longest common subsequence, or -1. */
function matched(a, b) {
  const n = a.length;
  const m = b.length;
  // Lines the same at both ends are matched as they are, so the table is only the middle.
  let lo = 0;
  while (lo < n && lo < m && a[lo] === b[lo]) lo++;
  let hi = 0;
  while (hi < n - lo && hi < m - lo && a[n - 1 - hi] === b[m - 1 - hi]) hi++;
  const out = new Array(n).fill(-1);
  for (let i = 0; i < lo; i++) out[i] = i;
  for (let i = 0; i < hi; i++) out[n - 1 - i] = m - 1 - i;
  const an = n - lo - hi;
  const bm = m - lo - hi;
  if (!an || !bm) return out;
  // len[i][j]: the longest common run of a's middle from i and b's from j.
  const len = Array.from({ length: an + 1 }, () => new Uint32Array(bm + 1));
  for (let i = an - 1; i >= 0; i--) {
    for (let j = bm - 1; j >= 0; j--) {
      len[i][j] = a[lo + i] === b[lo + j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
    }
  }
  for (let i = 0, j = 0; i < an && j < bm;) {
    if (a[lo + i] === b[lo + j]) {
      out[lo + i] = lo + j;
      i++;
      j++;
    } else if (len[i + 1][j] >= len[i][j + 1]) i++;
    else j++;
  }
  return out;
}

const same = (x, y) => x.length === y.length && x.every((l, i) => l === y[i]);

/** Merges `ours` and `theirs`, each changed from `base`: `{ text, conflicts }`, in `ours`'s line endings. */
export function merge3(base, ours, theirs) {
  const o = split(ours);
  const b = split(base);
  const t = split(theirs);
  const eol = /\r\n/.test(String(ours)) ? '\r\n' : '\n';
  const mo = matched(b, o);
  const mt = matched(b, t);
  const out = [];
  const conflicts = [];
  let i = 0;
  let io = 0;
  let it = 0;
  /** The stretch up to a line all three keep: base `[i, k)`, ours `[io, ko)`, theirs `[it, kt)`. */
  const stretch = (k, ko, kt) => {
    const sb = b.slice(i, k);
    const so = o.slice(io, ko);
    const st = t.slice(it, kt);
    if (same(so, sb)) out.push(...st);
    else if (same(st, sb) || same(so, st)) out.push(...so);
    else {
      conflicts.push({ base: [i, k], ours: [io, ko], theirs: [it, kt] });
      out.push(...so);
    }
  };
  for (let k = 0; k < b.length; k++) {
    if (mo[k] < io || mt[k] < it) continue;
    stretch(k, mo[k], mt[k]);
    out.push(b[k]);
    i = k + 1;
    io = mo[k] + 1;
    it = mt[k] + 1;
  }
  stretch(b.length, o.length, t.length);
  return { text: out.join(eol), conflicts };
}
