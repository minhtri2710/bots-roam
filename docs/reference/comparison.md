# Six bot projects beside Bots

This page compares other projects with this plugin. It is no guide to using Bots: that is the README.

- Bots is read at commit `a879b2e`. Its references have no prefix: `contract.ts:129`.
- The others have one: `zoes:` ([zoes](zoes.md), where `P/` is `packages/pocketd/internal/`), `bb:` ([bb-project-bots](bb-project-bots.md)), `grok:` ([pi-roam-grok-bots](pi-roam-grok-bots.md)), `hb:` ([pi-roam-bots](pi-roam-bots.md)), `howa:` ([howaboua bots](howaboua-bots.md)) and `goat:` ([goat](goat.md), where `C/` is `crates/goat2-`). Commits, licenses and what was read are on those pages.
- **(README)** marks what only a README says, ours too. Everything else was read in code. "Not found" is explained on the project's own page.
- What to build from this, and what has been built since, is in [upgrades](upgrades.md).
- **Since `a879b2e`:** what you write to a coordinator's question is kept (`3dd7c65`), and a closed job says who closed it (`cbe49f0`). The two places below that call these missing describe the older state. The limits on a coordinator's jobs are gone too (`f09f80b`).

## At a glance

| | Bots | zoes | bb-project-bots | grok-bots | pi-roam-bots | howaboua | goat |
|---|---|---|---|---|---|---|---|
| A bot is | one for each project, and coordinators above | removed again | one for each project, coordinators, threads | one session | one session | one chat, tagged into others | one main bot, others optional |
| Memory | entries with date, confidence, last day, undo | not found | a text file with date and confidence | not found | up to 50 short notes | pages people can edit | files, taken from turns, with undo and forgetting |
| Handed-out work | a job with states, report and evidence | a task with states and report | a message | not found | not found | a job from a person, to itself | a child thread with report, watchdog and brake |
| Approval | for each job and each call that isn't on the list | rights by verb | a sentence in the message | people-only actions | people-only actions | a text of rules | four levels, a child never above its parent when one is named |
| Works by itself | looks, waits, dreams, one retry | automations | dreams, night threads | routines | not found | after everybody has left | schedules, webhooks, dreams |
| Phone | sheets, notices | own apps, notices that can be answered | not found | sheets | sheets | not found | own apps, notices that can be answered |
| Code may be used | ours | no | no | yes, MIT | no | yes, MIT | yes, MIT |

## Bot, session and project

- **Bots** has one bot for each project, made by the plugin (`contract.ts:282`), and coordinators that belong to no project (`contract.ts:346`). Sessions can have a standing role (`contract.ts:235-236`).
- bb-project-bots has nearly the same tree (`bb:lib/bot-file.ts:15`). In the two other Pi plugins and in howaboua's a bot is one session (`grok:contract.ts:1-2`, `hb:contract.ts:78-106`, `howa:contract.ts:89-103`). zoes had bots and ended them (`zoes:P/orch/migrations/022_end_bot_work.sql:1-5`).
- goat has one main bot over everything and child threads below it (`goat:C/host-core/src/bot/registry.rs:1-2`). A bot for each project wasn't found there.
- For one person who steers many projects through one coordinator, bb-project-bots and Bots have the right shape, and goat a flatter one.

## Memory

- **Bots** keeps entries in three sections with a confidence and a time (`contract.ts:129-130`, `contract.ts:151`), marks them stale after 14 days (`contract.ts:134-137`), keeps 50 changes to undo (`contract.ts:198-200`), lets an entry end on a day (`src/until.ts:1-3`) and refuses secrets (`src/secrets.ts:1-2`). A line in the chat shows each change with Undo (`view/remembered.tsx:1`).
- bb-project-bots has dates and confidence but no undo found (`bb:lib/memory-decay.ts:19-37`). pi-roam-bots has the secrets check and the notice, but no history (`hb:secret-guard.ts:60-84`, `hb:web/bot-view.tsx:87-110`).
- howaboua's bot has one thing we don't: decisions apart from facts, with the rule that only people decide (`howa:tool-copy.ts:42`).

## Handing out and following up work

- **Bots:** a job has a goal and a "done when" (`contract.ts:395-399`), eight states (`contract.ts:404-413`), a report with evidence (`contract.ts:434-440`), one retry (`jobs/follow.ts:382-385`) and news to the coordinator once for each change (`jobs/follow.ts:548-559`). A person can send a report back with a note (`jobs/contract.ts:38-52`).
- zoes is the only one as exact. Two things there go further: endings close together share one message (`zoes:P/orch/decide.go:1140-1142`), and a question of a task goes to the parent agent first (`zoes:P/orch/decide.go:755-767`).
- howaboua's job carries a note on where it stands, kept current by the agent and shown to people (`howa:contract.ts:222-223`, `howa:ui/jobs.tsx:137-142`). grok-bots shows "5 of 42" (`grok:contract.ts:173-190`). A running job in Bots shows its state and since when (`view/jobs.tsx:221-227`), and nothing its agent says before the report.
- bb-project-bots only sends messages, so nobody sees what was forgotten (`bb:lib/messaging.ts:370-402`).

