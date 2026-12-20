// What a review cost, from Claude Code's own session logs: every call made while the
// review ran, from the last review's merge into main to this one's (or to now, if it
// isn't merged), the AI's own calls and its forks' (subagents') apart, priced at the
// API's list price. On a plan, that's what the same work would cost through the API,
// not what's billed. Another AI keeps no such logs, so it finds none, and says so.
//
// A call reads the whole conversation again, from the cache, so most of the cost is
// how long a session has run: the "a call" figure is what an average call read.
//
// Claude Code keeps a folder of logs for each folder it runs in, named for its path
// with every character but a letter or a digit as -: the main checkout's, each
// worktree's under .claude/worktrees, and the day folders'. READER_CLAUDE_PROJECTS
// names another place for them, as the tests do.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git } from './git.mjs';

// $ for a million tokens, as the API lists them. A cache write is priced at its
// one-hour rate, twice the input's, as the logs don't say which it was.
const PRICES = {
  'claude-opus-5-5': { in: 4, out: 20, write: 8, read: 0.2 },
  'claude-opus-5': { in: 5, out: 25, write: 10, read: 0.5 },
  'claude-sonnet-5-5': { in: 2, out: 10, write: 4, read: 0.1 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, write: 0.2, read: 0.01 },
};

const encode = (p) => p.replace(/[^A-Za-z0-9]/g, '-');

// The log folders of this checkout, its worktrees and its day folders.
export function folders(main, meetings, root = process.env.READER_CLAUDE_PROJECTS ?? path.join(os.homedir(), '.claude', 'projects')) {
  if (!fs.existsSync(root)) return [];
  const mine = encode(main);
  const days = encode(meetings);
  return fs.readdirSync(root)
    .filter((d) => d === mine || d.startsWith(`${mine}--claude-worktrees`) || d.startsWith(days))
    .map((d) => path.join(root, d));
}

function logs(dir, found = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) logs(p, found);
    else if (p.endsWith('.jsonl')) found.push(p);
  }
  return found;
}

const empty = () => ({ calls: 0, in: 0, out: 0, write: 0, read: 0, dollars: 0, unpriced: 0 });

// Each call between from and to, once, though a call's lines can repeat in a log.
export function usage(dirs, from, to) {
  const seen = new Set();
  const total = { me: empty(), forks: empty() };
  for (const f of dirs.flatMap((d) => logs(d))) {
    const who = f.split(path.sep).includes('subagents') ? 'forks' : 'me';
    for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
      if (!l.includes('"usage"')) continue;
      let j;
      try { j = JSON.parse(l); } catch { continue; }
      const u = j.message?.usage;
      const at = Date.parse(j.timestamp);
      if (!u || !(at >= from && at < to)) continue;
      const key = `${j.message.id}${j.requestId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const t = total[who];
      const call = { in: u.input_tokens ?? 0, out: u.output_tokens ?? 0, write: u.cache_creation_input_tokens ?? 0, read: u.cache_read_input_tokens ?? 0 };
      t.calls++;
      for (const k in call) t[k] += call[k];
      const price = PRICES[j.message.model];
      if (price) t.dollars += Object.keys(call).reduce((s, k) => s + call[k] * price[k], 0) / 1e6;
      else if (j.message.model !== '<synthetic>') t.unpriced++;
    }
  }
  return total;
}

// A review's span: from the merge into main before its own, to its own, or to now.
export function span(main, date) {
  const merges = git(main, 'log', '--first-parent', '--merges', '--format=%cI %s', 'main')
    .split('\n').filter((l) => / from \S+\/review\/\d{4}\.\d{2}\.\d{2}$/.test(l));
  const name = `review/${date.replaceAll('-', '.')}`;
  const i = merges.findIndex((l) => l.endsWith(name));
  const at = (l) => Date.parse(l.split(' ')[0]);
  if (i === -1) return { from: merges[0] ? at(merges[0]) : 0, to: Date.now(), merged: false };
  return { from: merges[i + 1] ? at(merges[i + 1]) : 0, to: at(merges[i]), merged: true };
}

const M = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M` : `${Math.round(n / 1e3)}K`);
const calls = (n) => `${n} call${n === 1 ? '' : 's'}`;
const per = (t) => (t.calls ? M((t.read + t.write + t.in) / t.calls) : '0');

// "about $106: 510 calls of mine, $42, 258K a call; 735 of forks, $64, 312K a call".
export function line({ me, forks }) {
  const part = (t, who) => `${calls(t.calls)} ${who}, $${Math.round(t.dollars)}, ${per(t)} a call`;
  const parts = [part(me, 'of mine')];
  if (forks.calls) parts.push(part(forks, 'of forks'));
  const unpriced = me.unpriced + forks.unpriced;
  return `about $${Math.round(me.dollars + forks.dollars)}${unpriced ? ` and ${calls(unpriced)} of a model with no price here` : ''}: ${parts.join('; ')}`;
}
