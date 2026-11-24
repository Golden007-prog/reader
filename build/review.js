/**
 * A review copy's own script (#68, src/review.js), bundled with reader's
 * renderer into one classic script, written into the page after the
 * preview's scripts and `window.ReviewCopy`, what the copy is: `{ copy,
 * file, reviewer, alias, name, reads, drawn, images }`.
 *
 * The page is the preview on its own (`Preview.alone`, gh-317), and the
 * composer (gh-320) writes on it as the reviewer: what it makes goes to
 * this page's sink, which keeps each aside as a change to the copy as it
 * was sent (features/asides/review.js), in this browser's storage under
 * the copy's id, and draws the page again with them written in, as the
 * server will write them. Send back downloads them as
 * `story.<reviewer>.review`, `{ copy, changes }`: what hasn't been sent
 * yet, or, with nothing new, all of it again. It never carries the
 * document.
 *
 * A copy issued by a reader that can be reached from elsewhere (#69) says
 * where, `send: { url, token }`, and Send back POSTs the same there, with
 * the token, as text/plain, a simple request with no preflight; the page's
 * policy lets it reach that address and no other. Where it can't connect,
 * or the reader doesn't take it, it downloads the file instead, and says
 * which it did.
 */

import { render } from '../src/render.js';
import { FEATURES } from '../features/index.js';
import { ready } from './ready.js';

const asides = FEATURES.find((f) => f.review)?.review;
const copy = window.ReviewCopy;
const source = JSON.parse(document.getElementById('reader-source')?.textContent ?? 'null');
const KEY = `reader-review:${copy?.copy}`;

/** What's been written and sent of this copy, in this browser: `{ changes, sent }`. */
function loaded() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY));
    if (kept && Array.isArray(kept.changes)) return { changes: kept.changes, sent: Array.isArray(kept.sent) ? kept.sent : [] };
  } catch {
    /* none, or no storage here */
  }
  return { changes: [], sent: [] };
}
function keep() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    say('This browser won’t keep your asides if the page is closed: send them back before you close it.');
  }
}

const state = loaded();
let page = { src: '', origin: [] };
const lines = () => source.src.split(/\r?\n/).length;

/** What a change's refusal says to the reviewer, without its id. */
const plain = (err) => String(err?.message ?? err).replace(/^(?:Change [\w-]+|A change): /, '');

/** An id for a change: random, as two reviewers' never meet. */
function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// The page's images were put in it; drawn again, each is put in again.
const IMG_SRC = /(<img\b[^>]*?\ssrc=")([^"]*)(")/g;
const BACKDROP_URL = /(background-image: url\(&quot;)(.*?)(&quot;\))/g;
const inline = (m, before, src, after) => `${before}${copy.images?.[src] ?? src}${after}`;

/** The page drawn again, as the copy with the reviewer's asides in it. */
function draw() {
  page = asides.apply(source.src, state.changes);
  const read = (rel) => {
    if (Object.hasOwn(copy.reads ?? {}, rel)) return copy.reads[rel];
    throw new Error(`${rel} wasn't sent with the copy`);
  };
  const out = render(page.src, { file: source.file, read, lines: true, drawn: copy.drawn ?? undefined });
  const body = out.body.replace(IMG_SRC, inline).replace(BACKDROP_URL, inline);
  const data = { type: 'render', css: out.css, body, working: true, source: page.src, writer: copy.reviewer };
  // To the preview's scripts, as from the page itself (Preview.fromApp).
  window.dispatchEvent(new MessageEvent('message', { data, source: window, origin: location.origin }));
  document.body.append(bar);
  tell();
}

/** The text of the line `at` of the page, as it shows it. */
function textOf(at) {
  const el = [...document.querySelectorAll(`.gm-speaker [data-line="${at}"], .gm-asides [data-line="${at}"]`)].at(-1);
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000);
}

/** The composer's sink: an aside kept as a change to the copy, and the page drawn with it. */
function sink(record) {
  const why = asides.textRefused(record.text.trim());
  if (why) throw new Error(`It can’t be sent back as it is: ${why}.`);
  const line = asides.sentLine(page.src, page.origin, record.line);
  if (line == null) throw new Error('That line isn’t one of the copy’s.');
  const change = asides.check({ kind: 'aside', id: newId(), ...record, line, lineText: textOf(page.origin.indexOf(line)), text: record.text.trim() }, { alias: copy.alias, lines: lines() });
  const changes = [...state.changes, change];
  try {
    asides.apply(source.src, changes);
  } catch (err) {
    throw new Error(plain(err), { cause: err });
  }
  state.changes = changes;
  keep();
  // Once the composer has closed, as it does when the sink takes its aside,
  // so it isn't kept over the drawing and opened again.
  setTimeout(draw);
}

