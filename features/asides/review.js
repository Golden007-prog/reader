/**
 * What a review copy (#68) takes of asides: a reviewer's asides, sent back
 * as changes to the copy they were given, checked one at a time and written
 * into it as `writeAside` writes one (gh-315). It runs on the server, which
 * checks what comes back, and on the copy's own page, which draws the
 * reviewer's asides as they write them and checks them as a courtesy.
 *
 * A change is the composer's record (gh-320), with what it is, an id, and
 * the text of the line it's about as the page showed it:
 *
 *   { kind: 'aside', id, line, lineText, alias, topics, words, nth, style, reply, text }
 *
 * `line` counts in the copy as it was sent, as `data-line` does, so a change
 * says where it goes whatever the reviewer added above it. Changes are
 * written in their order, each under the asides already there, so a reply
 * finds the thread it answers.
 *
 * Reached by the core through the feature's descriptor (index.js,
 * `review`), as it's the feature that knows its syntax.
 */

import { writeAside, readAsides, keyIn, declareReviewer } from './write.js';
import { STYLES } from '../mark.js';

// What an aside in a review may be, at most.
export const LIMITS = { text: 2000, words: 200, lineText: 2000, topics: 16 };
const ID = /^[A-Za-z0-9_-]{1,64}$/;
// Every control character, and the two that end a line in JavaScript.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** A change refused, saying which. */
export class ReviewError extends Error {
  status = 422;
  constructor(message, change) {
    super(message);
    this.change = change;
  }
}

const named = (c) => (typeof c?.id === 'string' && ID.test(c.id) ? `Change ${c.id}` : 'A change');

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
 * Why `text`, an aside's, can't go into the writer's file as it is, or
 * null when it can: it's one line, with no control characters, no longer
 * than `LIMITS.text`; and its markdown has no raw HTML, no link that runs a
 * script or carries a file of its own (`javascript:`, `vbscript:`,
 * `data:`), and no image, which would load as the writer opened it.
 */
export function textRefused(text) {
  if (typeof text !== 'string' || !text.trim()) return 'it says nothing';
  if (/[\r\n]/.test(text)) return 'its text is more than one line';
  if (CONTROL.test(text)) return 'its text has a control character in it';
  if (text.length > LIMITS.text) return `its text is longer than ${LIMITS.text} characters`;
  if (/<\/?[a-z!?]/i.test(text)) return 'its text has HTML in it';
  if (/(?:^|[^\\])!\[/.test(text)) return 'its text has an image in it';
  for (const m of text.matchAll(/\]\(\s*<?([^)>]*)/g)) {
    if (/^(?:javascript|vbscript|data):/.test(destination(m[1]))) return 'its text links to a script';
  }
  return null;
}

/**
 * The change, as a review copy's reviewer may make it, with only the fields
 * it's known by; or a ReviewError, thrown, naming it and saying why not.
 * `alias` is the reviewer the copy was issued to, and `lines` how many
 * lines the copy has. Whether its line takes an aside, and its topics are
 * declared, is for `applyAsides` to say, as it writes it.
 */
