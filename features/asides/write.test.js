/**
 * The aside writer (gh-315): whatever `writeAside` writes, the parser reads
 * back as the same aside, and no other line of the file changes.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import MarkdownIt from 'markdown-it';
import { Window } from 'happy-dom';
import { asides } from './index.js';
import { ASIDES } from './preprocess.js';
import { page } from '../../src/page.js';
import { render } from '../../src/render.js';
import { declareReviewer, writeAside as write, readAsides, readKey, escapeAsideLine } from './write.js';

/** The file it writes, which most of these look at; where it went is tested on its own. */
const writeAside = (src, aside) => write(src, aside).src;

const DOC = `-----
title: A post
reviewer #: Josh
topic c: Coherence
topic v: Verbs
-----

The speaker said most teams adopt a tool long before they agree on how to use it.
Then they argue about the lazy dog for a year.
Then they adopt another tool.

- a list item
  that carries on

\`\`\`js
const code = 1;
\`\`\`

<!-- a note to whoever opens the file -->

The end.
`;
const LINE = DOC.split('\n').indexOf('Then they argue about the lazy dog for a year.');

/** A file's asides, as reader reads them, each by its lines in the file. */
function read(src) {
  const md = new MarkdownIt({ html: false, linkify: true, typographer: true }).use(page).use(asides);
  const env = {};
  md.parse(src, env);
  return env[ASIDES] ?? [];
}

/** The lines `after` has that `before` hasn't, where they are; and that every other line is as it was. */
function added(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  const at = a.findIndex((l, i) => l !== b[i]);
  const n = b.length - a.length;
  assert.deepEqual([...b.slice(0, at), ...b.slice(at + n)], a, 'no other line changes');
  return { at, lines: b.slice(at, at + n) };
}

/** The page as reader draws it, its asides and their legend off: its own text, block by block. */
function drawn(src) {
  const div = new Window().document.createElement('div');
  div.innerHTML = render(src).body;
  for (const el of div.querySelectorAll('.gm-asides, .gm-aside-cell, .gm-legend')) el.remove();
  const blocks = [...div.querySelectorAll('.gm-speaker :is(p, li, pre, h1, h2, h3, blockquote)')];
  assert.ok(blocks.length > 3, 'the page has blocks');
  return blocks.map((el) => `${el.tagName} ${el.textContent.replace(/\s+/g, ' ').trim()}`);
}

const alias = declareReviewer(DOC, 'Maria');

test('declareReviewer gives a new reviewer an accented letter, after the last reviewer', () => {
  assert.equal(alias.alias, 'à');
  assert.equal(alias.added, true);
  const { at, lines } = added(DOC, alias.src);
  assert.deepEqual(lines, ['reviewer à: Maria']);
  assert.equal(at, 3);
});

test('declareReviewer finds a reviewer already there', () => {
  const again = declareReviewer(alias.src, 'Maria');
  assert.deepEqual(again, { src: alias.src, alias: 'à', added: false });
  assert.equal(declareReviewer(alias.src, 'Josh').alias, '#');
});

test('declareReviewer skips a character any alias uses, a topic\'s too', () => {
  const src = '---\ntopic à: Accents\nreviewer á: Theo\n---\n\nText.\n';
  const { alias: a, src: out } = declareReviewer(src, 'Maria');
  assert.equal(a, 'â');
  assert.equal(added(src, out).at, 3, 'after the last reviewer');
});

test('declareReviewer gives the alias asked for, unless the file uses it', () => {
  const src = '---\ntopic à: Accents\nreviewer t: Theo\n---\n\nText.\n';
  assert.equal(declareReviewer(src, 'Maria', { alias: 'é' }).alias, 'é', 'free: used');
  assert.equal(declareReviewer(src, 'Maria', { alias: 'à' }).alias, 'á', "a topic's: the next free one");
  assert.equal(declareReviewer(src, 'Maria', { alias: 't' }).alias, 'á', "Theo's: the next free one");
  assert.equal(declareReviewer(src, 'Theo', { alias: 'é' }).alias, 't', 'there already: the one they have');
  const { src: out } = declareReviewer(src, 'Maria', { alias: '茶' });
  assert.deepEqual(added(src, out).lines, ['reviewer 茶: Maria']);
  for (const bad of ['', 'ab', ' ', '~', ':', '😀', 7]) assert.throws(() => declareReviewer(src, 'Maria', { alias: bad }), TypeError, JSON.stringify(bad));
});

