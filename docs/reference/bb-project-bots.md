# bb-project-bots

This page describes another project, not Bots. Nothing here is a feature of this plugin.

- Repository: [tobi/bb-project-bots](https://github.com/tobi/bb-project-bots/tree/f47bcaa6948d296adfae48e1689f4465b745df5f), read at commit `f47bcaa6948d296adfae48e1689f4465b745df5f` of 2026-12-20.
- References are `file:line` in that repository at that commit.
- A reference with no mark is code that was read. **(README)** marks what only their README says.
- Read: the server, most of `lib/`, the answer card, the README. Only searched: `app.tsx`, the inbox page, the dialogs.

## License

**None found for the plugin itself.** There is no LICENSE or COPYING file at the root, no `license` field in `package.json:1-22`, and a search of all files for license and copyright finds only `THIRD_PARTY_NOTICES.md:3-11`: the avatar shapes are adapted from bloub, which is MIT. So nothing may be copied, only the ideas described.

## Purpose

A plugin for the app "bb", not for Pi Roam (`package.json:19-22`). It gives every project a bot with memory, adds coordinators above projects, and one tool with which agents speak to the person and to each other (`README.md:3` (README)). Of all projects read it is the closest to Bots in its idea.

## Main parts and data flow

- One server file registers four tools, the instructions, two timers and a command line tool (`server.ts:226-260`, `server.ts:285-291`, `server.ts:478-492`).
- For each thread the server decides whose bot it is: a dream, a special thread, a coordinator or the project (`server.ts:221-260`). That answer sets its tools, skills and instructions (`server.ts:200-204`).
- The page and the server speak through a typed contract (`server.ts:3-9`); changes are published to open tabs (`server.ts:46`).

## Bot, session and project

- Three kinds: coordinator, project, thread (`lib/bot-file.ts:15`). They form a tree of at most three levels (`README.md:75` (README)).
- A bot has a name, role, avatar, character text and an optional export (`lib/bot-file.ts:19-42`).
- A project's bot is made by itself when its first thread starts (`server.ts:254-257`).
- **Exports:** a short text of a special thread that every other thread of the project gets, such as "all merges go through this one" (`lib/bot-instructions.ts:77-105`). Built-in roles come with such texts: reviewer, design reviewer, lander, deployer, critic (`lib/automated-threads.ts:150-280`).
- A coordinator is told to do no project work itself and only to talk to other bots (`lib/bot-instructions.ts:25-35`).

## Memory

- One Markdown file per bot, at most 12,000 characters, with Facts, Lessons and Preferences (`lib/bot-file.ts:60-69`).
- Each entry ends in a date and a confidence (`lib/memory-decay.ts:19-37`). By age it is fresh to 14 days, then stale in three steps (`lib/memory-decay.ts:39-44`).
- The agent is told the order of trust: instructions, then code and tool output, then memory (`lib/bot-instructions.ts:5-17`).
- **Dreams** read what is new since the last one and tidy the memory. One needs ten new turns, two of them the person's (`lib/dream-runner.ts:37-42`). The dream has only the memory tool (`server.ts:229-235`), and other bots' memories of the project are given to it to read only (`lib/dream-runner.ts:93-103`).
- A dream replaces the whole text in one call (`lib/dream-runner.ts:142`). A history of changes or an undo of memory: not found in `lib/bot-store.ts`, `lib/dream-runner.ts` or `server.ts`.

## Handing out and following up work

- A message to another bot carries who sent it, says it is no approval by the person, and asks not to answer only to say thanks (`lib/messaging.ts:370-402`).
- It waits in line while the target is busy (`lib/inbox-server.ts:672`, `lib/inbox-server.ts:753`).
- Before sending, a coordinator can look: the last turns of a bot's threads and the messages already waiting there (`lib/messaging.ts:278-308`).
- A job with a state, a deadline or a report: not found in `lib/messaging.ts` and the four tools (`server.ts:201`). Handed-out work is only a message, and the answer comes back only if the other agent writes one.

## Rights and approval gates

- A dream is kept to one tool (`server.ts:229-235`), and a special thread takes messages only from its own project (`README.md:101` (README)).
- A right to hand out work, or an approval before work crosses projects: not found in `server.ts` and `lib/messaging.ts`. The only guard is the sentence in the message (`lib/messaging.ts:398`).

## Schedules and background work

- Two timers, each every 15 minutes: dreams and tidying up (`server.ts:478-487`).
- Automatic threads run at night, at an interval or by cron. Built-in ones start switched off (`lib/automated-threads.ts:134-161`), run only after three real turns of the person (`lib/automated-threads.ts:105`), at most four in one pass (`lib/dream-runner.ts:976-988`).
- After failures they wait longer, from 30 minutes to 12 hours (`lib/automated-threads.ts:106-108`).
- **Settling:** a thread idle for 72 hours folds away (`server.ts:56-61`), never the newest one of a bot, a busy, pinned or unread one (`lib/lifecycle-sweep.ts:137-150`). New activity brings it back (`lib/completion.ts:52-58`). A parent folds only when all below it are done (`lib/completion.ts:123-131`). Archiving and deleting are off at first (`server.ts:62-79`).

## Interface and phone

- An **Inbox**: all open questions of all bots, one after the other, by keyboard if you like (`README.md:59-71` (README)).
- The card has five kinds of question (`README.md:43-49` (README)) and always offers "Something else" itself; an agent that adds its own is refused (`lib/inbox-questions.ts:84-88`).
- **A sent answer can be taken back for three seconds** (`components/inbox-answer-card.tsx:34`, `components/inbox-answer-card.tsx:745-751`); holding the button sends at once (`README.md:56` (README)).
- Drafts are kept in the browser, for up to 100 cards (`lib/inbox-storage.ts:24-34`).
- Phone: not found. I searched `app.tsx`, the inbox components and `style.css` for media queries, narrow and mobile; the only hit asks about reduced motion (`components/inbox-answer-card.tsx:73`). Notices on a phone: not found.

## Storage

- Bots are Markdown files in one folder, readable and editable by hand (`README.md:86-88` (README)). They are written to a side file and renamed (`lib/bot-store.ts:148-160`).
- Everything else about bots is one JSON file (`lib/bot-store.ts:216`, `lib/bot-store.ts:230-249`).
- Questions are in SQLite (`lib/inbox-server.ts:118-135`).

## Errors and restarts

- Two answers to one question: the second is refused, in a transaction (`lib/inbox-server.ts:430-443`).
- **An answer can get lost.** It is stored as answered first and sent after. If sending fails, that is only logged (`lib/inbox-server.ts:445-464`); the card no longer shows as open and the agent never hears.
- A dream that takes more than two minutes keeps its target, so a late write doesn't land in the wrong memory (`lib/dream-runner.ts:389-400`).

## Strengths

- Short texts that make the bots of a project know each other.
- Answering many questions is quick, and a slip can be taken back.
- Lists stay short by themselves, with careful exceptions.

## Weaknesses

- Handed-out work has no state, so nobody sees what is late or was forgotten.
- No approval between projects and no undo for what a dream wrote.
- An answer can be lost without a word to the person.
- Rights rest on sentences in prompts.