## How a parent looks after its children

Three projects follow handed-out work closely: Bots, zoes and goat.

| | Bots | zoes | goat |
|---|---|---|---|
| Who may start work | the coordinator, with a yes for each job or a switch for the project (`contract.ts:380-385`) | any session, inside its turn (`zoes:P/orch/decide.go:824-829`) | a bot or a thread |
| How much at once | at most 3 open in a project (`contract.ts:382`); no limit since `f09f80b` | 6 for a session, 12 for a machine, the rest waits in line (`zoes:P/orch/types.go:278`) | 32 for a thread (`goat:C/host-core/src/core/mod.rs:131-133`), and a brake at 12 new ones in 10 minutes (`goat:C/host-ports/src/bot/work_ledger/mod.rs:47-49`) |
| How deep | one level: a job can't open jobs | three (`zoes:P/orch/types.go:278`) | five (`goat:C/host-mcp-dispatch/src/mcp/remote_dispatch/local_depth.rs:4`) |
| It ended without a report | tried once more, then told (`jobs/follow.ts:382-385`) | its last reply is the report (`zoes:P/orch/decide.go:1090-1126`) | the bot is told after 2 minutes (`goat:C/host-bot/src/bot/watchdog.rs:9-10`) |
| It stands still | not noticed | not found | the person is told after 20 minutes, with Stop and Wait (`goat:C/host-bot/src/bot/watchdog.rs:728-732`) |
| The parent read the report and said nothing | stays under "Needs you"; a notice after 10 minutes (`notices/matters.ts:35`), then the brief (`brief/brief.ts:41`) | not found | held, the bot woken once more, then a line from the host (`goat:C/host-ports/src/bot/held_results.rs:3-11`) |
| A question of the child | to the person | to the parent first (`zoes:P/orch/decide.go:755-767`) | to the parent first, a permission never (`goat:C/host-core/src/bot/routing.rs:129-147`) |
| The person stopped it | a sentence asks not to start it again (`jobs/text.ts:92-93`) | the wakes are dropped (`zoes:P/orch/decide.go:669-703`) | refused for 24 hours (`goat:C/host-bot/src/bot/work_ledger.rs:13-16`) |

- Bots is the strictest about **starting** and the only one here with a "done when" and evidence. goat is the best at **noticing** that something went missing.
- What Bots lacks is one thing: a job whose session says it runs, though nothing moves.

## Using many machines

- **Bots** has nothing of its own. A job's session starts where its project's sessions start, and it is made without naming a machine (`jobs/follow.ts:294-296`). Pi can work on other machines over SSH, one for each session; choosing is up to the person who sets the project.
- **zoes** knows projects on several machines (`zoes:CONTEXT.md:11-12` (README)) and limits the tasks on each (`zoes:P/orch/types.go:278`). Whether it ever picks a machine wasn't looked into.
- **goat** goes furthest: a ranking by load, disk and what is installed (`goat:C/fleet/src/placement.rs:262-275`, `goat:C/fleet/src/placement.rs:446-463`) and one machine at a time that may speak for the main bot (`goat:C/host-bot/src/bot/pool_brain.rs:11-18`). The ranking only recommends. Its rule against running the same work twice is written, but I found nothing that uses it yet ([goat](goat.md)).
- The others: not found.
- For Bots the first question is simpler than ranking: may a job run on another machine than its project's folder at all? The code would have to be there first.

## Rights and approval gates

- **Bots** asks before a job unless the project allows them (`contract.ts:380-385`, `jobs/follow.ts:273`), records who approved it (`jobs/store.ts:115-116`) and tells the job's agent what that allows (`jobs/text.ts:12-16`). Every call of a coordinator's session that isn't on the list waits for a yes to that one call (`gate/worker.ts:1-5`).
- zoes has the other strict design, one table of verbs and rights (`zoes:P/peer/check.go:12-15`), and writes down who gave each answer (`zoes:P/wsserver/wsserver.go:768-775`). Bots stores who closed a job (`jobs/server.ts:262`) and sends it to the page (`jobs/server.ts:179-183`), but the row said only "Accepted" (`view/jobs.tsx:58`), whether you or the coordinator did it; mended since.
- howaboua says of its rules itself that they are no lock (`howa:README.md:41` (README)). In bb-project-bots the only guard is a sentence (`bb:lib/messaging.ts:398`).

## Schedules and background work

- **Bots** has looks (`looks/work.ts:1`), waits (`waits/follow.ts:1-2`) and a daily brief (`brief/brief.ts:1`), all without a model. Dreams, archiving and looks are off at first (`contract.ts:879-883`). Repeating prompts are left to the Schedule plugin.
- howaboua's bot starts work by itself, on from the start, bounded by how much the project is used (`howa:contract.ts:66-72`, `howa:server/rhythm.ts:163-165`).
- bb-project-bots waits longer after each failure (`bb:lib/automated-threads.ts:106-108`). A dream in Bots that failed is due again after the usual interval (`dream/dream.ts:65-66`).

