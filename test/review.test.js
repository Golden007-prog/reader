/**
 * Review copies (#68): a document sent as one HTML file that takes a
 * reviewer's asides, and the review sent back, checked and brought in as
 * `story.<reviewer>.md`.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createContent } from '../src/content.js';
import { createReviews, importReview, slug } from '../src/review.js';
import { createServer } from '../src/server.js';
import { writeAside, readAsides } from 'reader/asides';
import { page, settle } from './dom.js';

const STORY = `---
title: A story
topic c: Coherence
---

The dog ran down the lane.
It was a fast dog, and a lazy one.
~ Is this too much?

\`\`\`haskell
main = putStrLn "hi"
\`\`\`

<!-- a note to myself: cut the ending -->

The end.
`;
const LINES = STORY.split('\n');
// A line of the copy as it was sent, one more than the story's past its
// front matter, where its reviewer is declared.
const at = (start) => LINES.findIndex((l) => l.startsWith(start)) + 1;

let root;
let content;
let reviews;
before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-review-'));
  fs.writeFileSync(path.join(root, 'story.md'), STORY);
  content = createContent(root);
  reviews = createReviews(content, { today: () => '2026-11-23' });
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

// One copy, issued once, for the tests that only read it.
let issued;
const copyOf = async () => (issued ??= await reviews.issue('story.md', { reviewer: 'Maria' }));

/**
 * The review copy as a browser opens it: its own scripts run, in order, and
 * nothing else; `storage` is what that browser kept of it. `downloads`
 * gets each file Send back saves.
 */
async function open(html, { storage = {} } = {}) {
  const window = page(html, { url: 'file:///Users/maria/Downloads/story.review.html' });
  for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);
  const downloads = [];
  window.URL.createObjectURL = (blob) => {
    downloads.push(blob);
    return 'blob:review';
  };
  const scripts = [...window.document.querySelectorAll('script:not([type])')];
  for (const s of scripts) vm.runInContext(s.textContent, window);
  for (let i = 0; i < 10; i++) await settle();
  const { document } = window;
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];
  const click = (node) => node.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  const line = (n) => $$(`.gm-speaker [data-line="${n}"]`).at(-1);
  const write = async (text, { topics = [] } = {}) => {
    const form = $('div.gm-composer');
    assert.ok(form, 'the composer is open');
    const area = form.querySelector('textarea');
    // Each topic taken from the `#` list, by its name (gh-327).
    for (const t of topics) {
      const { name } = JSON.parse($('.gm-compose-key').dataset.key).topics.find((x) => x.alias === t);
      area.value = `#${name}`;
      area.setSelectionRange(area.value.length, area.value.length);
      area.dispatchEvent(new window.Event('input', { bubbles: true }));
      click([...form.querySelectorAll('.gm-compose-list [role="option"]')].find((o) => o.textContent === name));
    }
    area.value = text;
    form.querySelector('button.gm-compose-write').click();
    for (let i = 0; i < 5; i++) await settle();
    await new Promise((r) => setTimeout(r, 10));
  };
  const beside = (n) => {
    line(n).dispatchEvent(new window.PointerEvent('pointermove', { bubbles: true, clientY: 0 }));
    click($('.gm-compose-add'));
  };
  const kept = () => Object.fromEntries(Object.keys(window.localStorage).map((k) => [k, window.localStorage.getItem(k)]));
  return { window, document, $, $$, click, line, beside, write, downloads, kept };
}

test('a review copy is the sent copy, kept as story.sent-<date>.md with the reviewer declared, and story.md as it was', async () => {
  const { sent, alias, name, html } = await copyOf();
  assert.equal(sent, 'story.sent-2026-11-23.md');
  assert.equal(name, 'story.review.html');
  assert.equal(fs.readFileSync(path.join(root, 'story.md'), 'utf8'), STORY);
  const kept = fs.readFileSync(path.join(root, sent), 'utf8');
  assert.match(kept, new RegExp(`^reviewer ${alias}: Maria$`, 'm'));
  assert.equal(kept.split('\n').length, LINES.length + 1, 'one line more: the reviewer');
  assert.match(html, /<title>A story<\/title>/);
  // The writer's comments aren't sent.
  assert.doesNotMatch(html, /cut the ending/);
});

