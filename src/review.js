/**
 * Review copies (#68): a branch in
 * `mode: commenting`, exported as one HTML file that takes a reviewer's
 * asides, and what comes back of it, taken into the branch.
 *
 *   const reviews = createReviews(content);
 *   const { copy, name, html } = await reviews.exportCopy('story.maria.md', { writer: 'Josh' });
 *   reviews.importCopy(fs.readFileSync('story.maria.maria.review.html', 'utf8'));
 *   // -> { path: 'story.maria.md', copy, asides }
 *
 * Exporting one keeps a record of it, `.reader/reviews/<copy>.json`: which
 * branch it's of, who may review it (the reviewers the branch declares,
 * but the writer), and the text it carried. The reviewer sends it back
 * once: by a POST (#69), when the reader that issued it can be reached,
 * or else as a new copy of the page, with their asides written into the
 * source it carries, which the writer imports. Either way, what's taken is
 * only the asides they added, each put into the branch under the line it
 * was under, found by its text, so the writer may already be working in
 * it. A copy is taken back once, and not once its branch is merged.
 *
 * The page is drawn by the same renderer, in the browser: build/review.js,
 * bundled with esbuild when a copy is first exported, and written into the
 * page with the preview's scripts. Its policy lets it run those and reach
 * nothing, or, issued `send` (#69), one address: where the reader that
 * issued it takes a review sent back, with a token of the copy's own, kept
 * here only by its hash.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURES } from '../features/index.js';
import { blankComments } from '../features/source.js';
import { exportHtml } from './export.js';
import { isDeck } from './slides.js';
import { DOC_EXTS, PathError } from './content.js';
import { modeOf, liveOf, openUntilOf, branchOf } from './branches.js';
import { KINDS, answerable, answersIn, applyAnswers, checkAnswer, insertAnswers, clearedLines } from './answers.js';

// How many changes one review may carry, and a copy have, in all its rounds.
export const MAX_CHANGES = 500;
const COPY_ID = /^[A-Za-z0-9_-]{16,64}$/;
// A copy's token, for sending its review back (#69): 32 random bytes.
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const PAGE = fileURLToPath(new URL('../build/review.js', import.meta.url));

/** What asides gives a review copy (features/asides/review.js), or a refusal: without asides there are none. */
function asides() {
  const review = FEATURES.find((f) => f.review)?.review;
  if (!review) throw Object.assign(new Error('A review copy takes asides, and asides are left out of this reader'), { status: 501 });
  return review;
}

/** A reviewer's name as part of a file's: `Maria José` -> `maria-jose`. */
export function slug(name) {
  const s = String(name).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  return s || 'reviewer';
}

/** `dir/stem` and `.md` of a document's path. */
function parts(file) {
  const ext = path.posix.extname(file);
  return { stem: file.slice(0, -ext.length), ext };
}

const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');
const forbidden = (message) => Object.assign(new Error(message), { status: 403 });

// The page's own script, bundled once for each set of languages it carries.
const scripts = new Map();
let build = null;
async function builder() {
  build ??= import('../build/index.js').catch((err) => {
    build = null;
    throw Object.assign(new Error(`A review copy is drawn by reader's renderer, bundled with esbuild, which this reader can't load (${err.code ?? err.message}): install it with npm install esbuild`), { status: 501 });
  });
  return build;
}
async function pageScripts(src) {
  const b = await builder();
  const languages = b.languagesIn(src);
  const key = languages.join(',');
  if (!scripts.has(key)) {
    scripts.set(key, b.pageScript(PAGE, { languages }).catch((err) => {
      scripts.delete(key);
      throw err;
    }));
  }
  return { preview: b.previewScriptsText(), page: await scripts.get(key) };
}

// A value as a script's text, safe inside the page.
const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/**
 * The review copy's page: `src`, the sent copy, drawn as `file` is in the
 * preview, with its lines, and with the scripts that run it: the preview's,
 * what the copy is, and build/review.js. `drawn` is what the preview frame
 * drew of it (src/export.js).
 */
