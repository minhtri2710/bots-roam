# Upgrades for Bots, ranked

This page lists what Bots could learn from the five projects, and how far each point is. What the plugin does today is in the README.

**Work on Bots is paused since 2026-12-31, by Beowulf's decision.** To go on, start here:

| Number | State |
|---|---|
| 1. What you write is never lost | done, `3dd7c65` |
| 2. A closed job says who closed it | done, `cbe49f0` |
| 3. What is stuck stands first | begun, not ready: branch `stuck-first` on GitHub, told in [stuck jobs first](stuck-first.md) |
| 4, 6, 8 | not begun |
| 5. A running job says where it stands | done |
| 7. Jobs that end together make one message | not needed: Pi does it |
| 10. The coordinator answers a job's question first | done, on a way of its own |
| A word when a job stands still | done on 2027-01-01 in another form: people are told, and only how long nothing was new |
| 9, 11, 12 | not begun; Beowulf decided on 2026-12-31 not to build them for now |

On the same day he asked for part of it after all: numbers 5, 7 and 10 were looked at again, and what became of each stands there. Ask him before you take up any of the others. How to set up, check and test is in the README under "Develop". Faults that are known and not mended, here and in the plugins beside Bots, are in [open points](open-points.md).

- It follows from the [comparison](comparison.md) and uses the same prefixes. Bots is read at commit `a879b2e`, so line numbers and "Not there yet" are of that commit; look the place up again with `git show a879b2e:<file>`.
- Order: what a person gains against work and risk. Sizes are estimates. **Small**: up to about 40 lines and a test. **Medium**: up to about 200.
- "Not there yet" says what was searched in the whole repository without `node_modules`, and what was read.
- Left out because it was being built then, and done since: notices for every waiting question (`c2c8d9b`), folding the lists on the phone (`7173dda`), a permission gate that asks less (`daa3310`). Left out because it was decided or waiting at that time: the Vietnamese texts (a pull request is open), an unread dot in the rail, Allow from a notice, a number on the app icon, withdrawing a dropped job's request, suggested replies.

## The list

### 1. What you write to a coordinator is never lost

- **State:** done, `3dd7c65`. Left: turning the phone or resizing the window may close the question, though the text is kept; an answer given on another device drops the draft without a word.
- **You get:** you are answering a question, another one arrives, or you close the sheet to look something up, and your words are still there.
- **Whose idea:** drafts of bb-project-bots (`bb:lib/inbox-storage.ts:24-34`).
- **Where:** `looks/ask.tsx:19`, with a page slot as in `view/sendback.tsx:23-24`. Emptied once the answer or the dismissal went out.
- **Size:** small. **Risk:** low; it stays in the page and goes with a reload.
- **Not there yet:** searched "draft" and "keepDraft" in `looks/` and `view/over.tsx`: nothing. Two trials, both removed again, showed the loss: the form taken away and shown again was empty, and in the real sheet the text was gone when another request arrived.

### 2. A closed job says who closed it

- **State:** done, `cbe49f0`.
- **You get:** "Accepted by an agent" or "Accepted by you", so you see what your coordinator took on without you.
- **Whose idea:** zoes writes down who gave each answer (`zoes:P/wsserver/wsserver.go:768-775`).
- **Where:** `view/jobs.tsx:58` and `view/messages.ts:252-253`, in both languages. The data is on the page already (`jobs/server.ts:179-183`); the memory's changes use the same words (`view/memory.tsx:460-465`). One the plugin dropped by itself keeps the plain word.
- **Size:** small. **Risk:** low.
- **Not there yet:** searched `closed.by` and `closed?.by` in every `.tsx` file: no hit. Read `view/jobs.tsx` whole.

### 3. What is stuck stands first under "Needs you"

- **State:** begun, not ready. Go on with [stuck jobs first](stuck-first.md); the size and the risk below were judged too low.
- **You get:** jobs that wait for an answer, failed, stopped or are blocked come before those that are only ready to accept; within each group the oldest first. The five rows you see are then the right ones.
- **Whose idea:** the order of zoes (`zoes:CONTEXT.md:98-99` (README)).
- **Where:** `view/needs.tsx:77-78`, for the jobs only. Requests keep their order, as the phone's lists are being changed now.
- **Size:** small. **Risk:** low; a job that changes its state moves in the list, which the guard for double clicks covers only in part.
- **Not there yet:** searched `sort` and `orderBy` in `jobs/store.ts` and `jobs/server.ts`: the open jobs have none (`jobs/store.ts:408`, `jobs/server.ts:614`). Read `view/needs.tsx` whole.

