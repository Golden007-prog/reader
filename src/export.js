/**
 * A document as one HTML file, to keep or send: the page the preview shows,
 * with its stylesheet and the images it takes from the content directory
 * inside it, so it reads the same wherever it's opened.
 *
 * A deck is saved as its pages, as it's worked through (slides.js), one
 * after another and without its notes. Printed, each page starts a sheet
 * of its own, and each sheet is numbered at its foot.
 *
 * Nothing in the file draws. A diagram is in it as the preview frame drew
 * it, when the app sends that along (`drawn`, see render.js), and is
 * otherwise left as the text it was written as, as a puzzle is; a field or
 * a checkbox shows what the file says.
 *
 * Unless it's asked to (gh-317): a page that a server serves, or a review
 * copy (#68), can carry its source, its version and where its asides go,
 * load scripts and stylesheets of its own, add to its policy, keep its
 * lines, and leave its images as their addresses. Asked nothing, the file
 * is exactly as it was before any of these.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { render, titleOf } from './render.js';
import { typeOf } from '../static/markdown.js';
import { isDeck, pages } from './slides.js';
import { LIGHT_COLOURS } from './columns.js';
import { escapeHtml, escapeAttr, blankComments } from '../features/source.js';

const IMAGE_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
};

const IMG_SRC = /(<img\b[^>]*?\ssrc=")([^"]*)(")/g;
const A_HREF = /(<a\b[^>]*?\shref=")([^"]*)(")/g;
// The backdrop's image (background.js), its quotes escaped for the attribute.
const BACKDROP_URL = /(background-image: url\(&quot;)(.*?)(&quot;\))/g;

// A deck's pages, one after another, each with what's behind it to itself.
// On paper, each starts a sheet, and every sheet of them is numbered. What's
// behind a page is set for a slide's screen, not a sheet, so paper is left
// plain, in the light colours, whatever the screen's.
const PAGES_CSS = `
.gm-page { position: relative; isolation: isolate; }
.gm-page > .gm-bg { position: absolute; }
.gm-page + .gm-page { border-top: 1px solid var(--gm-rule); }
@media print {
  .gm-page { page: numbered; }
  .gm-page + .gm-page { border-top: none; break-before: page; }
  .gm-page > .gm-bg { display: none; }
  :root.gm-dark { ${LIGHT_COLOURS} }
}
@page numbered {
  @bottom-center {
    content: counter(page);
    font-family: "Avenir Next", Avenir, "Helvetica Neue", Inter, system-ui, sans-serif;
    font-size: 9pt;
    color: ${LIGHT_COLOURS.match(/--gm-ink-soft: ([^;]+);/)[1]};
  }
}
`;

// Light text on a dark background, as the preview frame picks it.
const INK_JS = `${fs.readFileSync(new URL('../static/ink.js', import.meta.url), 'utf8')}Ink.set();\n`;
const INK = `<script>${INK_JS}</script>\n`;

// What the page may load and run: its own styles, images inside it or on
// the web, and the one script above. A diagram drawn into it can't add
// another, should one ever get past mermaid's own cleaning.
const POLICY = [
  ['default', ["'none'"]],
  ['img', ['*', 'data:']],
  ['style', ["'unsafe-inline'"]],
  ['script', [`'sha256-${crypto.createHash('sha256').update(INK_JS).digest('base64')}'`]],
  ['base-uri', ["'none'"]],
  ['form-action', ["'none'"]],
];
// The directives a page may add sources to, by the names `policy` takes.
const ADDABLE = ['script', 'style', 'connect', 'frame', 'font', 'img'];
// A source is one word, with nothing that ends a directive or the attribute.
const SOURCE = /^[^\s;,"'<>]+$|^'[a-z0-9+/=-]+'$/i;

/**
 * The page's policy, with the sources `add` gives each directive after its
 * own: `{ script: ["'self'"], connect: ["'self'"] }`. A directive it doesn't
 * have yet, `connect-src`, is added after the others.
 */
