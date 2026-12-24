# Bots

Gives each Pi Roam project a bot: a name, a role, a character and a memory that all its sessions share. Coordinators work
across projects, and a session can have a standing role such as Reviewer that the project's other sessions know about.

## Use

**The Bots app** is in Switch app, and opens from the "Bots" button at the head of the coding rail, "Bot" in a project's
menu and "Special thread" in a session's. Left are the coordinators and the projects with their bots, what their sessions
do in words, and the sessions; right is the one you picked: who it is, its memory with the changes and Undo, its special
threads (sessions with a role) and its dreams. Everyone sees what they may see in Pi Roam; changing a bot needs Editor.

**Needs you**, on top of the app, lists across projects the open requests you can answer, each a link to where you answer
it, and the jobs that wait for you: waiting, failed, stopped, or reported and not accepted yet. Accept or drop them there,
or open their session. A job's report is its agent's word; one whose run ended without a report shows its last answer,
marked as without evidence. All jobs of a bot or a coordinator are on its page, the closed ones folded, and a project's
bot page says whether coordinators may open jobs there and how many at once.

**A project's bot** is made by the plugin, once per project, named after it. Delete it and it stays away. People with
Editor in the project change its name, role, character ("soul") and look. Its sessions get all but the look in their prompt.

**Memory** has Facts, Lessons and Preferences. Each entry has a date and a confidence; one nobody wrote or confirmed for 14
days is marked stale. Agents change it with `beowulf__bots__bot__remember`; people read, edit, clear and undo. The prompt
gives it as notes, below what a person says and what the code shows.

**Standing roles**: Reviewer, Lander, Deployer, Design Reviewer, Critic, or your own. A role has an instruction for the
project's other sessions ("message Reviewer before you land") and a prompt for the session itself. People
set, write and edit roles. An agent can only take one of the five for its own session, unchanged
(`beowulf__bots__bot__take_role`), and give its role up; it can't change a role a person set, or write an instruction that
other sessions would follow. Names are unique in a project, and agents find the
session by it (`beowulf__bots__bot__roles`). A role counts while its session is in the project and not archived. When the
session is restored or moved back the role counts again, unless another session took the name meanwhile.

**Coordinators** live outside projects, for example in Pi. A person with Editor there lets a session take one on. That
session then gets the coordinator's character and memory, can't use `edit` and `write`, and has `list` (projects, bots,
roles, coordinators) and `inspect` (one project: its bot, memory, and last sessions with their state).

**Pause** a bot, or every bot at a place in the settings: its agents are told to start nothing for other sessions, and
Dream Mode and the archiving leave it alone.

**The settings** are the thing "Bots" in Pi, everything off at first; changing them needs Admin. A project may have its own,
which then apply there instead.

**Dream Mode** reads, at an interval or on "Dream now", what was said in a bot's sessions since the last time, asks a model
once what is worth keeping, and changes the memory. It has no tools, never changes an entry a person wrote, and never reads
Private sessions. If a session it read is made Private, moved or archived before the memory changes, the answer is dropped
and the run says so. Each run shows what it read, its tokens and what it changed, and can be undone. When a bot's last 5
dreams changed nothing, its page says so.

**Archiving** puts away sessions idle for the time you set. Never the newest of a bot, one with a role, one at work, one
waiting for a person, one whose last run was stopped, one with a terminal still open (a program or just a shell), or one
of a paused bot. Nothing is deleted: restore a session from the coding rail's Archive, and it has the full idle time again.

## What to open so that sessions can message each other

Messages are Pi Roam's own Agent to agent. By default nothing needs opening: one Agent to agent thing in Pi covers every
session. If a message is refused, check in this order:

1. The **Agent to agent** settings in effect for both sessions: it must not be disabled there, `send` must be on (`answer`
   too, for a coordinator to read answers), and both sessions must have the *same* thing in effect. A project with its own
   (Override here) is cut off from the rest. Changing this needs Admin.
2. The receiving session's Settings, **Messages from other sessions**: "from any session of its agent network". A Private
   session only takes replies until someone changes that.
3. Otherwise make the sending session's agents Admin at the receiving session.

Only a session's main agent can send. The receiver may answer each message once; for more it needs the same access.

## Limits

- A coordinator's session sees the names, bots, memories and sessions of every project below the coordinator's place, also
  for people in that session who can't open those projects. What is Private, or inside a
  Private place, never shows. Give a coordinator only to a session whose people may know this.
- The role of a Private session is told to that session alone, and on the page to people who can open it.
- The ban on editing covers the `edit` and `write` tools. A coordinator can still change files with `bash`.
- When a memory or a role changes, the prompt of all the project's sessions changes: each one's next turn is not read from
  the provider's cache, so it costs more.
- Only a session that took a coordinator on changes its memory.
- A session has one role and one coordinator at most. A memory holds 24,000 characters and its last 50 changes,
  fewer when they are large (200,000 characters together); an older change can't be undone.
- Tags and line ends in names, roles and memory are changed for the agents (`<` reads `&lt;`), so that no text can pass for
  another part of the prompt. It still is text agents read: what an agent wrote into a memory reaches the whole project.

**The app**

- The coding rail doesn't show a session's role or a bot's face: the public API lets a plugin add no mark to a row there.
- A guest of one project sees that project only.

**Dream Mode and archiving**

- A dream uses tokens on its own. The limit in the settings is on what it reads; the memory, the instructions and up to
  16,000 tokens of answer come on top. It reads 8 sessions a run at most, the others next time.
- A model you pick works only while one of the bot's sessions runs on it. Otherwise the run ends with an error, at no cost.
  Without a pick it is the model of the session read first.
- A dream or the check before archiving starts a session's worker. A model call cut off by a restart may be paid twice; its
  changes are made once.
- Keys of well-known forms are left out of what a dream reads and writes. For other secrets there is only the instruction to
  the model not to keep them.
- While a machine is off or can't be reached, no session is archived anywhere: its terminals can't be asked. The server log
  says so once.
- The check for open terminals relies on names internal to Pi Roam's terminals plugin (as of 1.11.0), which an update may
  change. It would then see no terminals, and a session with a running program could be archived, which ends the program:
  after an update of Pi Roam, run this plugin's tests before you leave archiving on.
- A session you restore counts as used from then on. Pi Roam doesn't keep that time, so the plugin notes it when the
  session comes back; a restore while the plugin is off or updating isn't noted.
- After a Stop, a queued message handed back to its sender doesn't keep the session from being archived.
- A session whose swarm or plan waits for a person's approval can be archived when it has been idle long enough; Restore
  brings it back.
- A program an agent started in the background with `bash` doesn't keep its session from being archived.
- Pinned and unread sessions are archived like others: a plugin can't see those marks.
- A message that arrives at the moment of archiving is archived with its session, and goes on when you restore it.

## Differences from the original (bb-bots)

- Messages to a paused bot are not held back: a plugin can't stop Agent to agent's messages from arriving.
- Memory is a list of entries, not a Markdown file.
- The original's shared standing rules, its PR merge setting and its bot files folder are not here: AGENTS.md and Pi Roam's
  Instructions do that.

## Develop

`npm ci`, `npm run link`, then `npm run check` and `npm test`.
