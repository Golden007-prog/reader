/**
 * A review copy's own script (#68, src/review.js), bundled with reader's
 * renderer into one classic script, written into the page after the
 * preview's scripts and `window.ReviewCopy`, what the copy is: `{ copy,
 * file, reviewers, name, reads, drawn, images, send? }`.
 *
 * The page is the preview on its own (`Preview.alone`, gh-317), and the
 * composer (gh-320) writes on it as the reviewer: one of `reviewers`,
 * asked once when there are several. What it makes goes to this page's
 * sink, which keeps each aside as a change to the copy as it was sent
 * (features/asides/review.js), in this browser's storage under the copy's
 * id, and draws the page again with them written in. A thread's box is
 * the writer's to tick, so here it can't be. The page's form is the
 * reviewer's to fill in (gh-337): a box ticked, a choice picked, a field
 * or a blank filled in or a date picked goes up as the edit Work would
 * make, and is kept as an answer, its line as answered (src/answers.js),
 * one for each line, the last; on a live page, each is sent as it's made.
 *
 * Send back is pressed once. A copy issued by a reader that can be reached
 * (#69) POSTs the changes there; otherwise, or when that fails, it saves a
 * new copy of this page, `story.<reviewer>.review.html`, with the asides
 * written into the source it carries and `back` saying who sent it and
 * when, for the writer to import. That copy opens as it was sent back,
 * with nothing more to write or send.
 *
 * A live page (`copy.live`, `{ base, until, closed }`), served by reader at
 * `/r/<id>`, is drawn from the branch as it is, and sends each aside as it's
 * written, with the text it was drawn from, `base`; there's no Send back. One
 * that couldn't be sent is kept here, and sent with the next, or by Send
 * again, or, once the page has been drawn again from a newer text, as soon
 * as it opens. Past its `open-until`, it's a record: nothing more is written.
 */

import { render } from '../src/render.js';
import { FEATURES } from '../features/index.js';
import { KINDS, answerable, checkAnswer, applyAnswers } from '../src/answers.js';
import { ready } from './ready.js';

// This page as it came, before anything here changes it, to save again with the asides in it.
const PRISTINE = `<!doctype html>\n${document.documentElement.outerHTML}`;
const asides = FEATURES.find((f) => f.review)?.review;
const copy = window.ReviewCopy;
const source = JSON.parse(document.getElementById('reader-source')?.textContent ?? 'null');
const KEY = `reader-review:${copy?.copy}`;
// A copy sent back as a file says who sent it, and when.
const back = source?.back ?? null;
// A live page, served by the writer's reader.
const live = copy?.live ?? null;

/** What's been written of this copy in this browser, who wrote it, and when it was sent back: `{ changes, who, sentAt }`. */
function loaded() {
  if (back) return { changes: [], who: back.alias, sentAt: back.at };
  try {
    const kept = JSON.parse(localStorage.getItem(KEY));
    if (kept && live) return { changes: Array.isArray(kept.changes) ? kept.changes : [], who: kept.who ?? null, sentAt: null, base: kept.base ?? null };
    if (kept && Array.isArray(kept.changes)) return { changes: kept.changes, who: kept.who ?? null, sentAt: kept.sentAt ?? null };
  } catch {
    /* none, or no storage here */
  }
  return { changes: [], who: null, sentAt: null };
}
function keep() {
  if (back) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    say('This browser won’t keep your asides if the page is closed: send them back before you close it.');
  }
}

const state = loaded();
// What a live page kept from when it was drawn from an older text, to send with that text.
let earlier = null;
if (live && state.base !== live.base) {
  const unsent = state.changes.filter((c) => !c.sent);
  if (unsent.length && state.base) earlier = { base: state.base, changes: unsent };
  state.changes = [];
}
if (live) state.base = live.base;
const reviewers = copy?.reviewers ?? [];
if (!state.who && reviewers.length === 1) state.who = reviewers[0].alias;
/** Who's reviewing, `{ alias, name }`, once known. */
const who = () => reviewers.find((r) => r.alias === state.who) ?? null;
let page = { src: '', origin: [] };
const lines = () => source.src.split(/\r?\n/).length;
// The lines of the copy there's something to fill in on, found once it's known it's a copy.
let open = null;
const openLines = () => (open ??= answerable(source.src));
const isAnswer = (c) => KINDS.includes(c?.kind);

