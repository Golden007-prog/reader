---
title: Asides
reviewer #: Josh
reviewer m: Maria, teal
topic c: Coherence
topic s: Style
topic a: adjectives, circle
topic v: verbs, teal, highlight
topic l: clauses
---

← [Contents](index.md)

## Your own voice

A line starting `~` is an **aside**: your own voice, set in a column of
its own beside the text, level with the line you were reacting to. It
doesn't change the shape of what it's written in: a list stays one list
with an aside between its items.

::: tabs
+++ Source
```markdown
The speaker said most teams adopt a tool long before they agree on how to use it.

~ True of us too; worth a post on our own conventions
```
+++ Rendered
The speaker said most teams adopt a tool long before they agree on how to use it.

~ True of us too; worth a post on our own conventions
:::

An aside can go after a paragraph or straight under any line of one.
Under a line, the paragraph carries on below it as one paragraph, so
with a sentence to a line, a reviewer can answer any sentence.

An aside is only its own `~` lines, as a quote is its `>` lines: one that
runs onto a second line starts that line with `~` too, and the lines join
into one paragraph. A line without one, indented or not, is the page's own
again. So taking every `~` line out leaves the page exactly as it would be
unannotated, and reader does just that before it reads anything else.

## Who, and what about

An aside can also say **who** it's from and **what** it's about, for
reviewing a document in its margin. Declare one-character aliases in the
front matter, then put them straight after the `~`, in any order:

::: tabs
+++ Source
```markdown
-----
reviewer #: Josh
reviewer m: Maria, teal
topic c: Coherence
topic s: Style
-----

Some paragraph.

~#c This contradicts §2.
~ms Too long; split it.
```
+++ Rendered
Some paragraph.

~#c This contradicts §2.
~ms Too long; split it.
:::

The aside then opens with the reviewer's name, in their colour, and a pill
for each topic, and its rule takes the reviewer's colour. A legend under
the byline lists who and what with how many asides each, as at the top of
this page. A colour after a name is that alias's own; the rest come from a
palette that holds up in print. A run of aliases with one that isn't
declared still makes an aside, with that one marked `?` for a slip of the
finger. With more than one, or in a document with no aliases, a `~word`
line reads as text, as it always has. In a deck, the aliases go in the
deck's front matter.

In Edit and Work, click a name or a topic in the legend to show only its asides; the others are dimmed, not taken away, so you can still see where they are.
Several reviewers mean any of them, and so do several topics; a reviewer and a topic together mean both, as Josh's asides about Coherence.
A reply is about its thread's topics, unless it names its own, and in a thread, whatever the filter leaves out is dimmed, the aside that opened it too.
The filter is kept in the address, `/read/review.md?by=%23&about=c`, so a filtered page can be shared or reloaded; click a name again, or the `×` beside them, to show every aside.
It isn't written in the file, and a printed or exported page shows every aside.

A colour you name is drawn in the palette's hue for it, deep on a light
page and bright on a dark one, so a name and its count read as text
either way: `reviewer m: Maria, gold` is the palette's amber.

| Palette | Names |
|---|---|
| `red` | red, crimson, maroon |
| `amber` | amber, orange, gold, yellow, brown |
| `moss` | moss, green, lime, olive |
| `green` (a teal) | teal, cyan, turquoise |
| `blue` | blue, navy |
| `violet` | violet, purple, indigo |
| `rose` | rose, pink, magenta |
| `slate` | slate, grey, gray |

A `#hex`, or another name, is kept, but a pill, a chip or the legend
takes it darker on a light page, or lighter on a dark one, where it
wouldn't read: `#ffd700` is a dark gold. The rule and the marks keep it as
it's written.

## More than a line

Lines in a row with the same mark and aliases are one aside, read as a
quote's lines are: they join into one paragraph, a line of the mark alone
starts the next, and what follows the mark is markdown, a list, a box or a
blank included. A line with other aliases, words in brackets, or a box
starts another aside, about the same line as the ones before it, so to
carry on one that names words, its next lines give only its aliases:

