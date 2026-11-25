/**
 * Draws a line from each mark to each aside about it, in the aside's
 * colour, as a pen would across the margin; hovering either one picks out
 * both, and the line. Lines are drawn again whenever what they join may
 * have moved: a render, the page or a slide changing size, a step showing,
 * the fonts arriving, and just before printing. An aside that isn't beside
 * its words (a page too narrow for the margin) gets no line: it names the
 * words at its start. A thread's Resolve button writes its aside's `[x]`
 * (gh-199). The legend's chips filter the asides by who and what about,
 * dimming the rest, as the address keeps it (gh-21). And the composer
 * writes one from the page (gh-320), in Work and Edit. Runs in the preview
 * frame.
 */
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  let frame = 0;
  const later = () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); });
  };

  function draw() {
    for (const doc of document.querySelectorAll('.gm-doc')) drawIn(doc);
  }

  const shown = (el) => el.getClientRects().length > 0
    && (el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true);

  function drawIn(doc) {
    let svg = doc.querySelector(':scope > svg.mk-lines');
    const cells = [...doc.querySelectorAll('.gm-aside-cell[data-mark]')];
    if (!cells.length) {
      svg?.remove();
      return;
    }
    if (!svg) {
      svg = document.createElementNS(NS, 'svg');
      svg.classList.add('mk-lines');
      svg.setAttribute('aria-hidden', 'true');
      doc.append(svg);
    }
    // A slide is scaled to fit: measure on screen, draw in the page's own units.
    const box = doc.getBoundingClientRect();
    const scale = box.width / doc.offsetWidth || 1;
    const at = (x, y) => [(x - box.left) / scale, (y - box.top) / scale];
    svg.setAttribute('width', doc.offsetWidth);
    svg.setAttribute('height', doc.offsetHeight);

    const paths = [];
    // Lines sharing a gap between lines of text run beside each other in it.
    const lanes = new Map();
    for (const cell of cells) {
      const id = cell.dataset.mark;
      const mark = doc.querySelector(`.mk[data-mark="${CSS.escape(id)}"]`);
      if (!mark || !shown(mark) || !shown(cell)) continue;
      const c = cell.getBoundingClientRect();
      const rects = [...mark.getClientRects()];
      // Level with the aside's first line, at its rule.
      const lead = (parseFloat(getComputedStyle(cell).lineHeight) || 18) * scale / 2;
      const ty = c.top + lead;
      const right = Math.max(...rects.map((r) => r.right));
      const left = Math.min(...rects.map((r) => r.left));
      const column = (mark.closest('.gm-speaker') ?? mark.parentElement).getBoundingClientRect();
      // From the end of the mark's last line when the aside is to the right,
      // or the start of its first when the columns are swapped.
      let r, x, edge, tx;
      if (c.left >= right - 1) {
        r = rects.reduce((a, b) => (b.right >= a.right ? b : a));
        [x, edge, tx] = [r.right, Math.max(column.right, r.right), c.left];
      } else if (c.right <= left + 1) {
        r = rects[0];
        [x, edge, tx] = [r.left, Math.min(column.left, r.left), c.right];
      } else {
        continue;
      }
      // Down into the gap under its line of text, along it to the column's
      // edge, and across the margin to the aside: never through the words.
      const block = mark.closest('p, li, h1, h2, h3, h4, h5, h6, td, th') ?? mark.parentElement;
      const height = (parseFloat(getComputedStyle(block).lineHeight) || r.height) * scale;
      const gap = Math.round(r.top + r.height / 2 + height / 2);
      const lane = gap + 2.5 * scale * (lanes.get(gap) ?? 0);
      lanes.set(gap, (lanes.get(gap) ?? 0) + 1);
      const y = mark.matches('.mk-underline, .mk-dotted, .mk-wavy') ? r.bottom - scale : r.top + r.height / 2;
      const [x1, y1] = at(x, y);
      const [xl, yl] = at(edge, lane);
      const [x2, y2] = at(tx, ty);
      const dir = Math.sign(x2 - x1) || 1;
      const turn = Math.min(Math.abs(yl - y1) + 4, Math.abs(xl - x1) / 2) * dir;
      const bend = (x2 - xl) / 2;
      const f = (n) => n.toFixed(1);
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', `M${f(x1)},${f(y1)} C${f(x1 + turn)},${f(y1)} ${f(x1)},${f(yl)} ${f(x1 + turn)},${f(yl)}`
        + ` L${f(xl)},${f(yl)} C${f(xl + bend)},${f(yl)} ${f(x2 - bend)},${f(y2)} ${f(x2)},${f(y2)}`);
      path.dataset.mark = id;
      const ink = getComputedStyle(cell).getPropertyValue('--mk').trim();
      if (ink) path.style.setProperty('--mk', ink);
      if (cell.classList.contains('mk-on')) path.classList.add('mk-on');
      paths.push(path);
    }
    svg.replaceChildren(...paths);
  }

  Preview.register({
    restore() {
      later();
      sizes.disconnect();
      for (const doc of document.querySelectorAll('.gm-doc')) sizes.observe(doc);
    },
  });
  const sizes = new ResizeObserver(later);
  // A step showing, or anything else restyled -- but not this script's own
  // lines, nor what hovering picks out.
  new MutationObserver((records) => {
    if (records.some((r) => !r.target.closest?.('.mk-lines, .mk, .gm-aside-cell[data-mark]'))) later();
  }).observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'hidden'], subtree: true });
  document.addEventListener('transitionend', (e) => { if (!e.target.closest?.('.mk-lines')) later(); });
  // A tab picked shows its asides and marks, and hides another's.
  document.addEventListener('change', (e) => { if (e.target.matches?.('input.tab-pick')) later(); });
  window.addEventListener('preview:drawn', later);
  document.fonts?.ready.then(later);
  // Printing lays the page out again, at the paper's width, before a frame is drawn.
  window.addEventListener('beforeprint', draw);
  window.addEventListener('afterprint', draw);

  const pick = (id, on) => {
    for (const el of document.querySelectorAll(`[data-mark="${CSS.escape(id)}"]`)) el.classList.toggle('mk-on', on);
  };
  for (const [type, on] of [['mouseover', true], ['mouseout', false]]) {
    document.addEventListener(type, (e) => {
      const el = e.target.closest?.('.mk[data-mark], .gm-aside-cell[data-mark]');
      if (!el || el.contains(e.relatedTarget)) return;
      pick(el.dataset.mark, on);
    });
  }

  // What's been folded or opened by hand is kept over a render, as typing
  // makes one, by the aside's first line; written nowhere.
  const folds = new Map();
  const firstLine = (d) => d.querySelector(':scope > summary')?.textContent.trim();
  // Opened because it's a line and no more (measure) isn't opened by hand.
  const opening = new WeakSet();
  document.addEventListener('toggle', (e) => {
    if (!e.target.matches?.('details.gm-thread')) return;
    if (opening.has(e.target)) return void opening.delete(e.target);
    folds.set(firstLine(e.target), e.target.open);
  }, true);
  // An aside that's a line and no more, no replies under it, has nothing to
  // fold: it's shown open, with no chevron, and its line takes no click.
  // Whether it is depends on the margin's width, so it's measured each time,
  // though not while it's out of sight, in a folded section, where it has
  // no width: it's measured once it shows (the page grows, and is watched),
  // and folded then if it was folded before.
  function measure() {
    for (const d of document.querySelectorAll('details.gm-thread')) {
      if (d.checkVisibility && !d.checkVisibility()) continue;
      const summary = d.querySelector(':scope > summary');
      let one = d.children.length === 1;
      if (one) {
        d.classList.add('gm-measuring');
        one = summary.scrollWidth <= summary.clientWidth + 1;
        d.classList.remove('gm-measuring');
      }
      d.classList.toggle('gm-one-line', one);
      const open = one || (folds.get(firstLine(d)) ?? d.open);
      if (open === d.open) continue;
      if (one) opening.add(d);
      d.open = open;
    }
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('details.gm-one-line > summary') && !e.target.closest('a, button')) e.preventDefault();
  });
  // ⌘⌥[ folds every aside to its first line, and ⌘⌥] opens every one, as
  // they do every heading (`preview:fold-all`); kept as folding by hand is,
  // so an aside stays folded when the section it's in is opened again.
  window.addEventListener('preview:fold-all', (e) => {
    const open = e.detail?.folded !== true;
    // Every one, a line and no more or not: one out of sight may not be.
    for (const d of document.querySelectorAll('details.gm-thread')) {
      folds.set(firstLine(d), open);
      if (!d.classList.contains('gm-one-line')) d.open = open;
    }
  });
  new ResizeObserver(() => measure()).observe(document.documentElement);

  Preview.register({
    restore() {
      for (const d of document.querySelectorAll('details.gm-thread')) {
        const open = folds.get(firstLine(d));
        if (open != null && open !== d.open) d.open = open;
      }
      measure();
    },
  });

  // A thread's check (gh-199) writes its aside's line, `[x]` or
  // `[ ]`, as a heading's Done does; the re-render that follows folds the
  // thread, or opens it. Where the page can't be worked, it's shut.
  document.addEventListener('click', (e) => {
    const button = e.target.closest?.('button.gm-resolve');
    if (!button) return;
    // In the aside's first line, which folds it: pressed, it doesn't.
    e.preventDefault();
    if (button.disabled || !Preview.workable) return;
    const line = Number(button.dataset.line);
    const was = button.getAttribute('aria-pressed') === 'true';
    const as = (on) => (on ? button.dataset.on : button.dataset.off);
    Preview.edit([{ from: line, to: line + 1, before: [as(was)], after: [as(!was)] }], { undo: true });
    button.setAttribute('aria-pressed', String(!was));
  });

  // The legend's filter (gh-21): its chips toggle which reviewers' and which
  // topics' asides show, any of the reviewers picked, and any of the topics,
  // both when both are; the others are dimmed, not taken away, so where they
  // are still shows. A thread shows when any voice in it does, and each
  // other voice in it is dimmed, the aside that opened it too. The writer's own asides aren't filtered. It's kept
  // in the address, `?by=%23&about=c`, not the file.
  const chosen = () => ({ by: [...(Preview.address.by ?? '')], about: [...(Preview.address.about ?? '')] });
  const voiced = (el) => Boolean(el.dataset.by || el.dataset.about);
  const shows = (el, { by, about }) => (!by.length || by.includes(el.dataset.by))
    && (!about.length || [...(el.dataset.about ?? '')].some((a) => about.includes(a)));

  function filter() {
    const f = chosen();
    const on = f.by.length + f.about.length > 0;
    for (const legend of document.querySelectorAll('.gm-legend[role="group"]')) {
      for (const b of legend.querySelectorAll('button[data-filter]')) b.setAttribute('aria-pressed', String(f[b.dataset.filter].includes(b.dataset.alias)));
      const clear = legend.querySelector('.gm-legend-clear');
      if (clear) clear.hidden = !on;
    }
    for (const cell of document.querySelectorAll('.gm-aside-cell')) {
      const replies = [...cell.querySelectorAll('.gm-reply')];
      const voices = [cell, ...replies].filter(voiced);
      const thread = !on || !voices.length || voices.some((v) => shows(v, f));
      cell.classList.toggle('gm-filtered-out', !thread);
      // In a thread that shows, each voice that doesn't is dimmed, the aside
      // that opened it as well as a reply: its first line and the rest of it.
      const opener = [...(cell.querySelector(':scope > .gm-thread')?.children ?? [])].filter((el) => !el.matches('.gm-replies'));
      for (const el of opener) el.classList.toggle('gm-filtered-out', on && thread && voiced(cell) && !shows(cell, f));
      for (const r of replies) r.classList.toggle('gm-filtered-out', on && thread && voiced(r) && !shows(r, f));
    }
    later();
  }
  Preview.register({ restore: filter });
  window.addEventListener('preview:address', filter);

  document.addEventListener('click', (e) => {
    const chip = e.target.closest?.('.gm-legend button[data-filter]');
    const clear = e.target.closest?.('.gm-legend .gm-legend-clear');
    if (!chip && !clear) return;
    const f = chosen();
    if (clear) f.by = f.about = [];
    else {
      const list = f[chip.dataset.filter];
      const at = list.indexOf(chip.dataset.alias);
      if (at < 0) list.push(chip.dataset.alias);
      else list.splice(at, 1);
    }
    Preview.setAddress({ ...Preview.address, by: f.by.join(''), about: f.about.join('') });
    if (clear) document.querySelector('.gm-legend button[data-filter]')?.focus();
  });

  // The composer (gh-320): an aside written from the page, in Work and
  // Edit, a page past its time too, as it's about the record and changes
  // nothing in it; not on a slide. Beside the line the pointer is level
  // with, the selection is in or the keyboard is on, a button opens it,
  // about that line, or about the words selected in it, with a way to mark
  // them; a thread's Reply opens it for a reply. What it makes is an aside
  // record, `{ line, alias, topics, words, nth, style, reply, text }`, as
  // `writeAside` takes it (write.js), and it gives that to the page's sink,
  // whatever keeps asides there: it knows nothing of files. Who's writing
  // is a name, and the reviewer the front matter declares by it writes it,
  // or, with none, the writer's own voice, `~`. The topics the page
  // declares can be picked, and the ways to mark words are the page's own
  // to say (`.gm-compose-key`, index.js).
  //
  //   Asides.setUp({ sink, me })
  //     `sink(record)` keeps an aside, and may return a promise: one that's
  //     refused says why, in the composer, which stays open. `me` is who's
  //     writing, a name or a function giving one. With no sink, there's no
  //     composer. A page of its own sets its own (a review copy, #68).
  //
  //   Asides.intoFile(load)
  //     reader's own sink: the record written into the file as the app's
  //     editor holds it (`Preview.source`), by `writeAside` from what
  //     `load()` gives, and sent as one edit that inserts its lines, from
  //     the line it goes under, which it's checked against, as a tick is,
  //     with one undo. Set up for the page in the app.
  const composing = { sink: null, me: () => '' };
  const lineNo = (el) => (el.dataset.line != null ? Number(el.dataset.line) : null);
  const SPEAKER_LINE = '.gm-speaker [data-line]';
  /** What the page says can go in an aside: `{ reviewers, topics, styles }`, or null. */
  function keyOf() {
    const el = document.querySelector('.gm-compose-key');
    try {
      return el ? JSON.parse(el.dataset.key) : null;
    } catch {
      return null;
    }
  }
  /** Whether an aside can be written here, now. */
  const can = () => Boolean(composing.sink) && !Preview.deck && Boolean(keyOf());
  /** The reviewer who's writing, as the page declares them, or null for the writer's own voice. */
  function voice(key) {
    const me = String(composing.me() ?? '').trim().toLowerCase();
    return (me && key.reviewers.find((r) => r.name.trim().toLowerCase() === me)) || null;
  }
  /** A line an aside can be about: a line of the text, not of code, nor anything in the margin. */
  const aboutable = (el) => el?.matches?.(SPEAKER_LINE) && !el.closest('pre, .gm-asides, .gm-masthead');
  const lineAt = (node) => {
    const el = (node?.nodeType === 1 ? node : node?.parentElement)?.closest?.('[data-line]');
    return aboutable(el) ? el : null;
  };

  // The button beside a line, one on the page, in the margin of the line's
  // row so the keyboard comes to it after the row's own controls.
  let add = null;
  let target = null;   // { el, line, words, nth }
  function button() {
    if (add?.isConnected) return add;
    add = document.createElement('button');
    add.type = 'button';
    add.className = 'gm-compose-add';
    // Pressing it keeps the selection it's about.
    add.addEventListener('pointerdown', (e) => e.preventDefault());
    add.addEventListener('mousedown', (e) => e.preventDefault());
    add.addEventListener('click', () => { if (target) open({ ...target, reply: false }); });
    return add;
  }
  /** The row's margin cell, where what's beside a line goes. */
  const marginOf = (el) => el.closest('.gm-pair')?.children[1] ?? null;
  /**
   * Sets `node` level with `el`'s line (its row at `y`, if it wraps), in
   * the page's own units, as a slide is scaled: `{ gutter, margin }`, where
   * the text's column ends and where the margin's starts, from the left of
   * what `node` is placed in, and whether the margin is beside the text, or
   * under it, on a narrow page.
   */
  function placeBy(node, el, y) {
    const parent = node.offsetParent ?? document.body;
    const box = parent.getBoundingClientRect();
    const scale = box.width / (parent.offsetWidth || box.width) || 1;
    const rects = [...el.getClientRects()];
    const r = (y != null && rects.find((x) => x.top <= y && y < x.bottom)) || rects[0] || el.getBoundingClientRect();
    const speaker = el.closest('.gm-speaker')?.getBoundingClientRect() ?? r;
    const margin = marginOf(el)?.getBoundingClientRect() ?? speaker;
    node.style.top = `${(r.top - box.top) / scale + parent.scrollTop}px`;
    const width = parent.clientWidth || box.width / scale;
    return {
      gutter: Math.max(0, Math.min((speaker.right - box.left) / scale + 4, width - 28)),
      margin: (margin.left - box.left) / scale,
      marginWidth: margin.width / scale,
      width,
      beside: margin.left >= speaker.right - 1,
    };
  }
  /** Puts the button beside `el`'s line, about `words` in it when some are chosen. */
  function aim(el, { words = null, nth = null, y = null, on = true } = {}) {
    if (!can() || !el) return hide();
    const margin = marginOf(el);
    if (!margin) return hide();
    const b = button();
    if (b.parentElement !== margin) margin.prepend(b);
    target = { el, line: lineNo(el), words, nth };
    b.hidden = false;
    b.classList.toggle('gm-on', on);
    b.setAttribute('aria-label', words ? `Write an aside about “${words}”` : 'Write an aside about this line');
    b.title = b.getAttribute('aria-label');
    b.style.left = `${placeBy(b, el, y).gutter}px`;
  }
  // Out of sight till the pointer's near, though the keyboard still finds it.
  function hide() {
    add?.classList.remove('gm-on');
  }
  // Not while it has the keyboard, or the composer is open: what it's about stays put.
  const steady = () => document.activeElement === add || Boolean(form?.isConnected);

  document.addEventListener('pointermove', (e) => {
    if (steady() || !can() || e.target.closest?.('.gm-compose-add')) return;
    // Words selected: the button stays with them, past the line's neighbours on the
    // way to it, till the selection goes.
    if (target?.words && selected()) return;
    const pair = e.target.closest?.('.gm-pair');
    if (!pair || !pair.closest('.gm-doc')) return hide();
    // On the line, or level with it from the margin.
    let el = lineAt(e.target);
    if (!el) {
      const lines = [...pair.querySelectorAll(SPEAKER_LINE)].filter(aboutable);
      el = lines.filter((l) => [...l.getClientRects()].some((r) => r.top <= e.clientY && e.clientY < r.bottom)).at(-1) ?? null;
    }
    if (el && (el !== target?.el || !add?.classList.contains('gm-on'))) aim(el, { y: e.clientY });
  });
  // The keyboard on a line's control brings the button to that line.
  document.addEventListener('focusin', (e) => {
    if (steady() || e.target === add) return;
    const el = lineAt(e.target);
    if (el) aim(el);
  });
  // Words selected in one line: the aside is about them.
  document.addEventListener('selectionchange', () => {
    if (form?.isConnected || !can()) return;
    const chosen = selected();
    if (chosen) aim(chosen.el, chosen);
    else if (target?.words) aim(target.el);
  });
  /** The words selected in one line, which of them they are there, and the line: or null. */
  function selected() {
    const sel = document.getSelection?.();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const el = lineAt(range.startContainer);
    if (!el || lineAt(range.endContainer) !== el) return null;
    const words = sel.toString().trim();
    if (!words || /\n/.test(words)) return null;
    // Which of those words in the line: counted to where the selection starts.
    const before = document.createRange();
    before.setStart(el, 0);
    before.setEnd(range.startContainer, range.startOffset);
    const upTo = before.toString().length + (sel.toString().length - sel.toString().trimStart().length);
    const text = el.textContent;
    let nth = 0;
    for (let i = text.indexOf(words); i !== -1 && i <= upTo; i = text.indexOf(words, i + 1)) nth++;
    return { el, words, nth: Math.max(nth, 1) };
  }

  // The composer itself, under the line in its margin, or under the thread.
  let form = null;
  let opened = null;   // what it's about, `{ line, words, nth, reply }`, and where it came from
  function open(about, kept = {}) {
    close({ focus: false });
    const key = keyOf();
    if (!key || !can()) return;
    const who = voice(key);
    opened = about;
    // Not a <form>: the frame's sandbox submits none, so Write does it.
    form = document.createElement('div');
    form.className = 'gm-composer';
    form.setAttribute('role', 'form');
    form.setAttribute('aria-label', about.reply ? 'Reply' : 'Aside');
    const what = about.reply ? 'Reply' : about.words ? `About “${about.words}”` : 'Aside';
    const head = document.createElement('p');
    head.className = 'gm-compose-head';
    head.textContent = `${what}, ${who ? `as ${who.name}` : 'your own'}`;
    form.append(head);
    // The topics it can be about, each a toggle.
    if (key.topics.length) {
      const topics = document.createElement('div');
      topics.className = 'gm-compose-topics';
      topics.setAttribute('role', 'group');
      topics.setAttribute('aria-label', 'About');
      for (const t of key.topics) {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.alias = t.alias;
        b.textContent = t.name;
        b.setAttribute('aria-pressed', String((kept.topics ?? []).includes(t.alias)));
        b.addEventListener('click', () => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')));
        topics.append(b);
      }
      form.append(topics);
    }
    // How to mark the words, when it's about some.
    if (about.words) {
      const label = document.createElement('label');
      label.className = 'gm-compose-style';
      label.append('Mark them ');
      const pick = document.createElement('select');
      pick.name = 'style';
      for (const [value, name] of [['', 'as the topic does'], ...key.styles.map((st) => [st, st])]) {
        pick.append(Object.assign(document.createElement('option'), { value, textContent: name }));
      }
      pick.value = kept.style ?? '';
      label.append(pick);
      form.append(label);
    }
    const text = document.createElement('textarea');
    text.name = 'text';
    text.rows = 3;
    text.setAttribute('aria-label', about.reply ? 'Reply' : 'Aside');
    text.value = kept.text ?? '';
    form.append(text);
    const said = document.createElement('p');
    said.className = 'gm-compose-error';
    said.setAttribute('role', 'alert');
    said.hidden = true;
    form.append(said);
    const actions = document.createElement('div');
    actions.className = 'gm-compose-actions';
    const write = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Write', className: 'gm-compose-write' });
    write.addEventListener('click', () => submit());
    const cancel = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Cancel', className: 'gm-compose-cancel' });
    cancel.addEventListener('click', () => close());
    actions.append(write, cancel);
    form.append(actions);

    form.addEventListener('keydown', (e) => {
      // Its own keys, not the app's: Esc closes it, rather than leaving Work.
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        e.stopPropagation();
        submit();
      }
    });

    const margin = about.reply ? about.cell.parentElement : marginOf(about.el);
    if (!margin) return void (form = null);
    if (about.reply) about.cell.after(form);
    else margin.prepend(form);
    // Level with its line, over the margin, where the margin's beside the
    // text; under the line, in the margin's place, where it isn't.
    if (!about.reply) {
      form.classList.add('gm-compose-beside');
      const at = placeBy(form, about.el);
      if (at.beside) {
        // As wide as the margin, or a little wider, and kept on the page.
        const width = Math.min(Math.max(at.marginWidth, 224), at.width);
        form.style.width = `${width}px`;
        form.style.left = `${Math.max(0, Math.min(at.margin, at.width - width))}px`;
      } else {
        form.classList.remove('gm-compose-beside');
      }
      // The button it came from is under it, out of sight till it's closed.
      add?.classList.remove('gm-on');
    }
    text.focus({ preventScroll: true });
  }

  /** The record the composer says, as `writeAside` takes it. */
  function record() {
    const key = keyOf();
    const who = voice(key);
    const topics = [...form.querySelectorAll('.gm-compose-topics button[aria-pressed="true"]')].map((b) => b.dataset.alias);
    const style = form.querySelector('select[name="style"]')?.value || undefined;
    const r = { line: opened.line, alias: who?.alias ?? '', topics, reply: Boolean(opened.reply), text: form.querySelector('textarea').value };
    // A reviewer's aside is a thread to resolve; the writer's own is a note.
    if (r.alias && !r.reply) r.box = true;
    if (opened.words && !opened.reply) {
      r.words = opened.words;
      if (opened.nth > 1) r.nth = opened.nth;
      if (style) r.style = style;
    }
    return r;
  }

  async function submit() {
    if (!form) return;
    const said = form.querySelector('.gm-compose-error');
    const r = record();
    if (!r.text.trim()) {
      said.textContent = 'Write something first.';
      said.hidden = false;
      return;
    }
    const mine = form;
    try {
      await composing.sink(r);
    } catch (err) {
      if (form !== mine) return;
      said.textContent = err?.message || String(err);
      said.hidden = false;
      return;
    }
    if (form === mine) close();
  }

  function close({ focus = true } = {}) {
    if (!form) return;
    const from = opened;
    form.remove();
    form = null;
    opened = null;
    if (!focus) return;
    // The keyboard goes back to what opened it.
    const back = from?.reply ? from.cell.querySelector('.gm-reply-add') : add;
    if (back?.isConnected) back.focus({ preventScroll: true });
  }

  // A thread's Reply, at its end, once there's a composer.
  function replies() {
    for (const cell of document.querySelectorAll('.gm-aside-cell[data-thread]')) {
      const has = cell.querySelector('.gm-reply-add');
      if (!can()) {
        has?.remove();
        continue;
      }
      if (has) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'gm-reply-add';
      // Its word drawn, not written, so the thread reads and copies as it did.
      b.setAttribute('aria-label', 'Reply');
      // After the thread, not in it, so it's not taken for more to fold.
      cell.append(b);
    }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('button.gm-reply-add');
    if (!b || !can()) return;
    e.preventDefault();
    const cell = b.closest('.gm-aside-cell');
    open({ line: Number(cell.dataset.thread), reply: true, cell });
  });

  function setUp() {
    replies();
    if (!can()) {
      close({ focus: false });
      add?.remove();
      return;
    }
    // Somewhere for the keyboard to find it from the start: the first line.
    if (!add?.isConnected) aim([...document.querySelectorAll(SPEAKER_LINE)].find(aboutable), { on: false });
  }

  // What's being written is kept over a render, and opened again where
  // it was, if its line is still there.
  Preview.register({
    keep() {
      if (!form) return null;
      const r = record();
      return { about: { ...opened, el: null, cell: null }, text: r.text, topics: r.topics, style: r.style };
    },
    restore(root, kept) {
      form = null;
      setUp();
      if (!kept || !can()) return;
      const { about } = kept;
      if (about.reply) {
        const cell = document.querySelector(`.gm-aside-cell[data-thread="${about.line}"]`);
        if (cell) open({ ...about, cell }, kept);
      } else {
        // The innermost with that line: a paragraph's line, not the paragraph.
        const el = [...document.querySelectorAll(SPEAKER_LINE)].filter((n) => aboutable(n) && lineNo(n) === about.line).at(-1);
        if (el) open({ ...about, el }, kept);
      }
    },
  });

  /** reader's own sink: the record written into the file, as one edit. */
  function intoFile(load) {
    return async (r) => {
      const src = Preview.source;
      if (typeof src !== 'string') throw new Error('There’s no file here to write it into');
      const { writeAside } = await load();
      const was = src.split(/\r?\n/);
      const now = writeAside(src, r).split(/\r?\n/);
      // Where it went in: the one stretch of lines it added, under the line before.
      let at = 0;
      while (at < was.length && was[at] === now[at]) at++;
      if (at < 1) throw new Error('An aside goes under a line');
      const added = now.slice(at, at + now.length - was.length);
      Preview.edit([{ from: at - 1, to: at, before: [was[at - 1]], after: [was[at - 1], ...added] }], { undo: true, worked: false });
    };
  }

  window.Asides = {
    setUp({ sink = null, me = '' } = {}) {
      composing.sink = typeof sink === 'function' ? sink : null;
      composing.me = typeof me === 'function' ? me : () => me;
      setUp();
    },
    intoFile,
  };
  // In the app, an aside goes into the file, in the voice of whoever's
  // writing there. The writer is loaded as a lazy script is, from the
  // frame's own location (CONTRIBUTING.md).
  if (!Preview.alone) {
    window.Asides.setUp({
      sink: intoFile(() => import(new URL('/features/asides/write.js', location.href).href)),
      me: () => Preview.writer,
    });
  }
  window.addEventListener('preview:workable', setUp);
})();