export async function reviewPage(content, { id, file, reviewers }, src, { drawn, send, live } = {}) {
  const reads = {};
  // The sent copy in the document's place, and every other file it reads,
  // its comments blanked, kept for the page to draw it again.
  const sending = {
    read: (rel) => {
      if (rel === file) return { text: src };
      const r = content.read(rel);
      reads[rel] = blankComments(r.text);
      return r;
    },
    ...(content.bytes && { bytes: (rel) => content.bytes(rel) }),
    statFile: (rel) => content.statFile(rel),
  };
  const options = { drawn, source: true, version: id, live: true, lines: true, offline: true };
  const { inlined } = exportHtml(sending, file, options);
  const { preview, page } = await pageScripts(src);
  const { stem } = parts(path.posix.basename(file));
  const copy = { copy: id, file, reviewers, name: stem, reads, drawn: drawn ?? null, images: inlined, ...(send && { send }), ...(live && { live }) };
  const scripts = [{ text: preview }, { text: `window.ReviewCopy = ${json(copy)};\n` }, { text: page }];
  // It reaches the one address it sends to, if any, and nothing else.
  const { html } = exportHtml(sending, file, { ...options, scripts, ...(send && { policy: { connect: [send.url] } }) });
  return { name: `${stem}.review.html`, html };
}

// How many texts a live page keeps that it was drawn from, for asides sent from them.
const LIVE_BASES = 50;

/**
 * The reviewers `text`, the branch `file`, declares but `writer`, narrowed
 * to the one it's for when a convention says which; refused when there are
 * none. `base` is the text the branch started from, when it's kept.
 */
function reviewersOf(file, text, writer, base) {
  const me = String(writer).trim().split(/\s+/)[0].toLowerCase();
  const reviewers = asides().key(text).reviewers.filter((r) => !me || r.name.trim().split(/\s+/)[0].toLowerCase() !== me);
  if (!reviewers.length) throw new PathError(`${file} declares no reviewer but you: add one to its front matter, such as reviewer m: Maria`);
  const one = reviewerFor(file, reviewers, base == null ? null : asides().key(base).reviewers);
  return one ? [one] : reviewers;
}

/**
 * Which of `reviewers` the branch `file` is for, without asking, or null:
 * the one whose name the branch is named for, `part-1.jack.md` for Jack
 * (`slug` of their first name or their whole name); else the one the branch
 * declares and the text it started from, `before`, doesn't; else the only one.
 */
export function reviewerFor(file, reviewers, before = null) {
  const only = (list) => (list.length === 1 ? list[0] : null);
  const name = path.posix.basename(String(file)).replace(/\.(md|markdown)$/i, '');
  const variant = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : null;
  const named = variant ? only(reviewers.filter((r) => [slug(r.name), slug(r.name.trim().split(/\s+/)[0])].includes(variant))) : null;
  if (named) return named;
  if (before) {
    const had = new Set(before.map((r) => slug(r.name)));
    const added = only(reviewers.filter((r) => !had.has(slug(r.name))));
    if (added) return added;
  }
  return only(reviewers);
}

/**
 * A copy that came back as a file, `returned`, read against `exported`, as
 * it was sent: the lines answered, and the rest, `{ answers, rest }`, as
 * `take` takes them.
 */
const reviewIn = (exported, returned) => answersIn(exported, returned, { lines: answerable(exported) });

/**
 * What a reviewer did to `exported`, the copy as it was sent, taken into
 * `current`, the branch as it is now (gh-337): `answers`, the lines they
 * answered, `[{ line, text }]`, each written over its line, found by its
 * text with its answers cleared, so the last to answer a line has it; and
 * the asides they added to make `rest`, each under its line, found so too.
 * Anything else in `rest` is refused, saying what. `{ src, asides, answers }`.
 */
