/**
 * A reviewer's answers on a branch in `mode: commenting` (gh-337): its
 * boxes, choices, fields, blanks and dates filled in on a review copy, sent
 * back or imported, and on a live page, the last answer to a line winning;
 * and never the copy's own text, nor a thread's box.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createContent } from '../src/content.js';
import { createReviews } from '../src/review.js';
import { cleared, answerable, answerRefused, checkAnswer } from '../src/answers.js';
import { render } from '../src/render.js';
import { page, settle, preview } from './dom.js';

const NOW = Date.parse('2026-11-23T12:00:00');
const FORM = `---
title: A walkthrough
reviewer #: Josh
reviewer m: Maria
---

@ Your name:
@ Walked through on: date:[]
@ Questions or changes:::

- [ ] The opening says what we do.
- ( ) Yes
- ( ) No, because [@ why]

## [ ] The about page

I'd sign it [@ when].
~ Is this too much?

\`\`\`
- [ ] not a box
\`\`\`
`;
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

/** A folder with the form, and its branch for Maria with `keys` added, as branching makes it. */
function folder(keys = 'mode: commenting\n') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-answers-'));
  dirs.push(dir);
  fs.writeFileSync(path.join(dir, 'walk.md'), FORM);
  const content = createContent(dir);
  content.branch('walk.md', 'walk.maria.md');
  const file = path.join(dir, 'walk.maria.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('reviewer m: Maria\n', `reviewer m: Maria\n${keys}`));
  return { dir, file, content, reviews: createReviews(content) };
}
const lineOf = (text, start) => text.split('\n').findIndex((l) => l.startsWith(start));
const copyOf = (html) => JSON.parse(/window\.ReviewCopy = (\{.*?\});\n/s.exec(html)[1]);
const sourceOf = (html) => JSON.parse(/<script type="application\/json" id="reader-source">([\s\S]*?)<\/script>/.exec(html)[1]).src;
/** An answer to the line of `src` starting `start`, as the page sends it. */
function answer(src, start, text, id, kind = 'box') {
  const line = lineOf(src, start);
  return { kind, id, line, lineText: src.split('\n')[line], alias: 'm', text };
}

