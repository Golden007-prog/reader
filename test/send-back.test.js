/**
 * A review sent back to reader with a POST (#69): the review copy of a
 * reader served beyond this machine POSTs its changes to an endpoint of its
 * own, with a token made for that copy, and falls back to the download when
 * it can't; the endpoint takes nothing else, and a reviewer's name for
 * reader reaches nothing else.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createServer, listenFrames, reviewHostsOf } from '../src/server.js';
import { page, settle } from './dom.js';

const STORY = '---\nreviewer m: Maria\n---\n\nHello.\n\nGoodbye.\n';
const REVIEWER = 'reviewer.example';
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

/** A reader on a folder with story.md in it, listening; `opts` as createServer takes them. */
async function serve(opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-send-'));
  dirs.push(root);
  fs.writeFileSync(path.join(root, 'story.md'), STORY);
  const made = createServer({ root, now: () => Date.parse('2026-11-23T12:00:00'), writer: 'Josh', ...opts });
  await new Promise((r) => made.server.listen(0, '127.0.0.1', r));
  const port = made.server.address().port;
  const framePort = await listenFrames(made);
  after(() => made.server.close());
  return { root, port, framePort, made };
}

/** A request to 127.0.0.1:`port` as addressed to `host`, the way a browser sends it. */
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

/** A review copy of story.md for Maria, issued by the writer at `host`: its page and what's in it. */
async function issue(port, host = '127.0.0.1') {
  const res = await request(port, { host, method: 'POST', url: '/api/review-copy', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: 'story.md', reviewer: 'Maria' }) });
  assert.equal(res.status, 200, res.text);
  const copy = JSON.parse(/window\.ReviewCopy = (\{.*?\});\n/s.exec(res.text)[1]);
  const csp = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(res.text)[1].replace(/&#39;/g, "'");
  const policy = Object.fromEntries(csp.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));
  return { html: res.text, copy, policy };
}

const aside = (id, text = 'Hi back.', line = 4) => ({ kind: 'aside', id, line, lineText: 'Hello.', alias: 'm', topics: [], text });

