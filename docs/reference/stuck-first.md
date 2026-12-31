# Stuck jobs first: where the work stands

Number 3 of the [upgrades](upgrades.md): under "Needs you", jobs that wait, failed, stopped or are blocked come before those that only wait to be accepted. It is not in the plugin. Work stopped on 2026-12-31, when Beowulf paused Bots.

**Where it is:** branch [`stuck-first`](https://github.com/minhtri2710/bots-roam/tree/stuck-first) on GitHub. It starts at `a879b2e` and has two commits: `aea46af` is the code, `3c5cfb6` adds the probes and a list of what is open. It is kept to go on with, not to be merged. The other hashes below are earlier states that were not kept; they only tell the attempts apart.

## The fault that makes it hard

Sorting is a few lines in `view/needs.tsx`. But then a row moves when its job changes, and a finger that is on its way lands on **another job's Accept or Drop**. Rows also move for reasons the list doesn't know:

- the line "Changes on <branch>" is read by itself and comes late (`view/changed.tsx`);
- an error line appears above the list;
- at 380 px the browser scrolls along when a row comes in above, so a row that kept its place in the list still slides under the finger.

## What was tried

| Commit | Idea | Why it wasn't enough |
|---|---|---|
| `c0354f6` | only sort | presses landed on another job |
| `05417c5` | keep the order during a press and 0.6 s after; rows that moved take no press for 0.6 s | an open "Drop ...?" closed as its row folded away; 4 of 9 quick presses were lost; it compared the job and not the button |
| `3574fc0` | 0.35 s, dimmed; shown rows don't fold away; the button is compared | a touch at 380 px accepted the wrong job, 4 of 4 runs, as the browser scrolled along |
| `673ebca` | the whole list takes no press for 0.35 s after a known change | late lines and error lines weren't known changes; more quick presses lost |
| `210f0a9` | look at where the buttons really lie | random touches: one press on a button that had just slid there |
| `65188da`, `3ae403f` | the button must have been under the pointer for the last 0.35 s | random touches: one wrong press in 2 of 3 runs, as the last look could be 50 ms old |
| `213c8f1` | the same with 0.40 s | buttons looked ready before they took a press; 5 tests failed |
| `aea46af` | 0.35 s, counted from when the move was seen | the newest, see below |

## What `aea46af` does

- Order: requests as before, then stuck jobs, then those to accept; within each kind the oldest first.
- From a press until 3 seconds after it, or after the mouse last moved there, rows keep their places: new ones wait, and one that goes leaves its room empty.
- `view/steady.ts` looks 20 times a second where the buttons really lie. One that wasn't under the pointer all the last 0.35 s is dim and takes no press. A press that ends on another button than it began on does nothing. Keys are left alone.
- A row that has been shown for 0.6 s doesn't fold away.

## What was tested on it

- `npm run check`, 208 component tests and 9 browser tests pass.
- Random touches at 380 px, held 50 to 450 ms, while jobs change: two runs, 183 touches, none on a wrong job. The probe is on the branch, in `docs/stuck-first-probes/`.
- **Never run on it:** the whole suite, any test on a merge with later versions, the count of lost presses, a real phone. Nobody else has reviewed it.

## The open question: lost presses

How many presses it takes to accept five jobs, one after the other, three runs each. Five is the best. The first number is how long the server takes, the second the time between presses, in milliseconds.

| Server / pace | `a879b2e`, no order | `673ebca` | `65188da` | `213c8f1` |
|---|---|---|---|---|
| 300 / 650 | 5, 5, 5 | 9, 9, 9 | 5, 5, 6 | 7, 7, 7 |
| 300 / 700 | 5, 5, 5 | 6, 6, 6 | 5, 5, 5 | 6, 6, 5 |
| 300 / 750 and 850 | 5, 5, 5 | 5, 5, 5 | 5, 5, 5 | 5, 5, 5 |
| 600 / 650 | 5, 5, 5 | 9, 9, 9 | 7, 7, 7 | 9, 8, 7 |
| 600 / 750 and 850 | 5, 5, 5 | 9, 9, 9 | 7, 7, 7 | 7, 7, 7 |
| 600 / 950 | 5, 5, 5 | 9, 9, 9 | 5, 6, 5 | 7, 7, 7 |
| 600 / 1050 | 5, 5, 5 | 5, 5, 5 | 5, 5, 5 | 5, 5, 5 |

`aea46af` wasn't measured. On a page so high that nothing has to scroll, `213c8f1` needed five from 700 ms on. So the empty rooms and the scrolling past them are the likely cause; that is a guess.

The aim was: never a press on another job, and no press lost at 650 ms and slower. No state measured on an ordinary page reached the second. If both can't be had, the first wins.

## To go on

1. Count the lost presses on `aea46af` with the `pace` probes in `docs/stuck-first-probes/` on the branch; the README there says how. Then choose: accept some, or find something other than empty rooms. Never moving a row while the list is open, with a line "2 new" to press, wasn't tried and may be simpler than all of the above.
2. Put the branch on the current version. On 2026-12-31 it merged without a conflict onto `1e50d5f`, which holds all that was finished by then; nothing was run on that merge.
3. Have somebody else review `view/steady.ts` and `view/needs.tsx`: also what looking 20 times a second costs, which wasn't measured.
4. Test again what a review of `673ebca` found: a late "Changes on" line held back 0.7 s, an error line coming above, a press held longer than 0.35 s, two changes in a row, each at 1280 and 380 px. In one trial the focus jumped to the list itself after a held press; that wasn't looked into.
5. A job settled elsewhere leaves at once and takes its open "Drop ...?" along. Decide whether that is right.
6. Look at the older tests it changed: `door/test/browser.test.ts`, `door/test/page.test.tsx`, `test/stray.test.tsx`, `test/view.test.tsx`. Most only wait before they press; the one about six questions now expects a shown row to stay.
7. Run the whole suite with the browser tests, then try it on a real phone.
