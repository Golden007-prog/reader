// What a review cost, from Claude Code's session logs, priced at the API's list price.
//   node cost.mjs <review date, YYYY-MM-DD> [<another> ...]
// Each date's review runs from the merge into main before its own to its own, or to now.
import { config } from '../../lib/config.mjs';
import { folders, line, span, usage } from '../../lib/cost.mjs';
import { DATE } from '../../lib/git.mjs';

const dates = process.argv.slice(2);
if (!dates.length || !dates.every((d) => DATE.test(d))) {
  console.error('usage: cost.mjs <review date, YYYY-MM-DD> [<another> ...]');
  process.exit(2);
}
const c = config();
const dirs = folders(c.main, c.meetings);
if (!dirs.length) {
  console.log('no Claude Code session logs for this checkout, so no cost to give');
  process.exit(0);
}
const when = (ms) => new Date(ms).toLocaleString('sv').slice(0, 16);
for (const d of dates) {
  const s = span(c.main, d);
  console.log(`${d}, ${when(s.from)} to ${s.merged ? when(s.to) : 'now, not merged'}: ${line(usage(dirs, s.from, s.to))}`);
}
