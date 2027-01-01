# goat

This page describes another project, not Bots. Nothing here is a feature of this plugin.

- Repository: [goat-si/goat](https://github.com/goat-si/goat/tree/296bced8506f7e2d034366b33342ab4a68dd60c3), branch `goat2`, read at commit `296bced8506f7e2d034366b33342ab4a68dd60c3` of 2026-12-31.
- References are `file:line` in that repository at that commit. `C/` stands for `crates/goat2-`, so `C/fleet/src/placement.rs` is `crates/goat2-fleet/src/placement.rs`.
- A reference with no mark is code that was read, often with the comment that explains it. **(doc)** marks what only their README, user guides or design notes say.
- The repository has about 33,000 files. Read: the license files, the README, the guide on bots and threads, and in the Rust host the parts for a bot's work, child threads, permissions, choosing a machine, the lease on the main bot, memory, schedules, push and restarts, mostly the rules and their entry points and not whole crates. Of the iPhone app only the notice buttons. Not read: the web and desktop pages, the Android app, the engines, the relay and network layer, connectors, computer use, voice. "Not found" below never covers those.

## License

MIT (`LICENSE:1-3`). It may be used, changed and passed on, also commercially, as long as the copyright notice and the license text stay with it.

- Parts come from others and need their own notices too: T3 Code and Orca (both MIT), icons and more are listed in `NOTICE`, and the files concerned in `docs/PROVENANCE.md` (doc).

For us: the license would allow using code with its notice. Nothing was copied: it is Rust for a host of its own and wouldn't run in a Pi plugin, so what is worth taking are the rules.

## Purpose

A place to run coding agents such as Claude Code and Codex on your own computers, with one bot you talk to. The bot hands work to child threads, on this machine or another, and you follow from the desktop or the phone (`README.md:19-21` (doc)).

## Main parts and data flow

- A host in Rust runs on each machine and owns its threads. The apps are its clients (`README.md:19` (doc)).
- A thread is a log. The line is written first; cards and lists are caches that can be rebuilt from it (`C/thread-store/src/lib.rs:3-7`).
- Machines that belong together share a small replicated record: leases, placements, what should run, which schedule fired. Conversations, terminals and results stay on their own machine (`C/control/src/lib.rs:1-3`).

## Bot, session and project

- **Bot:** a stored profile, one file for each. One main bot is made at the first start (`C/host-core/src/bot/registry.rs:1-2`); others are optional and have their own name, model and instructions (`docs/user-guides/bots-and-threads.md:7-8` (doc)).
- **Session:** a thread. What a bot starts is a child thread below it.
- **Fresh starts:** a bot's engine session gets its instructions once. It is started anew when they change, when a note it was given is withdrawn, or when its context grows too large (`C/host-bot/src/bot/brief.rs:1-13`).
- Threads can be put under another by hand. That changes neither who started them, nor their rights, nor where the report goes (`docs/user-guides/bots-and-threads.md:22-24` (doc)).

## Memory

- Plain Markdown and JSONL files are the truth; the search index can be deleted and is built again (`C/memory/src/lib.rs:3-6`).
- Facts are taken from turns by themselves, with their origin. Tool output, secrets and personal data are refused (`C/host-memory/src/memory/extract.rs:1-3`).
- What is always given to a bot is small: 2,000 characters about the person, 2,500 of rules, 2,000 of the bot's own (`C/contracts/src/limits.rs:354-356`).
- Forgetting reaches every layer, the history too, and leaves a mark that keeps the same fact from coming back (`C/memory/src/forget.rs:1-2`).
- A run that changed the memory can be undone without losing later edits by hand (`C/memory/src/store_history.rs:264-272`).
- Tidying up by itself ("dream") is on at first (`C/contracts/src/settings.rs:666`). A model's edit may not claim that a person said something (`C/host-memory/src/memory/dream/trust_gate.rs:1-5`).

## Handing out and following up work

This is the part most worth reading.

- **One entry for each piece of work**, by bot and name, with its thread, its machine and its last progress (`C/host-bot/src/bot/work_ledger.rs:1-6`). For a child on the same machine the name is its title (`C/host-bot/src/bot/work_ledger.rs:629-631`).
- **No limit on how much a bot holds, but a brake.** All that is let in starts at once (`C/host-bot/src/bot/work_ledger.rs:8-12`). After 12 new pieces within 10 minutes the bot's own starting pauses for 30 minutes (`C/host-ports/src/bot/work_ledger/mod.rs:47-49`). What the person asks for still passes, though it counts towards the 12 (`C/host-ports/src/bot/work_ledger/lanes.rs:189-204`).
- **A second limit, on another thing:** one thread may have 32 children at work at a time (`C/host-core/src/core/mod.rs:131-133`), and one more is refused, whoever asked (`C/host-core/src/core/host_runs/child_waits.rs:155-167`, `C/host-mcp-dispatch/src/core/mcp_ops/thread_start.rs:524-530`). So the brake catches a bot that starts too fast, and the 32 catch what piles up slowly.
- **Depth:** five levels (`C/host-mcp-dispatch/src/mcp/remote_dispatch/local_depth.rs:4`, `C/host-mcp-dispatch/src/mcp/remote_dispatch/local_depth.rs:18-41`). A comment elsewhere still says one (`C/host-mcp-dispatch/src/core/mcp_ops.rs:3`).
- **The same work twice** joins what is running, and its text is added there (`C/host-ports/src/bot/work_ledger/lanes.rs:153-188`).
- **What the person stopped stays stopped** for 24 hours. A retry or a routine is refused; only the person's own word lifts it (`C/host-bot/src/bot/work_ledger.rs:13-16`).
- **The report:** what the child reported, else its last answer, goes to the parent with the outcome (`C/host-core/src/core/actor/finish/children.rs:72-146`). Reports that come while the parent is idle wait a moment, so that several start one run (`C/host-core/src/core/actor/accept.rs:667-671`).
- **A report that the bot read in silence isn't lost.** It is held until the bot answers the person. When no work is left, or after too long, the bot is woken once for all of them; if that brings nothing, the host writes one line for each result (`C/host-ports/src/bot/held_results.rs:3-11`). A result waits 30 minutes at most, a failure 5 (`C/host-ports/src/bot/guard_options.rs:36-37`).
- **A watchdog** looks for five things (`C/host-bot/src/bot/watchdog.rs:3-14`), with the times in `C/host-ports/src/bot/work_ledger/mod.rs:44-54`:
  - no progress for 20 minutes, unless a question is open. The **person** is told, not the bot, with Stop and Wait beside it (`C/host-bot/src/bot/watchdog.rs:643-664`, `C/host-bot/src/bot/watchdog.rs:728-732`);
  - a child that ended and whose result never reached the bot, after 2 minutes;
  - a question nobody answered for 30 minutes: it goes from the bot to the person (`C/host-bot/src/bot/watchdog.rs:665-685`);
  - the brake above;
  - work on another machine that sent nothing for 4 hours.
- Each alarm is marked in the store, so neither the next look nor a restart repeats it (`C/host-bot/src/bot/watchdog.rs:16-17`). "Progress" is any change of the child's card (`C/host-bot/src/bot/watchdog.rs:23`).

## Many machines

- **Choosing one:** a tool ranks this machine and those connected (`C/host-control-runtime/src/control/machine/placement.rs:106-107`). Out are those that can't be reached, are being taken out of use, are overloaded or full, have too little disk, or lack the system or agent asked for (`C/fleet/src/placement.rs:262-275`). The rest get points: less for load, for runs and for a detour over the relay, a few more for free memory (`C/fleet/src/placement.rs:446-463`). The answer is a recommendation with reasons; the agent then names the machine itself.
- **Never twice, by design:** when it isn't known whether a start arrived, only the same request may go to the same machine again, until that machine says yes or no, or a person accepts the risk (`C/fleet/src/placement.rs:1-4`, `C/fleet/src/placement.rs:180-223`). **Not in use yet, as far as found:** I searched all crates for `placement::settle`, `RecordedAttempt` and `PlacementResolve`; only their definitions, the shared record and tests have them.
- **What is checked in use:** a start on another machine is refused while that machine is being taken out of use. The numbers for load and limits are passed as zero there, so a full one isn't refused by this check (`C/host-core/src/mcp/remote_dispatch/placement.rs:22-39`, `C/host-core/src/control/mod.rs:94-106`).
- **One main bot answers.** Among several machines one holds a lease of ten minutes at most (`C/control/src/state/pool_brain.rs:28-30`). Before the bot changes anything, a majority has to confirm that lease (`C/host-bot/src/bot/pool_brain.rs:11-18`). When the holder sleeps, another takes over; when it wakes it can't answer a second time, and it gets the role back if it is the main computer (`C/host-bot/src/bot/pool_brain.rs:6-10`).

## Rights and approval gates

- Four levels, from "ask for each" to full access (`C/host-core/src/bot/routing.rs:88-97`).
- A child gets its parent's level unless one is named (`C/host-core/src/core/commands/create.rs:349-363`). A level above the parent's is refused (`C/host-mcp-dispatch/src/core/mcp_ops/thread_start.rs:453-467`), and the other machine checks again (`C/host-mcp-dispatch/src/mcp/remote_dispatch/peer_launch.rs:65-77`).
- A function that takes the lower of the sender's and the receiver's level exists (`C/host-control-runtime/src/control/exec_approval.rs:47`); I found it called only in tests.
- **A question goes to the parent first**, a permission only to the person (`C/host-core/src/bot/routing.rs:3-10`, `C/host-core/src/bot/routing.rs:129-147`). The parent loses that right once its level is below the child's, checked at every look (`C/host-core/src/bot/routing.rs:298-310`). Silence never approves.
- A new thread without a parent starts with full access (`C/host-core/src/core/commands/create.rs:347`).

## Schedules and background work

- Schedules, webhooks and events start runs. One due on the full hour comes up to five minutes late, so that not all start together; hours in which it may run can be set (`C/host-ports/src/scheduled_tasks/timing.rs:1-6`).
- A run that found nothing leaves no unread dot (`C/host-scheduler/src/quiet.rs:9-12`).
- What becomes of a time missed while the machine slept: not settled. I read the rules for the next time, not the whole ticker.
- **Runs in line:** there is no fixed number. Only when the machine is overloaded does one new run start at a time; the person's go first, then children's reports, then the rest, and who waits long moves up (`C/host-ports/src/core/sched.rs:3-21`).

## Interface and phone

- All that needs the person is answered at the message field, never on a card in the text (`docs/structure/70_needs_you_dock.md:3-6` (doc)). The inbox only lists and leads there (`docs/structure/71_inbox.md:7-8` (doc)).
- **The phone stays quiet on purpose.** A finished run rings only if a person's message started it; a child's report or a schedule that went well doesn't. A question for the person always rings, a used-up limit never (`C/host-ports/src/push/ring.rs:4-9`).
- Allow, Deny and Reply are on the iPhone's notice, after unlocking (`apps/mobile-ios/Sources/App/GoatAppDelegate+InteractiveNotifications.swift:352-372`). A request that doesn't fit whole can't be approved there (`C/host-ports/src/push/content.rs:4-5`).

## Storage

A folder for each thread with one JSONL log as the only truth, and SQLite for the list, which can be rebuilt (`C/thread-store/src/lib.rs:3-7`). Bots, held results (`C/host-ports/src/bot/held_results.rs:22-23`) and the list of work (`C/host-ports/src/bot/work_ledger/mod.rs:40`) are JSON files beside it.

## Errors and restarts

- A run that had reached the agent ends as interrupted. One that may not have arrived ends as unknown and is never sent again by itself: the person is asked (`C/host-core/src/core/settle.rs:3-6`).
- A child that was at work tells its parent that a restart broke it off, and a report lost in between is made up for (`C/host-core/src/core/settle.rs:7-10`).
- Runs held by a used-up limit are stored and go on later, also after a restart (`C/thread-store/src/limit_auto_resume.rs:1-7`).

## Strengths

- Every way a child can go missing has a rule: silent, dead, waiting, on a machine that is gone, or reported and then not passed on.
- "Unknown" is a state of its own. Where others guess, it asks.
- It limits speed, not amount, and never what a person asks for.

## Weaknesses

- Size: 80 crates and several apps. A single person can hardly check it.
- Rules stand in the code that nothing uses yet, and some comments are out of date. Read the callers before believing a rule.
- A new thread has full access from the start.
- Progress is any change of a card, so a long command that prints nothing looks like one that hangs.
