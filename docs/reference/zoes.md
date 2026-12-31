# zoes

This page describes another project, not Bots. Nothing here is a feature of this plugin.

- Repository: [usezoes/zoes](https://github.com/usezoes/zoes/tree/2b54188dc2df20826fb784be0e520c38ab2feefa), read at commit `2b54188dc2df20826fb784be0e520c38ab2feefa` of 2026-12-31.
- References are `file:line` in that repository at that commit. `P/` stands for `packages/pocketd/internal/`.
- A reference with no mark is code that was read. **(doc)** marks what only their README, changelog or design notes say.
- Read: the license files, the README, `CONTEXT.md`, ADR 0008, the Go core for delegation, approvals, automations, the board and push, and the parts of the iPhone app that handle notices. Not read: the desktop app in Rust, the Android app, the cloud service, most of the iPhone app. "Not found" below never covers those.
- First read at `8446c506` of 2026-12-30. In the 30 commits since, nothing this page tells has changed, the license neither; 12 places moved to other lines. New in the parts read is a check that a chat is really idle before it is put to sleep (`P/orch/engine.go:85-101`). Two new plans, on going on at a used-up limit and on one login for each account, were not read.

## License

Sustainable Use License 1.0, with its own terms (`LICENSE:4-6`). It is not an open source license.

- You may use and change it for your own internal business, or for non-commercial or personal use (`LICENSE:20-21`).
- You may pass it on only free of charge and for non-commercial purposes (`LICENSE:21-22`), with these terms (`LICENSE:37-38`) and with a clear note of your changes (`LICENSE:38-39`).
- Older parts were published under MIT and stay so (`NOTICE:1-7`, `README.md:98` (doc)). The files don't say which lines those are.
- A contributor lets the owner relicense the contribution, also commercially (`CLA.md:37-42`).
- The name and the icon are trademarks (`TRADEMARKS.md:3-5`).

For us: the ideas may be learned from. No code or text goes into Bots, as these terms would come with it and don't fit an MIT plugin.

## Purpose

An app to run many coding agents side by side on a Mac, Linux or Windows machine, and to watch and answer them from the desktop and the phone (`CONTEXT.md:3` (doc), `README.md:18` (doc)). It drives other makers' command line agents (`README.md:47` (doc)).

## Main parts and data flow

- `pocketd` is a background service in Go. It owns the terminals, sessions, queue, schedules and pushes. The desktop and the phones are its clients.
- Its core is a pure function. A command and the stored state go in; a decision with new rows, side effects and follow-up commands comes out (`P/orch/engine.go:188-196`). The commands are one closed list (`P/orch/types.go:10-51`), the side effects another (`P/orch/types.go:53-74`).
- The rows, the side effects and the receipt are written in one transaction (`P/orch/engine.go:180-209`). Only then does a worker per session run the side effects in order (`P/orch/worker.go:36-46`).
- A command with an id runs once. The same id again returns the first receipt; the same id with other content is refused (`P/orch/engine.go:138-144`, `P/orch/engine.go:160-162`).

## Bot, session and project

- **Bot: there is none any more.** The changelog says so (`CHANGELOG.md:118` (doc)), and a migration ends the work bots had left (`P/orch/migrations/022_end_bot_work.sql:1-5`). Before that they had remembered project conventions (`CHANGELOG.md:233` (doc)), followed each request as a goal with checks and a retry limit (`CHANGELOG.md:231` (doc), `P/orch/migrations/017_goals.sql:1-20`) and shown worker tasks and decisions in one inbox (`CHANGELOG.md:221` (doc)). Why they were removed: not found in the changelog line or the migration.
- **Session:** one row with its project, agent, access, model, parent, relationship to the parent and depth (`P/orch/migrations/001_init.sql:10-39`).
- **Project:** a repository on one or more machines, or a plain folder (`CONTEXT.md:11-12` (doc)).

## Memory

Not found. I searched the Go core for remember, memories, persona and long-term, and the ADRs and `CONTEXT.md` for memory. What stays is the conversation, searchable as full text (`P/orch/migrations/001_init.sql:64`). A deleted feature had remembered project conventions (`CHANGELOG.md:233` (doc)).

## Handing out and following up work

This is the strongest part.

- An agent hands out a task only from inside its own turn, with a brief (`P/orch/decide.go:824-829`). The new session gets its own git worktree unless asked to share (`P/orch/decide.go:850-853`).
- Limits: three levels deep, six at a time per session, twelve per machine (`P/orch/types.go:278`). What is over the limit waits in line (`P/orch/decide.go:882-891`) and starts when room is free, the oldest line first (`P/orch/reactors.go:258-275`).
- When the task ends, its last reply is the report. The parent is woken with the report in the message (`P/orch/decide.go:1090-1126`), at most 16 KiB for all reports together (`P/orch/decide.go:1087-1088`).
- Tasks that end close together share one wake while that is still queued (`P/orch/decide.go:1140-1142`, `P/orch/decide.go:1170-1179`).
- A task is told once. Its delivery has states: waiting, pending, queued, delivered, returned, disposed. A parent that already read the result is not woken for it (`P/orch/decide.go:980-998`).
- A question of a child goes to its parent first, with the hint to answer it when the answer follows from the task (`P/orch/decide.go:755-767`). When the question is closed, the notice still in the queue is taken back (`P/orch/decide.go:724-737`).
- A session prompted again after its task ended opens a follow-up task by itself (`P/orch/reactors.go:88-98`).
- When a parent closes, its open tasks are cancelled and their sessions closed (`P/orch/reactors.go:46-69`).
- "Stop" by the person drops the wakes and keeps the person's own queued messages for the next send (`P/orch/decide.go:669-703`).
- The board starts queued tickets as slots free up and follows their sessions (`P/board/scheduler.go:120-122`). It checks them every second (`P/board/scheduler.go:19`).

## Rights and approval gates

- Each verb needs one named right. A verb that is not on the list is refused for everybody (`P/peer/check.go:12-15`, `P/peer/check.go:287-290`).
- Watching, driving, approving and starting are separate rights (`P/peer/check.go:46-56`).
- An agent in a terminal can't type into or prompt a terminal that waits for an answer, so it can't approve itself (`P/peer/check.go:281-283`, `P/peer/check.go:253-256`).
- Only a person answers a permission request. An agent may answer a child's question, not its permission (`P/orch/decide.go:743-752`).
- A child gets at most its parent's access (`P/orch/decide.go:784-806`), and a machine can set a lower ceiling (`P/orch/decide.go:808-817`).
- The design for this opens with the plain problem: any process that could read the config file could approve its own request (`docs/designs/2026-09-30-no-self-approval.md:16-22` (doc)).
- Each answer is logged with who gave it (`P/wsserver/wsserver.go:768-775`).

## Schedules and background work

- An automation is a prompt on chosen weekdays at a time, or every few minutes (`P/automation/schedule.go:19-35`).
- Due times are looked for every ten seconds on the wall clock, as a long timer would stall while the Mac sleeps (`P/automation/scheduler.go:49-64`).
- A run is claimed in the store, so two claims on one time can't both win, also across a restart (`P/automation/store.go:466-478`).
- A run more than 12 hours late (`P/automation/schedule.go:12-13`) or on top of a run still going is stored as skipped, with the reason (`P/automation/store.go:480-485`).
- Both changes of the clock are handled: a time that is skipped fires at the jump, one that repeats fires once (`P/automation/schedule.go:15-18`, `P/automation/schedule.go:37-47`).

## Interface and phone

- **One list of what wants a look**, in a fixed order: needs you, failed, done; the oldest first (`CONTEXT.md:98-99` (doc)). "Done" means finished and not yet seen, and one flag holds for all devices (`CONTEXT.md:80-81` (doc), `CONTEXT.md:94-95` (doc)).
- **Native apps** for iPhone, iPad (`packages/ios/README.md:3` (doc)) and Android (a `packages/android` folder; not read).
- **Notices:** a question waits 1.5 seconds before it alerts, an ending 3 seconds, as the desktop often answers first (`P/push/notifier.go:22-23`, `P/push/notifier.go:38-39`). A phone with the app in front shows it itself (`P/push/notifier.go:65-66`).
- A question may break through Focus; an automation that went well comes silently (`P/push/notice.go:146-155`).
- Plain allow or deny can be answered from the Lock Screen (`P/push/notice.go:120-135`), after unlocking (`packages/ios/App/AppDelegate.swift:111-117`). An answer that didn't arrive shows "Not sent" (`packages/ios/App/AppDelegate.swift:95-102`).
- The text is sealed for the phone. Their relay and Apple see one general sentence (`P/push/notice.go:157-167`).
- When the machine is away, rows are marked as old after a short wait (`packages/ios/Packages/ZoesKit/Sources/FeatureSessions/Stale.swift:15-21`).

## Storage

Two SQLite files. `pocketd.db` holds what a person can't get back: projects, tickets, automations, devices (`P/statedb/statedb.go:1-3`). `orchestrator.db` holds events, sessions, turns, messages, tasks and the outbox (`P/orch/store.go:34-51`, `P/orch/migrations/001_init.sql:1-8`). Numbered migrations run on opening (`P/statedb/statedb.go:52`).

## Errors and restarts

- After a crash, each side effect that was running is judged: a prompt that shows in the timeline is done, else it is sent again; a half-made start is given up and its task fails (`P/orch/worker.go:188-236`).
- A task whose session didn't come back fails with that reason instead of staying "working" (`P/orch/reactors.go:212-230`).
- A task whose turn ended while the service was away is settled late (`P/orch/worker.go:248-259`).
- Each terminal runs under a small process of its own, so agents live on when the service dies. The reason given is one person who lost 30 agents in an upgrade (`docs/adr/0008-agents-outlive-pocketd.md:3-5` (doc)).

## Strengths

- Following up is exact: once, together, with the report, also after a crash.
- An agent can't approve its own request, and the rule is one table.
- The phone notices say what is asked and can be answered in place.

## Weaknesses

- Size. It is a whole product with four clients and a relay; most of it solves what Pi Roam already gives a plugin.
- Bots were built and then removed. Whoever copies that part copies something its makers gave up.
- No memory across sessions.
- Bounds that lose something: a full push queue drops the update (`P/push/notifier.go:87-95`), and a report over the limit is cut with a pointer to the whole (`P/orch/decide.go:1117-1123`).
- It sends crash reports and usage statistics when the person agrees; the first question opens with both switched on (`docs/TELEMETRY.md:3` (doc)).