function take(current, exported, { answers, rest }, { alias, name }) {
  const { added, insert } = asides();
  const blocks = rest === String(exported).split(/\r?\n/).join('\n') ? [] : added(exported, rest, { alias, name });
  const seen = blankComments(current);
  const answered = answers.length ? insertAnswers(current, exported, answers, seen) : current;
  // The copy as answered, and the branch as it now is, compared with their
  // answers cleared, so an aside's line is found whoever answered it.
  const src = blocks.length ? insert(answered, clearedLines(applyAnswers(exported, answers)), blocks, clearedLines(blankComments(answered))) : answered;
  const count = blocks.reduce((n, b) => n + b.lines.filter((l) => /^\s*~(?!~)/.test(l)).length, 0);
  return { src, asides: count, answers: answers.length };
}

/** `changes` split by kind: the asides, for the asides feature to check, and the answers. */
const byKind = (changes) => ({
  notes: changes.filter((c) => !KINDS.includes(c?.kind)),
  answers: changes.filter((c) => KINDS.includes(c?.kind)),
});

/**
 * A review's `changes` to `sent`, the copy as it was, checked: its
 * answers, `[{ line, text }]`, and its asides written into it, as the
 * asides feature checks and writes them, `rest`; and their ids. `alias` is
 * who it's from.
 */
function written(sent, changes, alias) {
  const { check, apply } = asides();
  const { notes, answers } = byKind(changes);
  const lines = String(sent).split(/\r?\n/).length;
  const open = answers.length ? answerable(sent) : new Set();
  const answered = answers.map((c) => checkAnswer(c, { sent, alias, lines: open }));
  const checked = notes.map((c) => check(c, { alias, lines }));
  return {
    answers: answered.map(({ line, text }) => ({ line, text })),
    rest: checked.length ? apply(sent, checked).src : String(sent),
    ids: [...answered, ...checked].map((c) => c.id),
  };
}

/**
 * The review copies of the content directory `content` (content.js),
 * their records kept in `content.reviewsRoot`.
 */