// What's kept, written in again, less any that no longer can be.
function settle() {
  const good = [];
  for (const c of state.changes) {
    try {
      asides.apply(source.src, [...good, c]);
      good.push(c);
    } catch {
      /* left out */
    }
  }
  state.changes = good;
}

// The bar: who's reviewing, how much is written, and Send back.
const STYLE = `
.rv-bar { position: fixed; right: 16px; bottom: 16px; z-index: 10; display: flex; align-items: center; gap: 12px; max-width: calc(100vw - 32px); box-sizing: border-box; padding: 8px 8px 8px 14px; border: 1.5px solid var(--gm-control-ink, CanvasText); border-radius: 999px; background: var(--gm-paper, Canvas); color: var(--gm-ink, CanvasText); font: 0.86rem/1.3 var(--gm-sans, system-ui, sans-serif); box-shadow: 0 2px 10px rgb(0 0 0 / 0.12); }
.rv-said { margin: 0; }
.rv-send { box-sizing: border-box; min-height: 32px; min-width: 24px; padding: 0 16px; border: 1.5px solid var(--gm-ink, ButtonText); border-radius: 999px; background: var(--gm-ink, ButtonFace); color: var(--gm-paper, ButtonText); font: 600 0.86rem/1 var(--gm-sans, system-ui, sans-serif); cursor: pointer; }
.rv-send:focus-visible { outline: 2px solid var(--gm-accent, Highlight); outline-offset: 2px; }
@media (forced-colors: active) { .rv-send { border-color: ButtonText; background: ButtonFace; color: ButtonText; } }
@media print { .rv-bar { display: none; } }
`;
const bar = document.createElement('div');
bar.className = 'rv-bar';
bar.setAttribute('role', 'region');
bar.setAttribute('aria-label', 'Review');
const said = Object.assign(document.createElement('p'), { className: 'rv-said' });
said.setAttribute('role', 'status');
const send = Object.assign(document.createElement('button'), { type: 'button', className: 'rv-send', textContent: 'Send back' });
bar.append(said, send);
let note = '';

function say(text) {
  note = text;
  tell();
}
function tell() {
  const n = state.changes.length;
  const unsent = state.changes.filter((c) => !state.sent.includes(c.id)).length;
  const count = n ? `${n} aside${n === 1 ? '' : 's'}${unsent && unsent < n ? `, ${unsent} not sent yet` : unsent ? '' : ', all sent'}` : 'Write an aside beside any line';
  said.textContent = note || `Reviewing as ${copy.reviewer}. ${count}.`;
}

// How long a POST may take before the page gives up on it and saves the file.
const SEND_TIMEOUT = 15000;

/**
 * POSTs `changes` to the writer's reader: null once it has them, or else
 * what kept them from it, to say.
 */
async function post(changes) {
  let res;
  try {
    res = await fetch(copy.send.url, {
      method: 'POST',
      body: JSON.stringify({ copy: copy.copy, token: copy.send.token, changes }),
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout?.(SEND_TIMEOUT),
    });
  } catch {
    return 'The writer’s reader couldn’t be reached from here';
  }
  if (res.ok) return null;
  let why = '';
  try {
    why = (await res.json()).error ?? '';
  } catch {
    /* not said */
  }
  if (res.status === 429) why = 'too many have been sent for now';
  return `The writer’s reader didn’t take them${why ? ` (${plain(why).replace(/\.$/, '')})` : ''}`;
}

const plural = (n) => `${n} aside${n === 1 ? '' : 's'}`;

send.addEventListener('click', async () => {
  if (!state.changes.length) return say('Nothing to send yet: write an aside beside a line first.');
  const fresh = state.changes.filter((c) => !state.sent.includes(c.id));
  const changes = fresh.length ? fresh : state.changes;
  let why = '';
  if (copy.send) {
    send.disabled = true;
    say(`Sending ${plural(changes.length)} back…`);
    why = await post(changes);
    send.disabled = false;
    if (!why) {
      sent(changes);
      say(`Sent ${plural(changes.length)} back to the writer’s reader.`);
      setTimeout(() => say(''), 8000);
      return;
    }
  }
  const blob = new Blob([`${JSON.stringify({ copy: copy.copy, changes }, null, 2)}\n`], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: copy.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  sent(changes);
  say(why
    ? `${why}, so ${plural(changes.length)} ${changes.length === 1 ? 'is' : 'are'} saved as ${copy.name} instead: send that file to the writer.`
    : `Saved ${plural(changes.length)} as ${copy.name}: send that file to the writer.`);
  setTimeout(() => say(''), why ? 20000 : 8000);
});

function sent(changes) {
  state.sent = [...new Set([...state.sent, ...changes.map((c) => c.id)])];
  keep();
}

if (asides && copy && source) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: STYLE }));
  window.Asides.setUp({ sink, me: copy.reviewer });
  ready(source.src).then(() => {
    settle();
    draw();
  });
}
