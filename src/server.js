/**
 * HTTP API and static files.
 *
 *   GET  /api/info             content root and name, reader's version: { label, url, release }, when its day starts, in minutes after midnight (`--day-starts`), and who's writing, `writer`, the first word of `git config user.name` (src/writer.js); `dev: true` with --dev
 *   GET  /api/dev              under `npm run dev` only, { boot, app }: this start of the server, and the app's own files' fingerprint (src/dev.js)
 *   GET  /api/tree             listable files, newest first, each with its date; today's date; and the folders today's file could be started in
 *   GET  /api/start-day?dir=   { from, to, mtime, css, body }: the folder's latest file, drawn whole and open, to clear its answers
 *   POST /api/start-day        { dir, from, mtime, edits } -> { path, from, mtime }: today's file, made from it with `edits` made
 *   GET  /api/copy?path=&today=&clear=   { from, to, mtime, date }: what a copy of it would be called, today's if `today` and it's dated; with `clear`, drawn whole and open as above, { css, body }
 *   POST /api/copy             { path, mtime, edits, today? } -> { path, from, mtime }: and made, with `edits` made
 *   GET  /api/file?path=       { text, mtime }
 *   PUT  /api/file             { path, text, baseMtime, force?, explicit?, worked? }
 *   POST /api/new              { name? }
 *   POST /api/branch           { from, to } -> a copy of a document, as another version
 *   POST /api/promote          { path, base } -> { path, moved: [{ from, to }] }
 *   POST /api/rename           { moves: [{ from, to }] } -> { moved }
 *   POST /api/trash            { path } -> { path, trash }: set aside in .reader/trash/
 *   POST /api/restore          { trash } -> { path }: and back
 *   GET  /api/export?path=     the document as one HTML file, to save
 *   POST /api/export           { path, drawn? } -> the same, with what the preview frame drew set into it
 *                              a branch in `mode: commenting` as a review copy, `story.review.html` (src/review.js);
 *                              served beyond this machine, its Send back sends here (`sendBackFor`, #69)
 *   POST /api/review-copy/close   { copy } -> { copy, open: false }: no review of it is taken from now on
 *   POST /api/import           { html } -> { path, copy, asides }: a review copy sent back as a file, its reviewer's asides
 *                              taken into its branch; refused, 422, naming what's wrong
 *   POST /api/merge            { path } -> { path, merged, trash }: a branch merged into its main version (src/merge.js)
 *   POST /api/live-link        { path } -> { url, local }: where a branch with `live-until:` is served as a live review
 *                              page, as a reviewer reaches it; `local` when only this machine can
 *   GET  /r/<id>               a live review page (src/review.js), drawn from its branch as it is now; 404 once it
 *                              isn't live; reached at any name reader answers to, a reviewer's (`--review-host`) too
 *   POST /api/render           { text, path? } -> { css, body, title, deck }
 *                              { text, path?, pages: true } -> for a deck, { css, title, deck, pages: [{ body, line }] }
 *   POST /api/slides           { text, path? } -> { css, title, slides: [{ body, notes, notesHtml, line, at, budget, plan, transition }], end }
 *   GET  /content/<path>       raw bytes (PDFs, images a note links to)
 *   POST /api/send-back        a review sent back from its copy's page, `{ copy, token, changes }` as text/plain:
 *                              its own door, below (#69)
 *
 * In dev mode (`dev`), a path starting `$reader/` is in reader's own folder,
 * not the content root: read, never written, and nowhere else (gh-263).
 *
 * Local unless told otherwise: the server refuses requests whose Host isn't
 * loopback, or a name it was started with (`allowHosts`), which is what
 * stops DNS rebinding; and mutating requests that aren't JSON (a cross-site form post
 * can't set that content type without a CORS preflight, which we never
 * answer).
 *
 * A name given in `reviewHosts` (`--review-host`) is one a reviewer reaches
 * reader by, and reaches only /api/send-back by: every other route there is
 * refused as a name not given is. That one route is a door of its own
 * (`sendBack`): the one the API answers from any origin (a page opened from a
 * file sends `Origin: null`), and as text/plain, a simple request, with no
 * preflight; the copy's token is what lets a review in, never the origin. It
 * takes a review of a copy still open with that copy's token and nothing
 * else, a small body, and so many sends a token, and an address, at a time.
 *
 * Nor another site's page: a request it makes says so (Sec-Fetch-Site), and
 * one for the API or a file of the user's is refused (`foreign`), and every
 * response but a note's images, which the preview shows, says it's for this
 * origin only (Cross-Origin-Resource-Policy), for a browser that doesn't say.
 * Else a page anywhere could load a note's .js as a script and read what it set.
 *
 * The preview frames have an origin of their own, apart from the app's, which
 * serves what a frame loads and nothing else: preview.html, its scripts and
 * styles, the scripts features draw into it, and the modules a feature's
 * script imports itself, each with what it imports (`serveFrame`). At a loopback
 * name it's `frames.localhost` on the app's own port, told apart by Host:
 * another site, so another process and other cookies. Where that name can't be
 * had (Safari asks the system, which doesn't know it; the app opened by a
 * network name), it's a second listener, `frames`, on a port of its own: the
 * same site as the app, so it would be sent the app's cookies. The app must
 * never use cookies. The page finds out which it can have (static/frames.js).
 *
 * Files from the content directory are served sandboxed: an HTML or SVG file
 * there, opened from a link in a note, would otherwise run its scripts as
 * this app and could read and write every file through the API.
 *
 * Each page has a Content-Security-Policy (PAGE_POLICIES): no page runs an
 * inline script, so markup that slipped into a rendered note couldn't either.
 *
 * A save that carries what the page's own inputs wrote (`worked`: a box
 * ticked, a field filled in) is refused, 423, once the page has been a
 * record for a day: past the time its front matter says it's open until
 * (features/open-until). The page shuts itself by the reader's clock; this
 * is only a backstop, a day late, so a server whose clock or zone isn't
 * the reader's (a container that has lost its TZ runs on UTC) errs towards
 * open. A save of what was typed into the file is never refused.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContent, DOC_EXTS, PathError } from './content.js';
import { today } from './dates.js';
import { render } from './render.js';
import { extract, closesAt } from './page.js';
import { slides, pages, isDeck, isSlides } from './slides.js';
import { exportHtml } from './export.js';
import { createReviews } from './review.js';
import { modeOf, liveOf } from './branches.js';
import { mergeInto } from './merge.js';
import { version } from './version.js';
import { note, NOTE, NoteError } from './soundfont.js';
import { devInfo } from './dev.js';
import { FEATURES } from '../features/index.js';
import { writer as askWriter } from './writer.js';
import { READ } from '../static/app/address.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// What a path starts with to be in reader's own folder, in dev mode (gh-263).
export const SOURCE = '$reader/';
export const STATIC_DIR = path.join(HERE, '..', 'static');
// The name each static file has on disk, which a case-insensitive disk would
// otherwise let a request spell any way it likes.
const STATIC_REAL = fs.realpathSync.native(STATIC_DIR);

const MAX_BODY = 20 * 1024 * 1024;

// The review endpoint (#69): where, how big a review may be, and how many
// may be sent in a while, by one token and from one address (every request
// there, refused or not).
const SEND_BACK = '/api/send-back';
// Where a live review page is served, `/r/<id>` (src/review.js).
const LIVE = '/r/';
const LIVE_ID = /^\/r\/([A-Za-z0-9_-]{16,64})$/;
const SEND_BODY = 1024 * 1024;
const SEND_LIMITS = { token: { max: 10, per: 10 * 60 * 1000 }, address: { max: 30, per: 10 * 60 * 1000 } };

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.md': 'text/plain; charset=utf-8',
  '.markdown': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

// The scripts features draw into the preview frame, in order, and those it
// loads when it needs them, served from their own directories, and nothing
// else from there.
const FEATURES_DIR = fileURLToPath(new URL('../features/', import.meta.url));
const served = (key) => FEATURES.flatMap((f) => [f[key] ?? []].flat())
  .map((file) => [`/features/${path.relative(FEATURES_DIR, file).split(path.sep).join('/')}`, file]);
// And the modules a feature's script imports itself, `import()`ed from the
// frames' origin (asides' writer, gh-320), with every module they import in
// turn, each at its place in reader, `/features/source.js`, `/static/markdown.js`.
const ROOT_DIR = fileURLToPath(new URL('../', import.meta.url));
function moduleGraph(files) {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/^\s*(?:import|export)\b[^'"`;]*?\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]/gm)) visit(path.resolve(path.dirname(file), m[1]));
  };
  files.forEach(visit);
  return [...seen].map((file) => [`/${path.relative(ROOT_DIR, file).split(path.sep).join('/')}`, file]);
}
const FEATURE_MODULES = moduleGraph(FEATURES.flatMap((f) => [f.modules ?? []].flat()));
const FEATURE_SCRIPTS = new Map([...served('preview'), ...served('lazy'), ...FEATURE_MODULES]);
const PREVIEW_SCRIPTS = served('preview').map(([src]) => `<script src="${src}"></script>`).join('\n');

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

// The preview frames' name, on the app's port. Chromium and Electron take any
// .localhost name as this machine, without asking DNS.
const FRAME_HOST = 'frames.localhost';

// What the frames' origin serves of static/ besides preview.html: what it names.
const PREVIEW_HTML = path.join(STATIC_DIR, 'preview.html');
const FRAME_FILES = new Set([...fs.readFileSync(PREVIEW_HTML, 'utf8').matchAll(/\s(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]));

// What each field of a request's body must be, when it's there at all.
const FIELDS = {
  text: 'string', path: 'string', dir: 'string', name: 'string', from: 'string', to: 'string', base: 'string', trash: 'string',
  baseMtime: 'number', mtime: 'number', worked: 'boolean', today: 'boolean',
};

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

// How long after a page closes its inputs' writes are still taken.
const GRACE = 24 * 60 * 60 * 1000;

function decode(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    throw badRequest('malformed address');
  }
}

// What each page may load. Nothing inline runs anywhere: every script is a
// file of the app's own. The preview may take inline styles, since the
// rendered document brings its own (the theme, a ::: block's colors, an
// image's size), and images from anywhere a note points; it fetches
// nothing, and only the app may frame it, from the frames' own origin
// (`frame-ancestors` and `base-uri` there name the app's). It frames one
// thing itself: YouTube's player, from its no-cookie site, for a video's
// card (features/social). Neither the app nor the speaker view may be framed
// at all; they frame the preview from its origin, and may ask whether its
// name answers (`framing`). The page a document is printed from takes the
// exported file written into it, which brings its styles and images inline
// and runs nothing.
const POLICY = (directives) => Object.entries(directives).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join('; ');
const LOCKED = {
  'default-src': "'none'",
  'base-uri': "'none'",
  'form-action': "'none'",
  'object-src': "'none'",
};
const PAGE_POLICIES = {
  'index.html': {
    ...LOCKED,
    'script-src': "'self'",
    'style-src': "'self'",
    'img-src': "'self' data:",
    'font-src': "'self' data:",
    'connect-src': "'self'",
    'frame-src': "'self'",
    'worker-src': "'self'",
    'frame-ancestors': "'none'",
  },
  'speaker.html': {
    ...LOCKED,
    'script-src': "'self'",
    'style-src': "'self'",
    'img-src': "'self' data:",
    'frame-ancestors': "'none'",
  },
  // At the frames' origin, where `base-uri` (a note's links and images
  // resolve from the app's content directory) and `frame-ancestors` are the
  // app's origins (serveFrame).
  'preview.html': {
    ...LOCKED,
    'script-src': "'self'",
    'style-src': "'self' 'unsafe-inline'",
    'img-src': '* data: blob:',
    'font-src': "'self' data:",
    'frame-src': 'https://www.youtube-nocookie.com',
    // The notes a tune plays, from the frames' own server (src/soundfont.js).
    'connect-src': "'self'",
    'frame-ancestors': "'none'",
  },
  'print.html': {
    ...LOCKED,
    'style-src': "'unsafe-inline'",
    'img-src': 'data:',
    'font-src': 'data:',
    'frame-ancestors': "'self'",
  },
};

// Any other page runs nothing and can't be framed.
const UNLISTED_PAGE = { ...LOCKED, 'frame-ancestors': "'none'" };

// A script in the content directory is served as text, never to be run: no
// page loads one, and any page could otherwise run it and read what it set.
const CONTENT_TYPES = { ...TYPES, '.js': TYPES['.txt'], '.mjs': TYPES['.txt'] };

// Whether a request is another site's to refuse. A link followed from
// anywhere (a message, a bookmark, another device's copy of a line's address)
// is a top-level visit, which that site can't read, and is let through. The
// preview frames are another origin, and sandboxed besides, so what they ask
// of the app is cross-site, or same-site from the frames' port, with no
// Referer to tell it from anyone else's: all they need of it is a note's
// images. What's refused is the rest: the API, and the user's files asked
// for by anything but a visit or an image. The frames' own files are their
// origin's, never the app's.
function foreign(req, route) {
  const meta = (name) => req.headers[`sec-fetch-${name}`];
  if ([undefined, 'none', 'same-origin'].includes(meta('site'))) return false;
  const visit = ['GET', 'HEAD'].includes(req.method) && meta('mode') === 'navigate' && meta('dest') === 'document';
  if (visit) return false;
  if (route.startsWith('/api/')) return true;
  if (route.startsWith('/content/')) return meta('dest') !== 'image';
  return false;
}

// No scripts, no forms, and an opaque origin, for anything opened straight
// from /content/. PDFs are left out: browsers won't show one in a sandbox,
// and a PDF can't reach the API anyway.
const CONTENT_SANDBOX = { 'Content-Security-Policy': 'sandbox' };

/**
 * `now` is the clock a record is judged by. `server` is the app; `frames`,
 * the preview frames' second port, listens once it does (`listenFrames`), and
 * closes with it.
 */