/**
 * The copy with `changes` written in: its answers, each over its line, then
 * its asides, as the asides feature writes them: `{ src, origin }`.
 */
function written(changes) {
  const plainChanges = bare(changes);
  return asides.apply(applyAnswers(source.src, plainChanges.filter(isAnswer)), plainChanges.filter((c) => !isAnswer(c)));
}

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
/** The changes as `apply` takes them, without what this page keeps of each. */
const bare = (changes) => changes.map((c) => {
  const { sent, ...change } = c;
  return sent === undefined ? c : change;
});

function draw() {
  page = written(state.changes);
  const read = (rel) => {
    if (Object.hasOwn(copy.reads ?? {}, rel)) return copy.reads[rel];
    throw new Error(`${rel} wasn't sent with the copy`);
  };
  const out = render(page.src, { file: source.file, read, lines: true, drawn: copy.drawn ?? undefined });
  const body = out.body.replace(IMG_SRC, inline).replace(BACKDROP_URL, inline);
  const data = { type: 'render', css: out.css, body, working: true, source: page.src, writer: who()?.name ?? '' };
  // To the preview's scripts, as from the page itself (Preview.fromApp).
  window.dispatchEvent(new MessageEvent('message', { data, source: window, origin: location.origin }));
  document.body.append(bar);
  // A thread is the writer's to resolve.
  for (const b of document.querySelectorAll('button.gm-resolve')) {
    b.disabled = true;
    b.title = 'Only the writer resolves a thread';
  }
  tell();
}

/** The text of the line `at` of the page, as it shows it. */
function textOf(at) {
  const el = [...document.querySelectorAll(`.gm-speaker [data-line="${at}"], .gm-asides [data-line="${at}"]`)].at(-1);
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000);
}

/** The composer's sink: an aside kept as a change to the copy, and the page drawn with it. */
function sink(record) {
  if (state.sentAt) throw new Error('This copy has been sent back: nothing more can be sent from it.');
  if (live?.closed) throw new Error('This page is closed for asides: it takes no more.');
  const why = asides.textRefused(record.text.trim());
  if (why) throw new Error(`It can’t be sent back as it is: ${why}.`);
  const line = asides.sentLine(page.src, page.origin, record.line);
  if (line == null) throw new Error('That line isn’t one of the copy’s.');
  const change = asides.check({ kind: 'aside', id: newId(), ...record, line, lineText: textOf(page.origin.indexOf(line)), text: record.text.trim() }, { alias: who()?.alias, lines: lines() });
  const changes = [...state.changes, live ? { ...change, sent: false } : change];
  try {
    written(changes);
  } catch (err) {
    throw new Error(plain(err), { cause: err });
  }
  state.changes = changes;
  keep();
  // Once the composer has closed, as it does when the sink takes its aside,
  // so it isn't kept over the drawing and opened again.
  setTimeout(draw);
  if (live) flush();
}

/**
 * The page's own edits, made as Work makes them (a box ticked, a field
 * filled in), as answers to the copy: each line edited, the copy's line it
 * is, as answered; checked as the writer's reader will, and kept, or else
 * put back, saying why. A line answered again replaces its answer.
 */
function answer(edits) {
  const me = who();
  const no = (why) => {
    say(why);
    setTimeout(draw);
  };
  if (!me) return no('Who’s reviewing? Pick your name first, then fill it in.');
  if (state.sentAt || back) return no('This copy has been sent back: nothing more can be sent from it.');
  if (live?.closed) return no('This page is closed: it takes nothing more.');
  const sent = source.src.split(/\r?\n/);
  let changes = state.changes.slice();
  for (const e of edits) {
    if (e.before.length !== e.after.length || e.to - e.from !== e.before.length) return no('Only what’s filled in can be changed here.');
    for (const [k, text] of e.after.entries()) {
      const at = e.from + k;
      const line = page.origin[at];
      if (line == null) return no('Only what’s filled in can be changed here.');
      // A field's, a blank's or a date's, which say what their line reads; else a box's or a choice's.
      const kind = document.querySelector(`[data-line="${at}"][data-text]`) ? 'field' : 'box';
      let change;
      try {
        change = checkAnswer({ kind, id: live ? newId() : `line-${line}`, line, lineText: sent[line], alias: me.alias, text }, { sent: source.src, alias: me.alias, lines: openLines() });
      } catch (err) {
        return no(`That can’t be sent back: ${plain(err)}.`);
      }
      // On a copy, one answer for each line, the last; a line as it was sent has none.
      if (!live) changes = changes.filter((c) => !(isAnswer(c) && c.line === line));
      if (live || text !== sent[line]) changes.push(live ? { ...change, sent: false } : change);
    }
  }
  state.changes = changes;
  keep();
  setTimeout(draw);
  if (live) flush();
}
window.addEventListener('preview:up', (e) => {
  const m = e.detail;
  if (m?.type === 'edit' && m.worked !== false && Array.isArray(m.edits)) answer(m.edits);
});

