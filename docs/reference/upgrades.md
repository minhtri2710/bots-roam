# Upgrades for Bots, ranked

This page is a list of proposals. Nothing on it is built, and nothing here is a feature of this plugin yet.

- It follows from the [comparison](comparison.md) and uses the same prefixes. Bots is read at commit `a879b2e`.
- Order: what a person gains against work and risk. Sizes are estimates. **Small**: up to about 40 lines and a test. **Medium**: up to about 200.
- "Not there yet" says what was searched in the whole repository without `node_modules`, and what was read.
- Left out because it is being built: notices for every waiting question, folding the lists on the phone, the permission gate. Left out because it is decided or waiting: the Vietnamese texts (a pull request is open), an unread dot in the rail, Allow from a notice, a number on the app icon, withdrawing a dropped job's request, suggested replies.

## The list

### 1. What you write to a coordinator is never lost

- **You get:** you are answering a question, another one arrives, or you close the sheet to look something up, and your words are still there.
- **Whose idea:** drafts of bb-project-bots (`bb:lib/inbox-storage.ts:24-34`).
- **Where:** `looks/ask.tsx:19`, with a page slot as in `view/sendback.tsx:23-24`. Emptied once the answer or the dismissal went out.
- **Size:** small. **Risk:** low; it stays in the page and goes with a reload.
- **Not there yet:** searched "draft" and "keepDraft" in `looks/` and `view/over.tsx`: nothing. Two trials, both removed again, showed the loss: the form taken away and shown again was empty, and in the real sheet the text was gone when another request arrived.

### 2. A closed job says who closed it

- **You get:** "Accepted by an agent" or "Accepted by you", so you see what your coordinator took on without you.
- **Whose idea:** zoes writes down who gave each answer (`zoes:P/wsserver/wsserver.go:768-775`).
- **Where:** `view/jobs.tsx:58` and `view/messages.ts:252-253`, in both languages. The data is on the page already (`jobs/server.ts:179-183`); the memory's changes use the same words (`view/memory.tsx:460-465`). One the plugin dropped by itself keeps the plain word.
- **Size:** small. **Risk:** low.
- **Not there yet:** searched `closed.by` and `closed?.by` in every `.tsx` file: no hit. Read `view/jobs.tsx` whole.

### 3. What is stuck stands first under "Needs you"

- **You get:** jobs that wait for an answer, failed, stopped or are blocked come before those that are only ready to accept; within each group the oldest first. The five rows you see are then the right ones.
- **Whose idea:** the order of zoes (`zoes:CONTEXT.md:98-99` (README)).
- **Where:** `view/needs.tsx:77-78`, for the jobs only. Requests keep their order, as the phone's lists are being changed now.
- **Size:** small. **Risk:** low; a job that changes its state moves in the list, which the guard for double clicks covers only in part.
- **Not there yet:** searched `sort` and `orderBy` in `jobs/store.ts` and `jobs/server.ts`: the open jobs have none (`jobs/store.ts:408`, `jobs/server.ts:614`). Read `view/needs.tsx` whole.

### 4. A waiting request says since when