::: tabs
+++ Source
```markdown
The line with these words is what the asides are about.
~# This aside
~m is not the same as this aside.
~#[these words] are found in the line the asides are about.
~#[the asides are about] start another, as their words are different.
~#c A different aside, with a topic too,
~#c and the same paragraph, one sentence to a line.
~#c
~#c Its second paragraph, and I can:
~#c - [ ] still tick a box
~#c - ( ) and pick
~#c - ( ) [@ or fill in a blank]
```
+++ Rendered
The line with these words is what the asides are about.
~# This aside
~m is not the same as this aside.
~#[these words] are found in the line the asides are about.
~#[the asides are about] start another, as their words are different.
~#c A different aside, with a topic too,
~#c and the same paragraph, one sentence to a line.
~#c
~#c Its second paragraph, and I can:
~#c - [ ] still tick a box
~#c - ( ) and pick
~#c - ( ) [@ or fill in a blank]
:::

Two lines in a row from the writer, `~` and `~`, are likewise one aside of
two lines, not two asides. Before, an aside's next line was indented, and
a line of plain text after one could carry it on too;
`node scripts/asides-rewrite.mjs <file or folder>` gives such lines their
mark, so a file written that way reads as it did (`--check` lists them).
Run it once, on files written before, as in one written since, an indented
line under an aside may be the page's own, and it would take it for the
aside's.

## Threads

Reviewing in the margin is a conversation, so an aside can be answered.
A line starting `~~` straight under an aside is a **reply** to it, with its own aliases, or none:

::: tabs
+++ Source
```markdown
Every ticked item can use up an ingredient.
~#c [ ] Does this mean a shopping item can hold it back?
~~m Yes, and ticking it uses the ingredient up.
~~# Then let's go back to steps only.

Only a recipe's steps use one up.
~# [x] Is the shopping list left alone?
~~m It is.
```
+++ Rendered
Every ticked item can use up an ingredient.
~#c [ ] Does this mean a shopping item can hold it back?
~~m Yes, and ticking it uses the ingredient up.
~~# Then let's go back to steps only.

Only a recipe's steps use one up.
~# [x] Is the shopping list left alone?
~~m It is.
:::

The replies sit under the aside, a little in, each opening with who wrote it, and the thread keeps the aside's place beside its line.
Replies are flat: every `~~` after an aside answers that thread, as comments under a review comment do. A reply that runs onto more lines starts each with its own mark, `~~m`, as an aside does; a reply from someone else, or one with other aliases, is the next reply.
A reply counts towards its reviewer in the legend.
`~~` only starts a reply before a space or a run of aliases, so `~~struck~~` text is struck through, as it always was.

Any aside folds to its first line, and opens again, by its `›`; folding is a way of reading the page, so nothing is written.
Folded, its `›` is always there; open, it shows when the aside's pointed at or reached by the keyboard, as a heading's does, so a page of open asides has no column of chevrons beside it.

A box after the aliases, `~# [ ]`, as after a heading's hashes, makes a thread that can be **resolved**, with a grey check before who it's from.
Press it, and its `[x]` is written into the file: the check turns green, the thread goes into the done ink, as a ticked task does, and it starts folded, out of the way but kept as the record of what was decided.
In the legend, a dot at a name's corner counts what's in its threads still to resolve, so what's left to talk through shows.

Elsewhere, a thread reads as plain text: a question, its answers, and `[x]` as done.

## Marks

An aside can say which **words** it's about, and they're marked as a pen
would mark them: circled, underlined (straight, `dotted` or `wavy`) or
highlighted, in the topic's colour, with a line drawn from them to the
aside. Give a topic its style after its name and colour; one with none
underlines. Then name the words in brackets after the aside's aliases:

::: tabs
+++ Source
```markdown
-----
topic a: adjectives, circle
topic v: verbs, teal, highlight
topic l: clauses
-----

the quick brown fox jumped over the lazy dog
~a[quick] nice job getting the q in early
~v[jumped] ooh, j is hard too
~l[the lazy dog] and a z for the win!!
```
+++ Rendered
the quick brown fox jumped over the lazy dog
~a[quick] nice job getting the q in early
~v[jumped] ooh, j is hard too
~l[the lazy dog] and a z for the win!!
:::

