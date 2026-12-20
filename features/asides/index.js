/**
 * Asides: a line starting `~` is the reader's own voice, set beside the line
 * it reacts to rather than in the run of the text.
 *
 *   I continue to mourn things that I loved being in the stream of.
 *
 *   ~ Maybe a post about the music; go towards the music
 *
 * Once the page's front matter and comments are off (src/page.js), the
 * asides are lifted out of the source before block parsing, so they cannot
 * disturb the document's structure, and kept on `env` under the feature's
 * own key (`ASIDES`, preprocess.js). Each is a
 * note in the page's margin (`env.margin`, src/columns.js), which wants the
 * speaker's stream unbroken so it can choose its own cut points; the
 * feature draws its cell (`cell`). The aliases they may use,
 * `reviewer #: Josh` and `topic c: Coherence`, are the front matter keys
 * the feature declares (`keys`), and make the key (features/key.js), whose
 * topics a mark in braces reads by `topicsOf`; one it can't read says so
 * in the byline; who
 * and what the asides are from and about goes in the masthead
 * (`env.masthead`), as a legend.
 *
 * Taking them out shifts the lines the block parser sees again, so the
 * feature traces `env.sourceLines` on through what it took.
 *
 * Once everything else has parsed the page, it marks the words an aside
 * names in brackets (`~a[quick]`) in the line it's written under, and ties
 * the aside to them by a line (marks.js, preview.js).
 *
 * Came from gutter-md, which reader grew out of.
 */

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { preprocess, ASIDES } from './preprocess.js';
import { ownClass } from './key.js';
import { KEYS, keyOf, unreadOf } from '../key.js';
import { marks, about } from './marks.js';
import { escapeHtml, escapeAttr, noteEnv } from '../source.js';
import { STYLES } from '../mark.js';
import { shut } from '../blank.js';
import * as review from './review.js';

export function asides(md) {
  const rule = (state) => {
    // An aside's own body is parsed nested (`env.nested`, features/source.js);
    // it has already been stripped of its markers and must not be re-processed.
    if (state.inlineMode || state.env.nested) return;
    // The aliases the front matter declares, or a deck's, for one slide of it.
    const key = keyOf(state.env.frontMatter);
    const { source, asides, lines } = preprocess(state.src, key);
    state.src = source.endsWith('\n') ? source : source + '\n';
    // Each aside's line, and each line left, traced back to the file
    // through the page's own trace.
    const page = state.env.sourceLines ?? [];
    for (const a of [...asides, ...asides.flatMap((t) => t.replies ?? [])]) {
      a.line = page[a.line] ?? a.line;
      a.lines = a.lines.map((k) => page[k] ?? k);
    }
    // A reply naming no topic is about its thread's, for the filter and the
    // legend, though its chips stay as written; one naming its own is about
    // those alone (gh-21's review).
    for (const t of asides) {
      for (const r of t.replies ?? []) if (r.by && !r.by.topics.length && t.by?.topics.length) r.about = t.by.topics;
    }
    state.env.sourceLines = lines.map((k) => page[k] ?? k);
    state.env[ASIDES] = asides;
    // An alias declared in a way that can't be read says so, in the byline,
    // as written, rather than going unseen (gh-283).
    for (const e of unreadOf(state.env.frontMatter)) state.env.byline = [...(state.env.byline ?? []), unread(e.line)];
    // Each one a note in the margin, its cell drawn as the page is laid
    // out, once every rule has run, so the words it chose are marked by then.
    const { md, env } = state;
    env.margin = [...(env.margin ?? []), ...asides.map((aside) => ({ anchor: aside.anchor, render: (attrs) => cell(md, aside, env, attrs) }))];
    const shown = legend(asides, key, env);
    if (shown) env.masthead = [...(env.masthead ?? []), shown];
    // Who may write one from the page, and about what, for the composer.
    // Beside the legend, if there's one, so the page reads as it did.
    if (env.drawing?.lines && (env.drawing.for ?? 'preview') === 'preview') {
      const more = env.masthead ?? [];
      env.masthead = [...more.slice(0, -1), `${more.at(-1) ?? ''}${composing(key)}`];
    }
  };
  // After the page's front matter and comments are off, or after
  // normalizing when there's no such rule (a test of the feature alone).
  try {
    md.core.ruler.after('page_extract', 'aside_extract', rule);
  } catch {
    md.core.ruler.after('normalize', 'aside_extract', rule);
  }
}

