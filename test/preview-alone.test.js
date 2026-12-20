/**
 * The preview's scripts on a page of their own, with no app around them
 * (gh-317): a served export, a hosted page (gh-204), a tab an extension
 * draws in (gh-205). Nothing goes up, a link is a link, the browser's keys
 * are the browser's, and the page that's there is worked as it is.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { FEATURES } from '../features/index.js';
import { exportHtml } from '../src/export.js';
import { page, preview, run } from './dom.js';

const SCRIPTS = ['static/preview-api.js', 'static/spoken.js', 'static/tone.js', ...FEATURES.flatMap((x) => [x.preview ?? []].flat()), 'static/ink.js', 'static/preview.js'];

// A served page: the export, drawn live, with every script of the frame's run in it, as dist/preview.js is.
function alone(src, { before } = {}) {
  const content = { read: () => ({ text: src }), statFile: () => { throw new Error('no images here'); } };
  const { html } = exportHtml(content, 'post.md', { live: true, lines: true, scripts: [{ src: '/preview.js' }] });
  const window = page(html, { url: 'https://margin.example/post.html' });
  const posted = [];
  const ups = [];
  window.addEventListener('message', (e) => posted.push(e.data));
  window.addEventListener('preview:up', (e) => ups.push(e.detail));
  const [api, ...rest] = SCRIPTS;
  run(window, api);
  before?.(window);
  run(window, ...rest);
  return { window, document: window.document, posted, ups };
}

// A message to the window from the window itself, as a script of the page's posts it.
const fromItself = (window, data) => vm.runInContext(`window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(data)}, source: window, origin: location.origin }))`, window);

const POST = '---\nreviewer m: Maria\n---\n\nThe dog.\n~m Which dog?\n\n[Another post](other.md) and [a heading](#nowhere).\n';

test('a page that names no app is on its own; the app\'s frame isn\'t', () => {
  assert.equal(alone(POST).window.Preview.alone, true);
  assert.equal(preview().window.Preview.alone, false);
});

test('on its own, nothing is posted up: what would be is sent to the window as preview:up', async () => {
  const { window, posted, ups } = alone(POST);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(posted, [], 'nothing posted to the window, which is its own parent');
  assert.ok(ups.some((m) => m.type === 'ready'));
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true }));
  assert.ok(!ups.some((m) => m.type === 'key'), 'no keys for an app');
});

test('on its own, the page that\'s there is worked as it is: each feature\'s hooks run on it', () => {
  let restored = null;
  const { document } = alone(POST, { before: (w) => w.Preview.register({ keep: () => 'kept', restore: (root, kept) => { restored = [root, kept]; } }) });
  assert.equal(restored[0], document.body);
  assert.equal(restored[1], 'kept');
  assert.equal(document.querySelector('.gm-doc')?.getAttribute('role'), 'main');
});

test('on its own, ⌘P and ⌘S are the browser\'s', () => {
  const { window, document } = alone(POST);
  for (const key of ['p', 's']) {
    const e = new window.KeyboardEvent('keydown', { key, metaKey: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(e);
    assert.equal(e.defaultPrevented, false, key);
  }
  // In the app's frame, they're the app's.
  const p = preview();
  const e = new p.window.KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true });
  p.document.body.dispatchEvent(e);
  assert.equal(e.defaultPrevented, true);
});

test('on its own, a link to another page is followed as a link, and one to a heading it hasn\'t is the browser\'s', () => {
  const { window, document, ups } = alone(POST);
  for (const href of ['other.md', '#nowhere']) {
    const a = document.querySelector(`a[href="${href}"]`);
    assert.ok(a, href);
    const e = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    a.dispatchEvent(e);
    assert.equal(e.defaultPrevented, false, href);
  }
  assert.ok(!ups.some((m) => m.type === 'follow'));
});

test('on its own, the legend\'s filters work on the page as served', () => {
  const { window, document } = alone(POST);
  const chip = document.querySelector('.gm-legend button[data-filter="by"]');
  assert.ok(chip, 'drawn live, the legend has its filters');
  chip.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  assert.equal(chip.getAttribute('aria-pressed'), 'true');
});

test('on its own, a script of the page\'s draws it again by posting render to the window, and no other window can', async () => {
  const { window, document } = alone(POST);
  const send = (data, init) => window.dispatchEvent(new window.MessageEvent('message', { data, ...init }));
  send({ type: 'render', css: '.x{}', body: '<p>From a stranger.</p>' }, { source: {}, origin: 'https://elsewhere.example' });
  assert.doesNotMatch(document.body.innerHTML, /stranger/);
  fromItself(window, { type: 'render', css: '.drawn{}', body: '<p data-line="4">Drawn again.</p>' });
  assert.match(document.body.innerHTML, /Drawn again\./);
  assert.equal(document.getElementById('theme').textContent, '.drawn{}');
});

test('a page with no #theme gets one when it\'s drawn again', () => {
  const window = page('<p>Here.</p>', { url: 'https://margin.example/' });
  run(window, ...SCRIPTS);
  assert.equal(window.document.getElementById('theme'), null);
  fromItself(window, { type: 'render', css: 'p{}', body: '<p>Again.</p>' });
  assert.equal(window.document.getElementById('theme').textContent, 'p{}');
  assert.match(window.document.body.innerHTML, /Again\./);
});
