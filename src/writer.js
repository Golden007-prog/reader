/**
 * Who's writing in reader: the first word of `git config user.name`, as git
 * has it for the content directory, its own setting or the user's (gh-320).
 * An aside written from the page is in their voice: the reviewer the
 * front matter declares by that name, if it does, and otherwise plain `~`.
 * Quietly nothing if git isn't there, says nothing, or takes too long.
 */

import { execFile } from 'node:child_process';

/** The first word of a `user.name`, or '' for none. */
export const firstName = (name) => String(name ?? '').trim().split(/\s+/)[0] ?? '';

/** The writer's first name, for the files under `root`, to wait for. */
export function writer(root) {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  return new Promise((resolve) => {
    execFile('git', ['-C', root, 'config', 'user.name'], { cwd: root, encoding: 'utf8', timeout: 2000, env },
      (err, out) => resolve(err ? '' : firstName(out)));
  });
}
