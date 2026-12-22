import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { render } from '../../src/render.js';

test('list choices take a 24px press at the same height as checkboxes', async (t) => {
  // As with npm run shots, install Chromium once to check the real layout.
  let browser;
  try {
    browser = await chromium.launch();
  } catch (err) {
    if (!/Executable doesn't exist/.test(err.message)) throw err;
    t.skip('Playwright Chromium is not installed');
    return;
  }
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 600, height: 480 } });
  const { css, body } = render([
    '- ( ) **Yes**', '- (x) **No**', '- [ ] **Task**', '', '---', '',
    '- ( ) **Yes**', '', '- (x) **No**', '', '- [ ] **Task**',
  ].join('\n'));
  await page.setContent(`<!doctype html><style>${css}</style>${body}`);
  const choices = await page.evaluate(() => [...globalThis.document.querySelectorAll('li.task .choice-box')].map((radio) => {
    const item = radio.closest('li');
    const task = item.parentElement.querySelector('.task-box').closest('li');
    const hit = radio.getBoundingClientRect();
    const row = item.getBoundingClientRect();
    const taskRow = task.getBoundingClientRect();
    const words = item.querySelector('strong').getBoundingClientRect();
    const taskWords = task.querySelector('strong').getBoundingClientRect();
    const corners = [[hit.left + 1, hit.top + 1], [hit.right - 1, hit.top + 1],
      [hit.left + 1, hit.bottom - 1], [hit.right - 1, hit.bottom - 1]];
    return {
      size: [hit.width, hit.height],
      rowHeight: row.height, taskHeight: taskRow.height,
      wordsX: words.left, taskWordsX: taskWords.left,
      wordsY: words.top - row.top, taskWordsY: taskWords.top - taskRow.top,
      cornersHit: corners.every(([x, y]) => globalThis.document.elementFromPoint(x, y) === radio),
    };
  }));
  assert.equal(choices.length, 4);
  for (const choice of choices) {
    assert.ok(choice.size.every((size) => size >= 24), '24px-wide and 24px-tall target');
    assert.ok(choice.cornersHit, 'the target takes a press near every corner');
    assert.equal(choice.rowHeight, choice.taskHeight, 'words keep their line height');
    assert.ok(Math.abs(choice.wordsX - choice.taskWordsX) <= 1, 'words keep their horizontal position');
    assert.equal(choice.wordsY, choice.taskWordsY, 'words keep their baseline');
  }
});
