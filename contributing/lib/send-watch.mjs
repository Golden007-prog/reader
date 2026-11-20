// Watches the day folders for a ticked `- [x] Send to <ai>` box. Each time one goes
// from unticked to ticked, prints one event: where the box is, and everything waiting
// for the AI in that box's day folder (asides-open.mjs). The AI answers them all,
// then unticks the box to say the round is done.
//   send-watch.mjs [poll ms] [--once] [--root <meetings dir>]
// With --once it stops after the first pass that finds any, saying every box ticked in
// it, so a background command can wake the AI for all of them at once.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { files, open } from './asides-open.mjs';
import { config, literal } from './config.mjs';

/**
 * What a Send box at `rel` (a path from the day folders, with /) is about, as a
 * test of a waiting thing's `at`: the day's own review.md is about the whole day;
 * an item's box, in gh-N/review.md, is about everything in its folder. (Older
 * days: review/gh-N.md, with the day's try/.)
 */
export function sentAbout(rel) {
  const day = rel.split('/')[0];
  const dir = path.posix.dirname(rel);
  const whole = rel === `${day}/review.md`;
  const legacy = path.posix.basename(dir) === 'review';
  return (w) => whole
    || (legacy ? w.at.startsWith(`${rel}:`) || w.at.startsWith(`${day}/try/`) || w.at.startsWith(`${rel.replace(/\.md$/, '')}/`)
      : dir === day ? w.at.startsWith(`${rel}:`) : w.at.startsWith(`${dir}/`));
}

/** Whether the day in `dir` is merged: its index's last box, "Then: push, open the PR, merge it.", ticked. */
export function merged(dir) {
  const index = path.join(dir, 'review.md');
  return fs.existsSync(index) && /^\s*[-*+] \[[xX]\] Then: push, open the PR, merge it\./m.test(fs.readFileSync(index, 'utf8'));
}

export async function main(argv) {
  const { values: opt, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { once: { type: 'boolean', default: false }, root: { type: 'string' } },
  });
  const c = config();
  const ROOT = path.resolve(opt.root ?? c.meetings);
  const POLL = Number(positionals[0]) || 2000;
  const BOX = new RegExp(`^\\s*[-*+] \\[([ xX])\\] Send to ${literal(c.ai)}\\b`);
  const was = new Map();
  let first = true;
  if (!fs.existsSync(ROOT)) {
    console.error(`no day folders at ${ROOT}`);
    process.exit(2);
  }

  for (;;) {
    let sent = false;
    try {
      for (const f of files(ROOT)) {
        fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
          const m = BOX.exec(l);
          if (!m) return;
          const key = `${f}:${i}`;
          const ticked = m[1] !== ' ';
          // Already ticked when the watch starts counts too, as it was sent while no one
          // watched (the AI unticks each box as its round ends), unless its day is merged.
          if (ticked && (first || was.get(key) === false)) {
            // Paths with /, as asides-open gives them, on every system.
            const rel = path.relative(ROOT, f).split(path.sep).join('/');
            const day = rel.split('/')[0];
            const waiting = open(ROOT, path.join(ROOT, day)).filter(sentAbout(rel));
            // One left ticked in a day already merged isn't a send: what's answered there,
            // picks and ticks as well as asides, is done with.
            if (first && merged(path.join(ROOT, day))) return was.set(key, ticked);
            console.log(`send ${rel}:${i + 1}: ${waiting.length} waiting${waiting.map((a) => `\n  ${a.at}: ${a.text.slice(0, 120)}`).join('')}`);
            sent = true;
          }
          was.set(key, ticked);
        });
      }
      first = false;
    } catch (e) {
      console.log(`watcher error: ${e.message}`);
    }
    if (sent && opt.once) process.exit(0);
    await new Promise((r) => setTimeout(r, POLL));
  }
}
