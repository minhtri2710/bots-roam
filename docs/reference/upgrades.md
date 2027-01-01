# Upgrades for Bots, ranked

This page lists what Bots could learn from the six projects, and how far each point is. What the plugin does today is in the README.

Where each number stands on 2027-01-01:

| Number | State |
|---|---|
| 1. What you write is never lost | done, `3dd7c65` |
| 2. A closed job says who closed it | done, `cbe49f0` |
| 3. What is stuck stands first | begun, not ready: branch `stuck-first` on GitHub, told in [stuck jobs first](stuck-first.md) |
| 4. A waiting request says since when | done, `9b56b77` |
| 5. A running job says where it stands | done |
| 6. An answer can be taken back for three seconds | done, `891ac1f`, for the questions of coordinators and jobs |
| 7. Jobs that end together make one message | not needed: Pi does it |
| 8. Dreams that fail wait longer each time | done, `94c68c1` |
| 10. The coordinator answers a job's question first | done, on a way of its own |
| 13, a word when a job stands still | done on 2027-01-01 in another form: people are told, and only how long nothing was new |
| 9, 11, 12 | not begun; Beowulf decided on 2026-12-31 not to build them for now |
| 14 to 17 | not begun |

Ask Beowulf before you take up any of the others. How to set up, check and test is in the README under "Develop". Faults that are known and not mended, here and in the plugins beside Bots, are in [open points](open-points.md).

- It follows from the [comparison](comparison.md) and uses the same prefixes. Bots is read at commit `a879b2e`, so line numbers and "Not there yet" are of that commit; look the place up again with `git show a879b2e:<file>`.
- Order: what a person gains against work and risk. Sizes are estimates. **Small**: up to about 40 lines and a test. **Medium**: up to about 200.
- Numbers 13 to 17 come from [goat](goat.md), were added later on 2026-12-31; of them only 13 is done. They stand after 12 so that no number changes, not by rank.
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

- **State:** done, `9b56b77`: the time and its age under each request in "Needs you". `AsksForMe` is at version 3, and `src/older.ts` serves pages of the two before.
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

- **State:** done, `891ac1f`, in `looks/held.ts`. A page can't promise to send something as it closes, so it gives the answer away with the press: the server writes it down and sends it 3 seconds later, and a hidden page only asks for it sooner. Left: a Decline or Dismiss, a yes to a job, a leave or a call, and Pi's own questions go out with the press as before.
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

- **State:** done, `94c68c1`: twice the interval for each failure since the last dream that went well, 12 hours at most, told from the runs that are kept. At an interval of 12 hours or more, as the 24 of the first settings, nothing changes.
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

## Added from goat

Each says first what Bots, Pi or a plugin beside it has already, so that nothing is built twice. What is said of Pi is of the version installed on 2026-12-31.

### 13. A job that has gone quiet tells you

- **State:** done on 2027-01-01 as [a word when a job stands still](#a-word-when-a-job-stands-still) above, which is the same wish.
- **You get:** "nothing new from this job for 20 minutes", once for each quiet stretch, with Stop and Wait.
- **Whose idea:** goat (`goat:C/host-bot/src/bot/watchdog.rs:3-8`, `goat:C/host-bot/src/bot/watchdog.rs:728-732`).
- **There already:** a job that ends without a report is tried once more and then told (`jobs/follow.ts:382-385`); one that waits for an answer is shown. Searched "stall", "stuck", "watchdog" and "no progress" in Swarm, Teamwork, Orchestrator, Schedule, Lane, Utils and Claude Code: nothing that watches an agent's work.
- **Where:** beside the step that follows a running job (`jobs/follow.ts:480-499`), and a kind of notice in `notices/matters.ts`.
- **Size:** medium. **Risk:** medium: a false alarm for each long test run, unless a tool at work is left out. Not looked into: where Pi gives the time of a session's last step.

### 14. A result the coordinator passed over comes back once

- **State:** not begun. Most of it is there, so the gain is small.
- **You get:** the coordinator is woken once more for reported jobs it neither closed nor told you about.
- **Whose idea:** goat (`goat:C/host-ports/src/bot/held_results.rs:3-11`).
- **There already:** the job stays under "Needs you", a notice comes after 10 minutes (`notices/matters.ts:35`), and the brief names it (`brief/brief.ts:41`). Pi puts messages that wait in line into one run (its `docs/harness.md:445-446`), which is most of number 7 as well; only a job that ends while the coordinator is idle starts a run of its own.
- **Where:** `jobs/follow.ts:548-559`, with an id of its own for the second message.
- **Size:** small. **Risk:** low, but each time costs a run of the model.

### 15. A brake on many new jobs in a short time

- **State:** not begun. **Needs Beowulf's yes:** he had the limits on a coordinator's jobs taken out on the same day (`f09f80b`), and this must not bring them back by another door.
- **You get:** a coordinator that has lost its way stops opening jobs for a while. What you ask for yourself always passes.
- **Whose idea:** goat, 12 new ones in 10 minutes, then 30 minutes of pause (`goat:C/host-ports/src/bot/work_ledger/mod.rs:47-49`, `goat:C/host-ports/src/bot/work_ledger/lanes.rs:189-204`).
- **There already:** a job opens without a yes only where the project allows it and a person's message started the run; any other waits to be approved (`jobs/server.ts:402` at `f09f80b`). So what a brake would stop today is mostly a pile of requests, not of work.
- **Where:** `openJob` in `jobs/server.ts`. **Size:** small. **Risk:** low in code; the numbers are a guess until it has happened once.

### 16. What you stopped stays stopped for a day

- **State:** not begun.
- **You get:** the coordinator can't open again what you stopped or declined, unless you say so.
- **Whose idea:** goat (`goat:C/host-bot/src/bot/work_ledger.rs:13-18`), which also lets a second request for the same work join the first.
- **There already:** two sentences to the coordinator, after a No (`jobs/text.ts:73`) and after a Stop (`jobs/text.ts:92-93`). Nothing enforces them.
- **Where:** `openJob` in `jobs/server.ts`, from the closed jobs.
- **Size:** small to medium. **Risk:** medium: what is "the same"? goat takes the title, and another title gets past it.

### 17. A job on the machine that has room

- **State:** not begun. **Needs Beowulf's yes:** it decides where code runs and which logins it uses.
- **You get:** heavy work goes to a machine that is free, not always to the one of the project.
- **Whose idea:** goat, which recommends and gives reasons (`goat:C/fleet/src/placement.rs:262-275`, `goat:C/fleet/src/placement.rs:446-463`).
- **There already:** Pi runs a session on another machine over SSH and says of each whether it is ready (its `plugins/environments/contract.ts:26`); how busy one is I didn't find there. The Lane plugin keeps heavy commands in line, one at a time on each machine.
- **Where:** where a job's session is made (`jobs/follow.ts:294-296`), a choice in `open_job`, and a line on the request that names the machine.
- **Size:** large. **Risk:** high: the project's folder, branch and sign-ins have to be on the other machine. A first step without risk: let `open_job` name a machine, and a person approves it. And when it isn't known whether a job started, don't start it elsewhere (`goat:C/fleet/src/placement.rs:1-4`).

## What became of the first three

Numbers 1, 2 and 3 were chosen to be built first: small, noticed at once, and only on the page. No right, no stored form and no model call changes with them. Number 1 and 2 are done. Number 3 looked just as small and wasn't: once the list has an order, its rows move, and a press can land on another job. [Stuck jobs first](stuck-first.md) tells what was tried.