The words are looked for in the line the aside is under, then in the rest
of that paragraph, or, after a blank, the paragraph before. Whole words
only; `[the#2]` is the second `the`. Braces after them override the
topic's style (`~a[quick]{highlight}`). Several asides can name the same
words, each with its own line, and the aside opens with the words it named,
for when the line can't be seen: on a page too narrow for the margin, or
exported, where nothing draws it. Words not found show there with a `?`.
The writer's own aside can name words too (`~[quick]`), and one with
nothing after the brackets just marks them.

Words can be marked in the text as well, with or without an aside, as a
style is set (see [Styling text](text.md)): `[the lazy dog]{l}` in topic
`l`'s colour and style, `{l circle}` in another style, `{circle}` alone in
the ink's. A color named alongside is the mark's, from the palette as a
topic's is. An aside naming those
words is tied to that mark.

::: tabs
+++ Source
```markdown
over [the lazy dog]{l} and [the fence]{wavy red}
~[the fence] which fence?
```
+++ Rendered
over [the lazy dog]{l} and [the fence]{wavy red}
~[the fence] which fence?
:::

Hovering a mark or an aside about it picks out both, and the line. A
mark's topic shows on hover too, and a screen reader says it, so it isn't
known only by its colour.

## Writing one from the page

In Work and in Edit, an aside can be written from the page as well as typed in the source.
Point beside a line, and your chip shows in the margin level with it, hollow, where your aside's chip will sit (a hollow `+` in your own voice, which has no chip).
Press it, and it fills in: the aside is written in place, in the margin, in the aside's own type, as it'll read.
Type `#` for the topics the front matter declares, listed by name under what you're writing: the arrows choose one, and Enter or a click takes it, as a chip at the aside's head, with no `#` left in the text.
Esc leaves a plain `#`, and a `#` no topic starts with, `#2` say, lists nothing.
Select some words in the line first, and the aside is about them, `~[words]`, and the `#` list has the ways to mark them too, `circle` or `highlight` say.
The paper airplane, **Write**, or leaving it writes the aside into the file under that line, as you'd have typed it, and so does ⌘↵ (Ctrl+Enter); Esc takes it away, and so does leaving it with nothing written.
A thread's **Reply** writes a reply in it, `~~`, the same way, at the thread's end.
Backspace at the start of the text takes off the last chip taken, and one undo takes the aside back out.

In your own file, it's in your own voice, plain `~`, unless the front matter declares a reviewer by your first name, as git knows you (`git config user.name`): then it's written with their alias.
A reviewer's aside starts with a box, `~# [ ]`, as a thread to resolve; your own voice's is a note, and has none.
A second aside about the same line, in the same voice, with no other aside or reply between, goes on as the next line of the one before it, as it would if you typed it under that one; its own box, if it would have one, is the first one's.
A topic of its own, or words chosen, makes it an aside of its own.
On a [review copy](exporting.md#a-review-copy) or a live page, which only add asides, it's refused instead, and says so.
A page past the time it's open until still takes an aside: it's about the record, and changes nothing in it.

### For commenting

A [branch](files.md#versions) sent for review says so with `mode: commenting` in its front matter, as Google Docs' Commenting does, and its byline says "Commenting":

```markdown
---
reviewer m: Maria
mode: commenting
---
```

It's held to on the pages a reviewer opens, a [review copy](exporting.md#a-review-copy) or a [live page](exporting.md#a-live-review-page): there only asides can be added, and its [form](forms.md#sent-for-review) filled in, its boxes ticked, its choices picked, its fields, blanks and dates filled in.
A thread's box is yours to tick, as resolving a thread is the writer's.
In reader it's a file as any other, whoever opens it, as reader is the writer's own: a reviewer declared there by your name, so you reply in your own colour, doesn't lock you out of it.

## A note to whoever opens the file

An HTML comment on lines of its own is left out of the page, asides
inside it too, so it's the place for a note to whoever opens the file,
such as how to review it:

```markdown
<!--
To review: write ~D and your topics under the line you mean, then a thought.
-->
```
