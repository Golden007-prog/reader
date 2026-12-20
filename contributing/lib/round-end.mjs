// The end of a review round, done from the files, with no judgment in it:
// - an item whose own file's `# [x] Review` is ticked has its box ticked in the
//   day's index and moves from Please look to Done;
// - an item in Done whose `# [ ] Review` is unticked again, as a criterion added
//   to it reopens it, moves back to Please look, its box unticked, with a line
//   to fill saying what's new;
// - each Send to <ai> box ticked, with nothing left waiting on the AI in what
//   it's about (asides-open.mjs), is unticked, so the contributor knows it's done.
// It prints each thing it changed, and each Send still waiting. A moved item's
// line still says where it stood: rewrite it to say how it ended.
//   node round-end.mjs <day folder>
import fs from 'node:fs';
import path from 'node:path';
import { files, open } from './asides-open.mjs';
import { config, literal } from './config.mjs';
import { sentAbout } from './send-watch.mjs';

const REVIEWED = /^#\s+\[[xX]\]\s+Review\b/m;
const UNREVIEWED = /^#\s+\[ \]\s+Review\b/m;
const ITEM_LINK = (n) => `[Its file](gh-${n}/review.md)`;

/** Each item folder in the day with a review.md: { n, reviewed, title }. */
function items(day) {
  const out = new Map();
  for (const e of fs.readdirSync(day, { withFileTypes: true })) {
    const m = /^gh-(\d+)$/.exec(e.name);
    const f = path.join(day, e.name, 'review.md');
    if (!e.isDirectory() || !m || !fs.existsSync(f)) continue;
    const text = fs.readFileSync(f, 'utf8');
    if (!REVIEWED.test(text) && !UNREVIEWED.test(text)) continue;
    const title = /^title:\s*gh-\d+\s+(.*)$/m.exec(text)?.[1].trim() ?? `gh-${m[1]}`;
    out.set(m[1], { n: m[1], reviewed: REVIEWED.test(text), title });
  }
  return out;
}

/** The [start, end) of the `## ` section whose heading starts with `name`, or null. */
function section(lines, name) {
  const start = lines.findIndex((l) => l.startsWith(`## ${name}`));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  return [start, end];
}

/** Where a new list line goes in a section: after its last `- ` line, or after its heading and progress. */
function listEnd(lines, [start, end]) {
  for (let i = end - 1; i > start; i--) if (/^\s*[-*+] /.test(lines[i])) return i + 1;
  let at = start + 1;
  if (/^progress:\[\]/.test(lines[at] ?? '')) at++;
  return at + 1;
}

/**
 * The index's lines with each item put where its file says: `{ lines, said }`.
 * Pure, so a test can give it text.
 */