test('a line is answered when only what is filled in on it changes, each feature clearing its own', () => {
  assert.equal(cleared('- [x] Done.'), '- [ ] Done.');
  assert.equal(cleared('- (x) Yes'), '- ( ) Yes');
  assert.equal(cleared('## [X] The about page'), '## [ ] The about page');
  assert.equal(cleared('@ Your name: Maria'), '@ Your name:');
  assert.equal(cleared('@ Age: number:12[]'), '@ Age: number:[]');
  assert.equal(cleared('@ Session: ( ) Sat (x) Sun'), '@ Session: ( ) Sat ( ) Sun');
  assert.equal(cleared('@ Walked through on: date:2026-12-01[]'), '@ Walked through on: date:[]');
  assert.equal(cleared('I\'d sign it [@ when: tomorrow].'), 'I\'d sign it [@ when].');
  assert.equal(cleared('- (x) No, because [@ why: it isn\'t]'), '- ( ) No, because [@ why]');
  assert.equal(cleared('Plain words.'), 'Plain words.');

  assert.equal(answerRefused('- [ ] The opening says what we do.', '- [x] The opening says what we do.'), null);
  assert.equal(answerRefused('@ Your name:', '@ Your name: Maria'), null);
  assert.equal(answerRefused('- [x] Done.', '- [ ] Done.'), null, 'unticked');
  assert.match(answerRefused('- [ ] The opening says what we do.', '- [x] The opening says what we did.'), /changes the copy's own text/);
  assert.match(answerRefused('@ Your name:', '@ Your name: <b>Maria</b>'), /HTML/);
  assert.match(answerRefused('@ Your name:', '@ Your name: ![me](data:image/png;base64,AA)'), /image/);
  assert.match(answerRefused('@ Your name:', '@ Your name: [me](javascript:alert(1))'), /script/);
  assert.match(answerRefused('@ Your name:', '@ Your name: a\nb'), /more than one line/);
  assert.match(answerRefused('~m [ ] Which lane?', '~m [x] Which lane?'), /writer's to tick/);
});

test('only the lines drawn with something to fill in can be answered: not code, not an aside', () => {
  const lines = answerable(FORM);
  const at = (start) => lineOf(FORM, start);
  for (const start of ['@ Your name:', '@ Walked through on:', '@ Questions', '- [ ] The opening', '- ( ) Yes', '- ( ) No', '## [ ] The about', 'I\'d sign it']) {
    assert.ok(lines.has(at(start)), start);
  }
  assert.ok(!lines.has(at('- [ ] not a box')), 'a box in code is text');
  assert.ok(!lines.has(at('~ Is this')), 'an aside');
  assert.ok(!lines.has(at('title:')));
  const no = (change) => assert.throws(() => checkAnswer(change, { sent: FORM, alias: 'm', lines }), /./);
  no({ ...answer(FORM, '- [ ] not a box', '- [x] not a box', 'a1'), line: at('- [ ] not a box') });
  no({ ...answer(FORM, '@ Your name:', '@ Your name: M', 'a2'), alias: '#' });
  no({ ...answer(FORM, '@ Your name:', '@ Your name: M', 'a3'), kind: 'puzzle' });
  no({ ...answer(FORM, '@ Your name:', '@ Your name: M', 'a4'), lineText: '@ Their name:' });
  assert.equal(checkAnswer(answer(FORM, '@ Your name:', '@ Your name: Maria', 'a5', 'field'), { sent: FORM, alias: 'm', lines }).text, '@ Your name: Maria');
});

/** The copy as a browser opens it, its own scripts run; `downloads` gets each file Send back saves. */
async function open(html) {
  const window = page(html, { url: 'file:///Users/maria/Downloads/walk.maria.review.html' });
  const downloads = [];
  window.URL.createObjectURL = (blob) => {
    downloads.push(blob);
    return 'blob:review';
  };
  window.HTMLAnchorElement.prototype.click = () => {};
  for (const s of window.document.querySelectorAll('script:not([type])')) vm.runInContext(s.textContent, window);
  const settled = async () => {
    for (let i = 0; i < 10; i++) await settle();
    await new Promise((r) => setTimeout(r, 10));
  };
  await settled();
  const { document } = window;
  const $ = (sel) => document.querySelector(sel);
  /** The page's own edit of the line starting `start`, as a field or a calendar writes it. */
  const edit = async (start, now) => {
    const src = window.Preview.source ?? '';
    const n = lineOf(src, start);
    window.Preview.edit([{ from: n, to: n + 1, before: [src.split('\n')[n]], after: [now] }], { drawn: true });
    await settled();
  };
  const tick = async (start) => {
    const n = lineOf(window.Preview.source, start);
    $(`input[data-line="${n}"]`).click();
    await settled();
  };
  const kept = () => JSON.parse(window.localStorage.getItem(`reader-review:${copyOf(html).copy}`));
  return { window, document, $, edit, tick, kept, downloads, settled };
}

test('on a copy, the form is filled in and kept, one answer to a line, and the copy\'s text and a thread\'s box can\'t change', async () => {
  const { reviews } = folder();
  const { html } = await reviews.exportCopy('walk.maria.md', { writer: 'Josh' });
  const p = await open(html);
  assert.match(p.$('.rv-said').textContent, /Fill it in, or write an aside/);
  await p.tick('- [ ] The opening');
  await p.tick('- ( ) Yes');
  await p.edit('@ Your name:', '@ Your name: Maria');
  await p.edit('@ Your name:', '@ Your name: Maria P.');
  const kept = p.kept().changes;
  assert.deepEqual(kept.map((c) => [c.kind, c.text]), [
    ['box', '- [x] The opening says what we do.'],
    ['box', '- (x) Yes'],
    ['field', '@ Your name: Maria P.'],
  ]);
  assert.match(p.$('.rv-said').textContent, /3 answers/);
  assert.ok(p.$('input[data-line][data-on="- [x] The opening says what we do."]')?.checked, 'drawn ticked');
  // Not its text.
  await p.edit('- [x] The opening', '- [x] The opening says what we did.');
  assert.match(p.$('.rv-said').textContent, /changes the copy's own text/);
  assert.equal(p.kept().changes.length, 3);
  assert.match(p.window.Preview.source, /^- \[x\] The opening says what we do\.$/m, 'put back');
  // Unticked again, as sent: no answer to send.
  await p.tick('- [x] The opening');
  assert.deepEqual(p.kept().changes.map((c) => c.text), ['- (x) Yes', '@ Your name: Maria P.']);
  await p.window.happyDOM.abort();
});

test('Send back saves the copy with its answers and asides, and Import puts both into the branch, though the writer has worked in it since', async () => {
  const { file, reviews } = folder();
  const { html } = await reviews.exportCopy('walk.maria.md', { writer: 'Josh' });
  const p = await open(html);
  await p.tick('- [ ] The opening');
  await p.edit('@ Walked through on:', '@ Walked through on: date:2026-12-01[]');
  await p.edit('I\'d sign it', 'I\'d sign it [@ when: today].');
  p.$('.rv-send').click();
  await p.settled();
  const saved = await p.downloads[0].text();
  // The writer, meanwhile: a line added above, and the about page renamed.
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('@ Your name:', 'Thanks for this.\n\n@ Your name:').replace('## [ ] The about page', '## [ ] The About page'));
  const out = reviews.importCopy(saved);
  assert.deepEqual([out.asides, out.answers], [0, 3]);
  const now = fs.readFileSync(file, 'utf8');
  assert.match(now, /^Thanks for this\.\n\n@ Your name:\n@ Walked through on: date:2026-12-01\[\]$/m);
  assert.match(now, /^- \[x\] The opening says what we do\.$/m);
  assert.match(now, /^I'd sign it \[@ when: today\]\.$/m);
  assert.match(now, /^## \[ \] The About page$/m, 'the writer\'s edit kept');
  assert.equal(fs.readFileSync(path.join(path.dirname(file), 'walk.md'), 'utf8'), FORM, 'the main version as it was');
  await p.window.happyDOM.abort();
});

test('import refuses an answer that changes the copy\'s text, or a line whose text the writer has changed since', async () => {
  const { file, reviews } = folder();
  const { html } = await reviews.exportCopy('walk.maria.md', { writer: 'Josh' });
  const p = await open(html);
  await p.tick('- [ ] The opening');
  p.$('.rv-send').click();
  await p.settled();
  const saved = await p.downloads[0].text();
  const carried = (f) => saved.replace(/(<script type="application\/json" id="reader-source">)([\s\S]*?)(<\/script>)/, (m, a, json, b) => `${a}${JSON.stringify(f(JSON.parse(json)))}${b}`);
  assert.throws(() => reviews.importCopy(carried((s) => ({ ...s, src: s.src.replace('- [x] The opening says what we do.', '- [x] The opening says what we did.') }))), /changes the copy's own text/);
  assert.throws(() => reviews.importCopy(carried((s) => ({ ...s, src: s.src.replace('- [ ] not a box', '- [x] not a box') }))), /changes the copy's own text/, 'a box in code is text');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('The opening says what we do.', 'The opening says who we are.'));
  assert.throws(() => reviews.importCopy(saved), /has changed in the branch since the copy was sent/);
  await p.window.happyDOM.abort();
});

test('a review POSTed back carries its answers beside its asides, each checked', async () => {
  const { file, reviews } = folder();
  const { html } = await reviews.exportCopy('walk.maria.md', { writer: 'Josh', send: 'https://reader.example/api/send-back' });
  const { copy, send } = copyOf(html);
  const src = sourceOf(html);
  const thread = { kind: 'aside', id: 's1', line: lineOf(src, '- ( ) No'), lineText: '- ( ) No, because [@ why]', alias: 'm', topics: [], text: 'Which no?' };
  assert.throws(() => reviews.receive({ copy, changes: [answer(src, '- ( ) No', '- (x) Yes, because [@ why]', 'b0')] }, send.token), /changes the copy's own text/);
  const out = reviews.receive({ copy, changes: [answer(src, '- ( ) No', '- (x) No, because [@ why: it isn\'t ready]', 'b1'), thread] }, send.token);
  assert.deepEqual([out.asides, out.answers], [1, 1]);
  assert.match(fs.readFileSync(file, 'utf8'), /^- \(x\) No, because \[@ why: it isn't ready\]\n~m \[ \] Which no\?$/m, 'the answer, and the aside under it');
});

test('a live page takes each answer as it\'s made, the last to answer a line having it, and the writer\'s text still the writer\'s', async () => {
  const { file, reviews } = folder('mode: commenting\nlive-until: 2026-11-24\n');
  const { id } = reviews.liveLink('walk.maria.md', { writer: 'Josh', now: NOW });
  const { html } = await reviews.livePage(id, { send: 'x', writer: 'Josh', now: NOW });
  const { live, send } = copyOf(html);
  const src = sourceOf(html);
  const take = (changes) => reviews.receive({ copy: id, base: live.base, changes }, send.token, { now: NOW });
  assert.equal(take([answer(src, '- [ ] The opening', '- [x] The opening says what we do.', 'l1')]).answers, 1);
  assert.match(fs.readFileSync(file, 'utf8'), /^- \[x\] The opening/m);
  // From the same page, drawn before that: unticked again, and the name, twice.
  take([answer(src, '- [ ] The opening', '- [ ] The opening says what we do.', 'l2'), answer(src, '@ Your name:', '@ Your name: Maria', 'l3', 'field')]);
  take([answer(src, '@ Your name:', '@ Your name: Theo', 'l4', 'field')]);
  let now = fs.readFileSync(file, 'utf8');
  assert.match(now, /^- \[ \] The opening/m);
  assert.match(now, /^@ Your name: Theo$/m, 'the last answer');
  // The writer renames the line: an answer to it as it was isn't taken.
  fs.writeFileSync(file, now.replace('@ Your name:', '@ Your full name:'));
  assert.throws(() => take([answer(src, '@ Your name:', '@ Your name: Ana', 'l5', 'field')]), /has changed in the branch/);
  now = fs.readFileSync(file, 'utf8');
  assert.match(now, /^@ Your full name: Theo$/m);
});

test('in the preview, an edit that only fills in what\'s drawn to be goes up saying so; any other doesn\'t', async () => {
  const p = preview();
  p.show(render(FORM, { lines: true }).body, { source: FORM, working: true });
  const n = (start) => lineOf(FORM, start);
  const sent = async (edits) => {
    p.posted.length = 0;
    p.window.Preview.edit(edits);
    await settle();
    return p.posted.find((m) => m.type === 'edit');
  };
  const line = (start, now) => ({ from: n(start), to: n(start) + 1, before: [FORM.split('\n')[n(start)]], after: [now] });
  assert.equal((await sent([line('- [ ] The opening', '- [x] The opening says what we do.')])).answers, true);
  assert.equal((await sent([line('@ Your name:', '@ Your name: Maria'), line('- ( ) Yes', '- (x) Yes')])).answers, true);
  assert.equal((await sent([line('title:', 'title: Another')])).answers, undefined, 'a line with nothing to fill in');
  assert.equal((await sent([line('~ Is this', '~ Is it?')])).answers, undefined, 'an aside');
  assert.equal((await sent([{ from: n('I\'d sign'), to: n('I\'d sign') + 1, before: ['I\'d sign it [@ when].'], after: ['I\'d sign it [@ when].', 'More.'] }])).answers, undefined, 'a line added');
});