test('a reviewer named in the front matter already is the one the copy is for, and the sent copy is the document as it is', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-review-'));
  fs.writeFileSync(path.join(dir, 'post.md'), '---\nreviewer m: Maria\n---\n\nHello.\n');
  const r = createReviews(createContent(dir), { today: () => '2026-11-23' });
  assert.deepEqual(r.reviewers('post.md'), [{ alias: 'm', name: 'Maria' }]);
  // As they're declared, whatever the case it's typed in.
  const one = await r.issue('post.md', { reviewer: 'maria' });
  assert.equal(one.alias, 'm');
  assert.equal(fs.readFileSync(path.join(dir, one.sent), 'utf8'), '---\nreviewer m: Maria\n---\n\nHello.\n');
  // Sent again the same day, as it was: the same sent copy, a copy of its own.
  const two = await r.issue('post.md', { reviewer: 'Maria' });
  assert.equal(two.sent, one.sent);
  assert.notEqual(two.copy, one.copy);
  // Another reviewer the same day: another sent copy.
  assert.equal((await r.issue('post.md', { reviewer: 'Sam' })).sent, 'post.sent-2026-11-23-2.md');
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the copy's policy runs only its own scripts and reaches nothing", async () => {
  const { html } = await copyOf();
  const csp = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)[1].replace(/&#39;/g, "'");
  const directives = Object.fromEntries(csp.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));
  assert.deepEqual(directives['default-src'], ["'none'"]);
  assert.deepEqual(directives['img-src'], ['data:']);
  assert.equal(directives['connect-src'], undefined, 'no network');
  const hashes = directives['script-src'];
  assert.ok(hashes.every((h) => /^'sha256-[A-Za-z0-9+/=]+'$/.test(h)), 'only hashes');
  // Every script it runs is one the policy names, and loads nothing.
  const window = page(html);
  const scripts = [...window.document.querySelectorAll('script:not([type="application/json"])')];
  assert.ok(scripts.length >= 3);
  for (const s of scripts) {
    assert.equal(s.getAttribute('src'), null);
    assert.ok(hashes.includes(`'sha256-${crypto.createHash('sha256').update(s.textContent).digest('base64')}'`));
  }
});

test('the copy takes asides through the composer, as the reviewer, and keeps them across a reload', async () => {
  const { html, alias, copy } = await copyOf();
  const p = await open(html);
  assert.equal(p.window.Preview.alone, true);
  assert.match(p.$('.rv-bar').textContent, /Reviewing as Maria/);
  const dog = at('The dog ran');
  p.beside(dog);
  assert.match(p.$('.gm-compose-head').textContent, /as Maria/);
  await p.write('Which lane?', { topics: ['c'] });
  assert.equal(p.$('div.gm-composer'), null, 'written, it closes');
  // Drawn in the margin, in Maria's voice, about Coherence.
  const cell = p.$$('.gm-aside-cell').find((c) => /Which lane\?/.test(c.textContent));
  assert.ok(cell, 'the aside is on the page');
  assert.match(cell.outerHTML, new RegExp(`data-by="${alias}"|Maria`));
  const kept = JSON.parse(p.kept()[`reader-review:${copy}`]);
  assert.equal(kept.changes.length, 1);
  assert.deepEqual({ ...kept.changes[0], id: 'x' }, { kind: 'aside', id: 'x', line: dog, lineText: 'The dog ran down the lane.', alias, topics: ['c'], reply: false, text: 'Which lane?' });

  // Reloaded: what this browser kept is drawn again.
  const again = await open(html, { storage: p.kept() });
  assert.ok(again.$$('.gm-aside-cell').some((c) => /Which lane\?/.test(c.textContent)));
});