export function placeItems(text, found) {
  let lines = text.split('\n');
  const said = [];
  // Please look: a `### gh-N` heading, its box line under it.
  for (const it of found.values()) {
    const look = section(lines, 'Please look');
    if (!look) break;
    const head = lines.findIndex((l, i) => i > look[0] && i < look[1] && new RegExp(`^### gh-${it.n}\\b`).test(l));
    if (head < 0) continue;
    let stop = lines.findIndex((l, i) => i > head && /^#{2,3} /.test(l));
    if (stop < 0) stop = lines.length;
    const box = lines.findIndex((l, i) => i > head && i < stop && l.includes(ITEM_LINK(it.n)));
    if (box < 0) continue;
    if (!it.reviewed) {
      if (/^\s*[-*+] \[[xX]\]/.test(lines[box])) {
        lines[box] = lines[box].replace(/\[[xX]\]/, '[ ]');
        said.push(`untick gh-${it.n}: its file's Review isn't ticked`);
      }
      continue;
    }
    // Ticked: its line goes to Done, ticked, with its title.
    const rest = lines[box].replace(/^\s*[-*+] \[[ xX]\] /, '').slice(ITEM_LINK(it.n).length).replace(/^,\s*/, '');
    const m = /^(gh:\S+?\[gh-\d+\])\s*:?\s*(.*)$/.exec(rest);
    const done = m
      ? `- [x] ${ITEM_LINK(it.n)}, ${m[1]} ${it.title}.${m[2] ? ` ${m[2]}` : ''}`
      : `- [x] ${ITEM_LINK(it.n)}, ${rest}`;
    lines.splice(head, stop - head);
    // Keep one blank where the block was, unless another blank is there already.
    if (lines[head - 1]?.trim() === '' && lines[head]?.trim() === '') lines.splice(head, 1);
    const doneSec = section(lines, 'Done');
    if (!doneSec) {
      said.push(`FAIL gh-${it.n}: the index has no Done section to move it to`);
      lines = text.split('\n');
      return { lines, said };
    }
    lines.splice(listEnd(lines, doneSec), 0, done);
    said.push(`done  gh-${it.n}: its file's Review is ticked, so it's ticked and in Done; rewrite its line to say how it ended`);
  }
  // Done: a line with the item's file, whose Review is unticked again.
  for (const it of found.values()) {
    const doneSec = section(lines, 'Done');
    if (!doneSec) break;
    const at = lines.findIndex((l, i) => i > doneSec[0] && i < doneSec[1] && /^\s*[-*+] \[[ xX]\] /.test(l) && l.includes(ITEM_LINK(it.n)));
    if (at < 0) continue;
    if (it.reviewed) {
      if (/^\s*[-*+] \[ \]/.test(lines[at])) {
        lines[at] = lines[at].replace('[ ]', '[x]');
        said.push(`tick  gh-${it.n}: its file's Review is ticked`);
      }
      continue;
    }
    const link = /gh:\S+?\[gh-\d+\]/.exec(lines[at])?.[0] ?? `gh-${it.n}`;
    lines.splice(at, 1);
    const look = section(lines, 'Please look');
    if (!look) {
      said.push(`FAIL gh-${it.n}: the index has no Please look section to move it back to`);
      return { lines: text.split('\n'), said };
    }
    let end = look[1];
    while (end > look[0] && !lines[end - 1].trim()) end--;
    lines.splice(end, 0, '', `### gh-${it.n} ${it.title}`, '', `- [ ] ${ITEM_LINK(it.n)}, ${link}: <fill: what's new since it was done>.`);
    said.push(`back  gh-${it.n}: its file's Review is unticked again, so it's back in Please look; fill in what's new`);
  }
  return { lines, said };
}

/** Each ticked Send box in the day with nothing left waiting in what it's about, unticked: what it said. */
export function untickSends(day, { ai } = config()) {
  const root = path.dirname(day);
  const box = new RegExp(`^(\\s*[-*+] )\\[[xX]\\]( Send to ${literal(ai)}\\b)`);
  const waiting = open(root, day);
  const said = [];
  for (const f of files(day)) {
    const rel = path.relative(root, f).split(path.sep).join('/');
    // Read right before writing: they may be typing in it.
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    let changed = false;
    lines.forEach((l, i) => {
      if (!box.test(l)) return;
      const left = waiting.filter(sentAbout(rel));
      if (left.length) {
        said.push(`still ${rel}:${i + 1}: ${left.length} waiting, so its Send stays ticked${left.map((w) => `\n  ${w.at}: ${w.text.slice(0, 120)}`).join('')}`);
        return;
      }
      lines[i] = l.replace(box, '$1[ ]$2');
      changed = true;
      said.push(`sent  ${rel}:${i + 1}: answered, unticked`);
    });
    if (changed) fs.writeFileSync(f, lines.join('\n'));
  }
  return said;
}

/** round-end.mjs <day folder>. */
export function main(argv) {
  const day = path.resolve(argv[0] ?? '');
  const index = path.join(day, 'review.md');
  if (!argv[0] || !fs.existsSync(index)) {
    console.error('usage: round-end.mjs <day folder>, one with a review.md');
    process.exit(2);
  }
  const found = items(day);
  // Read right before writing, and write only what changed.
  const before = fs.readFileSync(index, 'utf8');
  const { lines, said } = placeItems(before, found);
  const after = lines.join('\n');
  if (after !== before && !said.some((s) => s.startsWith('FAIL'))) fs.writeFileSync(index, after);
  said.push(...untickSends(day));
  for (const s of said) console.log(s);
  if (!said.length) console.log('nothing to change');
  process.exit(said.some((s) => s.startsWith('FAIL')) ? 1 : 0);
}