function policy(add = {}, { offline = false } = {}) {
  for (const [name, sources] of Object.entries(add)) {
    if (!ADDABLE.includes(name)) throw new TypeError(`A policy adds to ${ADDABLE.join(', ')}, not ${JSON.stringify(name)}`);
    if (!Array.isArray(sources) || !sources.every((v) => typeof v === 'string' && SOURCE.test(v))) {
      throw new TypeError(`The policy's ${name} is a list of sources, each one word: ${JSON.stringify(sources)}`);
    }
  }
  const named = (n) => (n.includes('-') ? n : `${n}-src`);
  // Offline, an image is one inside the page, or none.
  const base = offline ? POLICY.map(([n, v]) => [n, n === 'img' ? ['data:'] : v]) : POLICY;
  const own = base.map(([n, v]) => [n, [...v, ...(add[n] ?? [])]]);
  const more = ADDABLE.filter((n) => add[n]?.length && !POLICY.some(([m]) => m === n)).map((n) => [n, add[n]]);
  return [...own, ...more].map(([n, v]) => `${named(n)} ${v.join(' ')}`).join('; ');
}

const CSP = policy();

// The source and what goes with it, for the page's scripts, by its id.
const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/**
 * `{ name, html, missing }` for the document at `file`: the name to save it
 * under, the page, and the images it names from the directory that aren't
 * there, left as links. `content` is the content directory (content.js), and `drawn`
 * what the preview frame drew of the document, if it was asked. A link to
 * one of `linked`, documents saved with this one, goes to its page.
 *
 * What else it's asked for (gh-317), each left out unless given:
 *
 * - `source`: true to carry the source, its HTML comments blanked line for
 *   line (`blankComments`), as JSON in `<script type="application/json"
 *   id="reader-source">`: `{ file, src, version, send }`, with `version`,
 *   which version it is (a commit, a sent copy's id), and `send`, where its
 *   asides go, as given.
 * - `scripts`: `[{ src, module }]`, loaded in order once the page is in,
 *   and `stylesheets`, `[href]`, after its own. With either, its own
 *   stylesheet is `<style id="theme">`, which the preview's scripts draw into.
 *   A script may instead be `{ text }`, written into the page, at the end of
 *   its body, in order, each allowed by its hash in the policy: a page that
 *   loads nothing, as a review copy is (#68).
 * - `offline`: true for a page that reaches nothing beyond itself: an image
 *   is one put in it, or isn't shown.
 * - `policy`: sources added to its policy's directives, `{ script, style,
 *   connect, frame, font, img }`, each a list: `{ script: ["'self'"] }`.
 * - `lines`: true to draw it with its lines, each block's `data-line` and
 *   each line's of a paragraph, as the preview has them.
 * - `live`: true to draw it as the preview does, for the preview's scripts
 *   to work: the legend's filters, a box's toggles.
 * - `images`: `'linked'` to leave each image its address, for a page whose
 *   server serves them, rather than put it in.
 *
 * An image is read from `content.bytes(rel)`, if the content has one, and
 * otherwise from the disk, by `content.statFile(rel).abs`. Each one put in
 * is in `inlined`, its address as the page wrote it to what took its place,
 * for a script that draws the page again to put in too.
 */