/**
 * An aside's cell in the margin, with `attrs`, the attributes the page
 * gives it (` data-in-tab="2"`, for one that shows with a tab).
 */
function cell(md, aside, env, attrs = '') {
  const html = md.renderer.render(asideTokens(md, aside, env), md.options, env);
  // The words it's about, if it chose some (marks.js), follow who it's
  // from and what it's about, or open it.
  const words = about(aside.mark);
  const tied = aside.mark?.id;
  const style = [aside.by?.who && `--by: ${escapeHtml(aside.by.who.color)}`, tied && aside.mark.color && `--mk: ${escapeHtml(aside.mark.color)}`].filter(Boolean).join('; ');
  // Its own first line, for a reply to it, where the page is drawn with
  // its lines (preview.js, gh-320).
  const thread = env.drawing?.lines ? ` data-thread="${aside.line}"` : '';
  attrs = `${style ? ` style="${style}"` : ''}${tied ? ` data-mark="${escapeHtml(tied)}"` : ''}${voice(aside.by)}${thread}${attrs}`;
  const replies = aside.replies?.length ? `<div class="gm-replies">\n${aside.replies.map((r) => reply(md, r, env)).join('')}</div>\n` : '';
  const resolved = Boolean(aside.box?.checked);
  // A thread that can be resolved opens with its check, before who it's from,
  // grey until it's resolved, then green (gh-199).
  const check = aside.box ? resolveButton(aside, env) : '';
  // Every aside folds to its first line, cut short, and opens to the rest:
  // a resolved one starts folded, the rest open; folding writes nothing.
  const fold = (opener) => {
    // Its first paragraph is the summary, keeping its attributes (its line).
    const first = /^<p\b([^>]*)>([\s\S]*?)<\/p>\n?/.exec(opener);
    const rest = opener.slice(first[0].length);
    return `<details class="gm-thread"${resolved ? '' : ' open'}>\n<summary${first[1]}>${resolved ? '<span class="vh">Resolved: </span>' : ''}${first[2]}</summary>\n${rest}${replies}</details>\n`;
  };
  const classes = `gm-aside-cell${aside.by ? ' gm-attributed' : ''}${aside.box ? ' gm-resolvable' : ''}${resolved ? ' gm-is-resolved' : ''}`;
  // An attributed aside opens with who it's from and what it's about, at the
  // start of its first paragraph, or above it when it doesn't open with one.
  if (aside.by) {
    const chips = check + byChips(aside.by) + words;
    const opened = /^<p\b/.test(html) ? html.replace(/^<p\b([^>]*)>/, `<p$1>${chips}`) : `<p>${chips}</p>\n${html}`;
    return `<div class="${classes}" role="note"${attrs}>\n${fold(opened)}</div>`;
  }
  // An aside with no reviewer is the writer's own and shows only its words,
  // no `~` (gh-288). One that doesn't open with prose folds to a line that
  // names it, for its toggle to be read by.
  const lead = `${check}${words}`;
  const marked = /^<p\b/.test(html) ? html.replace(/^<p\b([^>]*)>/, `<p$1>${lead}`) : `<p>${lead || '<span class="vh">Aside</span>'}</p>\n${html}`;
  return `<div class="${classes}" role="note"${attrs}>\n${fold(marked)}</div>`;
}

/**
 * The check that resolves a thread, grey until it's pressed and green once
 * it is, as a heading's Done: pressed, it writes the aside's line with
 * `[x]`, or `[ ]` again (preview.js).
 */
