import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../src/render.js';
import { slides } from '../../src/slides.js';
import { preview, settle } from '../../test/dom.js';

const DOC = `---
reviewer #: Josh
reviewer c: Claude
topic d: Design
---

One.
~#d [ ] Does it?
~~c Yes.
~~# Then steps only.

Two.
~c About the rest.

Three.
~ My own.
`;

/** The preview frame showing `markdown`, the address saying `address`. */
function page(markdown = DOC, address = {}) {
  const p = preview();
  p.show(render(markdown).body, { address });
  const $ = (sel) => p.document.querySelector(sel);
  const $$ = (sel) => [...p.document.querySelectorAll(sel)];
  const click = (node) => node.dispatchEvent(new p.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  const dimmed = () => $$('.gm-filtered-out').map((el) => el.textContent.trim().replace(/\s+/g, ' '));
  const chip = (name) => $$('.gm-legend button[data-filter]').find((b) => b.textContent.startsWith(name));
  const addresses = () => p.posted.splice(0).filter((m) => m.type === 'address').map((m) => m.params);
  return { ...p, $, $$, click, dimmed, chip, addresses };
}

// --- the legend's filter (gh-21) -------------------------------------------

test('the address\'s filter dims the other attributed asides, a thread showing when any voice in it does, the writer\'s own left alone', () => {
  const p = page(DOC, { by: 'c' });
  assert.deepEqual(p.dimmed(), ['JoshDesignDoes it?', 'JoshThen steps only.'], 'Josh\'s thread shows, for Claude\'s reply in it, and each of Josh\'s voices in it is dimmed, the aside that opened it too');
  assert.equal(p.chip('Claude').getAttribute('aria-pressed'), 'true');
  assert.equal(p.chip('Josh').getAttribute('aria-pressed'), 'false');
  assert.equal(p.$('.gm-legend-clear').hidden, false);

  const both = page(DOC, { by: '#', about: 'd' });
  assert.deepEqual(both.dimmed(), ['ClaudeYes.', 'ClaudeAbout the rest.'], 'reviewers and topics together: both must match, a reply naming no topic about its thread\'s');
  assert.deepEqual(page(DOC, {}).dimmed(), [], 'with no filter, nothing is dimmed');
  assert.equal(page(DOC, {}).$('.gm-legend-clear').hidden, true);
});

test('a chip toggles its reviewer or topic in the address, any of each, and the × clears them all', async () => {
  const p = page();
  p.click(p.chip('Josh'));
  p.click(p.chip('Claude'));
  p.click(p.chip('Design'));
  assert.deepEqual(p.addresses(), [{ by: '#', about: '' }, { by: '#c', about: '' }, { by: '#c', about: 'd' }]);
  assert.deepEqual(p.dimmed(), ['ClaudeAbout the rest.'], 'Josh\'s or Claude\'s, about Design: the whole Design thread, its replies about its topic');
  p.click(p.chip('Josh'));
  assert.deepEqual(p.addresses(), [{ by: 'c', about: 'd' }]);
  p.click(p.$('.gm-legend-clear'));
  assert.deepEqual(p.addresses(), [{ by: '', about: '' }]);
  assert.deepEqual(p.dimmed(), []);
  await settle();
  assert.equal(p.posted.filter((m) => m.type === 'edit').length, 0, 'a view, not the file: nothing is written');
});

test('a reply naming no topic is about its thread\'s, and one naming its own is about those alone', () => {
  const p = page(DOC.replace('~~# Then steps only.', '~~#d Then steps only.\n~~c Off it: what about drinks?').replace('topic d: Design', 'topic d: Design\ntopic k: Drinks').replace('~~c Off it:', '~~ck Off it:'), { about: 'd' });
  assert.deepEqual(p.dimmed(), ['ClaudeDrinksOff it: what about drinks?', 'ClaudeAbout the rest.']);
});

test('the filter is drawn again when only the address changes, as when it\'s edited by hand', () => {
  const p = page();
  p.send({ type: 'address', params: { about: 'd' } });
  assert.deepEqual(p.dimmed(), ['ClaudeAbout the rest.']);
  assert.equal(p.chip('Design').getAttribute('aria-pressed'), 'true');
});

test('exported, the legend is words, with nothing to click', () => {
  const { body } = render(DOC, { for: 'export' });
  assert.match(body, /<div class="gm-legend"><span class="gm-who" style="--by: var\(--gm-key-1\)">Josh <b>2<\/b><span class="gm-unresolved"/);
  assert.doesNotMatch(body, /gm-legend-clear|data-filter/);
});

// --- a thread's box (gh-199) -----------------------------------------------

test('a thread\'s Resolve button writes its aside\'s line ticked, and unticked again, as one edit the editor can undo, and is shut on a slide', async () => {
  const p = page();
  const button = p.$('button.gm-resolve');
  p.click(button);
  await settle();
  const [edit] = p.posted.splice(0).filter((m) => m.type === 'edit');
  assert.equal(edit.undo, true);
  assert.deepEqual(edit.edits.map((e) => [e.from, e.before.join(''), e.after.join('')]), [[7, '~#d [ ] Does it?', '~#d [x] Does it?']]);
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  p.click(button);
  await settle();
  assert.deepEqual(p.posted.filter((m) => m.type === 'edit')[0].edits.map((e) => e.after.join('')), ['~#d [ ] Does it?']);

  const deck = preview();
  deck.show(slides(`${DOC}\n---\n\n# Next\n`).slides[0].body, { deck: true });
  const shut = deck.document.querySelector('button.gm-resolve');
  assert.equal(shut.disabled, true);
  deck.document.querySelector('button.gm-resolve').dispatchEvent(new deck.window.MouseEvent('click', { bubbles: true }));
  await settle();
  assert.equal(deck.posted.filter((m) => m.type === 'edit').length, 0);
});

test('every aside folds and opens, a resolved one starting folded, and what\'s folded by hand is kept over a render, written nowhere', async () => {
  const p = page();
  const threads = () => p.$$('details.gm-thread').map((d) => d.open);
  assert.deepEqual(threads(), [true, true, true], 'none resolved, all open');
  const thread = p.$$('details.gm-thread')[0];
  thread.open = false;
  thread.dispatchEvent(new p.window.Event('toggle'));
  p.show(render(DOC).body);
  assert.deepEqual(threads(), [false, true, true]);
  await settle();
  assert.equal(p.posted.filter((m) => m.type === 'edit').length, 0);
  assert.deepEqual(page(DOC.replace('~#d [ ]', '~#d [x]')).$$('details.gm-thread').map((d) => d.open), [false, true, true]);
});

test('an aside of a line and no more, with no replies, has nothing to fold: no chevron, and open', () => {
  // The test page lays nothing out, so every line fits on one.
  const p = page(DOC.replace('~ My own.', '~ [x] My own, resolved.'));
  const [thread, claude, mine] = p.$$('details.gm-thread');
  assert.equal(thread.classList.contains('gm-one-line'), false, 'a thread has its replies to fold');
  assert.equal(claude.classList.contains('gm-one-line'), true);
  assert.equal(mine.classList.contains('gm-one-line'), true);
  assert.equal(mine.open, true, 'resolved, but with nothing to fold away');
  const click = new p.window.MouseEvent('click', { bubbles: true, cancelable: true });
  claude.querySelector('summary').dispatchEvent(click);
  assert.equal(click.defaultPrevented, true, 'its line takes no click');
});

test('folding a thread by hand stays folded when the page is measured again before its toggle arrives, as when folding makes the page shorter', () => {
  // The page watches its own size: here the test says when it changed.
  const resized = [];
  const p = preview({
    before: (window) => {
      // Shown, as the test page lays nothing out to say so.
      window.HTMLElement.prototype.checkVisibility = () => true;
      window.ResizeObserver = class {
        constructor(cb) { resized.push(cb); }
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    },
  });
  p.show(render(DOC).body);
  const thread = () => p.document.querySelector('details.gm-thread');
  assert.equal(thread().open, true);
  // A browser fires `toggle` for a thread drawn open, so it's kept as open.
  thread().dispatchEvent(new p.window.Event('toggle'));
  // A click folds it; the page is shorter, and measured, before `toggle`
  // comes, as a browser sends it a task later, where the test page sends it
  // at once: held back here, and sent after.
  const byHand = (open) => {
    const hold = (e) => e.stopImmediatePropagation();
    p.window.addEventListener('toggle', hold, true);
    thread().open = open;
    for (const cb of resized) cb([]);
    p.window.removeEventListener('toggle', hold, true);
    thread().dispatchEvent(new p.window.Event('toggle'));
  };
  byHand(false);
  assert.equal(thread().open, false, 'still folded');
  p.show(render(DOC).body);
  assert.equal(thread().open, false, 'and kept over a render');
  byHand(true);
  assert.equal(thread().open, true, 'opened again by hand');
});

test('⌘⌥[ folds every aside that has more than its line, kept over a render, and ⌘⌥] opens every one', () => {
  const p = page();
  const threads = () => p.$$('details.gm-thread').map((d) => d.open);
  const all = (folded) => p.window.dispatchEvent(new p.window.CustomEvent('preview:fold-all', { detail: { folded } }));
  all(true);
  assert.deepEqual(threads(), [false, true, true], 'a line and no more has nothing to fold');
  p.show(render(DOC).body);
  assert.deepEqual(threads(), [false, true, true], 'still folded once its section is drawn again');
  all(false);
  assert.deepEqual(threads(), [true, true, true]);
});

test('an aside out of sight, in a folded section, isn\'t taken for a line and no more: ⌘⌥[ folds it, and it\'s measured once it shows', () => {
  const p = preview();
  const proto = p.window.HTMLElement.prototype;
  let seen = false;
  proto.checkVisibility = () => seen;
  const doc = 'Text.\n~ An aside alone, long in the margin.\n';
  p.show(render(doc).body);
  const thread = () => p.document.querySelector('details.gm-thread');
  assert.equal(thread().classList.contains('gm-one-line'), false, 'not measured while it has no width');
  p.window.dispatchEvent(new p.window.CustomEvent('preview:fold-all', { detail: { folded: true } }));
  assert.equal(thread().open, false);
  p.show(render(doc).body);
  assert.equal(thread().open, false, 'kept folded over a render');
  seen = true;
  p.show(render(doc).body);
  // The test page lays nothing out, so once it shows it measures as one line, and opens.
  assert.equal(thread().classList.contains('gm-one-line'), true);
  assert.equal(thread().open, true);
});
