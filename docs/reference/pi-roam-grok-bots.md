# pi-roam-grok-bots

This page describes another project, not Bots. Nothing here is a feature of this plugin.

- Repository: [TyRichards/pi-roam-grok-bots](https://github.com/TyRichards/pi-roam-grok-bots/tree/208592797259d7f249ba2c5a1511355a05177bae), read at commit `208592797259d7f249ba2c5a1511355a05177bae` of 2026-12-28.
- References are `file:line` in that repository at that commit.
- A reference with no mark is code that was read. **(README)** marks what only their README says.
- Read: nearly all sources. Tests were listed, not run.

## License

MIT (`LICENSE:1-3`, `package.json:8`). The font in `fonts/` has its own license (`README.md:72` (README)). Code could be used with the notice kept; this reference copies none.

## Purpose

It turns Pi Roam's coding sidebar into a list of chat partners with faces, sections and bubbles (`README.md:3` (README)). A bot here is one ordinary session the person marked (`contract.ts:1-2`).

## Main parts and data flow

- The server facet is 15 lines: marks, one selection, routines, tasks, a preference (`server.ts:9-15`).
- The page does most of the work and replaces the sidebar, the phone's title bar and the theme.
- The agent gets tools for one thing only, its own task list (`worker.ts:38-45`).

## Bot, session and project

- Two marks on a session: that it is a bot, and how it looks and where it stands (`contract.ts:74-88`). Marks belong to the person, so with the plugin off plain sessions remain (`contract.ts:1-2`).
- One bot is one session, not one project. A project is Pi Roam's own and stands in its own group (`README.md:41-42` (README)).
- A section is a word on a bot and goes away with its last bot (`contract.ts:59-62`).
- "Create my bots" makes seven with blank instructions (`contract.ts:98-107`). A second press goes on with one that stopped halfway (`make.tsx:1-3`), and the look is set first so a bot is never made twice (`make.tsx:56-58`).

## Memory

Not found. I read `contract.ts`, `server.ts` and `worker.ts`: no table, thing or tool for it. "About" is a note for the person that the agent never reads (`contract.ts:123-124`).

## Handing out and following up work

- Between bots: not found. The four agent tools reach only the list in the agent's own chat (`worker.ts:1-2`, `worker.ts:43`).
- **Tasks:** a short list of the big things a bot is on, beside its chat, with progress as "5 of 42" and a link (`contract.ts:173-190`). The agent is told to keep a handful, not one per file (`worker.ts:48-54`). Checking one off fills its progress (`worker.ts:183-185`).

## Rights and approval gates

- What the agent may do is a set of named ticks: it can read, add and change tasks; moving and deleting are for people only (`contract.ts:220-229`).
- Routines can be made and changed only by people (`contract.ts:147-167`).
- Before each run the server checks that whoever set the routine may still write in that chat (`routine-server.ts:185-196`).

## Schedules and background work

- A **routine** is a prompt on chosen days at a time, or hourly, in the time zone of the browser that made it (`contract.ts:129-138`, `README.md:39` (README)).
- It goes into the bot's own chat, after what is running (`routine-server.ts:206-216`), with an id made of routine and time, so a repeat after a restart counts once (`routine-server.ts:1-3`, `routine-server.ts:272`).
- The timer looks at least every 30 seconds, since sleep stops timers (`routine-server.ts:54-55`). A time missed by up to six hours runs once (`routine-server.ts:56-57`).
- When a run fails, the reason stays on the routine (`contract.ts:143-144`, `routine-server.ts:273-279`).
- The clock change is handled (`plan.ts:33-39`).

## Interface and phone

- On a wide window the bot's panel stands beside the chat, on a narrow one over it, on a phone it is a sheet (`panel.tsx:1-2`).
- The phone's list can show only unread bots (`roster.tsx:109-117`), and a pill leads to unread ones out of sight (`roster.tsx:406-419`).
- Text size is a choice of four, kept per person on every device (`contract.ts:112-118`).
- The page moves Pi Roam's own phone breakpoint by replacing a browser getter (`breakpoint.ts:1-6`, `breakpoint.ts:17-34`).
- Phone notices: not found in `server.ts`, `routine-server.ts` or `web.tsx`; Pi Roam's own remain.
- Languages: English only; `messages.ts` has no second language.

## Storage

Two tables in Pi's database, routines and tasks (`routine-server.ts:76-90`, `tasks-server.ts:26-30`). A task list is one row changed as a whole, so two writers don't lose a task (`tasks-server.ts:1`). Looks are the person's marks, as JSON of at most 400 characters (`contract.ts:87-88`); an unknown value falls back to a plain look (`marks.ts:13-25`).

## Errors and restarts

- The next time is written only after the send, so a crash between the two repeats rather than forgets, and the id removes the repeat (`routine-server.ts:2-3`).
- A routine that can't be settled is tried again at the next look (`routine-server.ts:281-286`).

## Strengths

- A small server that leans on what Pi Roam gives: marks, ticks, things, message ids.
- Turning it off leaves nothing broken.
- One glance shows where a bot stands, through its task list.

## Weaknesses

- Bots don't know each other and remember nothing beyond their chat.
- The look hangs on Pi Roam's inner attributes and on a replaced browser function, so an update can break it (`README.md:66` (README)).
- Switching a model provider off means moving it into a hidden project; with the plugin off, it has to be moved back by hand (`providers.tsx:1-4`).
- It keeps the page dark whatever the person chose (`README.md:64` (README)).