### 4. A waiting request says since when

- **State:** not begun.
- **You get:** "2 h ago" at each question, so an old one stands out.
- **Whose idea:** the status line of pi-roam-bots (`hb:bot-status.ts:218-294`) and the oldest first of zoes.
- **Where:** one more field in `contract.ts:786-795`, filled in `src/asks.ts:33-39` (Pi's request has the time it was raised), shown in `view/needs.tsx:97-115`.
- **Size:** small, but it changes the server. **Risk:** low to medium: a page and a server of different versions must get along.
- **Not there yet:** `contract.ts:786-795` has no time; `TimeAgo` occurs in `view/jobs.tsx`, `view/says.tsx` and `rail/rail.tsx` only.

### 5. A running job says where it stands

- **State:** done: the tool `progress` beside `report`, a table of its own, and `view/progress.tsx`. The coordinator isn't told of a line and doesn't read it.
- **You get:** one line under a job at work, such as "tests pass, writing the README", with its age. You needn't open the session.
- **Whose idea:** howaboua's note (`howa:contract.ts:222-223`) and the progress of grok-bots (`grok:contract.ts:173-190`).
- **Where:** a tool beside `report` (`worker.ts:340-360`), a table of its own beside `jobs/store.ts`, a line in `view/jobs.tsx:221-227`.
- **Size:** medium. **Risk:** medium: the line is an agent's word, needs the calendar's rule as a report does, and costs a few tokens each time. A table of its own keeps older versions working.
- **Not there yet:** searched "progress" and "percent" in all `.ts` and `.tsx` files: only a test of GitHub runs, a test of waits and a sentence for dreams. Read `jobs/text.ts` whole: a job's agent is asked for a report at the end only (`jobs/text.ts:30`).

### 6. An answer can be taken back for three seconds

- **State:** not begun.
- **You get:** a wrong press on a choice does no harm. On a phone that happens.
- **Whose idea:** bb-project-bots (`bb:components/inbox-answer-card.tsx:745-751`).
- **Where:** `looks/ask.tsx:25-37`, after number 1, as it is the same file.
- **Size:** small to medium. **Risk:** medium: the answer has to go out at once when the page is hidden or closed.
- **Not there yet:** a choice is sent with the press (`looks/ask.tsx:30`). Read the file whole.

### 7. Jobs that end together make one message

- **State:** not needed. Pi 1.12.0 puts all messages that wait in line into one run: `followUpMode` and `steeringMode` are `"all"` (its `docs/harness.md:445`, `docs/target-api.md:7546`). Jobs that end while the coordinator works are one run already; only one that ends while it is idle starts a run of its own.
- **You get:** one answer of the coordinator about three finished jobs, and fewer model calls.
- **Whose idea:** zoes (`zoes:P/orch/decide.go:1140-1142`, `zoes:P/orch/decide.go:1170-1179`).
- **Where:** `jobs/follow.ts:548-559`.
- **Size:** medium. **Risk:** medium: each job must still be told exactly once after a crash.
- **Not there yet:** each change is a message of its own (`jobs/follow.ts:556`). Whether Pi puts messages that wait in line into one run wasn't checked; if it does, this gains little.

### 8. Dreams that fail wait longer each time

- **State:** not begun.
- **You get:** nothing is spent night after night on a dream that can't work, such as with a model that is gone.
- **Whose idea:** bb-project-bots, from 30 minutes up to 12 hours (`bb:lib/automated-threads.ts:106-108`).
- **Where:** `dream/dream.ts:65-66`, from the runs that are kept.
- **Size:** small. **Risk:** low. Little gain while Dream Mode is off, as it is at first (`contract.ts:881`).
- **Not there yet:** `isDue` looks at the last run's time and never at its error (`dream/dream.ts:65-66`).

### A word when a job stands still

- **State:** refused on 2026-12-31 for the reason below, and done on 2027-01-01 after Beowulf accepted it: the notice says "nothing new for 20 minutes" and never that a job hangs. It goes to people, not to the coordinator, with Stop and Keep waiting. See `jobs/pulse.ts` for what counts as new, `jobs/quiet.ts` for the rest.
- **What Pi shows:** the live state of each conversation, on the session's worker: what the model writes, each tool's state, a running tool's output. The server's own row of a session has none of it, so the server asks the worker once a minute.
- **First asked for:** the coordinator hears once when a running job made no progress for 20 minutes.
- **Why it was refused:** it can't be told for certain, which was the condition. A command that hangs and one that is only long look the same to Pi: a tool that runs. The same holds for one that waits in the heavy lane, a sleep, and a script that calls other tools. What would be left is a model that says nothing for 20 minutes, and that looks the same as one that thinks for long.
- **What helps beside it:** the age of the line of number 5. It says how long ago the agent last said something, and claims no more.
- **Not there yet:** searched "stall", "stuck" and "no progress" in Schedule, Swarm, Teamwork, Lane and Orchestrator: no hit in their code.

## Not for now, by Beowulf's decision

On 2026-12-31 Beowulf was asked about these four and decided to build none of them for now; later that day he asked for number 10, which is built. Nothing of the other three exists in code or on a branch. Each changes a right, a stored form or what is spent, so each needs his yes first.

### 9. Decisions as a section of the memory

- **You get:** "why did we do it this way?" has an answer with date and place, and an agent says so when work goes against it.
- **Whose idea:** howaboua (`howa:tool-copy.ts:42`).
- **Where:** the sections (`contract.ts:129`), their titles in the prompt (`src/prompt.ts:19`), the page and its form (`view/memory.tsx`), the words in both languages (`view/messages.ts`), and what a dream may write (`dream/text.ts`).
- **Size:** medium. **Risk:** high for going back a version, else low. A dream or an agent must not write a decision that no person made.
- **Why it needs you:** a fourth section in a stored memory can't be opened by an older version, so there is no way back. A mark on an ordinary entry would avoid that and is less clear.
- **Not there yet:** three sections (`contract.ts:129`).

### 10. The coordinator may answer a job's question first

- **State:** built on 2026-12-31 on a way of its own, as Beowulf chose that day: the job's agent asks with `ask_coordinator`, the coordinator answers with `answer_question` or hands it to a person. See "Questions of a job" in the README.
- **Why not Pi's own requests:** Pi 1.12.0 has no official call for it. `Request`, which answers and declines, lets in people alone (`dist/src/things/request-objects.js:16-17`), and what a session's worker holds covers its own session's requests and can only raise and withdraw. The store behind them has `answerRequest`, but `/v1` doesn't export it and it takes a person's id: it would write an agent's answer down as a person's. So what a job asks by Pi's own question or a decision card still waits for a person alone.
- **What keeps it safe:** not the kind of the question, which nobody can tell from its words, but that no answer writes anything a permission is read from. Those are `Leave` and `Standing` in `jobs/store.ts`, and only a person's call changes them.
- **Whose idea:** zoes (`zoes:P/orch/decide.go:755-767`).

### 11. Work by itself once you have left

- **You get:** a loose end picked up overnight, no more than the use of a project is worth.
- **Whose idea:** howaboua (`howa:server/rhythm.ts:141-165`).
- **Where:** a new part beside `looks/`, which has the timer, the quiet hours and a daily limit to learn from; a switch in the settings that is off at first (`contract.ts:879-883`); something that notes when people are there, which Bots doesn't have.
- **Size:** large. **Risk:** high: it spends without being asked, and it acts while nobody watches. The gate and "Stop all work" have to hold for it too.
- **Why it needs you:** it calls a model regularly without being asked, and it notes when you are there.
- **Not there yet:** looks run fixed commands without a model (`looks/work.ts:1`); what runs by itself is off at first (`contract.ts:879-883`).

### 12. Ready-made schedules in the coordinator's chat

- **You get:** one press for "Monday: what is stuck?", in Vietnamese.
- **Whose idea:** pi-roam-bots (`hb:routine-schedule.ts:36-55`).
- **Where:** `side/side.tsx`, the words in both languages, with the Schedule plugin doing the work.
- **Size:** medium. **Risk:** medium: it has to say plainly when Schedule is missing, and a pause has to hold these too.
- **Why it needs you:** each schedule calls a model regularly, and Bots would lean on another plugin.
- **Not there yet:** searched "schedule" in `side/`, `view/` and `door/`: no hit in a page.

## What became of the first three

Numbers 1, 2 and 3 were chosen to be built first: small, noticed at once, and only on the page. No right, no stored form and no model call changes with them. Number 1 and 2 are done. Number 3 looked just as small and wasn't: once the list has an order, its rows move, and a press can land on another job. [Stuck jobs first](stuck-first.md) tells what was tried.
