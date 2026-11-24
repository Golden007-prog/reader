/**
 * Review copies (#68): a document sent to a reviewer as one HTML file that
 * takes their asides, and what they send back, brought in as markdown.
 *
 *   const reviews = createReviews(content, { today: () => '2026-11-23' });
 *   const { copy, sent, name, html } = await reviews.issue('story.md', { reviewer: 'Maria' });
 *   reviews.import(JSON.parse(fs.readFileSync('story.maria.review', 'utf8')));
 *   // -> { path: 'story.maria.md', copy, changes }
 *
 * Issuing one keeps what was sent as `story.sent-<date>.md`, a version of
 * `story.md` (#3), with the reviewer declared in its front matter if they
 * weren't, and keeps a record of it, `.reader/reviews/<copy>.json`: whose
 * it is, which file it was sent as, and what has come back of it.
 *
 * What comes back, by a file or (#69) a POST, is `{ copy, changes }`, each
 * change `{ kind: 'aside', id, line, lineText, ... }`
 * (features/asides/review.js), never the document. `importReview` checks
 * it against the copy it names, and the reviewed file is the sent copy with
 * the reviewer's asides written into it: `story.<reviewer>.md`. Nothing is
 * written into `story.md`. A change sent again, by its `id`, replaces the
 * first, so a reviewer can send in rounds.
 *
 * The page is drawn by the same renderer, in the browser: build/review.js,
 * bundled with esbuild when a copy is first issued, and written into the
 * page with the preview's scripts. Its policy lets it run those and reach
 * nothing: no network.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURES } from '../features/index.js';
import { blankComments } from '../features/source.js';
import { exportHtml } from './export.js';
import { isDeck } from './slides.js';
import { DOC_EXTS, PathError, ConflictError } from './content.js';

// How many changes one review may carry.
export const MAX_CHANGES = 500;
const COPY_ID = /^[A-Za-z0-9_-]{16,64}$/;
const PAGE = fileURLToPath(new URL('../build/review.js', import.meta.url));

/** What asides gives a review copy (features/asides/review.js), or a refusal: without asides there are none. */
function asides() {
  const review = FEATURES.find((f) => f.review)?.review;
  if (!review) throw Object.assign(new Error('A review copy takes asides, and asides are left out of this reader'), { status: 501 });
  return review;
}

