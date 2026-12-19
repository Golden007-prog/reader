/**
 * A reviewer's answers on a branch in `mode: commenting` (gh-337): the
 * boxes ticked, the choices picked, the fields and blanks filled in and the
 * dates picked, on a review copy, a live page, or a copy sent back. The
 * writer put them there, so filling them in isn't editing the writer's
 * text, which stays as it was.
 *
 * An answer is a line as the reviewer left it, written as Work writes it,
 * beside the line as the copy had it:
 *
 *   { kind: 'box' | 'field', id, line, lineText, alias, text }
 *
 * It's taken only on a line the copy draws something to answer on, not an
 * aside's, and only when the two read the same with their answers cleared,
 * each feature clearing its own (`clears`, features/index.js), as starting
 * over does in the preview: so nothing but answers changes. What it adds,
 * a value typed, follows an aside's rules: no control characters, no HTML,
 * no image, no link that runs a script, no more than `LIMITS.text`.
 *
 * Nothing here says what an answer is, nor reads or writes a file: it runs
 * on the server and, bundled, on a review copy's page (build/review.js).
 */

import { FEATURES } from '../features/index.js';
import { render } from './render.js';

export const LIMITS = { text: 2000 };
export const KINDS = ['box', 'field'];
const ID = /^[A-Za-z0-9_-]{1,64}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
// An aside's line: its own, and never a reviewer's to answer on.
const ASIDE = /^[ \t]*~/;

/** An answer refused, saying which, as the asides' ReviewError does: a 422. */
export class AnswerError extends Error {
  status = 422;
  constructor(message, change) {
    super(message);
    this.change = change;
  }
}

/** `line` with every feature's answers on it cleared. */
export function cleared(line, features = FEATURES) {
  return features.reduce((out, f) => (f.clears ? f.clears(out) : out), String(line));
}

/**
 * The lines of `src` that something to answer is drawn on, by the page as
 * it's drawn with its lines: each element that says what its line reads,
 * answered or not (`data-on`, a box's or a choice's; `data-text`, a
 * blank's or a date's). Not an aside's lines.
 */