/** A review POSTed to the endpoint, as the copy's page sends it: text/plain, from a page opened from a file. */
function sendBack(port, review, { host = REVIEWER, type = 'text/plain;charset=UTF-8', body } = {}) {
  return request(port, {
    host,
    method: 'POST',
    url: '/api/send-back',
    headers: { 'Content-Type': type, Origin: 'null', 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty' },
    body: body ?? JSON.stringify(review),
  });
}

/** The copy's page as the reviewer opens it, its asides kept already, with `fetch` as given. */
async function open(html, copy, changes, fetch) {
  const window = page(html, { url: 'file:///Users/maria/Downloads/story.review.html' });
  window.localStorage.setItem(`reader-review:${copy.copy}`, JSON.stringify({ changes, sent: [] }));
  const downloads = [];
  window.URL.createObjectURL = (blob) => {
    downloads.push(blob);
    return 'blob:review';
  };
  window.HTMLAnchorElement.prototype.click = function click() {};
  window.fetch = fetch;
  for (const s of window.document.querySelectorAll('script:not([type])')) vm.runInContext(s.textContent, window);
  for (let i = 0; i < 10; i++) await settle();
  const said = () => window.document.querySelector('.rv-said').textContent;
  const press = async () => {
    window.document.querySelector('.rv-send').click();
    for (let i = 0; i < 10; i++) await settle();
    await new Promise((r) => setTimeout(r, 20));
  };
  return { window, downloads, said, press };
}

test('a copy issued on this machine alone sends nothing anywhere; one served beyond it names where, and its policy reaches only that', async () => {
  const local = await serve();
  const alone = await issue(local.port);
  assert.equal(alone.copy.send, undefined);
  assert.equal(alone.policy['connect-src'], undefined);

  // At a reviewer's name for reader, with a token of the copy's own.
  const { port, root } = await serve({ reviewHosts: [REVIEWER] });
  const { copy, policy } = await issue(port);
  assert.equal(copy.send.url, `http://${REVIEWER}:${port}/api/send-back`);
  assert.match(copy.send.token, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(policy['connect-src'], [copy.send.url]);
  assert.deepEqual(policy['default-src'], ["'none'"]);
  // Kept only by its hash.
  const record = fs.readFileSync(path.join(root, '.reader', 'reviews', `${copy.copy}.json`), 'utf8');
  assert.ok(!record.includes(copy.send.token));
  assert.match(JSON.parse(record).tokenHash, /^[0-9a-f]{64}$/);
  // Another copy, another token.
  assert.notEqual((await issue(port)).copy.send.token, copy.send.token);

  // Or the name the writer has it by, beyond this machine; or the first other it answers to.
  const nas = await serve({ allowHosts: ['my-nas'] });
  assert.equal((await issue(nas.port, 'my-nas')).copy.send.url, `http://my-nas:${nas.port}/api/send-back`);
  assert.equal((await issue(nas.port)).copy.send.url, `http://my-nas:${nas.port}/api/send-back`);
  // An origin in front of reader, as given.
  const proxied = await serve({ reviewHosts: ['https://Review.Example.org'] });
  assert.equal((await issue(proxied.port)).copy.send.url, 'https://review.example.org/api/send-back');
});

test('Send back POSTs the changes not sent yet, as text/plain, and the review lands as story.<reviewer>.md through importReview', async () => {
  const { port, root } = await serve({ reviewHosts: [REVIEWER] });
  const { html, copy } = await issue(port);
  const posted = [];
  // The browser's fetch, to the reader at the reviewer's name for it.
  const fetch = async (url, init) => {
    posted.push({ url, init });
    assert.equal(url, copy.send.url);
    const res = await sendBack(port, null, { type: init.headers['Content-Type'], body: init.body });
    return new Response(res.text, { status: res.status, headers: { 'Content-Type': res.headers['content-type'] } });
  };
  const p = await open(html, copy, [aside('a1')], fetch);
  await p.press();
  assert.equal(posted.length, 1);
  assert.equal(posted[0].init.method, 'POST');
  assert.match(posted[0].init.headers['Content-Type'], /^text\/plain/);
  assert.equal(posted[0].init.credentials, 'omit');
  const sent = JSON.parse(posted[0].init.body);
  assert.deepEqual(Object.keys(sent), ['copy', 'token', 'changes']);
  assert.equal(sent.token, copy.send.token);
  assert.deepEqual(p.downloads, [], 'nothing to download');
  assert.match(p.said(), /^Sent 1 aside back to the writer’s reader\./);
  const reviewed = fs.readFileSync(path.join(root, 'story.maria.md'), 'utf8');
  assert.match(reviewed, /^Hello\.\n~m \[ \] Hi back\.$/m);
  assert.equal(fs.readFileSync(path.join(root, 'story.md'), 'utf8'), STORY, 'story.md as it was');

  // The tree says it came, for the writer's row.
  const tree = JSON.parse((await request(port, { url: '/api/tree' })).text);
  assert.ok(tree.files.find((f) => f.path === 'story.maria.md').arrived);
  assert.equal(tree.files.find((f) => f.path === 'story.md').arrived, undefined);
  await p.window.happyDOM.abort();
});

test('when the POST can\'t connect, or isn\'t taken, Send back downloads the .review file and says which happened', async () => {
  const { port } = await serve({ reviewHosts: [REVIEWER] });
  const { html, copy } = await issue(port);
  const offline = await open(html, copy, [aside('a1')], async () => {
    throw new TypeError('Failed to fetch');
  });
  await offline.press();
  assert.equal(offline.downloads.length, 1);
  const saved = JSON.parse(await offline.downloads[0].text());
  assert.deepEqual(Object.keys(saved), ['copy', 'changes'], 'no token in the file');
  assert.match(offline.said(), /couldn’t be reached from here, so 1 aside is saved as story\.maria\.review instead/);
  await offline.window.happyDOM.abort();

  const refused = await open(html, copy, [aside('a1')], async () => new Response(JSON.stringify({ error: 'The writer has closed this copy: it takes no more reviews' }), { status: 403 }));
  await refused.press();
  assert.equal(refused.downloads.length, 1);
  assert.match(refused.said(), /didn’t take them \(The writer has closed this copy: it takes no more reviews\), so 1 aside is saved as story\.maria\.review/);
  await refused.window.happyDOM.abort();
});

test('the endpoint takes a review of a copy still open with that copy\'s token, in rounds by id, and refuses a wrong or revoked token', async () => {
  const { port, root } = await serve({ reviewHosts: [REVIEWER] });
  const { copy } = await issue(port);
  const other = (await issue(port)).copy;
  const { token } = copy.send;
  const ok = await sendBack(port, { copy: copy.copy, token, changes: [aside('a1')] });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.headers['access-control-allow-origin'], '*');
  assert.deepEqual(JSON.parse(ok.text), { copy: copy.copy, changes: 1 });
  // A second round: one replaced by its id, one more.
  const again = await sendBack(port, { copy: copy.copy, token, changes: [aside('a1', 'Hi again.'), aside('a2', 'Bye.', 6)] });
  assert.deepEqual(JSON.parse(again.text), { copy: copy.copy, changes: 2 });
  const reviewed = fs.readFileSync(path.join(root, 'story.maria.md'), 'utf8');
  assert.match(reviewed, /^~m \[ \] Hi again\.$/m);
  assert.doesNotMatch(reviewed, /Hi back/);

  const refusedWith = async (review, status, message) => {
    const before = fs.readFileSync(path.join(root, 'story.maria.md'), 'utf8');
    const res = await sendBack(port, review);
    assert.equal(res.status, status, res.text);
    assert.equal(res.headers['access-control-allow-origin'], '*', 'its refusal read by the page');
    if (message) assert.match(JSON.parse(res.text).error, message);
    assert.equal(fs.readFileSync(path.join(root, 'story.maria.md'), 'utf8'), before, 'nothing written');
  };
  const NOT = /takes no review of that copy with that token/;
  await refusedWith({ copy: copy.copy, token: token.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')), changes: [aside('x')] }, 403, NOT);
  await refusedWith({ copy: copy.copy, token: other.send.token, changes: [aside('x')] }, 403, NOT);
  await refusedWith({ copy: other.copy, token, changes: [aside('x')] }, 403, NOT);
  await refusedWith({ copy: copy.copy, token: 'short', changes: [aside('x')] }, 403, NOT);
  await refusedWith({ copy: 'A'.repeat(22), token, changes: [aside('x')] }, 403, NOT);
  await refusedWith({ copy: copy.copy, changes: [aside('x')] }, 400);
  await refusedWith({ copy: copy.copy, token, changes: [{ ...aside('x'), alias: 'z' }] }, 422, /^Change x: /);

  // Closed by the writer, from the app: revoked, by POST and by file alike.
  const closed = await request(port, { method: 'POST', url: '/api/review-copy/close', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ copy: copy.copy }) });
  assert.deepEqual(JSON.parse(closed.text), { copy: copy.copy, open: false });
  await refusedWith({ copy: copy.copy, token, changes: [aside('a3')] }, 403, /closed this copy/);
  const byFile = await request(port, { method: 'POST', url: '/api/review', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ review: { copy: copy.copy, changes: [aside('a3')] } }) });
  assert.equal(byFile.status, 422);
  // And it's gone from the copies still open.
  const { copies } = JSON.parse((await request(port, { url: '/api/review-copy?path=story.md' })).text);
  assert.deepEqual(copies.map((c) => c.copy), [other.copy]);
  assert.equal(copies[0].sends, true);
});

