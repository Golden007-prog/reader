/**
 * What's in a branch only for itself (gh-323): a
 * `:::` block named `unmerged`, such as a reviewer's instructions, drawn as
 * everything else is, set a little apart, and left out when the branch is
 * merged into the file it's a branch of:
 *
 *   ::: unmerged
 *   ## Review instructions
 *
 *   Please read this and score it ...
 *   :::
 *
 * Other names on the fence are its styles, as on any `:::` block. Elsewhere
 * it reads as two plain lines around ordinary markdown.
 */

import fs from 'node:fs';
import { declare, opens, panes } from '../layout.js';
import { fenced } from '../source.js';

export function unmerged(md) {
  declare(md, 'unmerged');
  md.block.ruler.before('fence', 'unmerged', rule, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
}

function rule(state, startLine, endLine, silent) {
  if (!opens(state, startLine, 'unmerged')) return false;
  if (silent) return true;
  const open = state.push('unmerged_open', 'aside', 1);
  open.attrs = [['class', 'unmerged'], ['aria-label', 'Only in this branch: not merged']];
  open.block = true;
  const { end, panes: blocks } = panes(state, startLine, endLine, 'unmerged');
  open.map = [startLine, Math.min(end + 1, endLine)];
  for (const { tokens } of blocks) state.tokens.push(...tokens);
  state.push('unmerged_close', 'aside', -1).block = true;
  state.line = Math.min(end + 1, endLine);
  return true;
}

const FENCE = /^[ \t]{0,3}:::(?:[ \t]+([\w-]+(?:[ \t]+[\w-]+)*))?[ \t]*$/;

/**
 * `src` without its `::: unmerged` blocks, fences and all, and without a
 * blank line left doubled where one was. A `:::` inside one, or fenced
 * code, is left to the block it's in.
 */
export function stripUnmerged(src) {
  const eol = /\r\n/.test(src) ? '\r\n' : '\n';
  const lines = String(src).split(/\r?\n/);
  const isCode = fenced();
  const code = new Set(lines.flatMap((l, n) => (isCode(l) ? [n] : [])));
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = !code.has(i) && FENCE.exec(lines[i]);
    if (!m || !(m[1] ?? '').split(/[ \t]+/).includes('unmerged')) {
      out.push(lines[i]);
      continue;
    }
    let depth = 0;
    let j = i + 1;
    for (; j < lines.length; j++) {
      const f = !code.has(j) && FENCE.exec(lines[j]);
      if (!f) continue;
      if (f[1]) depth++;
      else if (!depth--) break;
    }
    i = j;
    // One blank line where the block was, not two.
    while (out.length && !out.at(-1).trim() && i + 1 < lines.length && !lines[i + 1].trim()) i++;
  }
  return out.join(eol);
}

export default {
  name: 'unmerged',
  plugin: unmerged,
  css: fs.readFileSync(new URL('./unmerged.css', import.meta.url), 'utf8'),
  unmerge: stripUnmerged,
};
