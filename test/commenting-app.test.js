import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { app, globals } from './dom.js';

// A branch in `mode: commenting` in reader's own Edit and Work (gh-324): its
// reviewer adds asides, and nothing else; its writer edits it as any file.

mock.timers.enable({ apis: ['setTimeout'] });

const BRANCH = '---\nreviewer m: Maria\nmode: commenting\n---\n\n- [ ] A box.\n';
const window = globals(app());
globalThis.fetch = async (url) => {
  const ask = String(url);
  const out = ask.startsWith('/api/info') ? { name: 'notes', root: '/notes', writer: 'Maria' }
    : ask.startsWith('/api/tree') ? { files: [{ path: 'a.maria.md', type: 'md', mtime: 1 }] }
    : ask.startsWith('/api/render') ? { css: '', body: '<div class="gm-doc"><p>A</p></div>', title: 'A', deck: false }
    : { text: BRANCH, mtime: 1 };
  return { ok: true, json: async () => out };
};

const { commentingAs } = await import('../static/app/commenting.js');
const { el, state, commenting, lockEditor } = await import('../static/app/state.js');
const { applyEdit } = await import('../static/app/editing.js');
Object.defineProperty(el.preview, 'contentWindow', { value: { postMessage() {} } });
await import('../static/app/main.js');
const { open } = await import('../static/app/files.js');
const settled = async () => {
  for (let i = 0; i < 5; i++) await new Promise(setImmediate);
};
await settled();

test('commentingAs names the reviewer who is writing, in a branch for commenting only', () => {
  assert.equal(commentingAs(BRANCH, 'Maria'), 'Maria');
  assert.equal(commentingAs(BRANCH, 'maria '), 'Maria', 'as the composer matches a name');
  assert.equal(commentingAs(BRANCH, 'Josh'), null, 'the writer, who is no reviewer of it');
  assert.equal(commentingAs(BRANCH, ''), null);
  assert.equal(commentingAs(BRANCH.replace('mode: commenting\n', ''), 'Maria'), null, 'not for commenting');
  assert.equal(commentingAs(BRANCH.replace('commenting', 'Commenting'), 'Maria'), 'Maria');
});

test('its reviewer can\'t type into it, or tick a box, but adds an aside', async () => {
  await open('a.maria.md');
  await settled();
  assert.equal(state.writer, 'Maria');
  assert.equal(commenting(), true);
  assert.equal(el.editor.readOnly, true, 'Edit takes no typing');
  window.document.execCommand = () => false;
  applyEdit({ edits: [{ from: 5, to: 6, before: ['- [ ] A box.'], after: ['- [x] A box.'] }], undo: true });
  assert.equal(el.editor.value, BRANCH, 'no box ticked');
  assert.match(window.document.body.textContent, /This branch is for commenting: you can fill in its form and add asides/);
  applyEdit({ edits: [{ from: 5, to: 6, before: ['- [ ] A box.'], after: ['- [ ] A box.', '~m [ ] Which box?'] }], undo: true, worked: false });
  assert.equal(el.editor.value, BRANCH.replace('A box.\n', 'A box.\n~m [ ] Which box?\n'), 'the aside is written');
});

test('its reviewer fills in its form, as the page says an edit only does that, and still can\'t change its text (gh-337)', () => {
  state.writer = 'Maria';
  lockEditor();
  const was = el.editor.value;
  applyEdit({ edits: [{ from: 5, to: 6, before: ['- [ ] A box.'], after: ['- [x] A box.'] }], answers: true });
  assert.equal(el.editor.value, was.replace('- [ ] A box.', '- [x] A box.'), 'ticked');
  applyEdit({ edits: [{ from: 5, to: 6, before: ['- [x] A box.'], after: ['- [x] A boxed.'] }] });
  assert.match(el.editor.value, /^- \[x\] A box\.$/m, 'its text as it was');
  applyEdit({ edits: [{ from: 5, to: 6, before: ['- [x] A box.'], after: ['- [ ] A box.'] }], answers: true });
  assert.equal(el.editor.value, was, 'unticked again');
});

test('its writer edits it as any file', () => {
  state.writer = 'Josh';
  lockEditor();
  assert.equal(commenting(), false);
  assert.equal(el.editor.readOnly, state.working);
  const before = el.editor.value;
  applyEdit({ edits: [{ from: 5, to: 6, before: ['- [ ] A box.'], after: ['- [x] A box.'] }], undo: true });
  assert.notEqual(el.editor.value, before);
});