test('the endpoint refuses an oversized body, too many changes, another content type or method, and too many sends', async () => {
  const { port } = await serve({ reviewHosts: [REVIEWER] });
  const { copy } = await issue(port);
  const { token } = copy.send;
  const big = await sendBack(port, null, { body: JSON.stringify({ copy: copy.copy, token, changes: [aside('a', 'x'.repeat(1024 * 1024))] }) });
  assert.equal(big.status, 413);
  const many = await sendBack(port, { copy: copy.copy, token, changes: Array.from({ length: 501 }, (_, i) => aside(`c${i}`)) });
  assert.equal(many.status, 422);
  assert.match(JSON.parse(many.text).error, /500 changes at most/);
  assert.equal((await sendBack(port, { copy: copy.copy, token, changes: [] }, { type: 'application/json' })).status, 415);
  assert.equal((await sendBack(port, { copy: copy.copy, token, changes: [] }, { type: 'application/x-www-form-urlencoded' })).status, 415);
  assert.equal((await request(port, { host: REVIEWER, url: '/api/send-back' })).status, 405);

  // So many a token at a time: ten in ten minutes, the one refused above among them.
  for (let i = 0; i < 9; i++) assert.equal((await sendBack(port, { copy: copy.copy, token, changes: [aside('a1')] })).status, 200);
  const limited = await sendBack(port, { copy: copy.copy, token, changes: [aside('a1')] });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers['retry-after']) > 0);
  assert.equal(limited.headers['access-control-allow-origin'], '*');
  // Another copy's token isn't held up by it.
  const other = (await issue(port)).copy;
  assert.equal((await sendBack(port, { copy: other.copy, token: other.send.token, changes: [aside('b1')] })).status, 200);
});

test('the endpoint refuses too many sends from one address, whatever their tokens', async () => {
  const { port } = await serve({ reviewHosts: [REVIEWER] });
  const { copy } = await issue(port);
  for (let i = 0; i < 30; i++) {
    const res = await sendBack(port, { copy: copy.copy, token: `${'x'.repeat(42)}${i % 10}`, changes: [] });
    assert.equal(res.status, 403);
  }
  // Now even the right one, from there.
  assert.equal((await sendBack(port, { copy: copy.copy, token: copy.send.token, changes: [aside('a1')] })).status, 429);
});