export function exportHtml(content, file, options = {}) {
  const { drawn, linked = new Set(), source = false, version, send, scripts = [], stylesheets = [], policy: add, lines = false, live = false, images = 'inline', offline = false } = options;
  if (!['inline', 'linked'].includes(images)) throw new TypeError(`images is 'inline' or 'linked', not ${JSON.stringify(images)}`);
  const read = (rel) => content.read(rel).text;
  const text = content.read(file).text;
  const purpose = live ? 'preview' : 'export';
  const out = (isDeck(text) && deck(text, { file, read, drawn, lines, for: purpose })) || render(text, { file, read, drawn, lines, for: purpose });
  const missing = [];
  const inlined = {};
  const inline = (m, before, src, after) => {
    const url = dataUrl(content, file, src, missing);
    if (url) inlined[src] = url;
    return `${before}${url ?? src}${after}`;
  };
  const page = (m, before, href, after) => `${before}${pageOf(file, href, linked) ?? href}${after}`;
  let body = out.body;
  if (images === 'inline') body = body.replace(IMG_SRC, inline).replace(BACKDROP_URL, inline);
  body = body.replace(A_HREF, page);
  const runs = scripts.length || stylesheets.length;
  // Nothing in a script's text ends it, or starts what would keep it from ending.
  const written = scripts.filter((s) => typeof s.text === 'string').map((s) => s.text.replace(/<(?=\/script|!--)/gi, '\\x3C'));
  const head = [
    ...stylesheets.map((href) => `<link rel="stylesheet" href="${escapeAttr(href)}">`),
    ...(source ? [`<script type="application/json" id="reader-source">${json({ file, src: blankComments(text), version, send })}</script>`] : []),
    ...scripts.filter((s) => typeof s.text !== 'string').map(({ src, module }) => `<script ${module ? 'type="module"' : 'defer'} src="${escapeAttr(src)}"></script>`),
  ].map((l) => `${l}\n`).join('');
  const hashes = written.map((t) => `'sha256-${crypto.createHash('sha256').update(t).digest('base64')}'`);
  const csp = add || hashes.length || offline ? policy({ ...add, ...(hashes.length && { script: [...(add?.script ?? []), ...hashes] }) }, { offline }) : CSP;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${escapeAttr(csp)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(out.title)}</title>
<style${runs ? ' id="theme"' : ''}>
${out.css.replace(/<\/(?=style)/gi, '<\\/')}
</style>
${head}</head>
<body>
${body}
${body.includes('class="gm-bg"') ? INK : ''}${written.map((t) => `<script>${t}</script>\n`).join('')}</body>
</html>
`;
  return { name: `${path.basename(file, path.extname(file))}.html`, html, missing, inlined };
}

/**
 * Which way a deck's sheets are turned: as `print:` says, `portrait` or
 * `landscape`; else landscape for `type: slides`, and portrait for a
 * workbook, a packet to fill in.
 */
function orientation(meta) {
  const said = meta.print?.toLowerCase();
  if (['portrait', 'landscape'].includes(said)) return said;
  return typeOf(meta) === 'slides' ? 'landscape' : 'portrait';
}

/**
 * A deck as one page: `{ css, body, title }`, as render() gives a document,
 * of each of its pages in turn; or null, when it has none.
 */
function deck(text, { file, read, drawn, lines = false, for: purpose = 'export' }) {
  const { css, meta, pages: list } = pages(text, { file, read, drawn, lines, for: purpose });
  if (!list.length) return null;
  return {
    css: `${css}${PAGES_CSS}@page numbered { size: ${orientation(meta)}; }\n`,
    body: list.map((p) => `<div class="gm-page">\n${p.body.trim()}\n</div>`).join('\n'),
    title: titleOf(meta, file),
  };
}

/**
 * Where `href`, as written in the page of the document at `file`, goes once
 * the documents `linked` are pages: the page's name in place of the
 * document's, when it's one of them; or null, and it stays as it is.
 */
function pageOf(file, href, linked) {
  const m = /^([^?#]*)([?#].*)?$/.exec(href.replace(/&amp;/g, '&'));
  if (!m[1] || /^([a-z][a-z0-9+.-]*:|\/)/i.test(m[1])) return null;
  let rel;
  try {
    rel = path.posix.normalize(path.posix.join(path.posix.dirname(file), decodeURIComponent(m[1])));
  } catch {
    return null;
  }
  if (!linked.has(rel)) return null;
  const ext = path.posix.extname(m[1]);
  return escapeAttr(`${m[1].slice(0, -ext.length)}.html${m[2] ?? ''}`);
}

/**
 * The image at `src`, as written in the page of the document at `file`, as
 * a `data:` URL; or null when it isn't a file of the content directory's (a
 * URL, a missing file) and stays as it is. A missing file goes on `missing`.
 */
function dataUrl(content, file, src, missing) {
  const ref = src.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  if (!ref || /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(ref)) return null;
  let rel;
  try {
    rel = path.posix.normalize(path.posix.join(path.posix.dirname(file), decodeURIComponent(ref.replace(/[?#].*$/, ''))));
    const type = IMAGE_TYPES[path.extname(rel).toLowerCase()];
    if (!type) return null;
    const bytes = content.bytes ? content.bytes(rel) : fs.readFileSync(content.statFile(rel).abs);
    return escapeAttr(`data:${type};base64,${Buffer.from(bytes).toString('base64')}`);
  } catch {
    if (rel && !missing.includes(rel)) missing.push(rel);
    return null;
  }
}
