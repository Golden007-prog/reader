/**
 * Live review pages (gh-325): a branch in
 * `mode: commenting` with `live-until:` is served at `/r/<id>`, an address
 * made once for it, drawn from the branch as it is on each load, and takes
 * each aside as it's written into the branch, till `live-until` passes,
 * the branch is merged or trashed, or its `open-until` closes it.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createContent } from '../src/content.js';
import { createReviews } from '../src/review.js';
import { createServer } from '../src/server.js';
import { liveOf, untilTime, dropBranchKeys } from '../src/branches.js';
import { mergeInto } from '../src/merge.js';
import { render } from '../src/render.js';

const NOW = Date.parse('2026-11-23T12:00:00');
const MAIN = '---\ntitle: A story\nreviewer #: Josh\nreviewer m: Maria\n---\n\nHello.\n\nGoodbye.\n';
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

/** A folder with story.md and its branch story.maria.md, made live with `keys` (front matter lines). */
function folder(keys = 'mode: commenting\nlive-until: 2026-11-24\n') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-live-'));
  dirs.push(dir);
  fs.writeFileSync(path.join(dir, 'story.md'), MAIN);
  const content = createContent(dir);
  content.branch('story.md', 'story.maria.md');
  const file = path.join(dir, 'story.maria.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('reviewer m: Maria\n', `reviewer m: Maria\n${keys}`));
  return { dir, file, content, reviews: createReviews(content) };
}

/** What the live page's script is told it is, `window.ReviewCopy`. */
const copyOf = (html) => JSON.parse(/window\.ReviewCopy = (\{.*?\});\n/s.exec(html)[1]);
const sourceOf = (html) => JSON.parse(/<script type="application\/json" id="reader-source">([\s\S]*?)<\/script>/.exec(html)[1]).src;

/** An aside of Maria's under `at`, a line of `src`, the text the page was drawn from. */
function aside(src, at, id, text) {
  const line = src.split('\n').indexOf(at);
  assert.ok(line >= 0, at);
  return { kind: 'aside', id, line, lineText: at, alias: 'm', topics: [], text };
}

test('live-until is read as open-until is: a day alone to its end; and a branch needs mode: commenting to be live', () => {
  assert.equal(untilTime('2026-11-24'), new Date(2026, 10, 25).getTime());
  assert.equal(untilTime('2026-11-24 18:30'), new Date(2026, 10, 24, 18, 30).getTime());
  assert.equal(untilTime('2026-02-30'), null);
  assert.equal(untilTime('soon'), null);
  assert.deepEqual(liveOf('---\nmode: commenting\nlive-until: 2026-11-24\n---\nHi.', NOW), { until: '2026-11-24', at: new Date(2026, 10, 25).getTime(), live: true, why: null });
  assert.match(liveOf('---\nlive-until: 2026-11-24\n---\nHi.', NOW).why, /needs mode: commenting/);
  assert.match(liveOf('---\nmode: commenting\nlive-until: 2026-11-22\n---\nHi.', NOW).why, /has passed/);
  assert.match(liveOf('---\nmode: commenting\nlive-until: Friday\n---\nHi.', NOW).why, /can't be read/);
  assert.equal(liveOf('---\nmode: commenting\n---\nHi.', NOW), null);
});

test('the byline says until when a branch is live, or that it needs mode: commenting; merge drops live-until', () => {
  assert.match(render('---\ntitle: T\nmode: commenting\nlive-until: 2026-11-24\n---\nHi.\n').body, /<span class="gm-live">Live until 2026-11-24<\/span>/);
  assert.match(render('---\ntitle: T\nlive-until: 2026-11-24\n---\nHi.\n').body, /Not live: live-until needs mode: commenting/);
  assert.equal(dropBranchKeys('---\ntitle: A\nmode: commenting\nlive-until: 2026-11-24\n---\nHi.\n'), '---\ntitle: A\n---\nHi.\n');
});

test('a live branch has one address, made the first time, and none when it is not live', () => {
  const { file, reviews } = folder();
  const { id } = reviews.liveLink('story.maria.md', { writer: 'Josh', now: NOW });
  assert.match(id, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(reviews.liveLink('story.maria.md', { writer: 'Josh', now: NOW }).id, id, 'the same, asked again');
  assert.throws(() => reviews.liveLink('story.md', { now: NOW }), /has no live-until/);
  assert.throws(() => reviews.liveLink('story.maria.md', { now: Date.parse('2026-11-26T00:00:00') }), /isn't live: its live-until has passed/);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('mode: commenting\n', ''));
  assert.throws(() => reviews.liveLink('story.maria.md', { now: NOW }), /needs mode: commenting/);
});

test('the live page is drawn from the branch as it is now, and gone once live-until passes, or the branch is merged or trashed', async () => {
  const { dir, file, content, reviews } = folder();
  const { id } = reviews.liveLink('story.maria.md', { writer: 'Josh', now: NOW });
  const first = await reviews.livePage(id, { send: 'http://127.0.0.1:1/api/send-back', writer: 'Josh', now: NOW });
  const copy = copyOf(first.html);
  assert.equal(copy.copy, id);
  assert.deepEqual(copy.reviewers, [{ alias: 'm', name: 'Maria' }], 'not the writer');
  assert.equal(copy.live.until, '2026-11-24');
  assert.equal(copy.live.closed, false);
  assert.equal(content.base(copy.live.base), sourceOf(first.html), 'the text it was drawn from, kept');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Goodbye.', 'Goodbye.\n~~# Which dog? The brown one.'));
  const again = await reviews.livePage(id, { send: 'http://127.0.0.1:1/api/send-back', writer: 'Josh', now: NOW });
  assert.match(sourceOf(again.html), /The brown one/, 'the writer\'s edit, on the next load');
  assert.equal(await reviews.livePage(id, { send: 'x', writer: 'Josh', now: Date.parse('2026-11-25T00:00:01') }), null, 'past live-until');
  assert.equal(await reviews.livePage('A'.repeat(22), { send: 'x', now: NOW }), null, 'an address never made');
  mergeInto(content, 'story.maria.md');
  reviews.merged('story.maria.md');
  assert.equal(await reviews.livePage(id, { send: 'x', writer: 'Josh', now: NOW }), null, 'merged');
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'story.md'), 'utf8'), /live-until|mode:/);

  const other = folder();
  const { id: second } = other.reviews.liveLink('story.maria.md', { writer: 'Josh', now: NOW });
  other.content.trash('story.maria.md');
  other.reviews.trashed('story.maria.md');
  assert.equal(await other.reviews.livePage(second, { send: 'x', writer: 'Josh', now: NOW }), null, 'trashed');
});