export function answerable(src, { render: draw = render } = {}) {
  const body = draw(String(src), { lines: true }).body;
  const lines = String(src).split(/\r?\n/);
  const out = new Set();
  for (const m of body.matchAll(/<[a-z][\w-]*\b([^>]*)>/gi)) {
    const attrs = m[1];
    if (!/\sdata-(?:on|text)="/.test(attrs)) continue;
    const at = /\sdata-line="(\d+)"/.exec(attrs);
    if (!at) continue;
    const n = Number(at[1]);
    if (n < lines.length && !ASIDE.test(lines[n])) out.add(n);
  }
  return out;
}

/** What answering `was` with `now` adds to it: what's between what they start and end with alike. */
function addedBy(was, now) {
  let start = 0;
  while (start < was.length && start < now.length && was[start] === now[start]) start++;
  let end = 0;
  while (end < was.length - start && end < now.length - start && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  return now.slice(start, now.length - end);
}

/** A link's or an image's destination, as markdown-it reads it: entities and spaces undone. */
function destination(s) {
  return s
    .replace(/&#x([0-9a-f]+);?/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (m, d) => String.fromCodePoint(Number(d)))
    .replace(/&colon;/gi, ':')
    // eslint-disable-next-line no-control-regex
    .replace(/[\s\u0000-\u001f]+/g, '')
    .toLowerCase();
}

/**
 * Why `now` can't answer `was`, the copy's line, or null when it can: it's
 * one line, as `was` with only its answers changed, and what it adds is
 * text an aside could be.
 */
export function answerRefused(was, now, features = FEATURES) {
  if (typeof now !== 'string') return 'it isn\'t a line';
  if (/[\r\n]/.test(now)) return 'it\'s more than one line';
  if (now.length > String(was).length + LIMITS.text) return `what it adds is longer than ${LIMITS.text} characters`;
  if (ASIDE.test(was) || ASIDE.test(now)) return 'it\'s on an aside\'s line, whose box is the writer\'s to tick';
  if (cleared(was, features) !== cleared(now, features)) return 'it changes the copy\'s own text, not only what\'s filled in';
  const added = addedBy(String(was), now);
  if (CONTROL.test(added)) return 'what it fills in has a control character in it';
  if (/<\/?[a-z!?]/i.test(added)) return 'what it fills in has HTML in it';
  if (/(?:^|[^\\])!\[/.test(now) && !/(?:^|[^\\])!\[/.test(was)) return 'what it fills in has an image in it';
  for (const m of now.matchAll(/\]\(\s*<?([^)>]*)/g)) {
    if (/^(?:javascript|vbscript|data):/.test(destination(m[1]))) return 'what it fills in links to a script';
  }
  return null;
}

/**
 * The answer, as a review copy's reviewer may give it, with only the fields
 * it's known by; or an AnswerError, thrown, naming it and saying why not.
 * `sent` is the copy's text as it was sent, `alias` the reviewer it was
 * issued to, and `lines` the lines of it that can be answered (`answerable`).
 */
export function checkAnswer(change, { sent, alias, lines, features = FEATURES }) {
  const named = typeof change?.id === 'string' && ID.test(change.id) ? `Change ${change.id}` : 'A change';
  const no = (why) => { throw new AnswerError(`${named}: ${why}`, change?.id); };
  if (!change || typeof change !== 'object' || Array.isArray(change)) no('it isn\'t a change');
  if (!KINDS.includes(change.kind)) no(`it's a kind reader doesn't know: ${JSON.stringify(change.kind)}`);
  if (typeof change.id !== 'string' || !ID.test(change.id)) no(`its id isn't one: ${JSON.stringify(change.id)}`);
  const copy = String(sent).split(/\r?\n/);
  if (!Number.isInteger(change.line) || change.line < 0 || change.line >= copy.length) no(`it's about line ${JSON.stringify(change.line)}, which the copy doesn't have`);
  if (change.alias !== alias) no(`it's signed ${JSON.stringify(change.alias)}, not as the reviewer the copy is for`);
  if (!lines.has(change.line)) no(`line ${change.line} has nothing to fill in`);
  const was = copy[change.line];
  if (typeof change.lineText !== 'string' || cleared(change.lineText, features) !== cleared(was, features)) no(`it answers line ${change.line} as it doesn't read in the copy`);
  const why = answerRefused(was, change.text, features);
  if (why) no(why);
  return { kind: change.kind, id: change.id, line: change.line, lineText: was, alias, text: change.text };
}

/** `src` with `answers` written in, in order, each its line as answered: the last of a line's is what it says. */
export function applyAnswers(src, answers) {
  const eol = /\r\n/.test(src) ? '\r\n' : '\n';
  const lines = String(src).split(/\r?\n/);
  for (const a of answers) lines[a.line] = a.text;
  return lines.join(eol);
}

/**
 * The answers a reviewer gave on `exported`, the copy as it was sent, to
 * make `returned`, the copy as it came back, which may have asides added
 * too: `{ answers: [{ line, text }], rest }`, `rest` being `returned` with
 * the lines answered as they were sent, for what's left to be read as
 * asides. A line that differs is an answer when it's one of `lines`
 * (`answerable`) and changes only what's filled in; any other is left in
 * `rest`, for the asides to say what it is.
 */
export function answersIn(exported, returned, { lines, features = FEATURES } = {}) {
  const was = String(exported).split(/\r?\n/);
  const now = String(returned).split(/\r?\n/);
  const answers = [];
  const rest = [];
  let i = 0;
  for (const line of now) {
    if (i < was.length && line !== was[i] && lines.has(i) && !answerRefused(was[i], line, features)) {
      answers.push({ line: i, text: line });
      rest.push(was[i]);
      i++;
      continue;
    }
    if (i < was.length && line === was[i]) i++;
    rest.push(line);
  }
  return { answers, rest: rest.join('\n') };
}

// Two lists of lines matched, as long a run in common as can be: for each
// line of `a`, the line of `b` it is, or -1.
function matched(a, b) {
  const n = a.length;
  const m = b.length;
  if (n * m > 25e6) throw new AnswerError('The copy is too long to match against the branch');
  const dp = new Uint32Array((n + 1) * (m + 1));
  const at = (x, y) => x * (m + 1) + y;
  for (let x = n - 1; x >= 0; x--) {
    for (let y = m - 1; y >= 0; y--) {
      dp[at(x, y)] = a[x] === b[y] ? dp[at(x + 1, y + 1)] + 1 : Math.max(dp[at(x + 1, y)], dp[at(x, y + 1)]);
    }
  }
  const out = new Array(n).fill(-1);
  for (let x = 0, y = 0; x < n && y < m;) {
    if (a[x] === b[y]) {
      out[x] = y;
      x++;
      y++;
    } else if (dp[at(x + 1, y)] >= dp[at(x, y + 1)]) x++;
    else y++;
  }
  return out;
}

/**
 * `current`, the branch as it is now, with `answers` (`answersIn`) written
 * in: each on the line of the branch that's the exported line it answers,
 * found by its text with every answer cleared, so the writer may have
 * changed the branch since, and someone else answered it since, whose
 * answer this one replaces. `seen` is the branch as the copy would show
 * it, its comments blanked, line for line. An answer whose line has
 * changed is an AnswerError, saying which.
 */
export function insertAnswers(current, exported, answers, seen = current, features = FEATURES) {
  const eol = /\r\n/.test(current) ? '\r\n' : '\n';
  const lines = String(current).split(/\r?\n/);
  const sent = String(exported).split(/\r?\n/);
  const clear = (l) => cleared(l, features);
  const map = matched(sent.map(clear), String(seen).split(/\r?\n/).map(clear));
  for (const a of answers) {
    const to = map[a.line];
    if (to == null || to < 0) throw new AnswerError(`The line an answer is on has changed in the branch since the copy was sent: “${sent[a.line]?.slice(0, 80)}”`);
    lines[to] = a.text;
  }
  return lines.join(eol);
}

/** `text`'s lines with their answers cleared, line for line: to match lines by, whatever's filled in. */
export const clearedLines = (text, features = FEATURES) => String(text).split(/\r?\n/).map((l) => cleared(l, features)).join('\n');