export function createServer({ root, allowHosts = [], reviewHosts = [], now = Date.now, dayStarts = 0, soundfont = {}, dev = false, restarts = false, writer }) {
  const content = createContent(root);
  const reviews = createReviews(content);
  // Who's writing, by git, unless told (a test): asked now, not waited on.
  const writing = writer !== undefined ? Promise.resolve(String(writer ?? '')) : askWriter(content.root);
  // reader's own folder, for `$reader/…` in dev mode only, as it says where
  // reader is installed; read, never written.
  const source = dev ? createContent(path.resolve(HERE, '..')) : null;
  /** The content `rel` is in, and its path there: `$reader/…` is reader's own. */
  function where(rel) {
    if (typeof rel !== 'string' || !rel.startsWith(SOURCE)) return [content, rel];
    if (!source) throw Object.assign(new Error(`${SOURCE}… is reader's own folder, under npm run dev only: ${rel}`), { status: 404 });
    return [source, rel.slice(SOURCE.length)];
  }
  const readAny = (rel) => {
    const [from, at] = where(rel);
    return { ...from.read(at), path: rel };
  };
  // Working on reader under `npm run dev`, which starts it again as its code
  // changes: how a page tells it was (src/dev.js). Not with `--dev` alone, as
  // nothing would start it again.
  const started = dev && restarts ? devInfo(STATIC_DIR) : null;
  // Which reader this is, worked out now, while nothing's waiting on it.
  const known = version();
  const hosts = new Set([...LOOPBACK, ...allowHosts.map((h) => h.toLowerCase())]);
  // The names a reviewer reaches the review endpoint by, and nothing else.
  const reviewing = reviewHostsOf(reviewHosts, hosts);
  const reviewOnly = new Set(reviewing.map((r) => r.name));
  const sends = { token: limiter(SEND_LIMITS.token), address: limiter(SEND_LIMITS.address) };

  const listener = (handler) => http.createServer(async (req, res) => {
    // For this origin only, unless what's sent is for the preview (`open`).
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    try {
      await handler(req, res);
    } catch (err) {
      const status = err.status || 500;
      if (status === 500) console.error(err);
      sendJson(res, { error: err.message, mtime: err.mtime }, status);
    }
  });
  const server = listener(handle);
  const frames = listener((req, res) => {
    if (!hosts.has(nameOf(req))) return send(res, 403, 'forbidden host', 'text/plain');
    return serveFrame(open(res), req, 'port');
  });
  server.on('close', () => frames.close());

  // The frames' port is as far from the app's as the browser sees them as it
  // is here, so both can be published elsewhere together (Docker's -p).
  const apart = () => (frames.address()?.port ?? 0) - server.address().port;

  // Where the preview frames are for a page of the app's at `req`: `name`, at
  // a loopback name only, and `port`.
  function framesFor(req) {
    const host = nameOf(req);
    const port = portOf(req);
    return {
      name: LOOPBACK.has(host) ? `http://${FRAME_HOST}:${port}` : null,
      port: `http://${host}:${port + apart()}`,
    };
  }

  // The app's origins, which alone may frame a preview served at `req`.
  // Not [::1], which a policy can't name: the app sends it on to 127.0.0.1.
  function appFor(req, via) {
    if (via === 'name') return ['127.0.0.1', 'localhost'].map((name) => `http://${name}:${portOf(req)}`);
    return [`http://${nameOf(req)}:${portOf(req) - apart()}`];
  }

  // What a preview frame loads, from the frames' own origin, `via` its name
  // or its port; nothing else is there. Opaque frames load it too, so it goes
  // without CORP.
  function serveFrame(res, req, via) {
    if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, 'method not allowed', 'text/plain');
    const route = routeOf(req);
    if (route === '/preview.html') {
      const app = appFor(req, via).join(' ');
      const html = fs.readFileSync(PREVIEW_HTML, 'utf8')
        .replace('<!-- scripts -->', PREVIEW_SCRIPTS)
        .replace('<!-- app -->', `<meta name="app" content="${app}">`);
      const policy = { ...PAGE_POLICIES['preview.html'], 'base-uri': app, 'frame-ancestors': app };
      return send(res, 200, html, TYPES['.html'], { 'Content-Security-Policy': POLICY(policy) });
    }
    if (FEATURE_SCRIPTS.has(route)) return sendFile(res, FEATURE_SCRIPTS.get(route));
    if (FRAME_FILES.has(route)) return sendFile(res, path.join(STATIC_DIR, route.slice(1)));
    if (NOTE.test(route)) return sendNote(res, route);
    return send(res, 404, 'not found', 'text/plain');
  }

  // A note a tune plays, kept once fetched, so the browser may keep it too
  // (src/soundfont.js); what can't be fetched says why.
  async function sendNote(res, route) {
    try {
      const bytes = await note(route, soundfont);
      return send(res, 200, bytes, 'audio/mpeg', { 'Cache-Control': 'public, max-age=31536000, immutable' });
    } catch (err) {
      if (!(err instanceof NoteError)) throw err;
      return send(res, err.status, err.message, 'text/plain');
    }
  }

  // A puzzle's board kept in a file of its own, read from the content root.
  const read = (rel) => readAny(rel).text;

  async function handle(req, res) {
    const host = nameOf(req);
    if (host === FRAME_HOST) return serveFrame(open(res), req, 'name');
    if (!hosts.has(host) && !reviewOnly.has(host)) return send(res, 403, 'forbidden host', 'text/plain');

    const url = urlOf(req);
    const route = url.pathname;
    // A review sent back, at any name reader answers to; at a reviewer's,
    // that, and nothing else.
    if (route === SEND_BACK) return sendBack(req, res);
    if (route.startsWith(LIVE)) return serveLive(req, res, route);
    if (!hosts.has(host)) return send(res, 403, 'forbidden host', 'text/plain');
    // The same machine, by the one loopback name a policy can't name; by
    // localhost, which is ::1 too, when that's all that's listened on.
    if (host === '[::1]') {
      const to = server.address().address === '::1' ? 'localhost' : '127.0.0.1';
      return send(res, 307, '', 'text/plain', { Location: `http://${to}:${portOf(req)}${route}${url.search}` });
    }
    if (foreign(req, route)) return send(res, 403, 'cross-site request refused', 'text/plain');

    if (req.method === 'GET' || req.method === 'HEAD') {
      if (route === '/api/info') {
        return sendJson(res, { root: content.root, name: path.basename(content.root), version: await known, dayStarts, writer: await writing, ...(started && { dev: true }) });
      }
      if (route === '/api/dev' && started) return sendJson(res, started);
      if (route === '/api/tree') {
        const day = today(now, dayStarts);
        // Each file's front matter read once, for both.
        const files = content.dated();
        // A reviewed file a review was sent back to says when it came.
        const arrived = reviews.arrivals();
        // A branch with live-until says whether it's live now, and if not, why.
        const at = now();
        const listed = files.map(({ liveText, ...f }) => ({
          ...f,
          ...(arrived.has(f.path) && { arrived: arrived.get(f.path) }),
          ...(liveText != null && { live: liveOf(liveText, at) }),
        }));
        return sendJson(res, { files: listed, today: day, starts: content.startable(day, files) });
      }
      if (route === '/api/start-day') {
        const { text, ...start } = content.startFrom(url.searchParams.get('dir') ?? '', today(now, dayStarts));
        // Drawn from the start of time, so never as a record, past the time
        // it was open until, which shows answers but has nothing to clear them.
        const { css, body } = render(text, { file: start.from, read, lines: true, now: 0 });
        return sendJson(res, { ...start, css, body });
      }
      if (route === '/api/copy') {
        const ask = url.searchParams;
        const { text, ...plan } = content.copyFrom(ask.get('path'), ask.get('today') ? today(now, dayStarts) : null);
        if (!ask.get('clear')) return sendJson(res, plan);
        // Drawn as Start today's draws one, never as a record.
        const { css, body } = render(text, { file: plan.from, read, lines: true, now: 0 });
        return sendJson(res, { ...plan, css, body });
      }
      if (route === '/api/file') return sendJson(res, readAny(url.searchParams.get('path')));
      if (route === '/api/export') return sendExport(req, res, url.searchParams.get('path') || '');
      if (route.startsWith('/content/')) {
        const [from, rel] = where(decode(route.slice('/content/'.length)));
        const { abs } = from.statFile(rel);
        const ext = path.extname(abs).toLowerCase();
        const type = CONTENT_TYPES[ext] || 'application/octet-stream';
        if (type.startsWith('image/')) open(res);
        return send(res, 200, fs.readFileSync(abs), type, ext === '.pdf' ? {} : CONTENT_SANDBOX);
      }
      // A file's address is the app's, which opens the file it names (static/app/address.js).
      if (route.startsWith(READ)) return serveStatic(res, '/');
      return serveStatic(res, route);
    }

    if (!['POST', 'PUT'].includes(req.method)) return send(res, 405, 'method not allowed', 'text/plain');
    if (!(req.headers['content-type'] || '').startsWith('application/json')) {
      return send(res, 415, 'expected application/json', 'text/plain');
    }
    const body = await readJson(req);
    for (const [field, type] of Object.entries(FIELDS)) {
      if (body[field] != null && typeof body[field] !== type) throw badRequest(`${field} must be a ${type}`);
    }

    if (route === '/api/render' && req.method === 'POST') {
      // A deck being worked through is drawn a page to a slide.
      if (body.pages && isDeck(body.text)) {
        const { css, title, anchors, pages: list } = pages(body.text, { file: body.path, read });
        if (list.length) return sendJson(res, { css, title, anchors, pages: list, deck: true, present: isSlides(body.text) });
      }
      return sendJson(res, { ...render(body.text, { file: body.path, read, lines: true }), deck: isDeck(body.text), present: isSlides(body.text) });
    }
    if (route === '/api/slides' && req.method === 'POST') {
      return sendJson(res, slides(body.text, { file: body.path, read }));
    }
    if (route === '/api/file' && req.method === 'PUT') {
      if (typeof body.path === 'string' && body.path.startsWith(SOURCE)) {
        throw Object.assign(new Error(`reader's own files are read here, not written: ${body.path}`), { status: 403 });
      }
      if (body.worked) {
        const closes = closesAt(extract(body.text ?? '').meta);
        if (closes != null && now() >= closes + GRACE) {
          throw Object.assign(new Error(`${body.path} is a record: what's filled in on its page closed over a day ago`), { status: 423 });
        }
      }
      const result = content.write(body.path, body.text, {
        baseMtime: body.baseMtime,
        force: Boolean(body.force),
        explicit: Boolean(body.explicit),
      });
      return sendJson(res, result);
    }
    if (route === '/api/export' && req.method === 'POST') return sendExport(req, res, body.path, body.drawn);
    if (route === '/api/review-copy/close' && req.method === 'POST') {
      if (typeof body.copy !== 'string') throw badRequest('copy must be a string');
      return sendJson(res, reviews.close(body.copy));
    }
    if (route === '/api/import' && req.method === 'POST') {
      if (typeof body.html !== 'string') throw badRequest('html must be a string');
      return sendJson(res, reviews.importCopy(body.html));
    }
    if (route === '/api/merge' && req.method === 'POST') return sendJson(res, mergeBranch(body.path));
    if (route === '/api/new' && req.method === 'POST') {
      return sendJson(res, content.create(body.name));
    }
    if (route === '/api/branch' && req.method === 'POST') return sendJson(res, content.branch(body.from, body.to));
    if (route === '/api/start-day' && req.method === 'POST') {
      return sendJson(res, content.startDay(body.dir ?? '', today(now, dayStarts), body));
    }
    if (route === '/api/copy' && req.method === 'POST') {
      return sendJson(res, content.copy(body.path, { mtime: body.mtime, edits: body.edits ?? [], day: body.today ? today(now, dayStarts) : null }));
    }
    if (route === '/api/promote' && req.method === 'POST') return sendJson(res, content.promote(body.path, body.base));
    if (route === '/api/rename' && req.method === 'POST') return sendJson(res, content.rename(body.moves));
    if (route === '/api/trash' && req.method === 'POST') {
      const out = content.trash(body.path);
      reviews.trashed(body.path);
      return sendJson(res, out);
    }
    if (route === '/api/live-link' && req.method === 'POST') {
      const { id } = reviews.liveLink(body.path, { writer: await writing, now: now() });
      const at = reachable(req);
      return sendJson(res, { url: `${at.origin}${LIVE}${id}`, local: at.local });
    }
    if (route === '/api/restore' && req.method === 'POST') return sendJson(res, content.restore(body.trash));
    if (route === '/api/extract' && req.method === 'POST') return sendJson(res, content.extract(body.path, body));
    if (route === '/api/unextract' && req.method === 'POST') return sendJson(res, content.unextract(body.path, body));
    return send(res, 404, 'not found', 'text/plain');
  }

  /**
   * Where a review copy issued at `req` sends its review back: a reviewer's
   * name for reader, or, serving beyond this machine, the name the writer
   * has it by, or else the first other it answers to; the app's port as the
   * writer has it. Null on this machine alone, and the copy saves a file.
   * Not by an IPv6 address, which a page's policy can't name.
   */
  function sendBackFor(req) {
    const at = reachable(req);
    return at.local ? null : `${at.origin}${SEND_BACK}`;
  }

  /**
   * The origin a reviewer reaches this reader by, for a page of the app's
   * at `req`: as `sendBackFor` says, `{ origin, local }`, `local` when
   * there's no name but this machine's, and `origin` this machine's then.
   */
  function reachable(req) {
    const [review] = reviewing;
    if (review) return { origin: review.origin ?? `http://${review.name}:${portOf(req)}`, local: false };
    const name = nameOf(req);
    const other = LOOPBACK.has(name) || name.startsWith('[') ? allowHosts.map((h) => h.toLowerCase()).find((h) => !LOOPBACK.has(h) && !h.startsWith('[')) : name;
    if (other) return { origin: `http://${other}:${portOf(req)}`, local: false };
    return { origin: `http://${name.startsWith('[') ? '127.0.0.1' : name}:${portOf(req)}`, local: true };
  }

  /**
   * A live review page (src/review.js), at any name reader answers to:
   * drawn from its branch as it is now, sending its asides to this same
   * origin's door, or a reviewer's name for reader's, if it was reached by
   * one with an origin of its own (a proxy's). 404, saying no more, for
   * one that isn't, or is no longer, live.
   */
  async function serveLive(req, res, route) {
    if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, 'method not allowed', 'text/plain', { Allow: 'GET' });
    const id = LIVE_ID.exec(route)?.[1];
    const host = nameOf(req);
    const by = reviewing.find((r) => r.name === host);
    const origin = by?.origin ?? `http://${host.startsWith('[') ? '127.0.0.1' : host}:${portOf(req)}`;
    const page = id && await reviews.livePage(id, { send: `${origin}${SEND_BACK}`, writer: await writing, now: now() });
    if (!page) return send(res, 404, 'not found', 'text/plain');
    return send(res, 200, page.html, TYPES['.html'], { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
  }

  /**
   * The review endpoint (#69): a review sent back from its copy's page, as
   * text/plain, `{ copy, token, changes }`, from anywhere that can reach it.
   * Its answers may be read by any origin, as nothing but the token lets a
   * review in, and nothing in an answer is worth more than the review sent.
   * Refused: too many sends from an address (every request there counts,
   * refused or not) or with a token, 429; a body over SEND_BODY, 413; not
   * text/plain, 415; a token that isn't the copy's, or a copy closed, 403;
   * and a review `importReview` refuses, 422.
   */
  async function sendBack(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    open(res);
    const wait = sends.address(req.socket.remoteAddress ?? '');
    if (wait) return tooMany(res, wait);
    // Not asked for, as a simple request has none; answered for a browser
    // that asks anyway, as for a device on the reviewer's own network.
    if (req.method === 'OPTIONS') {
      return send(res, 204, '', 'text/plain', {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Max-Age': '600',
        ...(req.headers['access-control-request-private-network'] === 'true' && { 'Access-Control-Allow-Private-Network': 'true' }),
      });
    }
    if (req.method !== 'POST') return send(res, 405, 'method not allowed', 'text/plain', { Allow: 'POST' });
    if (!/^text\/plain\s*(;|$)/i.test(req.headers['content-type'] || '')) return send(res, 415, 'expected text/plain', 'text/plain');
    const body = await readJson(req, SEND_BODY);
    if (typeof body.copy !== 'string' || typeof body.token !== 'string' || !Array.isArray(body.changes) || (body.base != null && typeof body.base !== 'string')) {
      throw badRequest('A review sent back is { copy, token, changes }, and a live page\'s its base too');
    }
    const again = sends.token(body.token);
    if (again) return tooMany(res, again);
    let taken;
    try {
      taken = reviews.receive({ copy: body.copy, changes: body.changes, ...(body.base != null && { base: body.base }) }, body.token, { now: now() });
    } catch (err) {
      if (err.status && err.status !== 500) throw err;
      // What went wrong here is the writer's to see, not the sender's.
      console.error(err);
      throw new Error('the review could not be taken', { cause: err });
    }
    return sendJson(res, taken);
  }

  /** Merges the branch `rel` into its main version (src/merge.js), and keeps that it was. */
  function mergeBranch(rel) {
    const out = mergeInto(content, rel);
    reviews.merged(rel);
    return out;
  }

  /**
   * The document as one HTML file; a branch in `mode: commenting` as a
   * review copy (src/review.js), which sends its review back here when it
   * can be reached.
   */
  async function sendExport(req, res, rel, drawn) {
    if (!DOC_EXTS.has(path.extname(String(rel)).toLowerCase())) throw new PathError(`not a document: ${rel}`);
    if (modeOf(content.read(rel).text) === 'commenting') {
      const { name, html } = await reviews.exportCopy(rel, { drawn, send: sendBackFor(req), writer: await writing });
      return sendSaved(res, name, html);
    }
    const { name, html } = exportHtml(content, rel, { drawn });
    return sendSaved(res, name, html);
  }

  // Saved, never shown here: it carries a script of its own.
  function sendSaved(res, name, html, headers = {}) {
    return send(res, 200, html, TYPES['.html'], {
      ...CONTENT_SANDBOX,
      'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      ...headers,
    });
  }

  function serveStatic(res, route) {
    const rel = route === '/' ? 'index.html' : decode(route).replace(/^\/+/, '');
    const abs = path.resolve(STATIC_DIR, rel);
    if (!abs.startsWith(STATIC_DIR + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      return send(res, 404, 'not found', 'text/plain');
    }
    // Only by its own name: a page's policy is found by name, so /PREVIEW.HTML
    // would otherwise be the preview with no policy, framed by anyone.
    if (path.relative(STATIC_REAL, fs.realpathSync.native(abs)).split(path.sep).join('/') !== rel) {
      return send(res, 404, 'not found', 'text/plain');
    }
    // The frames' own origin's, never the app's.
    if (rel === 'preview.html') return send(res, 404, 'not found', 'text/plain');
    if (rel === 'index.html' || rel === 'speaker.html') {
      const { name, port } = framesFor(res.req);
      const html = fs.readFileSync(abs, 'utf8')
        .replace('<!-- frames -->', `<meta name="frames"${name ? ` data-name="${name}"` : ''} data-port="${port}">`);
      return send(res, 200, html, TYPES['.html'], { 'Content-Security-Policy': POLICY(framing(PAGE_POLICIES[rel], name, port)) });
    }
    const csp = PAGE_POLICIES[rel] ?? (path.extname(rel) === '.html' ? UNLISTED_PAGE : undefined);
    return sendFile(res, abs, csp ? { 'Content-Security-Policy': POLICY(csp) } : {});
  }

  return { server, frames, content };
}

/**
 * Listens `frames` (from createServer) beside `server`, once that listens, at
 * the same address: on `port`, or 0 for any; and, `anyPort`, on any that's
 * free when `port` isn't. Resolves to the port it's on.
 */
export function listenFrames({ server, frames }, port = 0, { anyPort = false } = {}) {
  const { address } = server.address();
  return new Promise((resolve, reject) => {
    const listening = () => {
      frames.off('error', failed);
      resolve(frames.address().port);
    };
    const failed = (err) => {
      if (anyPort && port !== 0 && err.code === 'EADDRINUSE') {
        port = 0;
        frames.listen(0, address);
        return;
      }
      frames.off('listening', listening);
      frames.off('error', failed);
      reject(err);
    };
    frames.once('listening', listening);
    frames.on('error', failed);
    frames.listen(port > 65535 ? 0 : port, address);
  });
}

// The page with its frames: they may come from the frames' origin, by `name`
// or by `port`, and the name may be asked whether it answers.
function framing(policy, name, port) {
  const and = (have, ...more) => [have, ...more].filter(Boolean).join(' ');
  return { ...policy, 'frame-src': and(policy['frame-src'], name, port), 'connect-src': and(policy['connect-src'], name) };
}

// The name a request is addressed to, less its port, and the port.
const nameOf = (req) => (req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
const portOf = (req) => Number((req.headers.host || '').match(/:(\d+)$/)?.[1] ?? 80);

function urlOf(req) {
  try {
    return new URL(req.url, 'http://localhost');
  } catch {
    throw badRequest('malformed address');
  }
}

const routeOf = (req) => urlOf(req).pathname;

// What a frame loads that a browser counts as another origin's: the frames'
// own files, to the opaque frames, and a note's images.
function open(res) {
  res.removeHeader('Cross-Origin-Resource-Policy');
  return res;
}

function send(res, status, body, type, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(res.req?.method === 'HEAD' ? undefined : buf);
}

function sendJson(res, obj, status = 200) {
  send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8');
}

function sendFile(res, abs, headers) {
  const type = TYPES[path.extname(abs).toLowerCase()] || 'application/octet-stream';
  send(res, 200, fs.readFileSync(abs), type, headers);
}

/**
 * The names a reviewer reaches reader by (`--review-host`): each a name, or
 * an origin, `https://name` or `http://name:port`, where a proxy in front of
 * reader takes it in, `{ name, origin }`. Never one reader answers to in
 * full, `hosts`, which would let a reviewer at it reach everything.
 */
export function reviewHostsOf(list, hosts = new Set(LOOPBACK)) {
  return list.map((given) => {
    const value = String(given).trim();
    let name = value.toLowerCase();
    let origin;
    if (value.includes('://')) {
      let url;
      try {
        url = new URL(value);
      } catch {
        throw new TypeError(`a review host is a name or an origin like https://name: ${value}`);
      }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        throw new TypeError(`a review host is a name or an origin like https://name, with nothing after it: ${value}`);
      }
      ({ hostname: name, origin } = url);
    }
    if (!name || /[\s/?#@]/.test(name)) throw new TypeError(`a review host is a name or an origin like https://name: ${value}`);
    if (hosts.has(name) || LOOPBACK.has(name)) {
      throw new TypeError(`${name} is a name reader answers to in full (this machine's, or one of --host, --allow-host or --tailscale), so it can't be a reviewer's too`);
    }
    return { name, origin };
  });
}

/**
 * A count of what each key does in a while, `{ max, per }` ms: `take(key)`
 * counts one more and gives back 0, or, once the key has had its `max` in
 * the last `per`, the seconds until it may again.
 */
function limiter({ max, per }) {
  const seen = new Map();
  return (key) => {
    const at = Date.now();
    // What's past is forgotten, so keys don't pile up.
    if (seen.size > 10000) for (const [k, times] of seen) if (times.at(-1) <= at - per) seen.delete(k);
    const times = (seen.get(key) ?? []).filter((t) => t > at - per);
    if (times.length >= max) {
      seen.set(key, times);
      return Math.max(1, Math.ceil((times[0] + per - at) / 1000));
    }
    times.push(at);
    seen.set(key, times);
    return 0;
  };
}

function tooMany(res, seconds) {
  send(res, 429, 'too many reviews sent: try again later', 'text/plain', { 'Retry-After': String(seconds) });
}

function readJson(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    // A body too large is read to its end and dropped, and then answered
    // with a 413: answering sooner and destroying the request reset the
    // connection while the client was still sending, so it never saw the 413.
    const chunks = [];
    let size = Number(req.headers['content-length']) || 0;
    if (size <= limit) size = 0;
    req.on('data', (c) => {
      if (size > limit) return;
      size += c.length;
      if (size > limit) chunks.length = 0;
      else chunks.push(c);
    });
    req.on('end', () => {
      if (size > limit) return reject(Object.assign(new Error('request too large'), { status: 413 }));
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch {
        return reject(badRequest('bad json'));
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return reject(badRequest('expected a JSON object'));
      resolve(body);
    });
    req.on('error', reject);
  });
}
