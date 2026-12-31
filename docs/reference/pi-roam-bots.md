# pi-roam-bots

This page describes another project, not Bots. Nothing here is a feature of this plugin.

- Repository: [heyhuynhgiabuu/pi-roam-bots](https://github.com/heyhuynhgiabuu/pi-roam-bots/tree/d5ed21f7bfa6a2370d89dd88b7db9f2ed72ebf16), read at commit `d5ed21f7bfa6a2370d89dd88b7db9f2ed72ebf16` of 2026-12-30.
- References are `file:line` in that repository at that commit.
- A reference with no mark is code that was read. **(README)** marks what only their README says.
- Read: server, worker, store in part, contract, status, secret guard, the inbox hook, the reports and work views in part. Only searched: the form, the sidebar, the search sheet.

## License

`package.json:7` says MIT, but there is no license text and no copyright line anywhere in the repository (searched all files). The MIT terms ask that both be passed on, and here there is nothing to pass on. So nothing may be copied until the author adds the file.

## Purpose

A separate app for a household: friendly bots for people who don't program, in English and Vietnamese (`README.md:3` (README), `README.md:16` (README)).

## Main parts and data flow

- The server serves profiles, a creator for people only, bot notes, personal notes and four lists (`server.ts:379-384`, `server.ts:427-431`, `server.ts:843-848`).
- The worker gives a bot's session two prompt parts, who it is and what it remembers, and two tools, remember and forget (`worker.ts:83-104`, `worker.ts:197-200`).
- The page is an app of its own beside Coding (`contract.ts:36-37`).

## Bot, session and project

- A bot is a session with a profile thing in it: shape, color, expression, role (`contract.ts:78-106`).
- Only the session that owns the profile gets the bot's prompt and tools, not sessions below it (`worker.ts:84-88`).
- Bots are grouped by the space they are in (`README.md:9` (README)). A coordinator above several projects: not found in `contract.ts`, `server.ts` or `worker.ts`.
- Ready-made bots come with a persona and three starter questions each (`bot-templates.ts:15-37`).
- A new bot can be cut off from the machine's general AGENTS.md, skills and templates (`server.ts:546-590`).

## Memory

- Up to 50 notes per bot, 240 characters each, and at most 4 KiB of them in the prompt (`contract.ts:42-46`).
- A note may have a last day (`server.ts:148-156`); after it the note is no longer shown or given (`server.ts:858-860`, `server.ts:982-985`).
- The agent can replace one note by its id instead of adding a second (`worker.ts:109-118`). Forgetting by words deletes nothing when several notes match (`worker.ts:166-168`).
- **Secrets are refused** on the server: keys, passwords also in Vietnamese, codes, card numbers, long random strings (`secret-guard.ts:6-43`, `secret-guard.ts:60-84`, `server.ts:141-144`). The worker checks before it calls (`worker.ts:120-127`).
- **A short notice when the bot remembered something**, five seconds, with Undo (`web/bot-view.tsx:31`, `web/bot-view.tsx:87-110`).
- Notes about a person go only into a bot that this person alone uses. In doubt the bot counts as shared (`server.ts:266-274`, `server.ts:989-1002`).
- Notes are cleaned before they enter the prompt and marked as data, not orders (`worker.ts:16-24`, `worker.ts:77-80`).
- A history of changes: not found in `store.ts:102-133`; a note holds only its present text.

## Handing out and following up work

Not found: no tool or table for it in `worker.ts`, `contract.ts` or `store.ts`. A bot works in its own chat only.

## Rights and approval gates

- Making bots is for people (`contract.ts:150-155`).
- A worker may read only the memory of its own session; a person needs access to that session, and to write also the right to rename it (`server.ts:1014-1035`).
- What a worker writes is always marked as the bot's, whoever it names (`server.ts:908-909`).
- Questions are Pi Roam's own requests, shown with Pi's own sheet (`web/work-view.tsx:3-4`, `web/work-view.tsx:22-29`).

## Schedules and background work

It has no timer of its own. It lists the schedules of another plugin, by its kind name (`contract.ts:307-317`), and offers three ready-made ones: a morning brief, dinner ideas, a Sunday plan (`routine-schedule.ts:36-55`).

## Interface and phone

- **Each bot shows one line about how it stands**, in this order: waits for an answer, works, failed with the reason, new reply, quiet since (`bot-status.ts:218-294`). The line is translated (`bot-status.ts:172-197`).
- A list of all that waits, newest first (`web/inbox-hook.ts:108-113`), read in up to five pages of a hundred (`web/inbox-hook.ts:39-41`).
- A mode for non-programmers hides machine, folder, token cost and developer tabs (`README.md:10-14` (README), `web/consumer-context.tsx:19-20`).
- On a phone the list and the panel are sheets, closed when the window grows (`web/app.tsx:194-204`).
- Phone notices of its own: not found in `server.ts` or `web/`.
- **Vietnamese** texts for everything (`messages.ts:233`).

## Storage

Four tables in Pi's database: profiles, bot data, bot notes, personal notes (`store.ts:72-133`). New needs got new tables, the first one stayed as it was (`store.ts:72`, `store.ts:86`). An older memory file in the bot's folder can still be read and written, with checks against links that lead out of it (`server.ts:227-257`).

## Errors and restarts

- If the memory can't be read, the last good prompt part stays instead of an empty one (`worker.ts:96-103`).
- A refused note comes back to the agent as an error with the reason (`worker.ts:122-127`).
- After a lost connection the inbox reads again (`web/inbox-hook.ts:87-90`, `web/inbox-hook.ts:118`).

## Strengths

- It speaks the language of people who don't program, and Vietnamese.
- Personal notes fail to the safe side.
- Memory is visible at the moment it changes.

## Weaknesses

- Bots stand alone: no handing over, no shared project memory.
- It depends on an avatar library in a preview version (`package.json:15-17`).
- The lists of schedules depend on another plugin's kind name (`contract.ts:307`).
- With no history, an edit or a removal of a note can't be taken back once the notice is gone.
- One long fixed prompt for every bot, down to rules for widgets on iPhones (`worker.ts:31-49`).
