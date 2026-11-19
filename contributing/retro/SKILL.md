---
name: retro
description: Run a retro of a review round in reader-markdown with the contributor, one discussion at a time. Use when they ask for a retro, for goods, bads and tries, or to go through retro items.
---

# Run a retro

`<ai>` stands for your name in the config (see `contributing/README.md`), `Claude` unless set.

`retro.md` sits in the day's folder, with the last retro's untried Tries already carried in by `review-open`. If it isn't there, get them with `node scripts/retro-carry.mjs <last retro.md>`.

## Write the cards

Open the retro with what this review cost against the last, under its first lines, from `node scripts/cost.mjs <last review date> <this review date>`, and say what moved it: how long sessions ran, forks, the size of the batch.

Before writing, gather evidence rather than going from memory: the review file, the commits, whether earlier Tries really happened. If you've lost part of the conversation, say so at the top of the file.

- Syntax is in `docs/notes.md`: `Good (<ai>):`, `Bad (<ai>):`, `Try (<ai>):`. Answers are `A (<ai>):`. Continuation lines carry straight on, with no blank line, and each sentence on its own line. Don't start a continuation line with `Good:`, as each of those is a card of its own.
- Keep code on one line inside a card, since a fence ends it.
- Be honest about your own misses, especially promises from the last retro. Cover what they ask about: the watcher, the back-and-forth, how well what's left is understood, the quality of their input.
- Answer each carried Try: did it happen, how did it go, and what now?
- End with a `Try (<ai>):` card naming at most three steps from this review's skills that were done by hand and that a script could do the same each time, each with a proposal. What's agreed is built before the next batch, its card ending `Outcome: <what>, waiting on me`, which `batch-start` lists as owed until it's done.

## One discussion at a time

When they say they've answered:

1. Re-read from where you were.
2. Close what's settled, top to bottom: `Good [x] (<ai>):`, including any answer the card now needs, such as an outcome or a thing you did. A `+1` or a thumbs-up closes a card.
3. **A Try's `[x]` means tried,** not discussed. A Try we agree on but haven't tried stays unticked, and is carried to the next retro. Reply so that it's clear the discussion is finished.
4. Do what they've agreed to before moving on. File the issue, set the milestone, and put the outcome on the card. Something agreed that can't be done during the retro ends its card with `Outcome: <what>, waiting on me`; `batch-start` lists it until a later `Outcome:` on that card says it's done or filed.
5. At the first card that's still open, write your answer in the file, with numbered proposals, and **stop**. Check what you're saying first: tonight's answers got better every time the code was read before replying.
6. In chat, say what closed and what you've paused on, with the proposals repeated, so that they needn't open the file to answer.

Stay on that discussion until you both feel it's done. Questions they haven't answered are still open: ask again rather than assuming, or state your assumption on the card.

Agreed conventions go into the skills that use them, so that they apply next time.