test('declareReviewer makes front matter when there is none, and puts a colour after the name', () => {
  const { src, alias: a } = declareReviewer('Text.\n', 'Maria', { color: 'teal' });
  assert.equal(src, '-----\nreviewer à: Maria, teal\n-----\n\nText.\n');
  assert.equal(a, 'à');
  const [aside] = read(writeAside(src, { line: 4, alias: a, text: 'Hi.' }));
  assert.equal(aside.by.who.name, 'Maria');
});

test('declareReviewer refuses a name that would read as more than one', () => {
  assert.throws(() => declareReviewer(DOC, 'Smith, John'), TypeError);
  assert.throws(() => declareReviewer(DOC, 'Maria\ntopic x: Injected'), TypeError);
  assert.throws(() => declareReviewer(DOC, ' '), TypeError);
});

// Every option, each read back as written.
const OPTIONS = [
  { text: 'Which dog?' },
  { text: 'Which dog?\nAnd why lazy?' },
  { text: 'Two paragraphs.\n\nThe second, with a list:\n- milk\n- eggs' },
  { topics: ['c'], text: 'About coherence.' },
  { topics: ['c', 'v'], text: 'About two.' },
  { words: 'the lazy dog', text: 'Which dog?' },
  { words: 'the lazy dog', style: 'circle', topics: ['v'], text: 'Circled,\nover two lines.' },
  { words: 'a', nth: 2, text: 'The second a.' },
];

for (const opts of OPTIONS) {
  test(`writeAside reads back as written: ${JSON.stringify(opts)}`, () => {
    const out = writeAside(alias.src, { line: LINE + 1, alias: 'à', ...opts });
    const { at, lines } = added(alias.src, out);
    assert.equal(at, LINE + 2, 'straight under its line');
    const all = read(out);
    assert.equal(all.length, 1);
    const [a] = all;
    assert.equal(a.line, at);
    assert.deepEqual(a.lines, lines.map((_, i) => at + i), 'every line it wrote is its own');
    assert.equal(a.by.who.alias, 'à');
    assert.deepEqual(a.by.topics.map((t) => t.alias), opts.topics ?? []);
    assert.equal(a.text, opts.text);
    if (opts.words) assert.deepEqual(a.select, { text: opts.words, nth: opts.nth ?? 1, style: opts.style ?? null });
    else assert.equal(a.select, undefined);
    assert.deepEqual(drawn(out), drawn(alias.src), 'the page reads as it did');
  });
}

test("writeAside writes the file's writer's own aside, with no alias", () => {
  const out = writeAside(DOC, { line: LINE, text: 'Mine.\n\nStill mine.' });
  assert.deepEqual(added(DOC, out).lines, ['~ Mine.', '~', '~ Still mine.']);
  const [a] = read(out);
  assert.equal(a.by, undefined);
  assert.equal(a.text, 'Mine.\n\nStill mine.');
});

test('writeAside writes under the asides already there, and a reply in the last thread', () => {
  let out = writeAside(alias.src, { line: LINE + 1, alias: '#', text: 'First.' });
  out = writeAside(out, { line: LINE + 1, alias: 'à', topics: ['c'], text: 'Second.' });
  out = writeAside(out, { line: LINE + 1, alias: '#', reply: true, text: 'An answer,\nover two lines.' });
  out = writeAside(out, { line: LINE + 1, alias: 'à', reply: true, text: 'Thanks.' });
  const [first, second] = read(out);
  assert.equal(first.text, 'First.');
  assert.equal(second.text, 'Second.');
  assert.deepEqual(second.replies.map((r) => [r.by.who.alias, r.text]), [['#', 'An answer,\nover two lines.'], ['à', 'Thanks.']]);
  assert.equal(first.replies, undefined);
});

test("writeAside replies in the thread an aside's line opens", () => {
  let out = writeAside(alias.src, { line: LINE + 1, alias: '#', text: 'First.' });
  out = writeAside(out, { line: LINE + 1, alias: 'à', text: 'Second.' });
  const [first] = read(out);
  out = writeAside(out, { line: first.line, alias: 'à', reply: true, text: 'On the first.' });
  const [a, b] = read(out);
  assert.deepEqual(a.replies.map((r) => r.text), ['On the first.']);
  assert.equal(b.replies, undefined);
});