export function createReviews(content) {
  const recordOf = (id) => content.own(path.join(content.reviewsRoot, `${id}.json`));
  // The text a branch started from, when it's kept: who it added is who it's for.
  const baseOf = (text) => {
    const of = branchOf(text);
    return of ? content.base(of.hash) : null;
  };

  function readRecord(id) {
    if (typeof id !== 'string' || !COPY_ID.test(id)) return null;
    try {
      return JSON.parse(fs.readFileSync(recordOf(id), 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }
  function writeRecord(record) {
    fs.mkdirSync(content.own(content.reviewsRoot), { recursive: true });
    const to = recordOf(record.id);
    const tmp = `${to}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(record, null, 2)}\n`);
    fs.renameSync(tmp, to);
  }
  const records = () => {
    try {
      return fs.readdirSync(content.own(content.reviewsRoot)).filter((f) => f.endsWith('.json')).map((f) => readRecord(f.slice(0, -5))).filter(Boolean);
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  };

  /** The copies of `file`, a branch, and whether it was merged, and when. */
  const mergedOn = (file) => records().find((r) => r.file === file && r.merged)?.merged ?? null;

  /**
   * Takes `review`, what a copy came back with (`take`), into its branch:
   * only the asides `alias` added to what it was sent with, and what they
   * filled in (`take`). Writes the branch, and keeps that it came.
   * `{ path, copy, asides, answers }`.
   */
  function land(record, review, { alias, arrived }) {
    const { Refused } = asides();
    if (record.merged) throw new Refused(`${record.file} was merged on ${record.merged.slice(0, 10)}: this review came after, so there's nowhere to put it`);
    if (record.returned) throw new Refused(`This copy was taken back on ${record.returned.slice(0, 10)}: a copy comes back once`);
    const who = record.reviewers.find((r) => r.alias === alias);
    if (!who) throw new Refused(`This copy is reviewed as someone it wasn't sent to: ${JSON.stringify(alias)}`);
    let current;
    try {
      current = content.read(record.file);
    } catch {
      throw new Refused(`This review is of ${record.file}, which isn't there any more`);
    }
    const took = take(current.text, record.exported, review, { alias, name: who.name });
    if (!took.asides && !took.answers) throw new Refused(`${who.name} added no asides to it, and filled nothing in`);
    const saved = content.write(record.file, took.src, { baseMtime: current.mtime });
    const at = arrived ?? new Date().toISOString();
    writeRecord({ ...record, returned: at, reviewer: who.name, reviewed: record.file, reviewedMtime: saved.mtime, arrived: at });
    return { path: record.file, copy: record.id, asides: took.asides, answers: took.answers };
  }

  /** The open live record of `file`, a branch, or null. */
  const liveRecord = (file) => records().find((r) => r.kind === 'live' && r.open && r.file === file) ?? null;

  /**
   * The live record `id` and its branch as it is, `{ record, text, state }`,
   * when it's served at `now`; null when it isn't, for whatever reason, so
   * that a link that's gone says no more than one never made.
   */
  function served(id, now) {
    const record = readRecord(id);
    if (!record || record.kind !== 'live' || !record.open || record.merged) return null;
    let text;
    try {
      ({ text } = content.read(record.file));
    } catch {
      return null;
    }
    const state = liveOf(text, now);
    return state?.live ? { record, text, state } : null;
  }

  /**
   * Takes the asides and answers a live page sent, `{ base, changes }`, into its branch:
   * written into the text the page was drawn from, `base`, kept by its
   * hash, and from there into the branch as it is now. A change already
   * taken, by its id, is left out, so a page that sends again after an
   * answer it didn't get writes nothing twice.
   */
  function landLive(record, review, now = Date.now()) {
    const { Refused } = asides();
    if (record.merged) throw new Refused(`${record.file} was merged on ${record.merged.slice(0, 10)}: this aside came after, so there's nowhere to put it`);
    const live = served(record.id, now);
    if (!live) throw forbidden('This page isn\'t live any more: it takes no more asides');
    const closes = openUntilOf(live.text);
    if (closes != null && now >= closes) throw forbidden('This page closed for asides: it takes no more');
    if (!record.bases.includes(review.base)) throw new Refused('This page was drawn from a text this reader doesn\'t know: load it again');
    const base = content.base(review.base);
    if (base == null) throw new Refused('This page was drawn from a text this reader no longer has: load it again');
    if (!Array.isArray(review.changes) || !review.changes.length) throw new Refused('Asides sent from a page carry their asides');
    if (review.changes.length > MAX_CHANGES) throw new Refused(`A page sends ${MAX_CHANGES} asides at most at once, not ${review.changes.length}`);
    const taken = new Set(record.taken ?? []);
    const fresh = review.changes.filter((c) => !taken.has(c?.id));
    if (!fresh.length) return { path: record.file, copy: record.id, asides: 0, answers: 0 };
    const alias = fresh[0]?.alias;
    const who = record.reviewers.find((r) => r.alias === alias);
    if (!who) throw new Refused(`This page is reviewed as someone it wasn't sent to: ${JSON.stringify(alias)}`);
    const { ids, ...made } = written(base, fresh, alias);
    const current = content.read(record.file);
    const took = take(current.text, base, made, { alias, name: who.name });
    const saved = content.write(record.file, took.src, { baseMtime: current.mtime });
    const at = new Date(now).toISOString();
    writeRecord({ ...record, taken: [...taken, ...ids], reviewer: who.name, reviewed: record.file, reviewedMtime: saved.mtime, arrived: at });
    return { path: record.file, copy: record.id, asides: took.asides, answers: took.answers };
  }

  const reviews = {
    /**
     * The live page of `file`, a branch: its address's id, `{ id }`, made
     * the first time it's asked for and the same from then on, till the
     * branch is merged or put in the trash. Refused when the branch isn't
     * live now, saying why.
     */
    liveLink(file, { writer = '', now = Date.now() } = {}) {
      if (!DOC_EXTS.has(path.posix.extname(String(file)).toLowerCase())) throw new PathError(`not a document: ${file}`);
      const { text } = content.read(file);
      const state = liveOf(text, now);
      if (!state) throw new PathError(`${file} has no live-until: add one, such as live-until: 2026-11-27`);
      if (!state.live) throw new PathError(`${file} isn't live: ${state.why}`);
      if (isDeck(text)) throw new PathError('A deck can\'t be a live review page yet: its asides can\'t be written from a slide');
      const reviewers = reviewersOf(file, text, writer, baseOf(text));
      const had = liveRecord(file);
      if (had) {
        if (JSON.stringify(had.reviewers) !== JSON.stringify(reviewers)) writeRecord({ ...had, reviewers });
        return { id: had.id };
      }
      const id = crypto.randomBytes(16).toString('base64url');
      const token = crypto.randomBytes(32).toString('base64url');
      writeRecord({ id, file, kind: 'live', reviewers, issued: new Date(now).toISOString(), open: true, token, tokenHash: hash(token), bases: [], taken: [] });
      return { id };
    },

    /**
     * The live page `id`, drawn from its branch as it is now, sending to
     * `send`, the address of the door its asides come back by: `{ html }`,
     * or null when it isn't served.
     */
    async livePage(id, { send, writer = '', now = Date.now() }) {
      const live = served(id, now);
      if (!live) return null;
      const { record, text } = live;
      const reviewers = reviewersOf(record.file, text, writer, baseOf(text));
      const drawnFrom = blankComments(text);
      const base = content.keepBase(drawnFrom);
      const bases = [...record.bases.filter((b) => b !== base), base].slice(-LIVE_BASES);
      writeRecord({ ...record, reviewers, bases });
      const closes = openUntilOf(text);
      const until = live.state.until;
      const { html } = await reviewPage(content, { ...record, reviewers }, drawnFrom, {
        send: { url: send, token: record.token },
        live: { base, until, closed: closes != null && now >= closes },
      });
      return { html };
    },

    /** Keeps that `file`, a branch, was put in the trash: its live page is gone. */
    trashed(file) {
      for (const r of records().filter((x) => x.file === file && x.open && x.kind === 'live')) writeRecord({ ...r, open: false });
    },

    /** The reviewers `file` declares, `[{ alias, name }]`. */
    reviewers(file) {
      return asides().key(content.read(file).text).reviewers;
    },

    /**
     * Exports `file`, a branch in `mode: commenting`, as a review copy:
     * `{ copy, name, html }`. Who reviews it is one of the reviewers it
     * declares but `writer`, picked on the page when there are several.
     * With `send`, the address a review may be sent back to (#69), the page
     * sends it there, with a token made for this copy alone.
     */
    async exportCopy(file, { drawn, send, writer = '' } = {}) {
      if (!DOC_EXTS.has(path.posix.extname(String(file)).toLowerCase())) throw new PathError(`not a document: ${file}`);
      const { text } = content.read(file);
      if (modeOf(text) !== 'commenting') throw new PathError(`${file} isn't in mode: commenting`);
      if (isDeck(text)) throw new PathError('A deck can\'t be sent as a review copy yet: its asides can\'t be written from a slide');
      const reviewers = reviewersOf(file, text, writer, baseOf(text));
      const id = crypto.randomBytes(16).toString('base64url');
      const record = { id, file, kind: 'branch', reviewers, issued: new Date().toISOString(), exported: blankComments(text), open: true };
      let to = null;
      if (send) {
        const token = crypto.randomBytes(32).toString('base64url');
        to = { url: send, token };
        Object.assign(record, { send, tokenHash: hash(token) });
      }
      const { name, html } = await reviewPage(content, record, text, { drawn, send: to });
      writeRecord(record);
      return { copy: id, name, html };
    },

    find: readRecord,
    mergedOn,

    /** Keeps that `file`, a branch, was merged into its main version, at `at`: a copy of it is taken back no more. */
    merged(file, at = new Date().toISOString()) {
      for (const r of records().filter((x) => x.file === file && !x.merged)) writeRecord({ ...r, merged: at, open: false });
    },

    /**
     * The copies of `file` still open, newest first: `[{ copy, reviewer,
     * issued, sends, reviewed, arrived }]`.
     */
    copies(file) {
      return records().filter((r) => r.open && r.file === file).sort((a, b) => b.issued.localeCompare(a.issued))
        .map((r) => ({ copy: r.id, reviewer: r.reviewer ?? null, issued: r.issued, sends: Boolean(r.tokenHash), reviewed: r.reviewed ?? null, arrived: r.arrived ?? null }));
    },

    /** Each branch a review came back to, by its path, and when it last came. */
    arrivals() {
      return new Map(records().filter((r) => r.reviewed && r.arrived).map((r) => [r.reviewed, r.arrived]));
    },

    /** Closes the copy `id`: a review of it is refused from now on, sent or imported, and its token with it. */
    close(id) {
      const record = readRecord(id);
      if (!record) throw new PathError(`no such copy: ${id}`);
      writeRecord({ ...record, open: false });
      return { copy: id, open: false };
    },

    /**
     * Takes `review`, `{ copy, changes }`, sent back from the copy's page
     * (#69) with `token`: refused, 403, unless that's the token the copy
     * was issued with and the copy is still open; then the changes are
     * written into what the copy carried, checked one at a time, and taken
     * into the branch as an imported copy is. A live page's, `{ copy, base,
     * changes }`, as `landLive` takes them.
     */
    receive(review, token, { now = Date.now() } = {}) {
      const record = readRecord(review?.copy);
      const given = typeof token === 'string' && TOKEN.test(token) ? Buffer.from(hash(token), 'hex') : null;
      const kept = record?.tokenHash ? Buffer.from(record.tokenHash, 'hex') : null;
      if (!given || !kept || given.length !== kept.length || !crypto.timingSafeEqual(given, kept)) {
        throw forbidden('This reader takes no review of that copy with that token');
      }
      if (record.kind === 'live') return landLive(record, review, now);
      if (!record.open && !record.merged) throw forbidden('The writer has closed this copy: it takes no more reviews');
      const { Refused } = asides();
      if (!Array.isArray(review.changes) || !review.changes.length) throw new Refused('A review sent back carries its asides');
      if (review.changes.length > MAX_CHANGES) throw new Refused(`A review carries ${MAX_CHANGES} changes at most, not ${review.changes.length}`);
      const alias = review.changes[0]?.alias;
      const { answers, rest } = written(record.exported, review.changes, alias);
      return land(record, { answers, rest }, { alias });
    },

    /**
     * Imports a copy that came back as a file, `html`: reads only the
     * source it carries and what copy it is, never draws or runs it, and
     * takes it into its branch. `{ path, copy, asides }`.
     */
    importCopy(html) {
      const { Refused } = asides();
      const m = /<script type="application\/json" id="reader-source">([\s\S]*?)<\/script>/.exec(String(html ?? ''));
      let source = null;
      try {
        source = m && JSON.parse(m[1]);
      } catch {
        /* not one */
      }
      if (!source || typeof source.src !== 'string') throw new Refused('That isn\'t a review copy: it carries no source');
      if (!source.back) throw new Refused('That copy hasn\'t been reviewed: it\'s the one sent, not one sent back');
      const record = readRecord(source.version);
      if (!record || record.kind !== 'branch') throw new Refused('That copy wasn\'t sent from this reader');
      if (!record.open && !record.merged) throw new Refused('The writer has closed this copy: it takes no more reviews');
      return land(record, reviewIn(record.exported, source.src), { alias: source.back.alias, arrived: undefined });
    },
  };
  return reviews;
}
