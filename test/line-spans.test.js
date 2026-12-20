/**
 * Every line of a paragraph, a list item and a quote finds its line of the
 * file (gh-316), and the page reads, copies and is laid out as before: a
 * line is a place to click, not a break.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { render } from '../src/render.js';

const DOC = `---
reviewer m: Maria
---

The speaker said most teams adopt a tool long before they agree on how to use it.
Then they argue about *the lazy
dog* for a year.
~m Which dog?
Then they adopt \`another
tool\`, and again.

- [ ] an item
  that carries on
- one line

> A quote,
> over two lines.
`;
const LINES = DOC.split('\n');

/** The page drawn, as a browser has it. */
function page(src, lines = true) {
  const div = new Window().document.createElement('div');
  div.innerHTML = render(src, { lines }).body;
  return div;
}

/** The line a click on `words` finds, as the app and a review copy look for it. */
function clickOn(div, words) {
  const walker = div.ownerDocument.createTreeWalker(div, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.textContent.includes(words) && !n.parentElement.closest('.gm-asides')) return Number(n.parentElement.closest('[data-line]').dataset.line);
  }
  throw new Error(`no ${words}`);
}

test('a click on each line of a paragraph, a list item and a quote finds that line', () => {
  const div = page(DOC);
  const at = (prefix) => LINES.findIndex((l) => l.startsWith(prefix));
  for (const [words, line] of [
    ['The speaker said', at('The speaker said')],
    ['Then they argue', at('Then they argue')],
    ['for a year', at('dog* for a year')],
    ['Then they adopt', at('Then they adopt')],
    [', and again', at('tool`, and again')],
    ['an item', at('- [ ] an item')],
    ['that carries on', at('  that carries on')],
    ['one line', at('- one line')],
    ['A quote,', at('> A quote,')],
    ['over two lines.', at('> over two lines.')],
  ]) {
    assert.equal(clickOn(div, words), line, words);
  }
});

test('emphasis and a code span over two lines stay with the line they began on', () => {
  const div = page(DOC);
  assert.equal(clickOn(div, 'dog'), LINES.findIndex((l) => l.startsWith('Then they argue')));
  assert.equal(clickOn(div, 'another tool'), LINES.findIndex((l) => l.startsWith('Then they adopt')));
});

test('the page reads and copies as before: the same blocks, the same text, nothing added to say', () => {
  const marked = page(DOC);
  const plain = page(DOC, false);
  const blocks = (div) => [...div.querySelectorAll('.gm-speaker :is(p, li, blockquote)')].map((el) => [el.tagName, el.textContent]);
  assert.deepEqual(blocks(marked), blocks(plain));
  assert.equal(marked.textContent, plain.textContent);
  for (const span of marked.querySelectorAll('span[data-line]')) {
    assert.deepEqual(span.getAttributeNames(), ['data-line'], 'only its line: no role, label or style');
  }
  // With every line's span taken away, and what the composer reads, which
  // says nothing (gh-320), the page is as it was.
  const unwrapped = marked.innerHTML.replace(/<span class="gm-compose-key" hidden="" data-key="[^"]*"><\/span>/, '').replace(/ data-(?:thread|reply)="\d+"/g, '').replace(/<span data-line="\d+">|<\/span>/g, '');
  assert.equal(unwrapped.replace(/ data-line="\d+"/g, ''), plain.innerHTML.replace(/<\/span>/g, '').replace(/ data-line="\d+"/g, ''));
});

test('asides sit beside the line they follow, as before', () => {
  const pairs = (div) => [...div.querySelectorAll('.gm-pair')].map((p) => [p.querySelector('.gm-speaker').textContent, p.querySelector('.gm-asides')?.textContent ?? '']);
  assert.deepEqual(pairs(page(DOC)), pairs(page(DOC, false)));
});

test("a box opening a list item stays its first child, and a line of one line isn't wrapped", () => {
  const div = page(DOC);
  const [item, single] = div.querySelectorAll('li');
  assert.equal(item.firstElementChild.tagName, 'INPUT');
  assert.equal(single.querySelector('span[data-line]'), null);
  assert.equal(div.querySelector('p').querySelectorAll(':scope > span[data-line]').length, 5, 'a span for each of its five lines');
});

test('without lines, nothing is marked', () => {
  assert.equal(page(DOC, false).querySelector('span[data-line]'), null);
});
