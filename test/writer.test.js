import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { firstName, writer } from '../src/writer.js';

test("who's writing is the first word of a git user.name (gh-320)", () => {
  assert.equal(firstName('Josh Cummings'), 'Josh');
  assert.equal(firstName('  Maria  '), 'Maria');
  assert.equal(firstName(''), '');
  assert.equal(firstName(undefined), '');
});

test("it's asked of git for the content directory, its own setting first, and is nothing when git says nothing", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-writer-'));
  try {
    execFileSync('git', ['init', '-q', root]);
  } catch {
    return t.skip('no git');
  }
  execFileSync('git', ['-C', root, 'config', 'user.name', 'Ada Lovelace']);
  assert.equal(await writer(root), 'Ada');
  execFileSync('git', ['-C', root, 'config', 'user.name', '   ']);
  assert.equal(await writer(root), '');
  fs.rmSync(root, { recursive: true, force: true });
  assert.equal(await writer(root), '', 'a folder that isn\'t there');
});