test('an aside sent from the live page goes into the branch as it is now, once, and a closed page takes none', async () => {
  const { file, reviews } = folder();
  const { id } = reviews.liveLink('story.maria.md', { writer: 'Josh', now: NOW });
  const { html } = await reviews.livePage(id, { send: 'x', writer: 'Josh', now: NOW });
  const { live, send } = copyOf(html);
  const src = sourceOf(html);
  // The writer edits the branch after the page was drawn.
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Goodbye.', 'Goodbye, then.'));
  const change = aside(src, 'Hello.', 'c1aaaaaaaaaaaaaa', 'Which hello?');
  assert.deepEqual(reviews.receive({ copy: id, base: live.base, changes: [change] }, send.token, { now: NOW }), { path: 'story.maria.md', copy: id, asides: 1, answers: 0 });
  let branch = fs.readFileSync(file, 'utf8');
  assert.match(branch, /^Hello\.\n~m \[ \] Which hello\?\n\nGoodbye, then\.$/m, 'under its line, the writer\'s edit kept');
  assert.equal(reviews.receive({ copy: id, base: live.base, changes: [change] }, send.token, { now: NOW }).asides, 0, 'sent again, written once');
  branch = fs.readFileSync(file, 'utf8');
  assert.equal(branch.match(/Which hello/g).length, 1);
  // A second, as a reply in her thread, from the page drawn again.
  const { html: next } = await reviews.livePage(id, { send: 'x', writer: 'Josh', now: NOW });
  const reply = { ...aside(sourceOf(next), '~m [ ] Which hello?', 'c2aaaaaaaaaaaaaa', 'The first.'), reply: true };
  reply.line = sourceOf(next).split('\n').indexOf('Hello.');
  reviews.receive({ copy: id, base: copyOf(next).live.base, changes: [reply] }, send.token, { now: NOW });
  assert.match(fs.readFileSync(file, 'utf8'), /~m \[ \] Which hello\?\n~~m The first\./);
  assert.throws(() => reviews.receive({ copy: id, base: 'f'.repeat(12), changes: [aside(src, 'Hello.', 'c3aaaaaaaaaaaaaa', 'Hm.')] }, send.token, { now: NOW }), /a text this reader doesn't know/);
  assert.throws(() => reviews.receive({ copy: id, base: live.base, changes: [aside(src, 'Hello.', 'c4aaaaaaaaaaaaaa', 'Hm.')] }, 'x'.repeat(43), { now: NOW }), /no review of that copy with that token/);
  assert.throws(() => reviews.receive({ copy: id, base: live.base, changes: [aside(src, 'Hello.', 'c5aaaaaaaaaaaaaa', 'Hm.')] }, send.token, { now: Date.parse('2026-11-25T00:00:01') }), /isn't live any more/);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('live-until: 2026-11-24\n', 'live-until: 2026-11-24\nopen-until: 2026-11-23 06:00\n'));
  assert.throws(() => reviews.receive({ copy: id, base: live.base, changes: [aside(src, 'Hello.', 'c6aaaaaaaaaaaaaa', 'Hm.')] }, send.token, { now: NOW }), /closed for asides/);
  const closed = await reviews.livePage(id, { send: 'x', writer: 'Josh', now: NOW });
  assert.equal(copyOf(closed.html).live.closed, true, 'drawn as a record');
});

/** A request to 127.0.0.1:`port` as addressed to `host`. */
function request(port, { host = '127.0.0.1', method = 'GET', url = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `${host}:${port}`, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function serve(dir, opts = {}) {
  const made = createServer({ root: dir, now: () => NOW, writer: 'Josh', ...opts });
  await new Promise((r) => made.server.listen(0, '127.0.0.1', r));
  after(() => made.server.close());
  return made.server.address().port;
}
const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('the server lists a live branch, gives its link as a reviewer reaches it, serves it at /r/<id>, and takes its asides by the same door', async () => {
  const { dir, file } = folder();
  const port = await serve(dir, { allowHosts: ['mac.tail.ts.net'] });
  const tree = JSON.parse((await request(port, { url: '/api/tree' })).text);
  assert.deepEqual(tree.files.find((f) => f.path === 'story.maria.md').live, { until: '2026-11-24', at: new Date(2026, 10, 25).getTime(), live: true, why: null });
  assert.equal(tree.files.find((f) => f.path === 'story.md').live, undefined);
  const link = JSON.parse((await request(port, { url: '/api/live-link', ...json({ path: 'story.maria.md' }) })).text);
  assert.match(link.url, new RegExp(`^http://mac\\.tail\\.ts\\.net:${port}/r/[A-Za-z0-9_-]{22}$`));
  assert.equal(link.local, false);
  const at = new URL(link.url).pathname;
  const page = await request(port, { host: 'mac.tail.ts.net', url: at });
  assert.equal(page.status, 200);
  assert.equal(page.headers['cache-control'], 'no-store');
  const copy = copyOf(page.text);
  assert.equal(copy.send.url, `http://mac.tail.ts.net:${port}/api/send-back`, 'back to the name it was reached by');
  const sent = await request(port, {
    host: 'mac.tail.ts.net', method: 'POST', url: '/api/send-back', headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ copy: copy.copy, token: copy.send.token, base: copy.live.base, changes: [aside(sourceOf(page.text), 'Goodbye.', 'd1aaaaaaaaaaaaaa', 'Too soon.')] }),
  });
  assert.equal(sent.status, 200, sent.text);
  assert.match(fs.readFileSync(file, 'utf8'), /^Goodbye\.\n~m \[ \] Too soon\.$/m);
  assert.equal((await request(port, { url: '/r/AAAAAAAAAAAAAAAAAAAAAA' })).status, 404);
  assert.equal((await request(port, { method: 'POST', url: at })).status, 405);
  assert.equal((await request(port, { host: 'elsewhere.example', url: at })).status, 403, 'a name reader doesn\'t answer to');
  await request(port, { url: '/api/trash', ...json({ path: 'story.maria.md' }) });
  assert.equal((await request(port, { url: at })).status, 404, 'trashed, gone');
});

test('on this machine alone, the link says so; a reviewer\'s name reaches the live page too, and nothing else', async () => {
  const { dir } = folder();
  const local = await serve(dir);
  const link = JSON.parse((await request(local, { url: '/api/live-link', ...json({ path: 'story.maria.md' }) })).text);
  assert.equal(link.local, true);
  assert.match(link.url, new RegExp(`^http://127\\.0\\.0\\.1:${local}/r/`));
  const port = await serve(dir, { reviewHosts: ['reviewer.example'] });
  const viaReviewer = JSON.parse((await request(port, { url: '/api/live-link', ...json({ path: 'story.maria.md' }) })).text);
  assert.equal(viaReviewer.url, `http://reviewer.example:${port}${new URL(link.url).pathname}`, 'the same address, at the reviewer\'s name');
  const page = await request(port, { host: 'reviewer.example', url: new URL(link.url).pathname });
  assert.equal(page.status, 200);
  assert.equal(copyOf(page.text).send.url, `http://reviewer.example:${port}/api/send-back`);
  assert.equal((await request(port, { host: 'reviewer.example', url: '/api/tree' })).status, 403);
});

/** The live page `html` opened in a browser, as at `url`, with `storage` kept already and `fetch` as given. */
async function openPage(html, { storage = {}, fetch } = {}) {
  const { page, settle } = await import('./dom.js');
  const vm = await import('node:vm');
  const window = page(html, { url: 'http://mac.tail.ts.net:8734/r/x' });
  for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);
  window.fetch = fetch;
  for (const s of window.document.querySelectorAll('script:not([type])')) vm.runInContext(s.textContent, window);
  const settled = async () => {
    for (let i = 0; i < 10; i++) await settle();
    await new Promise((r) => setTimeout(r, 10));
    for (let i = 0; i < 10; i++) await settle();
  };
  await settled();
  const { document } = window;
  const $ = (sel) => document.querySelector(sel);
  const click = (node) => node.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  const lineOf = (text) => [...document.querySelectorAll('.gm-speaker [data-line]')].filter((e) => e.textContent.trim() === text).at(-1);
  const write = async (text, at) => {
    // After Write the keyboard stays on the +, which then won't follow the pointer (gh-320's open point 8).
    document.activeElement?.blur?.();
    lineOf(at).dispatchEvent(new window.PointerEvent('pointermove', { bubbles: true, clientY: 0 }));
    click($('.gm-compose-add'));
    const form = $('div.gm-composer');
    assert.ok(form, 'the composer is open');
    form.querySelector('textarea').value = text;
    form.querySelector('button.gm-compose-write').click();
    await settled();
  };
  const kept = () => Object.fromEntries(Object.keys(window.localStorage).map((k) => [k, window.localStorage.getItem(k)]));
  return { window, $, write, kept, settled, said: () => $('.rv-said').textContent };
}

test('the live page sends each aside as it is written, keeps one it couldn\'t send, and sends it later, from a newer page too', async () => {
  const { file, reviews } = folder();
  const { id } = reviews.liveLink('story.maria.md', { writer: 'Josh', now: NOW });
  const draw = async () => (await reviews.livePage(id, { send: 'http://mac.tail.ts.net:8734/api/send-back', writer: 'Josh', now: NOW })).html;
  let down = false;
  const posted = [];
  // The reader, reached in process; or not reached at all.
  const fetch = async (url, init) => {
    if (down) throw new TypeError('Failed to fetch');
    const body = JSON.parse(init.body);
    posted.push(body);
    try {
      return new Response(JSON.stringify(reviews.receive(body, body.token, { now: NOW })), { status: 200 });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), { status: err.status ?? 422 });
    }
  };
  const p = await openPage(await draw(), { fetch });
  assert.equal(p.$('.rv-send').hidden, true, 'nothing to send back by hand');
  assert.match(p.said(), /^Reviewing as Maria\. Write an aside beside any line\.$/);
  await p.write('Which hello?', 'Hello.');
  assert.equal(posted.length, 1);
  assert.equal(posted[0].changes.length, 1);
  assert.match(fs.readFileSync(file, 'utf8'), /^~m \[ \] Which hello\?$/m, 'in the branch already');
  assert.match(p.said(), /^Reviewing as Maria\. 1 aside sent\.$/);

  down = true;
  await p.write('Too soon.', 'Goodbye.');
  assert.match(p.said(), /couldn’t be reached.*kept here/);
  assert.equal(p.$('.rv-send').hidden, false);
  assert.equal(p.$('.rv-send').textContent, 'Send again');
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /Too soon/);

  // The writer replies meanwhile; the page is opened again, drawn from the branch as it is now.
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('~m [ ] Which hello?', '~m [ ] Which hello?\n~~# The first one.'));
  down = false;
  const again = await openPage(await draw(), { fetch, storage: p.kept() });
  assert.match(fs.readFileSync(file, 'utf8'), /^Goodbye\.\n~m \[ \] Too soon\.$/m, 'the one kept, sent with the text it was written on');
  assert.ok([...again.window.document.querySelectorAll('.gm-aside-cell')].some((c) => /The first one\./.test(c.textContent)), 'the writer\'s reply shows');
  assert.match(again.said(), /^Reviewing as Maria\. 1 aside sent\.$/, 'hers on the page it was drawn with');
  await p.window.happyDOM.abort();
  await again.window.happyDOM.abort();
});

test('past its open-until, the live page is a record: no composer', async () => {
  const { reviews } = folder('mode: commenting\nlive-until: 2026-11-24\nopen-until: 2026-11-23 06:00\n');
  const { id } = reviews.liveLink('story.maria.md', { writer: 'Josh', now: NOW });
  const { html } = await reviews.livePage(id, { send: 'x', writer: 'Josh', now: NOW });
  const p = await openPage(html, { fetch: async () => { throw new Error('nothing to send'); } });
  assert.match(p.said(), /closed for asides/);
  assert.equal(p.$('.gm-compose-add'), null);
  await p.window.happyDOM.abort();
});