test("writeAside won't carry on the same voice's aside or reply above it", () => {
  const once = writeAside(alias.src, { line: LINE + 1, alias: 'à', text: 'One.' });
  assert.throws(() => writeAside(once, { line: LINE + 1, alias: 'à', text: 'Two.' }), /carry on the aside/);
  // Other topics, or words, start one of its own.
  assert.equal(read(writeAside(once, { line: LINE + 1, alias: 'à', topics: ['c'], text: 'Two.' })).length, 2);
  assert.equal(read(writeAside(once, { line: LINE + 1, alias: 'à', words: 'dog', text: 'Two.' })).length, 2);
  const replied = writeAside(once, { line: LINE + 1, alias: '#', reply: true, text: 'Yes.' });
  assert.throws(() => writeAside(replied, { line: LINE + 1, alias: '#', reply: true, text: 'And.' }), /carry on the reply/);
  assert.equal(read(writeAside(replied, { line: LINE + 1, alias: 'à', text: 'Two.' })).length, 2, 'after a reply, the same voice starts another');
});

test('writeAside writes in a list item indented as its line', () => {
  const at = DOC.split('\n').indexOf('  that carries on');
  const out = writeAside(alias.src, { line: at + 1, alias: 'à', text: 'Indented.\nTwice.' });
  assert.deepEqual(added(alias.src, out).lines, ['  ~à Indented.', '  ~à Twice.']);
  assert.equal(read(out)[0].text, 'Indented.\nTwice.');
  assert.deepEqual(drawn(out), drawn(alias.src));
});

test('writeAside keeps the file\'s line endings', () => {
  const crlf = alias.src.replace(/\n/g, '\r\n');
  const out = writeAside(crlf, { line: LINE + 1, alias: 'à', text: 'A\nB' });
  assert.equal(out, writeAside(alias.src, { line: LINE + 1, alias: 'à', text: 'A\nB' }).replace(/\n/g, '\r\n'));
});

