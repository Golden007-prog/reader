/**
 * A branch in `mode: commenting` (gh-324), in reader's own Edit and Work:
 * when who's writing is a reviewer it declares, as the composer then writes
 * in their voice (docs/asides.md), only asides can be added and no box
 * ticked, as resolving a thread is the writer's. The writer, who isn't one
 * of its reviewers, edits it as any file.
 *
 *   commentingAs(text, writer) -> the reviewer's name, or null
 */

import { frontMatter } from '../markdown.js';

const REVIEWER = /^reviewer[ \t]+\S$/;

export function commentingAs(text, writer) {
  const me = String(writer ?? '').trim().toLowerCase();
  if (!me) return null;
  const meta = frontMatter(String(text ?? '').split(/\r?\n/))?.meta;
  if (typeof meta?.mode !== 'string' || meta.mode.trim().toLowerCase() !== 'commenting') return null;
  const name = Object.entries(meta).find(([k, v]) => REVIEWER.test(k) && typeof v === 'string' && v.trim().toLowerCase() === me)?.[1];
  return name ? name.trim() : null;
}
