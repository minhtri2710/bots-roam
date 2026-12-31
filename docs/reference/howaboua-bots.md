# howaboua bots

This page describes another project, not Bots. Nothing here is a feature of this plugin.

- Repository: [IgorWarzocha/howaboua-agent-stuff](https://github.com/IgorWarzocha/howaboua-agent-stuff/tree/a18740ff1e294a6e37dbd68de4806721dfc97387/roam/plugins/bots), only its folder `roam/plugins/bots`, read at commit `a18740ff1e294a6e37dbd68de4806721dfc97387` of 2026-12-25.
- References are `file:line` inside that folder at that commit.
- A reference with no mark is code that was read. **(README)** marks what only their README says.
- Read: the server's jobs, rhythm, wakes, watched, access, requests, questions and delivery; the bot's jobs and fresh start; the page's jobs and watching. Read in part: the store, the prompt texts, the settings. Not read: the voice part, the emoji reactions, the mention list. The checkout holds only a part of the repository, so other folders are absent here, not missing there.

## License

MIT, with a copyright line (`LICENSE:1-3`). Code could be used with the notice kept; this reference copies none.

## Purpose

A chat becomes a somebody: a bot with a name, a face and pages of its own, whom people tag with `@` in other chats and who works on by itself while they are away (`README.md:3` (README), `README.md:68` (README)).

## Main parts and data flow

- One stored state holds who follows which chat, what each bot still has to be told, its jobs and its suggestions. Every change is a plain function on that state, so a restart goes on where it stopped (`server/state.ts:1-2`, `server/state.ts:71-94`).
- What has to be sent stands in that state too, with an id, and leaves it only after it arrived (`server/state.ts:51-68`, `server/store.ts:124-160`).
- The worker of each chat reports what was said there and which bots were tagged (`server.ts:89-115`). The bot's own chat gets it as a turn (`server/deliver.ts:49-76`).

## Bot, session and project

- A bot is a session with a settings thing in it (`contract.ts:89-103`). That chat stays its home, and all it hears elsewhere arrives there (`README.md:13` (README)).
- A project has no bot of its own. An agent can tag the bots of its own project and those already brought into its chat (`server/access.ts:1`, `server/access.ts:31-52`); a person every bot whose chat they may write in (`server/access.ts:19-29`).
- Tagged once, a bot reads along in that chat and hears each line once (`server/state.ts:165`).
- A bot can suggest another bot. A person decides in the Inbox (`contract.ts:282-290`), and one suggestion at a time may be open (`server/store.ts:285-294`).
- A coordinator above projects: not found in `contract.ts`, `server.ts` or `server/`.

## Memory

- Documents in its chat that people can open and edit: Me, People, Decisions, Curious (`contract.ts:36-43`), and skills it writes itself (`README.md:25` (README)). Only the name and first line of a skill are in the prompt (`bot/skills.ts:1`, `bot/skills.ts:19-29`).
- **Decisions** has its own page: what was decided, why and where. The agent is told that only people decide, and to say so once when a chat goes against a decision (`tool-copy.ts:42`).
- **A fresh start:** after 105 quiet minutes, or when the window is full, the bot writes itself a note and goes on with only that (`bot/rest.ts:1`, `bot/rest.ts:21-22`, `bot/rest.ts:191-196`). If someone wrote in between, everything stays in view (`bot/rest.ts:180-187`).
- Dates, confidence or an own history of changes on these pages: not found in `contract.ts` and `bot/resident.ts`. What Pi Roam's documents keep by themselves was not looked at.

## Handing out and following up work

A person gives the bot a job; a bot giving a tracked job to another bot was not found in `bot/jobs.ts` or `server/jobs.ts`.

- A job has five states: working, sleeping until a time, waiting for a person, done, failed (`contract.ts:208-214`). It keeps a note on where it stands and what comes next (`contract.ts:222-223`).
- While it is working the bot gets turn after turn, the job untouched longest first (`server/jobs.ts:155-171`).
- **It stops when nothing moves.** A turn that called no tool counts as idle; after two in a row the job waits for a person and says it is stuck (`bot/jobs.ts:195-211`, `server/jobs.ts:165-170`).
- Every state but working needs words for the person (`bot/jobs.ts:105-107`).
- A stop by the person or an error makes the job wait, with the reason, instead of trying again (`server/jobs.ts:145-151`).
- The result goes to the chat the job came from (`server/jobs.ts:44-63`).
- The last 30 ended jobs of a bot stay (`server/jobs.ts:14`, `server/jobs.ts:116-118`). A cancelled one is removed without a trace (`server/jobs.ts:231-233`).

## Rights and approval gates

- Rules are a text only people can change (`contract.ts:86-87`, `contract.ts:120-137`). They are instructions, not a lock, as the README says itself (`README.md:41` (README)). With none written, the bot is told to ask before it spends, publishes, merges or deletes (`tool-copy.ts:57-58`).
- Three switches, for talking with agents, suggesting bots and curiosity. The bot reads them and can't set them (`contract.ts:74-84`, `contract.ts:114-119`). Suggesting is also refused on the server (`server/store.ts:288`), and a bot switched off for agents is left out of what they can tag (`server/state.ts:127-132`).
- The jobs of all bots are shown to people only, and to each only those of bots they may write to (`server.ts:42-43`, `server.ts:237-269`).

## Schedules and background work

- **The bot works by itself once everybody has left.** The server learns the usual week of each project, 168 numbers and no names (`server/rhythm.ts:1-2`, `server/rhythm.ts:34-45`), and starts only when the next hours are usually quiet (`server/rhythm.ts:141-161`).
- The price is bounded by use: about two hours of use are worth one look, each look that found nothing doubles that up to 40 hours, and nothing starts while the last thing it said is unread (`server/rhythm.ts:30-32`, `server/rhythm.ts:163-165`).
- This is on from the start (`contract.ts:66-72`), and each look is a model call nobody asked for.
- Its own ideas wait while people are there; a job a person gave does not (`server/jobs.ts:18-26`).
- "Being there" means that a page shows the chat and someone moved or typed within ten minutes (`ui/watching.tsx:6-24`). It is not stored (`server/watched.ts:1`).

## Interface and phone

- A side pane lists the jobs of this bot or of all, in groups: waiting, working, sleeping, over (`ui/jobs.tsx:17-25`, `ui/jobs.tsx:57-68`). A waiting one is open from the start, with its question and the note on where it stands (`ui/jobs.tsx:113`, `ui/jobs.tsx:134-142`).
- Under the message box stands who reads along, with a button that sends the bot away (`ui/following.tsx:17-45`).
- A bot with nothing to say ends its turn quietly, so the chat isn't marked unread (`bot/quiet.ts:1`). It can't do so when it finished something nobody has read (`bot/quiet.ts:45-55`).
- Phone: nothing of its own found. `ui/bots.module.css` has no media query and `ui/` no phone layout; `ui/phone.tsx` is only an icon for calling. Phone notices: not found in `server/` or `web.tsx`.
- Languages: English only (`messages.ts:3-4`).

## Storage

Two documents in Pi's database, each one value for the whole server: chats with jobs (`server/store.ts:41-49`) and the rhythm (`server/wakes.ts:42-52`). The first is at version 6 and carries older ones over (`server/state.ts:106-125`); the second starts to learn again (`server/wakes.ts:45-46`). Lines not told yet are cut to the last 60 (`server/state.ts:23`, `server/state.ts:199`).

## Errors and restarts

- What can't be delivered is tried again every 20 seconds (`server/store.ts:35`, `server/store.ts:149-159`).
- Every five minutes the server looks for jobs that say they are working while nobody works on them (`server/store.ts:188-207`).
- A question goes to the Inbox under a key of its own, so it is asked once across a restart (`server/questions.ts:29-34`). Answered in the chat instead, it is taken back from the Inbox (`bot/jobs.ts:116-118`).
- The mark that a bot was woken is stored before the wake, so a crash costs one wake and never repeats it (`server/wakes.ts:254-263`).

## Strengths

- A job always ends in words for a person, or says it is stuck.
- The note on where a job stands lets it go on after a fresh start, and lets a person see it.
- The cost of working alone follows how much the project is used.

## Weaknesses

- Rules are only text in a prompt.
- One bot, one line of turns: a bot tagged in many chats answers one after the other (`server/state.ts:84-85`).
- All jobs and all lines not told yet are in one stored value.
- A cancelled job leaves nothing to look up.
- No tests found: no test file is tracked in the folder and `package.json` has no test script.