function resolveButton(aside, env) {
  const { checked, on, off } = aside.box;
  return `<button type="button" class="gm-resolve" data-line="${aside.line}" data-on="${escapeAttr(on)}" data-off="${escapeAttr(off)}"`
    + ` aria-pressed="${checked}" aria-label="Resolved"${shut(env)}></button>`;
}

/** A reply in a thread, opening with who it's from, as an aside does. */
function reply(md, r, env) {
  const html = md.renderer.render(asideTokens(md, r, env), md.options, env);
  // One with no reviewer shows only its words, no `~~`, as an aside (gh-288).
  const lead = r.by ? byChips(r.by) : '';
  const opened = !lead ? html : /^<p\b/.test(html) ? html.replace(/^<p\b([^>]*)>/, `<p$1>${lead}`) : `<p>${lead}</p>\n${html}`;
  const style = r.by?.who ? ` style="--by: ${escapeHtml(r.by.who.color)}"` : '';
  // Its own first line, as its thread's cell carries `data-thread`, so code
  // beside the page finds it by line rather than by order (Polish gh-316).
  const own = env.drawing?.lines ? ` data-reply="${r.line}"` : '';
  return `<div class="gm-reply${r.by ? ' gm-attributed' : ''}"${style}${voice(r.by, r.about)}${own}>\n${opened}</div>\n`;
}

/**
 * Who an aside or a reply is from and what it's about (`about`, a reply's
 * thread's topics when it names none), by their aliases,
 * for the legend's filter to go by (preview.js, gh-21): ` data-by="#"
 * data-about="cv"`, or '' for the writer's own.
 */
function voice(by, about = by?.topics) {
  if (!by) return '';
  const topics = about.map((t) => t.alias).join('');
  return `${by.who ? ` data-by="${escapeAttr(by.who.alias)}"` : ''}${topics ? ` data-about="${escapeAttr(topics)}"` : ''}`;
}

/** The tokens of one aside's content. */
export function asideTokens(md, aside, env) {
  // Parse the aside body as markdown in its own right, so **emphasis**,
  // `code`, links and even nested lists work inside a thought. Link reference
  // definitions carry over; the aside bookkeeping deliberately does not. Its
  // lines are read as the page's are, each by its line in the file and with
  // its mark, so a box or a blank in it writes its line back whole.
  return md.parse(aside.text, { ...noteEnv(env, aside), [ASIDES]: null });
}

// A chip's or a pill's class, and whether it's in an author's own colour.
const chipClass = (kind, color) => `${kind}${ownClass(color)}`;

/**
 * Who an aside is from and what it's about, as chips: the reviewer's name,
 * a pill for each topic, and each alias that isn't declared, with a `?`.
 */
export function byChips(by) {
  const chips = [];
  if (by.who) chips.push(`<span class="${chipClass('gm-who', by.who.color)}">${escapeHtml(by.who.name)}</span>`);
  for (const t of by.topics) chips.push(`<span class="${chipClass('gm-topic', t.color)}" style="--topic: ${escapeHtml(t.color)}">${escapeHtml(t.name)}</span>`);
  for (const c of by.unknown) chips.push(`<span class="gm-unknown" title="Not declared in the front matter">${escapeHtml(c)}?</span>`);
  return `<span class="gm-by">${chips.join('')}</span>`;
}

/**
 * Who and what a document's asides and replies are from and about, with
 * how many of each, and how many threads each opened that are still to be
 * resolved, in the order
 * they're declared: a legend for the masthead, or ''.
 */