test('the copy takes a reply, to the writer\'s aside and to the reviewer\'s own, and an aside about words', async () => {
  const { html } = await copyOf();
  const p = await open(html);
  const fast = at('It was a fast dog');
  // A reply to the writer's own aside.
  p.click(p.$(`.gm-aside-cell[data-thread="${at('~ Is this')}"] .gm-reply-add`) ?? p.$('.gm-reply-add'));
  await p.write('A little, yes.');
  // An aside about words in a line, selected.
  const el = p.line(fast);
  const text = el.firstChild.nodeType === 3 ? el.firstChild : el.querySelector('*').firstChild;
  const range = p.document.createRange();
  const from = text.textContent.indexOf('lazy');
  range.setStart(text, from);
  range.setEnd(text, from + 4);
  p.window.getSelection().removeAllRanges();
  p.window.getSelection().addRange(range);
  p.document.dispatchEvent(new p.window.Event('selectionchange'));
  p.click(p.$('.gm-compose-add'));
  assert.match(p.$('.gm-compose-head').textContent, /About “lazy”/);
  await p.write('Lazy how?');
  // And a reply to that one, the reviewer's own.
  const own = p.$$('.gm-aside-cell[data-thread]').find((c) => /Lazy how\?/.test(c.textContent));
  p.click(own.querySelector('.gm-reply-add'));
  await p.write('Never mind.');

  const changes = JSON.parse(Object.values(p.kept())[0]).changes;
  assert.deepEqual(changes.map((c) => [c.line, c.reply, c.words ?? null, c.text]), [
    [at('~ Is this'), true, null, 'A little, yes.'],
    [fast, false, 'lazy', 'Lazy how?'],
    [fast, true, null, 'Never mind.'],
  ]);
  // Brought in, they're where the page drew them.
  const copy = reviews.find(issued.copy);
  const { src } = importReview(() => copy, { copy: issued.copy, changes });
  const read = readAsides(src);
  const writers = read.find((a) => a.text === 'Is this too much?');
  assert.deepEqual(writers.replies.map((r) => r.text), ['A little, yes.']);
  const lazy = read.find((a) => a.text === 'Lazy how?');
  assert.equal(lazy.select.text, 'lazy');
  assert.deepEqual(lazy.replies.map((r) => r.text), ['Never mind.']);
});

test('the copy refuses, in the composer, an aside it couldn\'t send back', async () => {
  const { html } = await copyOf();
  const p = await open(html);
  p.beside(at('The end.'));
  await p.write('Two\nlines');
  assert.ok(p.$('div.gm-composer'), 'still open');
  assert.match(p.$('.gm-compose-error').textContent, /more than one line/);
  p.$('div.gm-composer textarea').value = 'See <b>this</b>';
  p.$('button.gm-compose-write').click();
  for (let i = 0; i < 5; i++) await settle();
    await new Promise((r) => setTimeout(r, 10));
  assert.match(p.$('.gm-compose-error').textContent, /HTML/);
});

test('Send back downloads story.<reviewer>.review: the copy\'s id and its aside changes, never the document', async () => {
  const { html, copy } = await copyOf();
  const p = await open(html);
  p.beside(at('The end.'));
  await p.write('Strong ending.');
  const sendBack = p.$('.rv-send');
  assert.equal(sendBack.textContent, 'Send back');
  const saved = [];
  p.window.HTMLAnchorElement.prototype.click = function click() { saved.push(this.download); };
  sendBack.click();
  assert.deepEqual(saved, ['story.maria.review']);
  const review = JSON.parse(await p.downloads[0].text());
  assert.deepEqual(Object.keys(review), ['copy', 'changes']);
  assert.equal(review.copy, copy);
  assert.ok(review.changes.length >= 1 && review.changes.every((c) => c.kind === 'aside'));
  const said = JSON.stringify(review);
  for (const words of ['The dog ran down the lane. It was', 'putStrLn', 'title: A story', 'Is this too much?']) assert.ok(!said.includes(words), words);
  assert.match(p.$('.rv-said').textContent, /story\.maria\.review/);

  // Sent again with nothing new: all of it again. With something new: only that.
  p.beside(at('It was a fast dog'));
  await p.write('Fast is good.');
  sendBack.click();
  const second = JSON.parse(await p.downloads[1].text());
  assert.deepEqual(second.changes.map((c) => c.text), ['Fast is good.']);
  // What it says for a while after, said; the page closed.
  await p.window.happyDOM.abort();
});