## Interface and phone

- **Bots** has "Needs you" over all projects, five rows and the rest with a press (`view/needs.tsx:19`, `view/needs.tsx:77-78`): requests first, the newest on top (`src/asks.ts:18`), then jobs. The query for open jobs has no order (`jobs/store.ts:408`) and the server only filters it (`jobs/server.ts:614`), so a failed job can be folded away below reported ones.
- zoes has a fixed order: needs you, failed, done, the oldest first (`zoes:CONTEXT.md:98-99` (README)). pi-roam-bots has one for its status line (`hb:bot-status.ts:218-294`).
- A request in our list says what and where, not since when (`view/needs.tsx:97-115`, `contract.ts:786-795`).
- **What you write could be lost; mended since.** The form of a coordinator's question kept your text only in itself (`looks/ask.tsx:19`), and it was registered without Pi's `keepDraft` (`web.tsx:93`). In a trial with the real sheet the text was gone as soon as another request arrived; Pi's own question form kept it in the same trial. bb-project-bots keeps drafts in the browser (`bb:lib/inbox-storage.ts:24-34`), and we do so for a note that sends a job back (`view/sendback.tsx:23-24`).
- bb-project-bots lets you take a sent answer back for three seconds (`bb:components/inbox-answer-card.tsx:745-751`).
- Notices on a phone: only zoes, goat and Bots (`notices/contract.ts:1`). zoes also answers from the Lock Screen (`zoes:P/push/notice.go:120-135`); ours never approve anything (`README.md:287` (README)).
- Vietnamese: pi-roam-bots whole (`hb:messages.ts:233`), Bots in part (`view/messages.ts:364`), the others not found.

## Storage, errors and restarts

- **Bots** changes a job in one commit that names the states it may start from (`jobs/store.ts:1-2`). A message has an id of its own, so a repeat counts once (`jobs/follow.ts:548-556`). New needs get forms that an older version can still open (`src/until.ts:1-3`).
- zoes does the same with one transaction for rows and side effects (`zoes:P/orch/engine.go:180-209`). howaboua keeps all jobs of all bots in one value (`howa:server/store.ts:41-49`), which grows with every bot.
- bb-project-bots stores an answer as given before it is sent, and can lose it (`bb:lib/inbox-server.ts:445-464`). Ours is sent first and stored after (`looks/matters.ts:34-46`).

## What to learn

1. **Never lose what a person wrote.** It is the cheapest trust there is, and here Bots had a fault.
2. **Say who did it.** With a coordinator that may accept work, "Accepted" alone hides whether a person looked.
3. **Order by what is stuck.** What failed or is blocked stands before what is merely ready to be looked at.
4. **Let running work say where it stands,** in one line, so that nobody opens a session just to see that it moves.
5. **Bundle the news.** Three jobs that end together need one run of the coordinator, not three.
6. **Notice what stands still** (goat), and tell the person the fact, not a verdict.
7. **Limit speed, not amount** (goat), and never what a person asked for.

## What not to learn, and why

- **Work nobody asked for, on from the start** (howaboua). It calls a model by itself; that is Beowulf's to decide.
- **Rules as text in place of a gate** (howaboua, bb-project-bots). An agent can read past a sentence.
- **Allow from the Lock Screen** (zoes, goat). The README promises that a notice approves nothing, and a call has to be read whole.
- **Work as plain messages** (bb-project-bots). We would lose states, reports and the retry.
- **A task list kept by hand beside the jobs** (grok-bots). Two lists of the same work drift apart; a line on the job itself is enough.
- **Reaching into Pi's own page** (`grok:breakpoint.ts:17-34`). It breaks with an update.
- **Cancelling without a trace** (`howa:server/jobs.ts:231-233`). Our closed jobs stay to be read.
- **A service of its own with native apps** (zoes, goat).
- **Full access for every new thread** (`goat:C/host-core/src/core/commands/create.rs:347`). Pi Roam gives a plugin most of that already.
- **Any code or text from zoes, bb-project-bots or pi-roam-bots.** Their licenses, or the lack of one, don't allow it. Up to `c83261e` Bots didn't keep to this: a comparison found text of its ready-made roles (`presets.ts`) and shapes and eyes of its faces (`view/look.ts`, `view/avatar.tsx`) that were the same as in bb-project-bots. They were written and drawn anew. Still the same there, and kept: the ids of the first eight shapes, of the expressions, motions and role icons, which are stored with bots and sessions; the 14 colours of the faces, so that no bot changes colour (nine are bloub's, and for violet, rose, teal, copper and blue we know no other source); the names, icons and colours of the ready-made roles; the eight colours offered for a role (`view/roles.tsx`); and drawings of role icons (`view/role-icon.tsx`), which both have from Lucide. Compared by script with `f47bcaa`: these three files whole, every other file for runs of nine words or more.