test('CORS is open for the endpoint only, a reviewer\'s name reaches only it, and the app\'s own names reach all as before', async () => {
  const { port, framePort } = await serve({ reviewHosts: [REVIEWER], allowHosts: ['my-nas'] });
  const { copy } = await issue(port);
  const json = { 'Content-Type': 'application/json' };
  // At the reviewer's name, nothing but the endpoint: not the app, its API, the files, nor the frames.
  const refusals = [
    { url: '/' },
    { url: '/index.html' },
    { url: '/api/info' },
    { url: '/api/tree' },
    { url: '/api/file?path=story.md' },
    { url: '/content/story.md' },
    { url: '/api/review-copy?path=story.md' },
    { url: '/api/send-back/' },
    { url: '/api/send-back/../tree' },
    { url: '/api/send-backs' },
    { method: 'PUT', url: '/api/file', headers: json, body: JSON.stringify({ path: 'story.md', text: 'gone' }) },
    { method: 'POST', url: '/api/review', headers: json, body: JSON.stringify({ review: { copy: copy.copy, changes: [aside('a1')] } }) },
    { method: 'POST', url: '/api/review-copy/close', headers: json, body: JSON.stringify({ copy: copy.copy }) },
    { method: 'OPTIONS', url: '/api/file' },
  ];
  for (const r of refusals) {
    const res = await request(port, { host: REVIEWER, ...r });
    assert.equal(res.status, 403, `${r.method ?? 'GET'} ${r.url}`);
    assert.equal(res.text, 'forbidden host');
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  }
  assert.equal((await request(framePort, { host: REVIEWER, url: '/preview.html' })).status, 403, 'nor the frames');
  assert.equal((await request(port, { host: 'elsewhere.example', url: '/api/send-back', method: 'POST' })).status, 403, 'nor a name not given');

  // The app's own names reach the API as before, which still answers no other origin.
  for (const host of ['127.0.0.1', 'my-nas']) {
    const tree = await request(port, { host, url: '/api/tree' });
    assert.equal(tree.status, 200);
    assert.equal(tree.headers['access-control-allow-origin'], undefined);
  }
  const crossSite = { Origin: 'null', 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty' };
  const foreign = await request(port, { host: 'my-nas', method: 'POST', url: '/api/review', headers: { ...json, ...crossSite }, body: JSON.stringify({ review: { copy: copy.copy, changes: [] } }) });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers['access-control-allow-origin'], undefined);
  const plain = await request(port, { method: 'POST', url: '/api/review', headers: { 'Content-Type': 'text/plain' }, body: '{}' });
  assert.equal(plain.status, 415, 'the rest of the API takes JSON only, as before');
  const preflight = await request(port, { method: 'OPTIONS', url: '/api/review', headers: { Origin: 'null', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(preflight.status, 405);
  assert.equal(preflight.headers['access-control-allow-origin'], undefined);
  // The endpoint answers one, for a browser that asks, as for a device on the reviewer's network.
  const asked = await request(port, { host: REVIEWER, method: 'OPTIONS', url: '/api/send-back', headers: { Origin: 'null', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Private-Network': 'true' } });
  assert.equal(asked.status, 204);
  assert.equal(asked.headers['access-control-allow-origin'], '*');
  assert.equal(asked.headers['access-control-allow-private-network'], 'true');
  assert.equal(asked.headers['access-control-allow-headers'], undefined, 'nothing but a simple request');
});

test('a reviewer\'s name is a name or an origin, and never one reader answers to in full', () => {
  assert.deepEqual(reviewHostsOf(['Review.Example']), [{ name: 'review.example', origin: undefined }]);
  assert.deepEqual(reviewHostsOf(['https://review.example:8443']), [{ name: 'review.example', origin: 'https://review.example:8443' }]);
  for (const bad of ['localhost', '127.0.0.1', '[::1]', 'http://localhost:8734', 'ftp://review.example', 'https://review.example/path', 'https://u:p@review.example', 'a b', 'https://']) {
    assert.throws(() => reviewHostsOf([bad]), TypeError, bad);
  }
  assert.throws(() => reviewHostsOf(['my-nas'], new Set(['127.0.0.1', 'my-nas'])), /answers to in full/);
  assert.throws(() => createServer({ root: os.tmpdir(), allowHosts: ['my-nas'], reviewHosts: ['MY-NAS'] }), /answers to in full/);
});