test('importing a review writes story.<reviewer>.md from the sent copy through writeAside, and nothing into story.md', async () => {
  const { copy, sent, alias } = await copyOf();
  const line = at('The dog ran');
  const change = { kind: 'aside', id: 'c1', line, lineText: 'The dog ran down the lane.', alias, topics: [], text: 'Which dog?' };
  const out = reviews.import({ copy, changes: [change] });
  assert.deepEqual(out, { path: 'story.maria.md', copy, changes: 1 });
  const sentText = fs.readFileSync(path.join(root, sent), 'utf8');
  assert.equal(fs.readFileSync(path.join(root, 'story.maria.md'), 'utf8'), writeAside(sentText, { line, alias, box: true, text: 'Which dog?' }));
  assert.equal(fs.readFileSync(path.join(root, 'story.md'), 'utf8'), STORY);
  assert.equal(fs.readFileSync(path.join(root, sent), 'utf8'), sentText, 'the sent copy as it was');
});

test('a change sent again with the same id replaces the first, and the rest stay', async () => {
  const { copy, alias } = await copyOf();
  const base = { kind: 'aside', alias, topics: [], lineText: '' };
  reviews.import({ copy, changes: [{ ...base, id: 'r1', line: at('It was a fast'), text: 'First thought.' }, { ...base, id: 'r2', line: at('The end.'), text: 'Good end.' }] });
  const out = reviews.import({ copy, changes: [{ ...base, id: 'r1', line: at('It was a fast'), text: 'Second thought.' }] });
  const text = fs.readFileSync(path.join(root, out.path), 'utf8');
  assert.doesNotMatch(text, /First thought/);
  assert.match(text, /Second thought/);
  assert.match(text, /Good end/);
  assert.equal(readAsides(text).filter((a) => a.text === 'Second thought.').length, 1);
});