test("writeAside refuses a line that isn't drawn, and aliases that aren't declared", () => {
  const lines = alias.src.split('\n');
  const of = (s) => lines.indexOf(s);
  for (const line of [0, 2, of(''), of('const code = 1;'), of('<!-- a note to whoever opens the file -->'), lines.length]) {
    assert.throws(() => writeAside(alias.src, { line, alias: 'à', text: 'x' }), RangeError, `line ${line}`);
  }
  const once = writeAside(alias.src, { line: LINE + 1, alias: 'à', text: 'x' });
  assert.throws(() => writeAside(once, { line: LINE + 2, alias: '#', text: 'y' }), /an aside's own/);
  assert.throws(() => writeAside(alias.src, { line: LINE + 1, alias: 'z', text: 'x' }), /reviewer/);
  assert.throws(() => writeAside(alias.src, { line: LINE + 1, alias: 'c', text: 'x' }), /reviewer/);
  assert.throws(() => writeAside(alias.src, { line: LINE + 1, alias: 'à', topics: ['#'], text: 'x' }), /topic/);
  assert.throws(() => writeAside(alias.src, { line: LINE + 1, alias: 'à', style: 'circle', text: 'x' }), /words/);
  assert.throws(() => writeAside(alias.src, { line: LINE + 1, alias: 'à', words: 'dog', style: 'bold', text: 'x' }), /mark words/);
  assert.throws(() => writeAside(alias.src, { line: LINE + 1, alias: 'à', reply: true, text: 'x' }), /no thread/);
  assert.throws(() => writeAside(alias.src, { line: LINE + 1, alias: 'à', text: ' \n\n ' }), /empty/);
});

// What a commenter might type to make more of their aside than its text.
const HOSTILE = [
  '[x] resolves a thread',
  'then',
  '[ ] opens one',
  '# A heading',
  '---',
  '-',
  '===',
  '* * *',
  '```',
  '~~~',
  '<!-- hides the rest',
  '<script>alert(1)</script>',
  '[ref]: https://example.com',
  '~ another aside',
  '~~ a reply',
  '~# Josh says',
  '@ Field:',
  '!term: a definition',
  'Q: a question',
  'A (Josh): an answer',
  ':::',
  '+++ Tab',
  '+1',
  '   ## indented heading',
  'reviewer z: Mallory',
];

test('writeAside says where it wrote: its first line, and how many it took', () => {
  let src = alias.src;
  for (const aside of [
    { line: LINE + 1, alias: '#', text: 'First.' },
    { line: LINE + 1, alias: 'à', topics: ['c'], text: 'Second,\nover two lines.' },
    { line: LINE + 1, alias: '#', reply: true, text: 'Thanks.\n\nIn two paragraphs.' },
    { line: LINE + 1, alias: 'à', reply: true, text: 'And thanks.' },
  ]) {
    const out = write(src, aside);
    const was = src.split('\n');
    const lines = out.src.split('\n');
    assert.equal(lines.length - was.length, out.lines, JSON.stringify(aside));
    assert.deepEqual([...lines.slice(0, out.line), ...lines.slice(out.line + out.lines)], was, 'only its lines were added, there');
    assert.ok(lines[out.line].endsWith(aside.text.split('\n')[0]), lines[out.line]);
    src = out.src;
  }
});

test('writeAside escapes what would make more of an aside than its text', () => {
  const text = HOSTILE.join('\n');
  const out = writeAside(alias.src, { line: LINE + 1, alias: 'à', text });
  const { at, lines } = added(alias.src, out);
  const all = read(out);
  assert.equal(all.length, 1, 'one aside');
  const [a] = all;
  assert.deepEqual(a.lines, lines.map((_, i) => at + i), 'all its lines');
  assert.equal(a.box, undefined, 'not a thread to resolve');
  assert.equal(a.replies, undefined);
  assert.deepEqual(drawn(out), drawn(alias.src), 'the page reads as it did');
  // Drawn, it says what was typed, as text.
  const div = new Window().document.createElement('div');
  div.innerHTML = render(out).body;
  const cell = div.querySelector('.gm-aside-cell');
  assert.equal(cell.querySelectorAll('h1, h2, h3, h4, hr, pre, code, script, input, select, textarea, dl, details details, .gm-reply').length, 0, cell.innerHTML);
  const said = cell.textContent.replace(/\s+/g, ' ');
  for (const l of HOSTILE) assert.ok(said.includes(l.trim()), `says ${l}: ${said}`);
  assert.equal(declareReviewer(out, 'Mallory').added, true, 'declares no one');
});

test('escapeAsideLine leaves a list, a quote and words as they are', () => {
  for (const l of ['- milk', '1. first', '> a quote', 'plain words', '**bold**', '~~struck~~ through', '   - indented', '#hashtag']) {
    assert.equal(escapeAsideLine(l), l);
  }
  assert.equal(escapeAsideLine('---'), '\\-\\-\\-');
  assert.equal(escapeAsideLine('  [x] done'), '  \\[x] done');
});

test('writeAside writes words that need escaping, in its brackets', () => {
  for (const words of ['a]b', 'back\\slash', 'item#2', '[x]']) {
    const out = writeAside(alias.src, { line: LINE + 1, alias: 'à', words, text: 'These.' });
    assert.deepEqual(read(out)[0].select, { text: words, nth: 1, style: null }, words);
  }
});

test("writeAside writes a box for a thread to resolve, after the words it's about, and refuses one on a reply", () => {
  const out = writeAside(alias.src, { line: LINE, alias: 'à', words: 'lazy', style: 'wavy', box: true, text: 'Which dog?' });
  assert.deepEqual(added(alias.src, out).lines, ['~à[lazy]{wavy} [ ] Which dog?']);
  const [a] = read(out);
  assert.equal(a.box.checked, false);
  assert.equal(a.text, 'Which dog?');
  assert.throws(() => writeAside(out, { line: LINE, alias: '#', reply: true, box: true, text: 'This one.' }), /no box/);
});

test("readAsides' anchor is one past the line it's about, counted in the file, under another's thread too", () => {
  const src = ['---', 'reviewer t: Theo', 'reviewer j: Jack', '---', '', 'First sentence.', '~t Hmm.', '~~j Yes.', 'Second sentence.', '~j Why?', '~t And?', ''].join('\n');
  const lines = src.split('\n');
  const about = readAsides(src).map((a) => lines[a.anchor - 1]);
  assert.deepEqual(about, ['First sentence.', 'Second sentence.', 'Second sentence.']);
});

test("a drawn aside and each reply carry their own first line, the one readAsides gives, where the page is drawn with its lines", () => {
  const src = ['---', 'reviewer t: Theo', 'reviewer j: Jack', '---', '', 'First sentence.', '~t Hmm,', '~t over two lines.', '~~j Yes.', '~~t And?', 'Second sentence.', '~j Why?', ''].join('\n');
  const div = new Window().document.createElement('div');
  div.innerHTML = render(src, { lines: true }).body;
  const cells = [...div.querySelectorAll('.gm-aside-cell')];
  const read = readAsides(src);
  assert.deepEqual(cells.map((c) => Number(c.dataset.thread)), read.map((a) => a.line));
  assert.deepEqual(cells.map((c) => [...c.querySelectorAll('.gm-reply')].map((r) => Number(r.dataset.reply))), read.map((a) => (a.replies ?? []).map((r) => r.line)));
  div.innerHTML = render(src).body;
  assert.equal(div.querySelectorAll('[data-thread], [data-reply]').length, 0, 'not without its lines');
});

test('readKey gives the reviewers and topics the front matter declares, a colour only where one is written', () => {
  const src = ['---', 'title: T', 'reviewer t: Theo, teal', 'topic c: Coherence', 'reviewer m: Maria', '---', '', 'Text.', ''].join('\n');
  assert.deepEqual(readKey(src), {
    reviewers: [{ alias: 't', name: 'Theo', color: 'teal' }, { alias: 'm', name: 'Maria', color: null }],
    topics: [{ alias: 'c', name: 'Coherence' }],
  });
  assert.deepEqual(readKey('Text.\n'), { reviewers: [], topics: [] });
  const { src: more, alias } = declareReviewer(src, 'Jack');
  assert.deepEqual(readKey(more).reviewers.map((r) => r.alias), ['t', 'm', alias], 'as declareReviewer finds them');
});

test("a thread about words can be resolved: its line ticked and not differ at its box, past the words and their mark", () => {
  for (const words of [{ words: 'lazy' }, { words: 'lazy', style: 'circle' }, { words: 'a]b' }]) {
    const src = writeAside(alias.src, { line: LINE + 1, alias: 'à', box: true, text: 'Which?', ...words });
    const [a] = readAsides(src).filter((x) => x.box);
    const at = src.split('\n')[a.line];
    assert.equal(a.box.off, at, JSON.stringify(words));
    assert.equal(a.box.on, at.replace(' [ ] Which?', ' [x] Which?'), JSON.stringify(words));
  }
});

test('writeAside with join writes a second aside from the same voice as the next line of the one above', () => {
  const once = write(alias.src, { line: LINE + 1, alias: 'à', box: true, text: 'Which dog?' });
  const twice = write(once.src, { line: LINE + 1, alias: 'à', box: true, join: true, text: 'And why lazy?' });
  assert.deepEqual(twice.src.split('\n').slice(once.line, twice.line + twice.lines), ['~à [ ] Which dog?', '~à And why lazy?'], 'no box of its own');
  const all = read(twice.src);
  assert.equal(all.length, 1, 'one aside');
  assert.equal(all[0].text, 'Which dog?\nAnd why lazy?');
  assert.deepEqual(all[0].lines, [once.line, twice.line]);
  assert.equal(all[0].box?.checked, false, 'still a thread to resolve');
});

test('writeAside with join writes a second reply from the same voice as the next lines of the one above', () => {
  let src = writeAside(alias.src, { line: LINE + 1, alias: '#', text: 'First.' });
  src = writeAside(src, { line: LINE + 1, alias: 'à', reply: true, text: 'A reply.' });
  const out = write(src, { line: LINE + 1, alias: 'à', reply: true, join: true, text: 'And more,\n\nin a paragraph of its own.' });
  const [a] = read(out.src);
  assert.equal(a.replies.length, 1, 'one reply');
  assert.equal(a.replies[0].text, 'A reply.\nAnd more,\n\nin a paragraph of its own.');
  assert.equal(out.lines, 3);
});

test('writeAside with join still starts a new aside for another topic, words or voice, and escapes what it says', () => {
  const once = writeAside(alias.src, { line: LINE + 1, alias: 'à', text: 'One.' });
  assert.equal(read(writeAside(once, { line: LINE + 1, alias: 'à', topics: ['c'], join: true, text: 'Two.' })).length, 2);
  assert.equal(read(writeAside(once, { line: LINE + 1, alias: 'à', words: 'dog', join: true, text: 'Two.' })).length, 2);
  assert.equal(read(writeAside(once, { line: LINE + 1, alias: '#', join: true, text: 'Two.' })).length, 2, 'another voice');
  const joined = writeAside(once, { line: LINE + 1, alias: 'à', join: true, text: '[x] not a resolve\n# not a heading' });
  const all = read(joined);
  assert.equal(all.length, 1);
  assert.equal(all[0].box, undefined, 'no box made by what was typed');
  assert.equal(all[0].text, 'One.\n\\[x] not a resolve\n\\# not a heading', 'escaped, as its markdown');
  assert.deepEqual(drawn(joined), drawn(alias.src), 'the page reads as it did');
});
