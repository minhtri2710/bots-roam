# Not finished: stuck jobs first

This branch is kept so that the work can go on. **Don't merge it.** Work stopped on 2026-12-31. The whole story, with what was tried and the numbers, is in `docs/reference/stuck-first.md` on `main`.

**Passed on the commit before this one (`aea46af`):** `npm run check`, 208 component tests, 9 browser tests, and two runs of random touches at 380 px (183 touches, none on a wrong job).

**Open:**

- It isn't known how many quick presses this version loses. The versions before it lost some where `main` loses none.
- Never run: the whole suite, a merge with the current `main`, a real phone. Nobody else has reviewed this version.
- A review of an earlier version (`673ebca`) found presses on the wrong job after a line came late. This version is meant to mend that and has tests of its own for it, but the reviewer's probes below haven't been run on it.
- In one trial the focus jumped to the list itself after a held press. Not looked into.
- A job settled elsewhere leaves at once and takes its open "Drop ...?" along.

## The probes

They measure and print; most end with an error on purpose, as that shows the numbers. So they are kept as `.txt`, where `npm test` doesn't find them. To run one, copy it to `view/test/` without the `.txt`, and remove it afterwards.

| File | What it does |
|---|---|
| `fuzz-browser.test.ts` | Random touches at 380 px while jobs change. Look for `"wrong":0`. Run it at least three times. |
| `pace.test.tsx` | How many presses it takes to accept five jobs, by the server's delay and the time between presses. Five is the best. |
| `pace-high-page.test.tsx` | The same on a page so high that nothing scrolls. |
| `r1`, `r2`, `r4` | The reviewer's cases for `673ebca`: rows that move late, folding, focus, held presses. They may need changes for this version. |

```
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<a Chromium> node --import @earendil-works/pi-roam/v1/testing/register --test view/test/fuzz-browser.test.ts
CHROMIUM_BIN=<a Chromium> node --import ./test/register.mjs --test view/test/pace.test.tsx
```