- **You get:** "2 h ago" at each question, so an old one stands out.
- **Whose idea:** the status line of pi-roam-bots (`hb:bot-status.ts:218-294`) and the oldest first of zoes.
- **Where:** one more field in `contract.ts:786-795`, filled in `src/asks.ts:33-39` (Pi's request has the time it was raised), shown in `view/needs.tsx:97-115`.
- **Size:** small, but it changes the server. **Risk:** low to medium: a page and a server of different versions must get along.
- **Not there yet:** `contract.ts:786-795` has no time; `TimeAgo` occurs in `view/jobs.tsx`, `view/says.tsx` and `rail/rail.tsx` only.

### 5. A running job says where it stands

- **You get:** one line under a job at work, such as "tests pass, writing the README", with its age. You needn't open the session.
- **Whose idea:** howaboua's note (`howa:contract.ts:222-223`) and the progress of grok-bots (`grok:contract.ts:173-190`).
- **Where:** a tool beside `report` (`worker.ts:340-360`), a table of its own beside `jobs/store.ts`, a line in `view/jobs.tsx:221-227`.
- **Size:** medium. **Risk:** medium: the line is an agent's word, needs the calendar's rule as a report does, and costs a few tokens each time. A table of its own keeps older versions working.
- **Not there yet:** searched "progress" and "percent" in all `.ts` and `.tsx` files: only a test of GitHub runs, a test of waits and a sentence for dreams. Read `jobs/text.ts` whole: a job's agent is asked for a report at the end only (`jobs/text.ts:30`).

### 6. An answer can be taken back for three seconds

- **You get:** a wrong press on a choice does no harm. On a phone that happens.
- **Whose idea:** bb-project-bots (`bb:components/inbox-answer-card.tsx:745-751`).
- **Where:** `looks/ask.tsx:25-37`, after number 1, as it is the same file.
- **Size:** small to medium. **Risk:** medium: the answer has to go out at once when the page is hidden or closed.
- **Not there yet:** a choice is sent with the press (`looks/ask.tsx:30`). Read the file whole.

### 7. Jobs that end together make one message

- **You get:** one answer of the coordinator about three finished jobs, and fewer model calls.
- **Whose idea:** zoes (`zoes:P/orch/decide.go:1140-1142`, `zoes:P/orch/decide.go:1170-1179`).
- **Where:** `jobs/follow.ts:548-559`.
- **Size:** medium. **Risk:** medium: each job must still be told exactly once after a crash.
- **Not there yet:** each change is a message of its own (`jobs/follow.ts:556`). Whether Pi puts messages that wait in line into one run wasn't checked; if it does, this gains little.

### 8. Dreams that fail wait longer each time

- **You get:** nothing is spent night after night on a dream that can't work, such as with a model that is gone.
- **Whose idea:** bb-project-bots, from 30 minutes up to 12 hours (`bb:lib/automated-threads.ts:106-108`).
- **Where:** `dream/dream.ts:65-66`, from the runs that are kept.
- **Size:** small. **Risk:** low. Little gain while Dream Mode is off, as it is at first (`contract.ts:881`).
- **Not there yet:** `isDue` looks at the last run's time and never at its error (`dream/dream.ts:65-66`).

## Needs Beowulf's decision

### 9. Decisions as a section of the memory

- **You get:** "why did we do it this way?" has an answer with date and place, and an agent says so when work goes against it.
- **Whose idea:** howaboua (`howa:tool-copy.ts:42`).
- **Where:** `contract.ts:129`, `src/prompt.ts:19`, `view/memory.tsx`. **Size:** medium.
- **Why it needs you:** a fourth section in a stored memory can't be opened by an older version, so there is no way back. A mark on an ordinary entry would avoid that and is less clear.
- **Not there yet:** three sections (`contract.ts:129`).

### 10. The coordinator may answer a job's question first

- **You get:** fewer questions, where the answer follows from the job's goal.
- **Whose idea:** zoes (`zoes:P/orch/decide.go:755-767`); permissions stay with a person there (`zoes:P/orch/decide.go:743-752`).
- **Where:** `jobs/follow.ts:496-499`. **Size:** medium.
- **Why it needs you:** an agent would answer in your place. That loosens a right.
- **Not there yet:** a job whose session asks only turns to "waiting", and the coordinator isn't told (`jobs/follow.ts:498-499`).

### 11. Work by itself once you have left

- **You get:** a loose end picked up overnight, no more than the use of a project is worth.
- **Whose idea:** howaboua (`howa:server/rhythm.ts:141-165`).
- **Where:** a new part beside `looks/`. **Size:** large.
- **Why it needs you:** it calls a model regularly without being asked, and it notes when you are there.
- **Not there yet:** looks run fixed commands without a model (`looks/work.ts:1`); what runs by itself is off at first (`contract.ts:879-883`).

### 12. Ready-made schedules in the coordinator's chat

- **You get:** one press for "Monday: what is stuck?", in Vietnamese.
- **Whose idea:** pi-roam-bots (`hb:routine-schedule.ts:36-55`).
- **Where:** `side/side.tsx`, with the Schedule plugin doing the work. **Size:** medium.
- **Why it needs you:** each schedule calls a model regularly, and Bots would lean on another plugin.
- **Not there yet:** searched "schedule" in `side/`, `view/` and `door/`: no hit in a page.

## Three to build now

Numbers 1, 2 and 3. All are small, noticed at once, and stay in the page: no right changes, no approval goes, nothing is sent out, no model is called, no dependency comes in and no stored form changes. They share no file with each other, nor with the changed files of the two copies being worked on (`bots-roam` and `bots-roam-gate`, looked at on 2026-12-30). The one exception is a sentence each in `README.md` and `CHANGELOG.md`, which both copies change too: add those last.

1. **What you write is never lost.**
   - Files: `looks/ask.tsx`, `looks/test/ask.test.tsx`.
   - First failing test: write "Not before Monday" in the form, take the form away, show it again for the same request, and expect the text. Today the field is empty.
   - Reason: it mends a fault, and answering the coordinator is what Beowulf does most.
2. **Who closed it.**
   - Files: `view/jobs.tsx`, `view/messages.ts`, `test/view.test.tsx`.
   - First failing test: a job closed as accepted by an agent and one by the reader; unfold the closed jobs and expect "Accepted by an agent" and "Accepted by you". Today both say "Accepted".
   - Reason: he steers through a coordinator that may accept work by itself.
3. **What is stuck first.**
   - Files: `view/needs.tsx`, and a new `view/test/needs.test.tsx`.
   - First failing test: five reported jobs, then one that failed; expect the failed one among the five rows shown, at the top.
   - Reason: on a phone the first rows are all he sees. The folding under way shows this same list once it is unfolded, so its tests should be run again after both are in.