export function checkAside(change, { alias, lines }) {
  const no = (why) => { throw new ReviewError(`${named(change)}: ${why}`, change?.id); };
  if (!change || typeof change !== 'object' || Array.isArray(change)) no('it isn\'t a change');
  if (change.kind !== 'aside') no(`it's a kind reader doesn't know: ${JSON.stringify(change.kind)}`);
  if (typeof change.id !== 'string' || !ID.test(change.id)) no(`its id isn't one: ${JSON.stringify(change.id)}`);
  if (!Number.isInteger(change.line) || change.line < 0 || change.line >= lines) no(`it's about line ${JSON.stringify(change.line)}, which the copy doesn't have`);
  if (change.alias !== alias) no(`it's signed ${JSON.stringify(change.alias)}, not as the reviewer the copy is for`);
  const topics = change.topics ?? [];
  if (!Array.isArray(topics) || topics.length > LIMITS.topics || !topics.every((t) => typeof t === 'string')) no('its topics aren\'t a list of aliases');
  if (change.reply != null && typeof change.reply !== 'boolean') no('it doesn\'t say whether it\'s a reply');
  if (change.lineText != null && (typeof change.lineText !== 'string' || change.lineText.length > LIMITS.lineText || CONTROL.test(change.lineText))) no('the text of its line isn\'t one line of text');
  if (change.words != null) {
    if (typeof change.words !== 'string' || !change.words.trim() || change.words.length > LIMITS.words || CONTROL.test(change.words)) no('the words it\'s about aren\'t a few words on one line');
    if (change.nth != null && !(Number.isInteger(change.nth) && change.nth >= 1 && change.nth <= 999)) no('it doesn\'t say which of its words it means');
  } else if (change.nth != null || change.style != null) no('it marks words without saying which');
  if (change.style != null && !STYLES.includes(change.style)) no(`it marks its words a way reader doesn't know: ${JSON.stringify(change.style)}`);
  const why = textRefused(change.text);
  if (why) no(why);
  const out = { kind: 'aside', id: change.id, line: change.line, lineText: change.lineText ?? '', alias, topics, reply: Boolean(change.reply), text: change.text };
  if (change.words != null) {
    out.words = change.words;
    if (change.nth != null) out.nth = change.nth;
    if (change.style != null) out.style = change.style;
  }
  return out;
}

/**
 * The copy, `sent`, with `changes` written into it in order, each by
 * `writeAside`: `{ src, origin }`, `origin` being, for each line of `src`,
 * the copy's line it is, or null for a line of an aside written here.
 * One that can't be written is a ReviewError, naming it.
 */
export function applyAsides(sent, changes) {
  let src = String(sent);
  const origin = src.split(/\r?\n/).map((_, i) => i);
  for (const c of changes) {
    const at = origin.indexOf(c.line);
    if (at < 0) throw new ReviewError(`${named(c)}: it's about line ${c.line}, which the copy doesn't have`, c.id);
    const { line, alias, topics, words, nth, style, reply, text } = c;
    let now;
    try {
      now = writeAside(src, { line: at, alias, topics, words, nth, style, reply, box: !reply, text });
    } catch (err) {
      // Said of the copy's lines, as the change is.
      const why = String(err.message).replace(/^Line \d+/, `Line ${line}`).replace(/^No line \d+/, `No line ${line}`);
      throw new ReviewError(`${named(c)}: ${why}`, c.id);
    }
    const was = src.split(/\r?\n/);
    const lines = now.split(/\r?\n/);
    let k = 0;
    while (k < was.length && was[k] === lines[k]) k++;
    origin.splice(k, 0, ...Array(lines.length - was.length).fill(null));
    src = now;
  }
  return { src, origin };
}

/**
 * The line of the copy an aside written on its page at `line` of `src`
 * (as `applyAsides` made it, with `origin`) is about: that line, when it's
 * one of the copy's; for a reply in a thread the reviewer opened, the line
 * that thread is about; or null.
 */
export function sentLine(src, origin, line) {
  if (origin[line] != null) return origin[line];
  const a = readAsides(src).find((x) => x.line === line);
  return a ? origin[a.anchor - 1] ?? null : null;
}

/** Merges `more` changes into `had`: one with the same id replaces it where it was, and the rest go after. */
export function mergeChanges(had, more) {
  const out = had.slice();
  for (const c of more) {
    const i = out.findIndex((x) => x.id === c.id);
    if (i >= 0) out[i] = c;
    else out.push(c);
  }
  return out;
}

/**
 * The asides a reviewer added to `exported`, the copy as it was sent, to
 * make `returned`, the copy as it came back (gh-68): each run of lines it added, `{ after, lines }`, `after` the
 * exported line it comes after. Only asides and replies wholly added, and
 * all by `alias`, may be: anything else, a line of the copy changed or
 * taken out, a box ticked, a line that isn't an aside, or one by someone
 * else, is a ReviewError saying what.
 */