export function legend(asides, key, env = {}) {
  // Each aside and each reply counts towards who wrote it and what it's
  // about; and each thread still to resolve, once, towards who opened it
  // and what it opened about, so what's left for each one shows.
  const counts = new Map();
  const open = new Map();
  const add = (into, e) => into.set(e, (into.get(e) || 0) + 1);
  for (const thread of asides) {
    for (const a of [thread, ...(thread.replies ?? [])]) {
      if (!a.by) continue;
      for (const e of [a.by.who, ...(a.about ?? a.by.topics)].filter(Boolean)) add(counts, e);
    }
  }
  for (const thread of asides) {
    if (thread.box && !thread.box.checked && thread.by) for (const e of [thread.by.who, ...thread.by.topics].filter(Boolean)) add(open, e);
  }
  if (!counts.size) return '';
  const used = [...(key?.values() || [])].filter((e) => counts.has(e));
  // What's unresolved, in a dot at the chip's corner, said in words too.
  const count = (e) => `<b>${counts.get(e)}</b>${open.has(e) ? `<span class="gm-unresolved" title="${open.get(e)} unresolved"><span class="vh">, unresolved: </span>${open.get(e)}</span>` : ''}`;
  // Where the page is read in the app, each chip toggles a filter of the
  // asides by it, and a last button clears it (preview.js, gh-21); not in
  // an export, nor on a slide.
  const filters = (env.drawing?.for ?? 'preview') === 'preview';
  const tag = filters ? 'button' : 'span';
  const chip = (e) => {
    const by = e.kind === 'reviewer';
    const toggle = filters ? ` type="button" data-filter="${by ? 'by' : 'about'}" data-alias="${escapeAttr(e.alias)}" aria-pressed="false"` : '';
    return `<${tag} class="${chipClass(by ? 'gm-who' : 'gm-topic', e.color)}"${toggle} style="${by ? '--by' : '--topic'}: ${escapeHtml(e.color)}">${escapeHtml(e.name)} ${count(e)}</${tag}>`;
  };
  const clear = filters ? '<button type="button" class="gm-legend-clear" aria-label="Show every aside" hidden>×</button>' : '';
  return `<div class="gm-legend"${filters ? ' role="group" aria-label="Show the asides of"' : ''}>${used.map(chip).join('')}${clear}</div>`;
}

/**
 * What the composer (preview.js, gh-320) needs of the page to write an
 * aside on it: the reviewers and topics the front matter declares, each
 * `{ alias, name, color, own }`, its colour and whether it's an author's own
 * (key.js), and the ways it can mark words. Out of sight, and
 * read by nothing else; drawn where the page is read in the app, with its
 * lines, or on a page drawn as the app draws it (an export that runs, gh-317).
 */
function composing(key) {
  const of = (kind) => [...(key?.values() ?? [])].filter((e) => e.kind === kind).map(({ alias, name, color }) => ({ alias, name, color, own: Boolean(ownClass(color)) }));
  const data = { reviewers: of('reviewer'), topics: of('topic'), styles: STYLES };
  return `<span class="gm-compose-key" hidden data-key="${escapeAttr(JSON.stringify(data))}"></span>`;
}

/** What's shown for a line declaring an alias that can't be read: a warning, with the line as written. */
function unread(line) {
  return `<span class="gm-key-unread" role="note"><span class="gm-key-sign" aria-hidden="true">⚠</span> Can't Read <span class="gm-key-line">${escapeHtml(line.trim())}</span></span>`;
}

export default {
  name: 'asides',
  // reader lays the asides out in columns of their own.
  plugin: asides,
  // The front matter's `reviewer #: Josh` and `topic c: Coherence` are its own.
  keys: KEYS,
  // Last of all: the words an aside chooses are found in what the others
  // leave as text, tabs' among them (marks.js).
  late: marks,
  css: ['./asides.css', './marks.css'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n'),
  // The line from a mark to the asides about it, and the composer (gh-320).
  preview: fileURLToPath(new URL('./preview.js', import.meta.url)),
  // What the composer writes an aside into the file with, in reader.
  modules: fileURLToPath(new URL('./write.js', import.meta.url)),
  // What a review copy takes of asides (#68): a reviewer's, checked and
  // written into the copy they were sent.
  review: {
    key: review.keyIn,
    declare: review.declareReviewer,
    check: review.checkAside,
    apply: review.applyAsides,
    merge: review.mergeChanges,
    sentLine: review.sentLine,
    textRefused: review.textRefused,
    Refused: review.ReviewError,
    added: review.addedAsides,
    insert: review.insertAsides,
  },
};
