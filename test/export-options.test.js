/**
 * What an export carries when it's asked (gh-317): its source, its version
 * and where its asides go; scripts, stylesheets and policy of a page's own;
 * its lines; and images from anywhere, or left as their addresses. Asked
 * nothing, it's as it always was.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportHtml } from '../src/export.js';
import { render } from '../src/render.js';
import { blankComments } from '../features/source.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const INK = `${fs.readFileSync(new URL('../static/ink.js', import.meta.url), 'utf8')}Ink.set();\n`;
const HASH = `'sha256-${crypto.createHash('sha256').update(INK).digest('base64')}'`;
const CSP = `default-src 'none'; img-src * data:; style-src 'unsafe-inline'; script-src ${HASH}; base-uri 'none'; form-action 'none'`;

// Content from memory: text by its path, and bytes for an image, or a disk.
function content(files, { bytes = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-export-options-'));
  for (const [name, body] of Object.entries(files)) {
    if (!bytes || typeof body === 'string') fs.writeFileSync(path.join(root, name), body);
  }
  const c = {
    read: (rel) => ({ text: String(files[rel]) }),
    statFile: (rel) => {
      if (bytes) throw new Error(`no file on disk: ${rel}`);
      return { abs: path.join(root, rel) };
    },
  };
  if (bytes) c.bytes = (rel) => {
    if (!(rel in files)) throw new Error(`none such: ${rel}`);
    return files[rel];
  };
  return c;
}

const POST = [
  '---',
  'title: A post',
  'reviewer m: Maria',
  '---',
  '',
  'The dog has a ball.',
  '<!-- a note to whoever opens the file:',
  'the secret is here -->',
  'Another dog is here.',
  '~m[dog] Which dog?',
  '',
  '```html',
  '<!-- a comment in code is code -->',
  '```',
  '',
].join('\n');

const policyOf = (html) => html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/)[1].replace(/&#39;|&apos;/g, "'");
const headOf = (html) => html.slice(html.indexOf('<head>'), html.indexOf('<style'));
const bodyOf = (html) => html.slice(html.indexOf('<body>'));
const dataOf = (html) => JSON.parse(html.match(/<script type="application\/json" id="reader-source">([\s\S]*?)<\/script>/)[1]);

test('asked nothing, an export is as it was: its own policy, its own style, no data and no scripts but its inking', () => {
  const { html } = exportHtml(content({ 'a.md': POST }), 'a.md');
  assert.equal(policyOf(html), CSP);
  assert.match(html, /<title>A post<\/title>\n<style>\n/);
  assert.match(html, /<\/style>\n<\/head>\n<body>\n/);
  assert.doesNotMatch(headOf(html), /<link |<script/);
  assert.doesNotMatch(bodyOf(html), /reader-source|data-line/);
  assert.deepEqual(exportHtml(content({ 'a.md': POST }), 'a.md', {}).html, html);
});

test('its source goes with it, the comments blanked line for line, a comment in code kept, with its version and where its asides go', () => {
  const { html } = exportHtml(content({ 'a.md': POST }), 'a.md', { source: true, version: '3f6519b', send: '/margin/send' });
  const data = dataOf(html);
  assert.deepEqual(Object.keys(data), ['file', 'src', 'version', 'send']);
  assert.equal(data.file, 'a.md');
  assert.equal(data.version, '3f6519b');
  assert.equal(data.send, '/margin/send');
  assert.doesNotMatch(html, /the secret is here|a note to whoever/, "a comment's text is nowhere on the page");
  const was = POST.split('\n');
  const now = data.src.split('\n');
  assert.equal(now.length, was.length, 'every line keeps its number');
  assert.equal(now[6], '');
  assert.equal(now[7], '');
  assert.equal(now[8], 'Another dog is here.');
  assert.equal(now[12], '<!-- a comment in code is code -->');
  assert.equal(now[2], 'reviewer m: Maria', 'the front matter is as written');
  assert.equal(data.src, blankComments(POST), 'blanked by the one function, which reader/asides makes public');
});

test('the source can\'t close its own script, or end a line in JavaScript', () => {
  const src = '# A\n\nWords </script><script>alert(1)</script>\u2028here.\n';
  const { html } = exportHtml(content({ 'a.md': src }), 'a.md', { source: true });
  assert.doesNotMatch(html.match(/id="reader-source">([\s\S]*?)<\/script>/)[1], /<|\u2028/);
  assert.equal(dataOf(html).src, src);
});

test('blankComments keeps every line ending as it was, and the front matter and code as written', () => {
  assert.equal(blankComments('a\r\n<!-- x\r\ny -->\r\nb\r\n'), 'a\r\n\r\n\r\nb\r\n');
  assert.equal(blankComments('---\ntitle: x\n---\n\n<!-- one -->\nText <!-- inline --> stays.\n'), '---\ntitle: x\n---\n\n\nText <!-- inline --> stays.\n');
  assert.equal(blankComments('~~~\n<!-- code -->\n~~~\n'), '~~~\n<!-- code -->\n~~~\n');
});

test('a page\'s own scripts load in order once it\'s in, its stylesheets after its own, which is #theme', () => {
  const { html } = exportHtml(content({ 'a.md': POST }), 'a.md', {
    source: true,
    scripts: [{ src: '/margin/preview.js' }, { src: '/margin/margin.js', module: true }],
    stylesheets: ['/margin/margin.css'],
  });
  const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'));
  assert.match(head, /<style id="theme">/);
  const order = [...head.matchAll(/<(link|script)\b[^>]*>/g)].map((m) => m[0]);
  assert.deepEqual(order, [
    '<link rel="stylesheet" href="/margin/margin.css">',
    '<script type="application/json" id="reader-source">',
    '<script defer src="/margin/preview.js">',
    '<script type="module" src="/margin/margin.js">',
  ]);
  assert.doesNotMatch(html, /<base|<meta name="app"/, 'the preview\'s scripts run on a page of its own without them');
});

test('a page adds sources to its policy, keeping its own hash and default-src \'none\'', () => {
  const gsi = 'https://accounts.google.com/gsi/';
  const { html } = exportHtml(content({ 'a.md': POST }), 'a.md', {
    policy: { script: ["'self'", gsi], style: ["'self'", gsi], connect: ["'self'", gsi], frame: [gsi], font: ["'self'", 'data:'] },
  });
  assert.equal(policyOf(html), [
    "default-src 'none'",
    'img-src * data:',
    `style-src 'unsafe-inline' 'self' ${gsi}`,
    `script-src ${HASH} 'self' ${gsi}`,
    "base-uri 'none'",
    "form-action 'none'",
    `connect-src 'self' ${gsi}`,
    `frame-src ${gsi}`,
    "font-src 'self' data:",
  ].join('; '));
});

test('a policy takes only the directives it adds to, and sources of one word', () => {
  const c = content({ 'a.md': POST });
  assert.throws(() => exportHtml(c, 'a.md', { policy: { default: ['*'] } }), /adds to script, style, connect, frame, font, img/);
  assert.throws(() => exportHtml(c, 'a.md', { policy: { script: ["'self'; script-src *"] } }), /each one word/);
  assert.throws(() => exportHtml(c, 'a.md', { policy: { script: ['x" onload="y'] } }), /each one word/);
  assert.throws(() => exportHtml(c, 'a.md', { policy: { script: "'self'" } }), /a list of sources/);
});

test('an export can carry its lines, the same data-lines as the preview\'s', () => {
  const src = '# A\n\nOne line.\nTwo lines.\n\n- An item\n  carried on.\n';
  const { html } = exportHtml(content({ 'a.md': src }), 'a.md', { lines: true });
  const lines = (s) => [...s.matchAll(/data-line="(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(lines(html), lines(render(src, { lines: true }).body));
  assert.ok(lines(html).includes(3), 'the second line of the paragraph has its own');
});

test('drawn live, it\'s drawn as the preview is, for the preview\'s scripts to work: the legend\'s filters', () => {
  const src = '---\nreviewer m: Maria\n---\n\nThe dog.\n~m Which dog?\n';
  assert.doesNotMatch(bodyOf(exportHtml(content({ 'a.md': src }), 'a.md').html), /data-filter=/);
  const live = exportHtml(content({ 'a.md': src }), 'a.md', { live: true }).html;
  assert.match(bodyOf(live), /<button [^>]*data-filter="by" data-alias="m"/);
});

test('an image comes from content.bytes, with no file on disk, or stays its address', () => {
  const files = { 'a.md': '# A\n\n![a dot](pic.png)\n', 'pic.png': PNG };
  const fromBytes = exportHtml(content(files, { bytes: true }), 'a.md');
  assert.match(fromBytes.html, new RegExp(`src="data:image/png;base64,${PNG.toString('base64').replace(/[+/=]/g, '\\$&')}"`));
  assert.deepEqual(fromBytes.missing, []);
  const linked = exportHtml(content(files, { bytes: true }), 'a.md', { images: 'linked' });
  assert.match(linked.html, /src="pic\.png"/);
  assert.doesNotMatch(linked.html, /src="data:/);
  assert.throws(() => exportHtml(content(files), 'a.md', { images: 'none' }), /'inline' or 'linked'/);
  const missing = exportHtml(content({ 'a.md': '![](gone.png)\n' }, { bytes: true }), 'a.md');
  assert.deepEqual(missing.missing, ['gone.png']);
});