export function addedAsides(exported, returned, { alias, name = alias } = {}) {
  const was = String(exported).split(/\r?\n/);
  const now = String(returned).split(/\r?\n/);
  const added = new Map();
  let i = 0;
  for (let j = 0; j < now.length; j++) {
    if (i < was.length && now[j] === was[i]) i++;
    else added.set(j, i - 1);
  }
  if (i < was.length) throw new ReviewError(`It changes the copy's own text, at “${was[i].slice(0, 80)}”: a review only adds asides`);
  const covered = new Set();
  for (const a of readAsides(now.join('\n'))) {
    for (const part of [a, ...(a.replies ?? [])]) {
      const mine = part.lines.filter((l) => added.has(l));
      if (!mine.length) continue;
      if (mine.length !== part.lines.length) throw new ReviewError(`It changes an aside already there, at “${now[part.lines[0]].slice(0, 80)}”: a review only adds asides`);
      if (part.by?.who?.alias !== alias) throw new ReviewError(`An aside in it isn't ${name}'s: “${now[part.lines[0]].slice(0, 80)}”`);
      if (part.box?.checked) throw new ReviewError(`It ticks a box, which is the writer's to tick: “${now[part.lines[0]].slice(0, 80)}”`);
      if (part.by.unknown?.length) throw new ReviewError(`An aside in it is about a topic the copy doesn't declare: “${now[part.lines[0]].slice(0, 80)}”`);
      for (const line of part.text.split('\n')) {
        const why = line.trim() && textRefused(line);
        if (why) throw new ReviewError(`An aside in it can't be taken: ${why}`);
      }
      for (const l of part.lines) covered.add(l);
    }
  }
  for (const j of added.keys()) {
    if (!covered.has(j)) throw new ReviewError(`It adds a line that isn't an aside of ${name}'s: “${now[j].slice(0, 80)}”`);
  }
  const blocks = [];
  for (const [j, after] of added) {
    const last = blocks.at(-1);
    if (last && last.end === j - 1 && last.after === after) {
      last.lines.push(now[j]);
      last.end = j;
    } else blocks.push({ after, lines: [now[j]], end: j });
  }
  return blocks.map(({ after, lines }) => ({ after, lines }));
}

// Two texts' lines matched, as long a run in common as can be: for each
// line of `a`, the line of `b` it is, or -1.
function matched(a, b) {
  const n = a.length;
  const m = b.length;
  if (n * m > 25e6) throw new ReviewError('The copy is too long to match against the branch');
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
 * `current`, the branch as it is now, with `blocks` (`addedAsides`) put
 * in: each after the line of the branch that's the exported line it came
 * after, found by its text, so the writer may have changed the branch
 * since. `seen` is the branch as the copy would show it, its comments
 * blanked, line for line. A block whose line isn't there any more is a
 * ReviewError, saying which.
 */
export function insertAsides(current, exported, blocks, seen = current) {
  const eol = /\r\n/.test(current) ? '\r\n' : '\n';
  const lines = String(current).split(/\r?\n/);
  const map = matched(String(exported).split(/\r?\n/), String(seen).split(/\r?\n/));
  const at = blocks.map((b) => {
    const to = b.after < 0 ? -1 : map[b.after];
    if (to == null || (b.after >= 0 && to < 0)) {
      throw new ReviewError(`The line an aside is under has changed in the branch since the copy was sent: “${String(exported).split(/\r?\n/)[b.after]?.slice(0, 80)}”`);
    }
    return { to, lines: b.lines };
  });
  for (const { to, lines: add } of at.sort((x, y) => y.to - x.to)) lines.splice(to + 1, 0, ...add);
  return lines.join(eol);
}

export { keyIn, declareReviewer };
