---
title: Export and print
---

← [Contents](index.md)

## One HTML file

The export icon at the end of a document's row, shown when the row is
hovered or open, saves it as one HTML file: the rendered page, with its stylesheet and
the images it takes from the directory inside it. Nothing in that file draws:
a diagram or a puzzle is in it as the preview drew it, the puzzle as far as
it's been played.

A deck, `type: slides` or `type: workbook`, is saved as its pages, as Work
shows them, one after another and without its speaker notes. A document is
saved whole, `---` parts and all, with its masthead.

## A review copy

To send a document to someone who doesn't have reader, the review icon on its row asks who it's for: a reviewer its front matter declares, or a new name.
**Send** saves `story.review.html`, one file to email or AirDrop, that opens in any browser and reads as the preview does, with the margin beside it.
The reviewer writes asides there as you do in reader, beside a line, about words they select, or as a reply, each in their name; the page keeps them if it's closed, and **Send back** saves them as `story.maria.review`.
That file holds only their asides, never the document.

reader keeps what was sent as `story.sent-2026-11-23.md`, a version of `story.md`, with the reviewer declared in it if they weren't.
**Bring back…**, in the same form, takes the `.review` file, checks every aside against the copy that was sent, and writes `story.maria.md`: the sent copy with the reviewer's `~` lines in it, as [asides](asides.md) are written.
Nothing is written into `story.md`.
A review sent again replaces the asides it sent before, so a reviewer can send in rounds.

A review is refused, saying which aside, if it isn't of a copy sent from here, or one of its asides is signed by someone else, is about a topic the document doesn't declare or a line an aside can't be about, or says more than one line of text, with HTML, an image, or a link that runs a script.
The copy runs only its own scripts and loads nothing from anywhere, so an image of the document's is in it, or isn't shown.
A deck can't be sent for review yet.

### Sent straight back

When reader can be reached from other devices ([`--host`, `--allow-host`, `--review-host` or `--tailscale`](install.md#from-another-device)), the copy it saves knows where it came from.
Its **Send back** sends the reviewer's asides straight to your reader instead, and they land as `story.maria.md`, just as **Bring back…** would write them, with nothing for the reviewer to save or attach.
If the page can't reach your reader from where the reviewer is, or your reader doesn't take the review, it saves `story.maria.review` instead and says which it did.
A browser may ask the reviewer first whether the page may reach a device on their network.

The row of a file a review was sent back to says **review in** until you open it.

Each copy carries a key of its own, which works until you close the copy.
The review form lists the copies of a document still open; **Close** on one takes no more reviews of it, sent back or brought in, so close a copy that's been forwarded to someone it wasn't for.
The copy can reach that one address and nothing else, and your reader takes only a review from it: of a copy still open, with that copy's key, of so many asides, and only so many times in ten minutes.

## Paper

**`⌘P`** prints the open document as that file prints, saving it first. A
deck prints a page to a sheet: each page starts a sheet of its own,
and every sheet is numbered at its foot, so a packet needs no `*Page 2*`
typed in. Each page is scaled up, as much as twice, to fill its sheet, so
a puzzle is bigger and there's more room to write. A page too long for one
sheet runs onto the next as it is, and takes its number too. (The saved
file, printed itself, leaves its pages at reading size.)

Slides (`type: slides`) print across the sheet, landscape, and a workbook
(`type: workbook`) down it, portrait.
`print: landscape` or `print: portrait` in the front matter says otherwise.
Backgrounds are left off paper; they're set for a screen. The numbers need
Chrome 131 or later; other browsers print the sheets without them.

On paper, every tab of a `tabs` block shows, one after another.

## From the command line

`reader export` does the same from the command line, saving each document
beside itself as `<name>.html`, or to `--out` when there's one:

```console
$ reader export presentation.md
presentation.md -> presentation.html
```

It reads from the current directory. A diagram is drawn by Chrome or
Chromium, run headless: the one at `CHROME_PATH`, or one installed where it
usually is. Without one, or with `--no-draw`, a diagram is left as its text.
An image the document names that isn't in the directory is left as a link,
and said so. A link to another of the documents saved with it goes to that
one's `.html`, so a folder of them saved together still links up.

## Keeping the HTML in step, on GitHub

reader is also a GitHub Action that exports documents and commits the HTML
that changed, so a pushed `.md` doesn't leave its `.html` behind:

```yaml
# .github/workflows/export.yml
on:
  push:
    paths: [presentation.md, images/**]

permissions:
  contents: write

jobs:
  export:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: jzheaux/reader@main
        with:
          files: presentation.md
```

`files` takes more than one, separated by spaces or new lines, and globs
like `slides/*.md`. `commit: false` leaves the HTML for a later step, and
`message` is the commit's. The commit is pushed with the workflow's own
token, which doesn't start another run.

Diagrams are drawn by the runner's Chrome with the runner's fonts, so their
lines and boxes may differ a little from the ones drawn on your machine. The
images have to be committed for the runner to put them inside the page.

## A folder of pages, on GitHub Pages

With `commit: false`, the HTML can go to GitHub Pages instead of the
repository, here from a `docs` folder:

```yaml
- uses: jzheaux/reader@main
  with:
    files: docs/*.md
    commit: false
- run: mkdir _site && cp docs/*.html _site/
- uses: actions/configure-pages@v6
- uses: actions/upload-pages-artifact@v5
- uses: actions/deploy-pages@v5
```

These pages are published much the same way, though with `reader export`
run in place of the Action, so they're drawn by the reader they document.

A folder's `index.md` is its `index.html`, the page Pages opens first.