/** A refusal of a review, as a change's is. */
function refused(message) {
  const { Refused } = asides();
  return new Refused(message);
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

/**
 * Checks `review`, as it came back, against the copy it names, found by
 * `sent(id)`: `{ id, file, sent, reviewer, alias, open, text, changes }`,
 * `text` the sent copy as it is on disk, or null when it isn't, and
 * `changes` what came back of it before. Returns `{ copy, changes, src }`:
 * the copy, its changes with these merged in (one with the same `id`
 * replaces the first), and the reviewed file. Writes nothing.
 *
 * Refuses, as a ReviewError naming the change, a copy that isn't one sent,
 * or is closed, or whose sent copy is gone or changed; a kind it doesn't
 * know; an aside about a line it can't be about, signed by anyone but the
 * copy's reviewer, about a topic the copy doesn't declare, or saying what
 * the writer's file can't take (features/asides/review.js, `textRefused`).
 */
export function importReview(sent, review) {
  const { check, merge, apply } = asides();
  if (!review || typeof review !== 'object' || Array.isArray(review)) throw refused('A review is { copy, changes }');
  if (typeof review.copy !== 'string' || !COPY_ID.test(review.copy)) throw refused(`A review names the copy it's of: ${JSON.stringify(review.copy)} isn't one`);
  const copy = sent(review.copy);
  if (!copy) throw refused(`This review is of a copy that wasn't sent from here: ${review.copy}`);
  if (!copy.open) throw refused(`This review is of a copy that's been closed: ${copy.sent}`);
  if (copy.text == null) throw refused(`This review is of ${copy.sent}, which isn't there any more`);
  if (copy.hash && hash(copy.text) !== copy.hash) throw refused(`This review is of ${copy.sent}, which has changed since it was sent`);
  if (!Array.isArray(review.changes)) throw refused('A review\'s changes are a list');
  if (review.changes.length > MAX_CHANGES) throw refused(`A review carries ${MAX_CHANGES} changes at most, not ${review.changes.length}`);
  const lines = copy.text.split(/\r?\n/).length;
  const checked = review.changes.map((c) => check(c, { alias: copy.alias, lines }));
  const changes = merge(copy.changes ?? [], checked);
  const { src } = apply(copy.text, changes);
  return { copy, changes, src };
}

const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');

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
export async function reviewPage(content, { id, file, reviewer, alias }, src, { drawn } = {}) {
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
  const copy = { copy: id, file, reviewer, alias, name: `${stem}.${slug(reviewer)}.review`, reads, drawn: drawn ?? null, images: inlined };
  const { html } = exportHtml(sending, file, { ...options, scripts: [{ text: preview }, { text: `window.ReviewCopy = ${json(copy)};\n` }, { text: page }] });
  return { name: `${stem}.review.html`, html };
}

/**
 * The review copies of the content directory `content` (content.js),
 * their records kept in `content.reviewsRoot`. `today()` is the day a
 * copy is sent on, `YYYY-MM-DD`, which names it.
 */
export function createReviews(content, { today }) {
  const recordOf = (id) => content.own(path.join(content.reviewsRoot, `${id}.json`));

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

  /** The copy `id`, as `importReview` reads it, or null when none was sent. */
  function find(id) {
    const record = readRecord(id);
    if (!record) return null;
    let text = null;
    try {
      text = content.read(record.sent).text;
    } catch {
      /* gone */
    }
    return { ...record, text };
  }

  /** The first of `rel`, `rel-2`, ... that no file has, nor `taken` names. */
  function unused(stem, ext, taken = new Set()) {
    for (let n = 1; ; n++) {
      const rel = `${stem}${n > 1 ? `-${n}` : ''}${ext}`;
      if (taken.has(rel)) continue;
      try {
        content.statFile(rel);
      } catch {
        return rel;
      }
    }
  }

  return {
    /** The reviewers `file` declares, `[{ alias, name }]`, for one to be picked. */
    reviewers(file) {
      return asides().key(content.read(file).text).reviewers;
    },

    /**
     * Sends `file` for `reviewer` to review: keeps the sent copy, with the
     * reviewer declared in it, records the copy, and draws its page.
     * `{ copy, sent, alias, name, html }`.
     */
    async issue(file, { reviewer, drawn } = {}) {
      if (!DOC_EXTS.has(path.posix.extname(String(file)).toLowerCase())) throw new PathError(`not a document: ${file}`);
      const { declare, key } = asides();
      const { text } = content.read(file);
      if (isDeck(text)) throw new PathError('A deck can\'t be sent as a review copy yet: its asides can\'t be written from a slide');
      let declared;
      // One declared already, by their name in any case, is who it's for.
      const had = key(text).reviewers.find((r) => r.name.trim().toLowerCase() === String(reviewer ?? '').trim().toLowerCase());
      try {
        declared = declare(text, had?.name ?? reviewer);
      } catch (err) {
        throw new PathError(err.message);
      }
      const { src, alias } = declared;
      const name = had?.name ?? String(reviewer).trim();
      // What was sent, by its day: kept as it is, as the merge base for a
      // review that comes back to a changed draft (#27).
      const { stem, ext } = parts(file);
      const base = `${stem}.sent-${today()}`;
      let sent = null;
      for (let n = 1; !sent; n++) {
        const rel = `${base}${n > 1 ? `-${n}` : ''}${ext}`;
        let had = null;
        try {
          had = content.read(rel).text;
        } catch {
          /* not there */
        }
        if (had === src) sent = rel;
        else if (had == null) {
          content.write(rel, src);
          sent = rel;
        }
      }
      const id = crypto.randomBytes(16).toString('base64url');
      const record = { id, file, sent, reviewer: name, alias, issued: new Date().toISOString(), hash: hash(src), open: true, changes: [] };
      const { name: pageName, html } = await reviewPage(content, record, src, { drawn });
      writeRecord(record);
      return { copy: id, sent, alias, name: pageName, html };
    },

    find,

    /** Closes the copy `id`: a review of it is refused from now on. */
    close(id) {
      const record = readRecord(id);
      if (!record) throw new PathError(`no such copy: ${id}`);
      writeRecord({ ...record, open: false });
      return { copy: id, open: false };
    },

    /**
     * Brings in `review`, as importReview checks it: writes the reviewed
     * file, `story.<reviewer>.md`, from the sent copy, and keeps what came
     * back. `{ path, copy, changes }`, how many changes it now has.
     */
    import(review) {
      const { copy, changes, src } = importReview(find, review);
      // Its own file, once it has one; a file of the writer's isn't written over.
      let to = copy.reviewed;
      if (!to) {
        const { stem, ext } = parts(copy.file);
        const taken = new Set(records().map((r) => r.reviewed).filter(Boolean));
        to = unused(`${stem}.${slug(copy.reviewer)}`, ext, taken);
      }
      let written;
      try {
        written = content.write(to, src, { baseMtime: copy.reviewedMtime });
      } catch (err) {
        if (err instanceof ConflictError) throw new ConflictError(`${to} has been changed since the last review of it came in, so it's left as it is`, err.mtime);
        throw err;
      }
      const record = { ...copy, changes, reviewed: to, reviewedMtime: written.mtime };
      delete record.text;
      writeRecord(record);
      return { path: to, copy: copy.id, changes: changes.length };
    },
  };
}