test('a reviewed file changed since its review came in is left as it is', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-review-'));
  fs.writeFileSync(path.join(dir, 'post.md'), 'Hello.\n\nBye.\n');
  const r = createReviews(createContent(dir), { today: () => '2026-11-23' });
  const { copy, alias } = await r.issue('post.md', { reviewer: 'Sam' });
  const change = (id, line = 4) => ({ kind: 'aside', id, line, alias, text: 'Hi.' });
  assert.equal(r.import({ copy, changes: [change('a')] }).path, 'post.sam.md');
  fs.appendFileSync(path.join(dir, 'post.sam.md'), '\nMine.\n');
  fs.utimesSync(path.join(dir, 'post.sam.md'), new Date(), new Date(Date.now() + 5000));
  assert.throws(() => r.import({ copy, changes: [change('b', 6)] }), /changed since/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('importReview refuses, naming the change: an unknown copy or kind, an anchor an aside can\'t have, another\'s alias, an undeclared topic, and text it can\'t take', async () => {
  const { copy, alias } = await copyOf();
  const ok = { kind: 'aside', id: 'bad1', line: at('The dog ran'), lineText: '', alias, topics: [], text: 'Fine.' };
  const refused = (changes, pattern, review = { copy, changes }) => assert.throws(() => importReview(reviews.find, review), (err) => {
    assert.equal(err.status, 422);
    assert.match(err.message, pattern);
    return true;
  });
  refused([], /wasn't sent from here/, { copy: 'A'.repeat(22), changes: [] });
  refused([], /names the copy/, { copy: '../../etc', changes: [] });
  refused([{ ...ok, kind: 'box', checked: true }], /^Change bad1: .*kind reader doesn't know: "box"/);
  for (const [line, why] of [[1, /front matter/], [4, /front matter/], [at('main = '), /fenced code/], [at('<!-- a note'), /comment/], [at('The dog ran') - 1, /blank/], [at('~ Is this'), /aside's own/], [999, /doesn't have/]]) {
    refused([{ ...ok, line }], new RegExp(`^Change bad1: .*${why.source}`));
  }
  refused([{ ...ok, alias: 'c' }], /^Change bad1: it's signed "c", not as the reviewer/);
  refused([{ ...ok, alias: '' }], /^Change bad1: it's signed "", not as the reviewer/);
  refused([{ ...ok, topics: ['z'] }], /^Change bad1: Not a topic the front matter declares: "z"/);
  for (const [text, why] of [
    ['two\nlines', /more than one line/],
    ['a\u0007bell', /control character/],
    ['x'.repeat(2001), /longer than 2000/],
    ['see <img src=x onerror=alert(1)>', /HTML/],
    ['[click](javascript:alert(1))', /links to a script/],
    ['[click]( JaVa&#115;cript:alert(1))', /links to a script/],
    ['![pixel](https://tracker.example/p.gif)', /image/],
    ['   ', /says nothing/],
  ]) refused([{ ...ok, text }], new RegExp(`^Change bad1: .*${why.source}`));
  // One bad change refuses the review: nothing is written.
  const before = fs.existsSync(path.join(root, 'story.maria.md')) ? fs.readFileSync(path.join(root, 'story.maria.md'), 'utf8') : null;
  assert.throws(() => reviews.import({ copy, changes: [{ ...ok, id: 'good' }, { ...ok, alias: 'c' }] }), /^Error: Change bad1|Change bad1/);
  assert.equal(fs.existsSync(path.join(root, 'story.maria.md')) ? fs.readFileSync(path.join(root, 'story.maria.md'), 'utf8') : null, before);
});

test('importReview refuses a copy that\'s closed, or whose sent copy is gone or changed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-review-'));
  fs.writeFileSync(path.join(dir, 'post.md'), 'Hello.\n');
  const r = createReviews(createContent(dir), { today: () => '2026-11-23' });
  const { copy, sent, alias } = await r.issue('post.md', { reviewer: 'Sam' });
  const review = { copy, changes: [{ kind: 'aside', id: 'a', line: 4, alias, text: 'Hi.' }] };
  fs.appendFileSync(path.join(dir, sent), 'More.\n');
  assert.throws(() => r.import(review), /has changed since it was sent/);
  fs.rmSync(path.join(dir, sent));
  assert.throws(() => r.import(review), /isn't there any more/);
  r.close(copy);
  assert.throws(() => r.import(review), /been closed/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a reviewer\'s name, in a file\'s', () => {
  assert.equal(slug('Maria'), 'maria');
  assert.equal(slug('María José'), 'maria-jose');
  assert.equal(slug('../..'), 'reviewer');
});

test('the server sends a review copy and brings a review in, refusing one it can\'t take with 422', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-review-'));
  fs.writeFileSync(path.join(dir, 'story.md'), '---\nreviewer m: Maria\n---\n\nHello.\n');
  const { server } = createServer({ root: dir, now: () => Date.parse('2026-11-23T12:00:00') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const json = (method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.deepEqual(await (await fetch(`${base}/api/review-copy?path=story.md`)).json(), { reviewers: [{ alias: 'm', name: 'Maria' }], copies: [] });
    const res = await json('POST', '/api/review-copy', { path: 'story.md', reviewer: 'Maria' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /filename="story\.review\.html"/);
    assert.equal(decodeURIComponent(res.headers.get('x-reader-sent')), 'story.sent-2026-11-23.md');
    const html = await res.text();
    const { copy } = JSON.parse(/window\.ReviewCopy = (\{.*?\});\n/s.exec(html)[1]);
    const changes = [{ kind: 'aside', id: 'a', line: 4, lineText: 'Hello.', alias: 'm', topics: [], text: 'Hi back.' }];
    const done = await json('POST', '/api/review', { review: { copy, changes } });
    assert.deepEqual(await done.json(), { path: 'story.maria.md', copy, changes: 1 });
    assert.match(fs.readFileSync(path.join(dir, 'story.maria.md'), 'utf8'), /^~m \[ \] Hi back\.$/m);
    const no = await json('POST', '/api/review', { review: { copy, changes: [{ ...changes[0], alias: 'x' }] } });
    assert.equal(no.status, 422);
    assert.match((await no.json()).error, /^Change a: /);
    assert.equal((await json('POST', '/api/review-copy', { path: 'story.md' })).status, 400);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