// What's kept, written in again, less any that no longer can be.
function settle() {
  const good = [];
  for (const c of state.changes) {
    try {
      if (isAnswer(c)) checkAnswer(c, { sent: source.src, alias: c.alias, lines: openLines() });
      written([...good, c]);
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
.rv-pick { display: flex; gap: 8px; }
.rv-pick[hidden], .rv-send[hidden] { display: none; }
.rv-send:disabled { opacity: 0.6; cursor: default; }
.rv-send, .rv-who { box-sizing: border-box; min-height: 32px; min-width: 24px; padding: 0 16px; border: 1.5px solid var(--gm-ink, ButtonText); border-radius: 999px; background: var(--gm-ink, ButtonFace); color: var(--gm-paper, ButtonText); font: 600 0.86rem/1 var(--gm-sans, system-ui, sans-serif); cursor: pointer; }
.rv-send:focus-visible, .rv-who:focus-visible { outline: 2px solid var(--gm-accent, Highlight); outline-offset: 2px; }
@media (forced-colors: active) { .rv-send, .rv-who { border-color: ButtonText; background: ButtonFace; color: ButtonText; } }
@media print { .rv-bar { display: none; } }
`;
const bar = document.createElement('div');
bar.className = 'rv-bar';
bar.setAttribute('role', 'region');
bar.setAttribute('aria-label', 'Review');
const said = Object.assign(document.createElement('p'), { className: 'rv-said' });
said.setAttribute('role', 'status');
const send = Object.assign(document.createElement('button'), { type: 'button', className: 'rv-send', textContent: 'Send back' });
// Who's reviewing, asked once when the copy has several to choose from.
const pick = Object.assign(document.createElement('span'), { className: 'rv-pick' });
pick.setAttribute('role', 'group');
pick.setAttribute('aria-label', 'Reviewing as');
for (const r of reviewers) {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'rv-who', textContent: r.name });
  b.addEventListener('click', () => {
    state.who = r.alias;
    keep();
    start();
    tell();
  });
  pick.append(b);
}
bar.append(said, pick, send);
let note = '';
const plural = (n) => `${n} aside${n === 1 ? '' : 's'}`;
/** How much `changes` are, said: `2 asides and 1 answer`. */
function told(changes) {
  const answers = changes.filter(isAnswer).length;
  const notes = changes.length - answers;
  return [notes && plural(notes), answers && `${answers} answer${answers === 1 ? '' : 's'}`].filter(Boolean).join(' and ') || plural(0);
}
// What the reviewer can do here, before they've done any.
const hint = () => (openLines().size ? 'Fill it in, or write an aside beside any line' : 'Write an aside beside any line');

function say(text) {
  note = text;
  tell();
}
function tell() {
  const me = who();
  pick.hidden = Boolean(me);
  send.hidden = !me;
  send.disabled = Boolean(state.sentAt);
  send.textContent = state.sentAt ? 'Sent' : 'Send back';
  const n = state.changes.length;
  const when = state.sentAt && new Date(state.sentAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (back) {
    said.textContent = note || `Reviewed by ${me?.name ?? 'the reviewer'}, sent back on ${when}.`;
    return;
  }
  if (live?.closed) {
    pick.hidden = true;
    send.hidden = true;
    said.textContent = note || 'This page is closed for asides: it’s a record now.';
    return;
  }
  if (!me) {
    said.textContent = note || 'Who’s reviewing?';
    return;
  }
  if (live) {
    const unsent = [...state.changes.filter((c) => !c.sent), ...(earlier?.changes ?? [])];
    send.hidden = !unsent.length;
    send.disabled = sending;
    send.textContent = 'Send again';
    const answered = state.changes.filter((c) => c.sent && isAnswer(c)).length;
    const done = mine() + state.changes.filter((c) => c.sent && !isAnswer(c)).length;
    const sentSaid = [done && plural(done), answered && `${answered} answer${answered === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
    said.textContent = note || (unsent.length
      ? `Reviewing as ${me.name}. ${told(unsent)} not sent yet, kept here.`
      : `Reviewing as ${me.name}. ${sentSaid ? `${sentSaid} sent` : hint()}.`);
    return;
  }
  const count = n ? told(state.changes) : hint();
  said.textContent = note || (state.sentAt ? `Reviewed as ${me.name}. ${told(state.changes)}, sent back on ${when}.` : `Reviewing as ${me.name}. ${count}.`);
}

// How long a POST may take before the page gives up on it and saves the file.
const SEND_TIMEOUT = 15000;

/**
 * POSTs `changes` to the writer's reader: null once it has them, or else
 * what kept them from it, to say.
 */
async function post(changes, base) {
  let res;
  try {
    res = await fetch(copy.send.url, {
      method: 'POST',
      body: JSON.stringify({ copy: copy.copy, token: copy.send.token, ...(base && { base }), changes: bare(changes) }),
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


/** How many asides and replies of the reviewer's the page was drawn with, each counted once. */
function mine() {
  const me = who();
  if (!me) return 0;
  const mark = new RegExp(`^[ \\t]*(~~?)${me.alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
  let n = 0;
  let last = null;
  for (const line of source.src.split(/\r?\n/)) {
    const m = mark.exec(line);
    if (m && m[1] !== last) n++;
    last = m ? m[1] : null;
  }
  return n;
}

// A live page's sending: what's not sent yet goes, and the next waits for it.
let sending = false;
async function flush() {
  if (sending || !live || !copy.send) return;
  sending = true;
  tell();
  let why = null;
  if (earlier) {
    why = await post(earlier.changes, earlier.base);
    if (!why) earlier = null;
  }
  const unsent = state.changes.filter((c) => !c.sent);
  if (!why && unsent.length) {
    why = await post(unsent, live.base);
    if (!why) for (const c of unsent) c.sent = true;
  }
  sending = false;
  keep();
  say(why ? `${why}: what’s not sent yet is kept here, and goes with what you do next, or by Send again.` : '');
}

send.addEventListener('click', async () => {
  if (live) return flush();
  if (state.sentAt) return;
  if (!state.changes.length) return say('Nothing to send yet: fill something in, or write an aside beside a line, first.');
  const changes = state.changes;
  let why = '';
  if (copy.send) {
    send.disabled = true;
    say(`Sending ${told(changes)} back…`);
    why = await post(changes);
    if (!why) {
      sent();
      say(`Sent ${told(changes)} back to the writer’s reader.`);
      setTimeout(() => say(''), 8000);
      return;
    }
  }
  const name = `${copy.name}.${slug(who().name)}.review.html`;
  const blob = new Blob([sentBack()], { type: 'text/html' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  sent();
  say(why
    ? `${why}, so this copy, with your ${told(changes)}, is saved as ${name} instead: send that file to the writer.`
    : `Saved this copy, with your ${told(changes)}, as ${name}: send that file to the writer.`);
  setTimeout(() => say(''), why ? 20000 : 12000);
});

// A value as a script's text, safe inside the page, as src/review.js writes it.
const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
/** A reviewer's name as part of a file's, as src/review.js makes it: `Maria José` -> `maria-jose`. */
const slug = (name) => String(name).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'reviewer';

/** This page again, carrying the copy with the reviewer's asides written in, and who sent it back, and when. */
function sentBack() {
  const me = who();
  const carried = { ...source, src: written(state.changes).src, back: { reviewer: me.name, alias: me.alias, at: new Date().toISOString() } };
  return PRISTINE.replace(/(<script type="application\/json" id="reader-source">)[\s\S]*?(<\/script>)/, (m, open, close) => `${open}${json(carried)}${close}`);
}

function sent() {
  state.sentAt = new Date().toISOString();
  keep();
  tell();
}

// The composer, once it's known who's writing, while there's still something to send.
let started = false;
function start() {
  if (started || back || state.sentAt || !who() || live?.closed) return;
  started = true;
  window.Asides.setUp({ sink, me: who().name });
  draw();
}

if (asides && copy && source) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: STYLE }));
  ready(source.src).then(() => {
    settle();
    start();
    draw();
    if (earlier && who()) flush();
  });
}
