import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { repo, scratch, tree } from './setup.mjs';
import { folders, line, span, usage } from '../lib/cost.mjs';

// One call's line in a log, as Claude Code writes it.
const call = (id, at, u, model = 'claude-opus-5-5') => JSON.stringify({ timestamp: at, requestId: `r${id}`, message: { id: `m${id}`, model, usage: u } });

test('a review\'s cost counts each call once, in its span, the forks apart, from this checkout\'s logs only', (t) => {
  const root = scratch(t);
  const main = '/home/ada/reader';
  const u = { input_tokens: 0, output_tokens: 1e6, cache_creation_input_tokens: 0, cache_read_input_tokens: 10e6 };
  tree(root, {
    '-home-ada-reader/a.jsonl': [call(1, '2026-11-17T12:00:00Z', u), call(1, '2026-11-17T12:00:00Z', u), call(2, '2026-11-10T12:00:00Z', u), 'not json'].join('\n'),
    '-home-ada-reader/a/subagents/f.jsonl': call(3, '2026-11-17T13:00:00Z', u),
    '-home-ada-reader--claude-worktrees-review-2026-11-18/b.jsonl': call(4, '2026-11-18T09:00:00Z', u, 'some-other-model'),
    '-home-ada-reader-authors/c.jsonl': call(5, '2026-11-17T12:00:00Z', u),
  });
  const dirs = folders(main, '/home/ada/meetings', root);
  assert.deepEqual(dirs.map((d) => path.basename(d)).sort(), ['-home-ada-reader', '-home-ada-reader--claude-worktrees-review-2026-11-18']);

  const spent = usage(dirs, Date.parse('2026-11-17T00:00:00Z'), Date.parse('2026-11-19T00:00:00Z'));
  assert.equal(spent.me.calls, 2, 'the repeated line once, the one before the span left out');
  assert.equal(spent.forks.calls, 1);
  assert.equal(spent.me.dollars, 22, '$20 out and $2 read, the other model unpriced');
  assert.equal(spent.me.unpriced, 1);
  assert.equal(line(spent), 'about $44 and 1 call of a model with no price here: 2 calls of mine, $22, 10M a call; 1 call of forks, $22, 10M a call');
});

test('a review runs from the review merged before it to its own merge, or to now', (t) => {
  const dir = scratch(t);
  const git = repo(dir);
  const merge = (branch, when) => {
    git('checkout', '-q', '-b', branch);
    git('commit', '-q', '--allow-empty', '-m', 'Work');
    git('checkout', '-q', 'main');
    execFileSync('git', ['-C', dir, 'merge', '-q', '--no-ff', branch, '-m', `Merge pull request #1 from ada/${branch}`], { env: { ...process.env, GIT_COMMITTER_DATE: when } });
  };
  merge('review/2026.11.16', '2026-11-17T12:00:00Z');
  merge('fix/typo', '2026-11-17T18:00:00Z');
  merge('review/2026.11.18', '2026-11-19T09:00:00Z');
  assert.deepEqual(span(dir, '2026-11-18'), { from: Date.parse('2026-11-17T12:00:00Z'), to: Date.parse('2026-11-19T09:00:00Z'), merged: true });
  const open = span(dir, '2026-11-20');
  assert.equal(open.from, Date.parse('2026-11-19T09:00:00Z'));
  assert.equal(open.merged, false);
});
