/**
 * Review copies (gh-68): a branch in `mode:
 * commenting` exported as one HTML file that takes a reviewer's asides,
 * sent back once as a new copy of itself, and imported into the branch,
 * then merged into its main version.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createContent } from '../src/content.js';
import { createReviews, slug, reviewerFor } from '../src/review.js';
import { mergeInto } from '../src/merge.js';
import { createServer } from '../src/server.js';
import { readAsides } from 'reader/asides';
import { page, settle } from './dom.js';

const MAIN = `---
title: A story
topic c: Coherence
reviewer m: Maria
reviewer #: Josh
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
// The branch: the main version, for commenting, with instructions only for it.
const STORY = MAIN.replace('reviewer #: Josh\n', 'reviewer #: Josh\nmode: commenting\nbranch-of: story.md@HASH\n').replace('The end.\n', 'The end.\n\n::: unmerged\nRead it once, then mark what drags.\n:::\n');
const LINES = () => fs.readFileSync(path.join(root, 'story.draft.md'), 'utf8').split('\n');
/** A line of the branch, by how it starts. */
const at = (start) => LINES().findIndex((l) => l.startsWith(start));

let root;
let reviews;
/** A folder with story.md, and its branch for Maria to comment on, as branching makes it. */
function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-review-'));
  fs.writeFileSync(path.join(dir, 'story.md'), MAIN);
  const c = createContent(dir);
  c.branch('story.md', 'story.draft.md');
  const made = fs.readFileSync(path.join(dir, 'story.draft.md'), 'utf8');
  const hash = /branch-of: story\.md@(\w+)/.exec(made)[1];
  fs.writeFileSync(path.join(dir, 'story.draft.md'), STORY.replace('HASH', hash));
  return { dir, content: c, reviews: createReviews(c) };
}
before(() => {
  ({ dir: root, reviews } = folder());
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

// One copy, exported once, for the tests that only read it.
let issued;
const copyOf = async () => (issued ??= await reviews.exportCopy('story.draft.md', { writer: 'Josh' }));

/**
 * The review copy as a browser opens it: its own scripts run, in order, and
 * nothing else; `storage` is what that browser kept of it. `downloads`
 * gets each file Send back saves.
 */
async function open(html, { storage = {} } = {}) {
  const window = page(html, { url: 'file:///Users/maria/Downloads/story.draft.review.html' });
  for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);
  const downloads = [];
  const names = [];
  window.URL.createObjectURL = (blob) => {
    downloads.push(blob);
    return 'blob:review';
  };
  window.HTMLAnchorElement.prototype.click = function click() { names.push(this.download); };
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
  const send = async () => {
    $('.rv-send').click();
    for (let i = 0; i < 10; i++) await settle();
  };
  return { window, document, $, $$, click, line, beside, write, downloads, names, kept, send };
}

test('only a branch in mode: commenting with a reviewer besides the writer is exported as a review copy', async () => {
  const { dir, content: c, reviews: r } = folder();
  await assert.rejects(r.exportCopy('story.md', { writer: 'Josh' }), /isn't in mode: commenting/);
  fs.writeFileSync(path.join(dir, 'alone.md'), '---\nreviewer #: Josh\nmode: commenting\n---\n\nHi.\n');
  await assert.rejects(r.exportCopy('alone.md', { writer: 'Josh' }), /declares no reviewer but you/);
  const { name, html, copy } = await r.exportCopy('story.draft.md', { writer: 'Josh' });
  assert.equal(name, 'story.draft.review.html');
  assert.deepEqual(JSON.parse(/window\.ReviewCopy = (\{.*?\});\n/s.exec(html)[1]).reviewers, [{ alias: 'm', name: 'Maria' }]);
  // What it carried is kept, to compare what comes back with; nothing's written but the record.
  const record = JSON.parse(fs.readFileSync(path.join(c.reviewsRoot, `${copy}.json`), 'utf8'));
  assert.equal(record.file, 'story.draft.md');
  assert.equal(record.exported, fs.readFileSync(path.join(dir, 'story.draft.md'), 'utf8').replace('<!-- a note to myself: cut the ending -->', ''));
  assert.match(html, /<title>A story<\/title>/);
  // The writer's comments aren't sent.
  assert.doesNotMatch(html, /cut the ending/);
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
  const window = page(html);
  const scripts = [...window.document.querySelectorAll('script:not([type="application/json"])')];
  assert.ok(scripts.length >= 3);
  for (const s of scripts) {
    assert.equal(s.getAttribute('src'), null);
    assert.ok(hashes.includes(`'sha256-${crypto.createHash('sha256').update(s.textContent).digest('base64')}'`));
  }
});

test('the copy takes asides through the composer, as its one reviewer, keeps them across a reload, and ticks no box', async () => {
  const { html, copy } = await copyOf();
  const p = await open(html);
  assert.equal(p.window.Preview.alone, true);
  assert.match(p.$('.rv-bar').textContent, /Reviewing as Maria/);
  const dog = at('The dog ran');
  p.beside(dog);
  assert.match(p.$('.gm-compose-head').textContent, /as Maria/);
  await p.write('Which lane?', { topics: ['c'] });
  const cell = p.$$('.gm-aside-cell').find((c) => /Which lane\?/.test(c.textContent));
  assert.ok(cell, 'the aside is on the page');
  // A thread is the writer's to resolve.
  const box = cell.querySelector('button.gm-resolve');
  assert.ok(box?.disabled, 'its box is there, and can\'t be ticked');
  const kept = JSON.parse(p.kept()[`reader-review:${copy}`]);
  assert.equal(kept.who, 'm');
  assert.deepEqual({ ...kept.changes[0], id: 'x' }, { kind: 'aside', id: 'x', line: dog, lineText: 'The dog ran down the lane.', alias: 'm', topics: ['c'], reply: false, text: 'Which lane?' });
  const again = await open(html, { storage: p.kept() });
  assert.ok(again.$$('.gm-aside-cell').some((c) => /Which lane\?/.test(c.textContent)));
});

test('with several reviewers and no convention to say which, the copy asks once who is reviewing, and remembers', async () => {
  const { dir, reviews: r } = folder();
  // Two added to the branch, and its name, draft, is neither's.
  const text = fs.readFileSync(path.join(dir, 'story.draft.md'), 'utf8').replace('reviewer m: Maria\n', 'reviewer m: Maria\nreviewer t: Theo\nreviewer a: Ana\n');
  fs.writeFileSync(path.join(dir, 'story.draft.md'), text);
  const { html } = await r.exportCopy('story.draft.md', { writer: 'Josh' });
  const p = await open(html);
  assert.match(p.$('.rv-said').textContent, /Who’s reviewing\?/);
  assert.equal(p.$('.rv-send').hidden, true);
  assert.equal(p.$('.gm-compose-add'), null, 'no composer yet');
  p.click(p.$$('.rv-who').find((b) => b.textContent === 'Theo'));
  for (let i = 0; i < 5; i++) await settle();
  assert.match(p.$('.rv-said').textContent, /Reviewing as Theo/);
  const again = await open(html, { storage: p.kept() });
  assert.match(again.$('.rv-said').textContent, /Reviewing as Theo/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the copy refuses, in the composer, an aside it couldn\'t send back', async () => {
  const { html } = await copyOf();
  const p = await open(html);
  p.beside(at('The end.'));
  await p.write('See <b>this</b>');
  assert.ok(p.$('div.gm-composer'), 'still open');
  assert.match(p.$('.gm-compose-error').textContent, /HTML/);
});

/** Maria's review, written in the copy and sent back as a new copy: its page, and the HTML saved. */
async function reviewed(html) {
  const p = await open(html);
  p.beside(at('The dog ran'));
  await p.write('Which lane?');
  const writers = p.$$('.gm-aside-cell[data-thread]').find((c) => /Is this too much\?/.test(c.textContent));
  p.click(writers.querySelector('.gm-reply-add'));
  await p.write('A little, yes.');
  await p.send();
  return { p, saved: await p.downloads[0].text() };
}

test('Send back, with nowhere to send, saves a new copy with the asides written into its source, once', async () => {
  const { html, copy } = await copyOf();
  const { p, saved } = await reviewed(html);
  assert.deepEqual(p.names, ['story.draft.maria.review.html']);
  const carried = JSON.parse(/<script type="application\/json" id="reader-source">([\s\S]*?)<\/script>/.exec(saved)[1]);
  assert.equal(carried.version, copy);
  assert.equal(carried.back.alias, 'm');
  const read = readAsides(carried.src);
  assert.ok(read.some((a) => a.text === 'Which lane?' && a.by.who.alias === 'm' && a.box && !a.box.checked));
  assert.deepEqual(read.find((a) => a.text === 'Is this too much?').replies.map((r) => r.text), ['A little, yes.']);
  // Done: no more to send, here or on a reload.
  assert.equal(p.$('.rv-send').disabled, true);
  assert.equal(p.$('.rv-send').textContent, 'Sent');
  await assert.rejects(Promise.resolve().then(() => {
    p.beside(at('The end.'));
    if (!p.$('div.gm-composer')) throw new Error('no composer');
  }));
  const reload = await open(html, { storage: p.kept() });
  assert.equal(reload.$('.rv-send').disabled, true);
  assert.equal(reload.$('.gm-compose-add'), null);

  // The saved copy opens as it was sent back: its asides drawn, nothing more to write or send.
  const opened = await open(saved);
  assert.match(opened.$('.rv-said').textContent, /^Reviewed by Maria, sent back on /);
  assert.ok(opened.$$('.gm-aside-cell').some((c) => /Which lane\?/.test(c.textContent)));
  assert.equal(opened.$('.rv-send').disabled, true);
  assert.equal(opened.$('.gm-compose-add'), null);
  await p.window.happyDOM.abort();
});

test('importing the saved copy puts only Maria\'s asides into the branch, under their lines, though the writer has worked in it since', async () => {
  const { dir, reviews: r } = folder();
  const { html } = await r.exportCopy('story.draft.md', { writer: 'Josh' });
  const { saved } = await reviewed(html);
  // The writer, meanwhile: a line added at the top, and one changed that no aside is under.
  const file = path.join(dir, 'story.draft.md');
  const before = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, before.replace('The dog ran down the lane.', 'It rained.\n\nThe dog ran down the lane.').replace('The end.', 'The very end.'));
  const out = r.importCopy(saved);
  assert.equal(out.path, 'story.draft.md');
  assert.equal(out.asides, 1);
  const now = fs.readFileSync(file, 'utf8');
  assert.match(now, /^It rained\.\n\nThe dog ran down the lane\.\n~m \[ \] Which lane\?\nIt was a fast dog/m);
  assert.match(now, /^~ Is this too much\?\n~~m A little, yes\.$/m);
  assert.match(now, /^The very end\.$/m);
  assert.equal(fs.readFileSync(path.join(dir, 'story.md'), 'utf8'), MAIN, 'the main version as it was');
  // Once.
  assert.throws(() => r.importCopy(saved), /a copy comes back once/);
  // The tree marks the branch's row.
  assert.ok(r.arrivals().has('story.draft.md'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('import refuses what isn\'t a review copy sent back, or one that changes more than asides', async () => {
  const { dir, reviews: r } = folder();
  const { html } = await r.exportCopy('story.draft.md', { writer: 'Josh' });
  const { saved } = await reviewed(html);
  assert.throws(() => r.importCopy('<p>hi</p>'), /isn't a review copy/);
  assert.throws(() => r.importCopy(html), /hasn't been reviewed/);
  const carried = (f) => saved.replace(/(<script type="application\/json" id="reader-source">)([\s\S]*?)(<\/script>)/, (m, a, json, b) => `${a}${JSON.stringify(f(JSON.parse(json)))}${b}`);
  const refusedFor = (f, why) => assert.throws(() => r.importCopy(carried(f)), why);
  refusedFor((s) => ({ ...s, src: s.src.replace('The dog ran down', 'The cat ran down') }), /changes the copy's own text/);
  refusedFor((s) => ({ ...s, src: s.src.replace('~m [ ] Which lane?', '~m [x] Which lane?') }), /ticks a box, which is the writer's to tick/);
  refusedFor((s) => ({ ...s, src: s.src.replace('~m [ ] Which lane?', '~m [ ] Which lane?\nAnd a line of mine.') }), /isn't an aside of Maria's/);
  refusedFor((s) => ({ ...s, src: s.src.replace('~m [ ] Which lane?', '~# [ ] Which lane?') }), /isn't Maria's/);
  refusedFor((s) => ({ ...s, src: s.src.replace('~m [ ] Which lane?', '~m [ ] See ![x](data:image/png;base64,AA)') }), /image/);
  refusedFor((s) => ({ ...s, back: { ...s.back, alias: '#' } }), /reviewed as someone it wasn't sent to/);
  refusedFor((s) => ({ ...s, version: 'A'.repeat(22) }), /wasn't sent from this reader/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a branch merges into its main version without what was only for it, and goes to the trash; a review after is refused', async () => {
  const { dir, content: c, reviews: r } = folder();
  const { html } = await r.exportCopy('story.draft.md', { writer: 'Josh' });
  const { saved } = await reviewed(html);
  const file = path.join(dir, 'story.draft.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('The end.', 'The end, for now.'));
  const out = mergeInto(c, 'story.draft.md');
  r.merged('story.draft.md');
  assert.equal(out.path, 'story.md');
  assert.equal(fs.existsSync(file), false, 'the branch is in the trash');
  assert.ok(fs.existsSync(path.join(c.trashRoot, out.trash)));
  const main = fs.readFileSync(path.join(dir, 'story.md'), 'utf8');
  assert.equal(main, MAIN.replace('The end.', 'The end, for now.'), 'its edits, without its keys or its unmerged block');
  assert.throws(() => r.importCopy(saved), /was merged on \d{4}-\d\d-\d\d/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a branch whose main version has changed since is merged with it, line by line', () => {
  const { dir, content: c } = folder();
  const file = path.join(dir, 'story.draft.md');
  fs.writeFileSync(path.join(dir, 'story.md'), MAIN.replace('down the lane.', 'down the long lane.'));
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('The end.', 'The end, for now.'));
  mergeInto(c, 'story.draft.md');
  assert.equal(fs.readFileSync(path.join(dir, 'story.md'), 'utf8'), MAIN.replace('down the lane.', 'down the long lane.').replace('The end.', 'The end, for now.'), 'both changes, without the branch\'s keys or its unmerged block');
  assert.equal(fs.existsSync(file), false, 'the branch is in the trash');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a branch that changed the same line as its main version since is not merged yet, and stays', () => {
  const { dir, content: c } = folder();
  const file = path.join(dir, 'story.draft.md');
  fs.writeFileSync(path.join(dir, 'story.md'), MAIN.replace('The end.', 'The end, at last.'));
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('The end.', 'The end, for now.'));
  assert.throws(() => mergeInto(c, 'story.draft.md'), /both changed line \d+ of story\.md/);
  assert.throws(() => mergeInto(c, 'story.md'), /doesn't say what it's a branch of/);
  assert.ok(fs.existsSync(path.join(dir, 'story.draft.md')));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a reviewer\'s name in a file\'s, without accents or spaces', () => {
  assert.equal(slug('José Ortiz'), 'jose-ortiz');
  assert.equal(slug('  '), 'reviewer');
});

test('the server exports a branch for commenting as a review copy, imports it back, and merges it', async () => {
  const { dir } = folder();
  const { server } = createServer({ root: dir, writer: 'Josh' });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const res = await post('/api/export', { path: 'story.draft.md' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /filename="story\.draft\.review\.html"/);
    const { saved } = await reviewed(await res.text());
    const plain = await post('/api/export', { path: 'story.md' });
    assert.match(plain.headers.get('content-disposition'), /filename="story\.html"/, 'the main version, as before');
    const no = await post('/api/import', { html: '<p>no</p>' });
    assert.equal(no.status, 422);
    const back = await post('/api/import', { html: saved });
    assert.equal(back.status, 200, await back.clone().text());
    assert.deepEqual(await back.json(), { path: 'story.draft.md', copy: JSON.parse(/"version":"([^"]+)"/.exec(saved) ? `"${/"version":"([^"]+)"/.exec(saved)[1]}"` : '""'), asides: 1, answers: 0 });
    const merged = await post('/api/merge', { path: 'story.draft.md' });
    assert.equal(merged.status, 200, await merged.clone().text());
    assert.match(fs.readFileSync(path.join(dir, 'story.md'), 'utf8'), /^~m \[ \] Which lane\?$/m);
    const late = await post('/api/import', { html: saved });
    assert.match((await late.json()).error, /merged on/);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a branch is for the reviewer it is named for, else the one it added, else the only one; several, and the page asks', () => {
  const people = [{ alias: 'd', name: 'Drew' }, { alias: 'j', name: 'Jared' }, { alias: 'k', name: 'Jack Ortiz' }, { alias: 'é', name: 'José' }];
  assert.equal(reviewerFor('part-1.jack.md', people)?.name, 'Jack Ortiz', 'by first name');
  assert.equal(reviewerFor('part-1.jack-ortiz.md', people)?.name, 'Jack Ortiz', 'by whole name');
  assert.equal(reviewerFor('verse/part-1.jose.md', people)?.name, 'José', 'without accents');
  assert.equal(reviewerFor('part-1.try-this.md', people, people.slice(0, 2))?.alias, undefined, 'two added: none');
  assert.equal(reviewerFor('part-1.try-this.md', people, people.slice(0, 3))?.name, 'José', 'the one added');
  assert.equal(reviewerFor('part-1.try-this.md', people.slice(1, 2))?.name, 'Jared', 'the only one');
  assert.equal(reviewerFor('part-1.try-this.md', people), null, 'several, none named or added');
  assert.equal(reviewerFor('part-1.md', people), null, 'a main version has no name to go by');
});

test('a copy of a branch that added one reviewer is theirs, with nothing to ask', async () => {
  const { dir, reviews: r } = folder();
  const text = fs.readFileSync(path.join(dir, 'story.draft.md'), 'utf8').replace('reviewer m: Maria\n', 'reviewer m: Maria\nreviewer t: Theo\n');
  fs.writeFileSync(path.join(dir, 'story.draft.md'), text);
  const { html } = await r.exportCopy('story.draft.md', { writer: 'Josh' });
  const p = await open(html);
  assert.match(p.$('.rv-said').textContent, /Reviewing as Theo/);
  assert.equal(p.$('.rv-pick').hidden, true, 'no one to pick');
});
