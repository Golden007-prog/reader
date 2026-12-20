/**
 * Writing an aside into a document from code, as the parser reads it
 * (preprocess.js), so that code adding one, such as a review copy taking a
 * reviewer's notes (#68) or reader-margin committing a commenter's, doesn't
 * spell the syntax out again and drift from it (gh-315).
 *
 *   let { src, alias } = declareReviewer(src, 'Maria');   // `reviewer à: Maria`
 *   src = writeAside(src, { line: 41, alias, text: 'Which dog?' });
 *
 * An aside is only its own `~` lines (gh-305): it's written straight under
 * the line it's about, or under the asides already there, every line of it
 * with its mark. What someone typed is escaped where it would read as more
 * than the aside's text: a heading, a rule, a fence, raw HTML, a form or a
 * note of reader's, a box that resolves a thread, or another aside. A list,
 * a quote and emphasis stay, as in a comment on GitHub.
 */

import { preprocess } from './preprocess.js';
import { makeKey, readEntry } from '../key.js';
import { STYLES } from '../mark.js';
import { frontMatter, fenced, commentLines } from '../source.js';

// The start of an aside's or a reply's line, and its run of aliases.
const ASIDE_RUN = /^[ \t]*~(?!~)([^\s~[]*)/;
const REPLY_RUN = /^[ \t]*~~([^\s~[]*)/;

/**
 * The characters `declareReviewer` gives a new reviewer, in order: accented
 * Latin letters, then Greek and Cyrillic ones, then CJK, so ASCII is left to
 * the writer's own reviewers and topics. Each is one UTF-16 unit, as an
 * alias is read (`reviewer à: Maria`, features/key.js).
 */
const POOL = [
  ...'àáâäãåāăąèéêëēĕėęěìíîïĩīĭįòóôöõōŏőøùúûüũūŭůűųýÿŷñńņňçćĉċčďđĝğġģĥħĵķĺļľłŕŗřśŝşšţťŧźżžþðæœ',
  ...'αβγδεζηθικλμνξοπρστυφχψω',
  ...'бвгджзийклмнпрстфхцчшщэюя',
  ...Array.from({ length: 0x9fff - 0x4e00 + 1 }, (_, i) => String.fromCharCode(0x4e00 + i)),
];

/** A file -> its lines, and how they're rejoined, so no other line changes. */
function linesOf(src) {
  const s = String(src);
  const eol = /\r\n/.test(s) ? '\r\n' : '\n';
  return { lines: s.split(/\r?\n/), eol };
}

/** The front matter's lines, `[start, end)`, or null when there's none. */
function matterOf(lines) {
  const m = frontMatter(lines);
  return m ? { start: 0, end: m.end, meta: m.meta } : null;
}

/** The file's key: each alias it declares, reviewers and topics. */
function keyOf(lines) {
  const m = frontMatter(lines, { keys: ['reviewer', 'topic'] });
  if (!m) return new Map();
  return makeKey(m.meta.entry('reviewer', 'topic').map((e) => readEntry(e.line)).filter(Boolean));
}

/**
 * The reviewers and topics `src`'s front matter declares, each `{ alias,
 * name }`, in the order it declares them.
 */
export function keyIn(src) {
  const of = (kind) => [...keyOf(linesOf(src).lines).values()].filter((e) => e.kind === kind).map(({ alias, name }) => ({ alias, name }));
  return { reviewers: of('reviewer'), topics: of('topic') };
}

/**
 * The reviewers and topics `src`'s front matter declares, as reader reads
 * them, in the order it declares them: `{ reviewers: [{ alias, name,
 * color }], topics: [{ alias, name }] }`, `color` the one written after a
 * reviewer's name, or null for reader's own. Public, in `reader/asides`, so
 * code beside reader finds a name already taken as `declareReviewer` does.
 */
export function readKey(src) {
  const { lines } = linesOf(src);
  const m = matterOf(lines);
  const written = new Map();
  if (m) for (let i = m.start + 1; i < m.end - 1; i++) {
    const e = readEntry(lines[i]);
    if (e && !written.has(e.alias)) written.set(e.alias, e.color);
  }
  const of = (kind) => [...keyOf(lines).values()].filter((e) => e.kind === kind);
  return {
    reviewers: of('reviewer').map(({ alias, name }) => ({ alias, name, color: written.get(alias) ?? null })),
    topics: of('topic').map(({ alias, name }) => ({ alias, name })),
  };
}

/**
 * Declares `name` a reviewer in `src`'s front matter, or finds the alias
 * they already have: `{ src, alias, added }`. A new one is given a
 * character no alias in the file uses, from the accented letters on, and
 * written after the file's last reviewer, or at the end of its front
 * matter, which is made if there's none. `alias` asks for a character of
 * the caller's own, as a site that gives each commenter one alias for all
 * its files does: it's used when the file has no alias like it, and
 * otherwise one from the accented letters on, as without it.
 */
export function declareReviewer(src, name, { color, alias: wanted } = {}) {
  const who = String(name ?? '').trim();
  if (!who || /[\n\r,]/.test(who)) throw new TypeError(`A reviewer's name is one line, with no comma: ${JSON.stringify(name)}`);
  if (color != null && !/^(?:#[0-9a-f]{3,8}|[a-z]+)$/i.test(color)) throw new TypeError(`Not a colour: ${JSON.stringify(color)}`);
  // One UTF-16 unit, as an alias is read (features/key.js), and not `~` or `:`.
  if (wanted != null && (typeof wanted !== 'string' || wanted.length !== 1 || /[\s~:]/.test(wanted))) throw new TypeError(`Not an alias: ${JSON.stringify(wanted)}`);
  const { lines, eol } = linesOf(src);
  const key = keyOf(lines);
  const had = [...key.values()].find((e) => e.kind === 'reviewer' && e.name === who);
  if (had) return { src: String(src), alias: had.alias, added: false };

  const alias = wanted != null && !key.has(wanted) ? wanted : POOL.find((c) => !key.has(c));
  if (!alias) throw new RangeError('Every alias is taken');
  const entry = `reviewer ${alias}: ${who}${color ? `, ${color}` : ''}`;
  const matter = matterOf(lines);
  if (!matter) return { src: ['-----', entry, '-----', '', ...lines].join(eol), alias, added: true };
  // After the last reviewer, or, with none, before the closing fence.
  let at = matter.end - 1;
  for (let i = matter.start + 1; i < matter.end - 1; i++) if (readEntry(lines[i])?.kind === 'reviewer') at = i + 1;
  lines.splice(at, 0, entry);
  return { src: lines.join(eol), alias, added: true };
}

/**
 * Each line of the file that's drawn as written, as the parser sees it:
 * the front matter and comments blanked, line for line, so every line
 * keeps its number. And which lines those were, and which are fenced code.
 */
function readable(lines) {
  const out = lines.slice();
  const hidden = new Set();
  const matter = matterOf(lines);
  if (matter) for (let i = matter.start; i < matter.end; i++) hidden.add(i);
  for (const i of commentLines(lines, matter?.end ?? 0)) hidden.add(i);
  const code = fenced();
  const fencedLines = new Set();
  for (let i = matter?.end ?? 0; i < lines.length; i++) {
    if (hidden.has(i)) continue;
    if (code(lines[i])) fencedLines.add(i);
  }
  for (const i of hidden) out[i] = '';
  return { out, hidden, fenced: fencedLines };
}

/**
 * The asides in `src`, a file as written, as the parser reads them
 * (preprocess.js), each line counted in the file: its `line` and `lines`,
 * its `anchor`, one past the line it's about (`anchor - 1`, counted as
 * `line` is, the line `writeAside` was given),
 * its `text`, who it's `by` and what it's about, its `select`ed words, its
 * `box` and its `replies`.
 */
export function readAsides(src) {
  const { lines } = linesOf(src);
  const read = preprocess(readable(lines).out.join('\n'), keyOf(lines));
  // preprocess counts `anchor` in the source with every aside taken out, as
  // the page draws it; here it's counted in the file, past the asides above.
  for (const a of read.asides) if (a.anchor > 0) a.anchor = read.lines[a.anchor - 1] + 1;
  return read.asides;
}

/** The last line of a thread: its aside's, or its last reply's. */
const endOf = (a) => Math.max(...a.lines, ...(a.replies ?? []).flatMap((r) => r.lines));

/**
 * One line of what someone typed, escaped where it would read as more
 * than text: as a box straight after the aliases (`[x]`), which resolves
 * a thread, or ends the aside it would carry on; and, within three spaces
 * of its start, as a heading, a rule or a heading's underline, a fence, raw
 * HTML, a link's definition, another aside, or one of reader's own blocks
 * (a field, a note, a definition, a vote, a `:::` block). A list and a
 * quote are left to be one.
 */
export function escapeAsideLine(line) {
  const box = /^([ \t]*)(\[[ xX]\](?=\s|$))/.exec(line);
  if (box) return `${box[1]}\\${line.slice(box[1].length)}`;
  const m = /^( {0,3})(.*)$/.exec(line);
  const [, indent, rest] = m;
  if (/^(?:[-*_=][ \t]*)+$/.test(rest) && (/^=+[ \t]*$/.test(rest) || /^-+[ \t]*$/.test(rest) || (rest.match(/[-*_]/g) ?? []).length >= 3)) {
    return indent + rest.replace(/[-*_=]/g, '\\$&');
  }
  if (/^(?:#{1,6}(?:[ \t]|$)|`{3,}|~{3,}|<|\[[^\]]*\]:|~~?(?!~)[^\s~[]*(?:[ \t[]|$)|!|@[ \t]|:::|\+\+\+|\+1\b|(?:Q|A|Good|Bad|Try)(?:[ \t]*\([^)]*\))?:)/.test(rest)) {
    return `${indent}\\${rest}`;
  }
  return line;
}

/** The words an aside chooses, as written in its brackets: `the lazy dog`, `a\]b`, `x#2#1`. */
function wordsOf(words, nth) {
  const w = String(words);
  if (!w.trim() || /\n/.test(w)) throw new TypeError(`An aside's words are on one line: ${JSON.stringify(words)}`);
  if (nth != null && !(Number.isInteger(nth) && nth >= 1)) throw new TypeError(`nth counts from 1: ${nth}`);
  const written = w.replace(/[\\\]]/g, '\\$&');
  // `the#2` is the second `the`, so words that end that way say which.
  return nth > 1 || /#\d+$/.test(w) ? `${written}#${nth ?? 1}` : written;
}

/**
 * Writes an aside into `src`, under its `line`, and returns the file, `src`,
 * with where it went: `line`, its first line, and `lines`, how many it
 * took, so a caller needn't compare the file before and after to find it.
 *
 * @param {string} src the file, as written
 * @param {object} aside
 * @param {number} aside.line the line it's about, 0-based in the file, as
 *   `data-line` counts; for a reply, that line or the aside it answers
 * @param {string} [aside.alias] its reviewer, declared in the front matter;
 *   none for the writer's own
 * @param {string[]} [aside.topics] the topics it's about, declared too
 * @param {string} [aside.words] words in the line it chooses, `~à[words]`
 * @param {number} [aside.nth] which of them, when they're in it more than once
 * @param {string} [aside.style] how to mark them: one of STYLES (features/mark.js)
 * @param {boolean} [aside.reply] a reply in the thread under the line, `~~à`:
 *   the last thread, or the one that aside opens
 * @param {boolean} [aside.box] a thread that can be resolved, `~à [ ]`, as
 *   the page's composer writes a reviewer's aside; not for a reply
 * @param {string} aside.text what it says, markdown; a blank line starts a paragraph
 * @param {boolean} [aside.join] when it would carry on the aside or reply
 *   straight above it, the same voice's, write it there, as that one's next
 *   lines, rather than refuse; its `box` then goes unwritten, as the one
 *   above has its own. An aside about words is one of its own already
 *
 * Every other line of the file is left as it is. It throws when the line
 * isn't one that's drawn (the front matter, a comment, fenced code, a blank
 * or an aside's own), when an alias or a topic isn't declared, when a
 * reply has no thread to go in, and, without `join`, when it would carry
 * on the aside or reply above it, the same voice's, rather than be one of
 * its own: lines in a row with the same mark are one aside.
 */
export function writeAside(src, { line, alias = '', topics = [], words, nth, style, reply = false, box = false, join = false, text } = {}) {
  const { lines, eol } = linesOf(src);
  if (!Number.isInteger(line) || line < 0 || line >= lines.length) throw new RangeError(`No line ${line}: the file has ${lines.length}`);

  // Who it's from and about, as the key declares them.
  const key = keyOf(lines);
  const declared = (c, kind) => key.get(c)?.kind === kind;
  if (alias && ([...alias].length !== 1 || !declared(alias, 'reviewer'))) throw new TypeError(`Not a reviewer the front matter declares: ${JSON.stringify(alias)}`);
  for (const t of topics) if ([...t].length !== 1 || !declared(t, 'topic')) throw new TypeError(`Not a topic the front matter declares: ${JSON.stringify(t)}`);
  const run = `${alias}${[...new Set(topics)].join('')}`;
  if (style != null && !STYLES.includes(style)) throw new TypeError(`Not a way to mark words: ${JSON.stringify(style)}, but one of ${STYLES.join(', ')}`);
  if (style != null && words == null) throw new TypeError('A style marks words: give `words` too');
  if (reply && (words != null || nth != null)) throw new TypeError("A reply is about its thread, not a line's words");
  if (reply && box) throw new TypeError('A reply is in its thread, which its aside resolves: no box');

  // What it says, a line at a time, as the parser will read it back.
  const said = String(text ?? '').replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '').split('\n');
  said[0] = said[0].trimStart();
  if (!said[0]) throw new TypeError('An aside says something: `text` is empty');

  // Where it goes: straight under the line, after the threads there.
  const { out, hidden, fenced: code } = readable(lines);
  const { asides } = preprocess(out.join('\n'), key);
  const starting = new Map(asides.map((a) => [a.line, a]));
  const ownLine = new Set(asides.flatMap((a) => [...a.lines, ...(a.replies ?? []).flatMap((r) => r.lines)]));
  let threads = [];
  if (reply && starting.has(line)) {
    threads = [starting.get(line)];
  } else {
    const why = hidden.has(line) ? 'in the front matter or a comment' : code.has(line) ? 'fenced code' : ownLine.has(line) ? "an aside's own" : !lines[line].trim() ? 'blank' : null;
    if (why) throw new RangeError(`Line ${line} is ${why}, not a line an aside is about`);
    for (let k = line + 1; starting.has(k); k = endOf(starting.get(k)) + 1) threads.push(starting.get(k));
  }
  const thread = threads.at(-1);
  if (reply && !thread) throw new RangeError(`Line ${line} has no thread to reply in`);
  const at = thread ? endOf(thread) + 1 : line + 1;

  // It would carry on the one above it, the same voice's: refused, or,
  // with `join`, written as that one's next lines.
  let carries = false;
  if (thread) {
    const last = reply ? thread.replies?.at(-1) : thread.replies?.length ? null : thread;
    const above = last && (reply ? REPLY_RUN : ASIDE_RUN).exec(lines[last.line])?.[1];
    if (last && above === run && (reply || words == null)) {
      if (!join) throw new RangeError(`It would carry on the ${reply ? 'reply' : 'aside'} on line ${last.line}, from the same voice: write it there instead`);
      carries = true;
    }
  }

  // Its lines, each with its mark, indented as the line it's about is.
  const indent = /^[ \t]*/.exec(lines[threads[0]?.line ?? line])[0];
  const mark = `${indent}${reply ? '~~' : '~'}${run}`;
  const head = carries ? mark : `${mark}${words != null ? `[${wordsOf(words, nth)}]${style ? `{${style}}` : ''}` : ''}${box ? ' [ ]' : ''}`;
  const written = said.map((l, n) => {
    if (!l.trim()) return mark;
    return `${n ? mark : head} ${escapeAsideLine(l)}`;
  });
  lines.splice(at, 0, ...written);
  return { src: lines.join(eol), line: at, lines: written.length };
}
