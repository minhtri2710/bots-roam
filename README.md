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
marked as without evidence. All jobs of a bot or a coordinator are on its page, the closed ones folded.

**Jobs** are how a coordinator hands out work. Its agent opens one in a project with a title, a goal and how to tell that it
is done (`beowulf__bots__coordinator__open_job`). A person with Editor in the project approves it in Pi's Inbox, declines it,
or picks "Always allow in this project". That covers jobs asked for in a run people started: one a coordinator wants in a run
of its own, after a look or a job's change, always asks first. The job then gets a new session there, with the project's
defaults for folder, machine and model. That session is told that the work comes from a coordinator and not from a person, to
leave uncommitted work alone, and to use a git worktree of its own. It may push, publish, deploy, merge or delete only when a
person approved that very job in the Inbox, and then only what the goal names; the request says so. In a job that started
without a question it may do none of these, whatever the goal says a person asked for: it ends as blocked and names what you
have to do. It ends with a report: done with evidence, or blocked. The coordinator is told once when a job is
reported, failed, stopped or declined, at once: the looks' quiet hours and wakes a day don't hold these messages back. It
looks at it (`jobs`) and closes it (`close_job`). Reported is not accepted.
Accepting, by the coordinator or a person, archives the session once it is idle with no terminal open, its subagents too;
it stops nothing. Stop and Drop end the job's agents, its subagents and theirs among them, and the session stays. Until all
have ended the job shows as "Stopping" with the names of those still at work; the coordinator is told so, and again once
they have ended. It is tried again until then, also after a restart of Pi. What you start yourself in the session after a
Stop goes on. On a project's bot page people with Editor say whether coordinators may open jobs (ask first, on, off)
and how many at once (1 to 3; ask first and 1 at the start), and stop or close a job.

**A job that fails, or ends without a report**, is tried once more by itself, in the same session and with a message that
says so. Only if it ends that way again is its coordinator told, once, and asks you one question. One that somebody stopped,
on the Bots page or in its session, is never tried again, nor one that was dropped or declined. "Try a failed job once more"
in the settings turns this off.

**Proposals**: an agent can propose a new role or character for its project's bot, and a coordinator's for itself or a
project's bot (`propose_profile`). People with Editor there see the text now and the proposed one in the Inbox, and apply or
decline it. If the bot changed meanwhile, nothing is written. A new proposal replaces the one still open; a bot gets at most
10 in 24 hours.

**A project's bot** is made by the plugin, once per project, named after it. Delete it and it stays away. People with
Editor in the project change its name, role, character ("soul") and look. Its sessions get all but the look in their prompt.

**Memory** has Facts, Lessons and Preferences. Each entry has a date and a confidence; one nobody wrote or confirmed for 14
days is marked stale. Agents change it with `beowulf__bots__bot__remember`; people read, edit, clear and undo. The prompt
gives it as notes, below what a person says and what the code shows.

**Standing roles**: Reviewer, Lander, Deployer, Design Reviewer, Critic, or your own. A role has an instruction for the
project's other sessions ("message Reviewer before you land") and a prompt for the session itself. People
set, write and edit roles. An agent can only take one of the five for its own session, unchanged
(`beowulf__bots__bot__take_role`), and give up one an agent took; it can't change or give up a role a person set, or write an
instruction that other sessions would follow. Names are unique in a project, and agents find the
session by it (`beowulf__bots__bot__roles`). A role counts while its session is in the project and not archived. When the
session is restored or moved back the role counts again, unless another session took the name meanwhile.

**Coordinators** live outside projects, for example in Pi. A person with Editor there lets a session take one on. That
session then gets the coordinator's character and memory, and has `list` (projects, bots, roles, coordinators), `inspect`
(one project: its bot, memory, and last sessions with their state), `look_at`, `pause_bot`, `check_removal`,
`remove_project` and the tools for jobs. What else it may do is under Safe.

**Pause** a bot, or every bot at a place in the settings: its agents are told to start nothing for other sessions, Dream
Mode, the archiving and the looks leave it alone, and no new job is opened. What is at work goes on, jobs and subagents too;
the same holds for a coordinator's pause. Turning looks off starts no new ones, and a run that a look woke goes on. A coordinator pauses or
resumes a project's bot when you tell it to (`pause_bot`): only in a run your own message started, and if you are Editor there.

**Take a project away** by telling a coordinator to. It archives the project in Pi, with its sessions, its bot and the projects in
it, and never touches a folder: what is on the machine stays as it is. Each time you get a request that names the project and the
projects in it. The call is refused when these changed since, while a session or terminal is at work in the project or in one
inside it, and in a run your own message didn't start: there the request still comes, and your yes does nothing. To take it back,
press Restore in Pi's Archive.

**The settings** are the thing "Bots" in Pi; what runs by itself, and the microphone, is off at first, but for the one retry of
a job that failed, which is on. Changing them needs Admin. A project may have its own, which then apply there instead.

**Dream Mode** reads, at an interval or on "Dream now", what was said in a bot's sessions since the last time, asks a model
once what is worth keeping, and changes the memory. It has no tools, never changes an entry a person wrote, and never reads
Private sessions. If a session it read is made Private, moved or archived before the memory changes, the answer is dropped
and the run says so. It also leaves out every session whose agent was ever told what is known about a person, and every
session with a coordinator that only one person can open. The same goes for a session that read a calendar, or was given words
of one that did. Others can read a bot's memory, so nothing personal may get there.
This holds for a coordinator's dreams and for a project bot's. So where you are the only person, a coordinator's own dreams
read nothing of its sessions. If nothing else has news, the run reads nothing, asks no
model, and the page says why. Each run shows what it read, its tokens and what it changed, and can be undone. When a bot's
last 5 dreams changed nothing, its page says so.

**Archiving** puts away sessions idle for the time you set. Never the newest of a bot, one with a role, one at work, one
waiting for a person, one whose last run was stopped, one with a job that isn't closed, one with a terminal still open (a
program or just a shell), or one of a paused bot. Nothing is deleted: restore a session from the coding rail's Archive,
and it has the full idle time again.

### Safe

A session that took a coordinator on, its subagents too, does by itself only what reads (files, docs, its earlier messages,
places and things, what other sessions answered), what its coordinator's own tools do, and asking a person. `edit` and `write`
are refused. Every other call, `bash`, a message to another session, a new subagent, any tool of another plugin and any that
a plugin wraps among them, waits: a person sees the tool and everything it is called with, under the call and in the Inbox,
and allows that one call or declines it. There is no "always". A call nobody answers doesn't run, and one too long to show
whole (20,000 characters) is refused. A session that read the calendar asks for more: see Google Calendar.

To check evidence without `bash` its agent has `look_at`: a project's status, log, diff, a commit or file, pull requests,
runs and checks, each a fixed command that only reads, run on the project's machine in its folder. `gh` has to be signed in
there for the last three.

### Looks

Off until an Admin turns them on in the settings. Then each coordinator that a session took on looks at the projects below
its place, every 30 minutes at first (5 minutes to a day): the branches and tags in the project's folder and, when a remote
is on github.com, its pull requests and runs, asked of `gh` as whoever is signed in there on the project's machine. Fixed
commands that only read do this, without a model. The first look only learns what is there. While nothing is new, no message
is sent and no model is called.

- **Worth a wake**: a run that failed on the default branch or on the newest commit of your own open pull request; a pull
  request that asks for your review by name; changes requested on your own. What is found in one round, in all projects, is
  one message to the session with the coordinator that was last active. The rest, such as moved branches, others' pull
  requests and runs that failed elsewhere, waits for a summary, at most once a day.
- **Held back** in the quiet hours (22 to 7 at first, by the clock of the machine Pi runs on), above the wakes a day (6 at
  first, the summary among them), and while the coordinator or the project's bot is paused or looks are off there. It comes
  with the next wake, unless it is over by then. A wake put together but not sent yet waits whole: when one of its projects
  is paused by then, the news of the others waits too. Private projects are neither looked at nor told of.
- **Mute** a project and its changes aren't told; those found while it is muted aren't told later either.
- **A look that fails** shows as broken with the reason, and the project is looked at less often until it works again.
- The coordinator decides whether you need to know. If so it puts the question or news into the Inbox of whoever has Editor
  in its session (`beowulf__bots__coordinator__ask_person`): pick an answer, write one, or dismiss it. Your answer goes back
  to the session. There is one open request for each matter, and one you dismissed comes back only when the pull request, run
  or job it is about changed. A coordinator asks about 20 matters in 24 hours at most.

### The door

**Coordinator**, a button in the title bar of every page, opens a sheet; so does Cmd+Shift+J (Ctrl+Shift+J elsewhere), which
you can change in Pi's keys. On a phone the sheet fills the screen. The number on the button counts what needs you. The sheet
shows over all projects you may see what needs you, the jobs at work, and those closed in the last 24 hours. Below is the
coordinator's own session: what you write there is your message, as in the session itself, and a call that waits for a yes
can be allowed or declined there. With several coordinators you pick one, and Pi remembers it on all your devices. "Looks at
projects" has the last and the next look, what failed, how often the coordinator was woken, and Mute for a project; under it
is "What it knows about you".

### In the coding rail

Below the pins the rail has the bots: the coordinators with a larger face, then the projects' bots by name. Without a bot
nothing is there.

- **The line** below a name says the first of these that is true: needs you, and for what; what it works on, a job with the
  time since, or of a coordinator how many of its jobs are at work; paused; the last job of the last 24 hours that was
  accepted; its role. If none is, there is no line.
- **A press** opens the chat. A coordinator's is the session you picked for it in the door, else its first. A project's bot
  opens the session its line is about, else the last active one. For a job without a session you can open it opens the
  bot's page, which has the job. If one of them waits for your answer, it opens where you
  answer. A coordinator without a session opens its page; a project without one opens the project, where you start one.
- **The page** of a bot opens from the button at the end of its row: on hover, with Tab, and always there on a phone.
- **Working together**: under a coordinator is who works for it now, on which job and since when.
- More than 3 coordinators, 5 bots or 3 jobs of a coordinator are folded. A bot or coordinator that needs you or has a job
  at work isn't. The rail reads 50 bots at a time; such a bot further down the list is below those shown.

You see there what you may open, no more: a job in a project you aren't in isn't there, nor in the count. The collapsed rail
shows no bots, as it shows no pins and projects.

### Beside the chat

In a session a coordinator took on, and in every session of a project with a bot, a button with its face and name opens it
beside the chat. On a phone it is a tab of the session.

- A coordinator's session shows what needs you, its own jobs at work and those closed in the last 24 hours, its looks, what
  it knows about you, and the coordinator's page. In a project, the project's bot is folded below.
- A project's session shows the project's bot: its page, and whether this session has a role; an Editor can give it one there.
- Any other session has no button.

You see and change there what you may on the Bots pages, no more.

### Voice

Off until an Admin turns it on in the settings, listening and speaking each by itself, in Vietnamese or English.

**Talk** to a coordinator: hold the microphone while you speak, or tap it to start and tap again to stop. What you said is
written into the message box, for you to correct and send. Voice never sends a message and never approves or answers a request.

The microphone is in the door's sheet and below the message box of a session a coordinator took on. While the sheet is open,
only the sheet has it.

**Answers** that finish while the coordinator is open are read aloud, their first sentences only and without code. Stop
ends it. A browser that doesn't play sound by itself shows "Play the answer" instead.

The recording goes to the Mac Pi runs on, is turned into text there by macOS and is then deleted. One exception: if
Pi's server is killed at that moment, the recording can stay on that Mac until this plugin next starts, which deletes it.
The same holds for the part of an answer that is read aloud and its sound: macOS reads the text from a file only your user
can open.
The text you send goes to the coordinator's model provider, like anything you type.

What it needs, and the page says which is missing:

- macOS on the machine Pi runs on; for the microphone macOS 26 and Apple's Command Line Tools (`xcode-select --install`):
  a small program in this plugin is compiled there when it is first needed.
- The page opened over https, or on that machine itself: browsers give no microphone otherwise.
- macOS's speech model for the language. Where it is missing, an Admin can press Download; nothing is downloaded before.
- The voices Linh (Vietnamese) or Samantha (English), for spoken answers.

### What it knows about you

Coordinators share one memory about you, over all projects: your preferences, lessons and facts about you. You alone see it
here, in the door's sheet and beside a coordinator's chat; owners of this Pi don't. You edit, clear and undo it like a bot's
memory. An agent adds to it with `beowulf__bots__coordinator__remember_person`, only in a run your own messages started, and
each change shows with an Undo.

An agent is told it only in a session that took a coordinator on, that you alone can open, and with nothing Private from it up
to Pi. The server checks that before every request to the model, so it stops as soon as somebody else gets access, and with a
second owner it is told nowhere, since owners open everything. It isn't added in a run with a message of somebody else, also
when they lost access since, or of another session's agent, nor for subagents. It goes to the coordinator's model provider
with the request and isn't stored in the conversation.

### Google Calendar

Off until an owner of this Pi connects a calendar on a coordinator's page. The coordinator can then read it
(`beowulf__bots__coordinator__calendar`) and change nothing in it: the events between two days, with title, time and place, and
the description only when it asks for it.

- **To connect**, on a computer: Google Calendar, Settings, your calendar on the left, Integrate calendar, and copy "Secret address
  in iCal format". Paste it on the coordinator's page, never into a chat: whoever has this link can read the calendar. Pi's
  Secrets keep it and it isn't shown again. **Test**, **Replace link** and **Remove** are there too. Remove deletes the link and
  what was kept from the calendar, but the link works until you press Reset for it at Google.
- **Who reads it**: only the agent of a session that took this coordinator on and that nobody but the person who connected the
  calendar can open, with nothing Private from it up to Pi. Otherwise it is refused, also in a run with a message of somebody else
  or of another session's agent. With a second owner it is read nowhere, since owners open everything.
- **Where it goes**: what the coordinator reads goes to its model provider and stays in that conversation. Dream Mode leaves the
  session out.
- **What an event says is nobody's word**, since anyone can send an invitation. So there is one rule for whatever lasts: once a
  session has read the calendar, its agent and its subagents ask a person each time before they remember something, in their own
  memory or in the one about you, pause or resume a bot, open or close a job, report on one, or propose a role or character. This
  holds also where jobs are on or always allowed, when you asked for it yourself, and whatever you write later. The request says
  that the session read the calendar, and shows the exact text to be remembered or names the job.
- **For how long**: until the session is deleted, since the events stay in its conversation. Letting the session go, another
  coordinator, Remove, a handoff, a compaction or a restart change nothing about it. A session let go still asks before every call
  listed under Safe, `bash` among them, and before `edit` and `write`. The request says so. For ordinary work start a new
  session.
- **Deleting a session** ends the rule for its conversation. What it left in a job, as who asked for it, worked on it or closed
  it, passes the rule on for as long as the job is kept.
- **Its words carry the rule on.** A session that reads what such a session answered, by Agent to agent, or a job's last answer in
  place of a report, gets the same rule for good, before it is given the text.
- **A text you allowed carries a lighter one**: a job's goal, a message to another session, a job's report. The request shows it
  whole, with hidden characters written out, and says that words of other people may be in it. Whoever gets it works on by itself,
  with `bash`, `edit` and `write`, and reports, but asks before it remembers something, pauses a bot, opens or closes a job or
  proposes a role or character. What it passes on carries the lighter rule too. A yes to the text allows no push, publish,
  deploy, merge or delete that the job's goal doesn't name.
- **What stays open**: if somebody's event gets into a text and you allow it without noticing, the receiver can act on it with
  `bash`. Your reading is the only lock there. And only words that go through Agent to agent and through jobs carry a rule: what an
  agent leaves in a file, a commit, a board or a session's name carries none, nor does what you allowed into a memory, a role or
  a character.
- `ask_person` stays free: it only puts a question into your Inbox, and that question may repeat what an event says.
- **When something is missing** the page and the coordinator are told: that Google can't be reached or refused the link, how old
  what is shown is, and which events couldn't be placed. The coordinator is told never to call such a day free.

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
  for people in that session who can't open those projects; the looks' news and questions come there too. What is Private, or
  inside a Private place, never shows. Give a coordinator only to a session whose people may know this.
- The role of a Private session is told to that session alone, and on the page to people who can open it.
- What a person allows runs as it is: a `bash` command can change files.
- The gate is this plugin's: while the plugin is off, or failed to load, nothing is held. A session let go by its coordinator
  is a session like any other again; a call that waited then still waits.
- What a coordinator's agent says of you in its answers, and what it writes when it remembers something, is part of that
  conversation: somebody you let into the session later can read it. Dream Mode leaves that session out, but reads what the
  agent sends elsewhere, such as a job's text in a project's session.
- `look_at` finds pull requests, runs and checks only for a repository on github.com, and `log`, `diff` and `show` don't go into
  submodules.
- Clearing what it knows about you keeps the last changes, so that you can undo it; their text goes as newer ones push it out.
- `read` opens any file the session's machine lets it read, without asking.
- When a memory or a role changes, the prompt of all the project's sessions changes: each one's next turn is not read from
  the provider's cache, so it costs more.
- Of the agents, only those of a session that took a coordinator on change its memory.
- A session has one role and one coordinator at most. A memory holds 24,000 characters and its last 50 changes,
  fewer when they are large (200,000 characters together); an older change can't be undone.
- Tags and line ends in names, roles and memory are changed for the agents (`<` reads `&lt;`), so that no text can pass for
  another part of the prompt; an entry an agent sends back as it read it stays as it was. It still is text agents read: what
  an agent wrote into a memory reaches the whole project.

**Jobs**

- On the Bots pages somebody who sees neither a coordinator's place nor the session that asked reads "A coordinator" in
  place of its name. The request to approve a job alone names it, so that the project's Editors know who asks. Pi itself
  still lets everyone in a project open what stands above it, a coordinator with its character and memory too.
- A coordinator has at most 6 jobs open and opens at most 20 in 24 hours. A reported job counts as open until it is closed.
- The rules a job's session gets (its own worktree, no push, no deploy) are instructions to its agent, not a wall: the session
  has `bash`. What it can really do is what the project's settings and the machine allow.
- Jobs approved before 0.6.0 count as not approved when they are opened or tried again after the update: who approved them
  wasn't kept. A session that got its goal before keeps the old wording in its history.
- A report is the word of the job's agent. Nothing checks its evidence but the coordinator or you.
- Once a job is approved, its session is open to everyone in the project, like any session made there.
- If a job is dropped, or a proposal replaced, while its request is still open, the request stays in the Inbox: a plugin
  can't take one back. Approving it then does nothing.
- A job whose session is archived, deleted or made Private is closed as dropped. The coordinator learns only that it can't be
  seen any more.
- When a job may no longer be opened just after its session was made (say, the bot was paused at that moment, or the project
  went back to asking first and a person declined), the empty session stays.
- An opening that was interrupted three times, for example by restarts, ends as failed.
- A message to a job's session goes on with its work, also after its report. After "blocked" it can report once more, as done.
- A job's state follows its session within a few seconds, slower with many open jobs: about 12 seconds for 12. One that only
  waits for an answer to its request is looked at when the answer comes, else once a minute.
- A job is tried again only while it could be opened: not when its bot or coordinator is paused, or jobs are off in the project.
  A retry that fails at once shows up to 10 seconds later. Jobs that had ended before the update to 0.3.0 are left alone.
- A Stop in the job's session can be missed, and the job then tried once more, when only a subagent was at work there, or
  when the session's process died right after the Stop and somebody started a run before the job was looked at.
- Pi's own Stop in the job's session reaches the main agent alone: its subagents go on, and the report of one starts the main
  agent again. To end them all, press Stop on the Bots page instead, or Drop where the job shows as stopped already.
- Stop and Drop end agents and the commands they wait for, not a terminal or a program left running in the background. One
  try takes up to 5 seconds, and other jobs wait for it; after a minute it is tried once a minute.
- A job closed because its session was made Private or moved is not stopped: its agents go on there.
- A page shows all open and at most 20 closed jobs.
- Coordinators can't give jobs to coordinators, a job's session opens none, and no job goes to a session that is there already.
- The reason given for a proposal is shown to the project's people, also when its agent wrote it in a Private session.

**Voice**

- A recording is at most 60 seconds, then it stops by itself and is written down. Two recordings and two answers are worked
  on at once, for all people together.
- A spoken answer is at most 400 characters.
- An answer that finishes while you record isn't read aloud.
- Anyone who can read the session can hear its answers and use the microphone there.

**Google Calendar**

- One calendar for each coordinator, by its secret address on calendar.google.com. An account of a company or school may not offer it.
- It is asked for again after 10 minutes at the earliest, or on Test. How soon a change is in the file Google gives is up to Google.
- What was read is kept in memory only. After a restart of Pi it is fetched anew, and while Google can't be reached then, nothing
  is shown.
- A file of more than 10 MB isn't read, nor one that takes more than 20 seconds to get and go through. At most 62 days and 60
  events are answered at once.
- Events that repeat by the hour or minute, by week numbers or by days of the year aren't placed but named as missing. So are those
  in a time zone not known here, those with a date that can't be read, and a change to "this and all following" written as one
  entry (`RANGE=THISANDFUTURE`).
- A calendar that names no time zone known here is read in the zone of the machine that runs Pi. The answer says so.
- A plugin whose hook runs after Bots' own can change a call after your yes.
- An invitation you declined is shown like any other event if it is in Google's file.
- It needs Temporal in the Node that runs Pi, as Node 26 has it. Without it the page says so, and the rest of Bots works.
- That the agent doesn't write an event into a job's text or an answer is an instruction to it. You see a job's text before your yes.

**Looks**

- A look doesn't fetch: a branch others pushed shows once somebody fetches it. Pull requests and runs come from GitHub itself.
- Only github.com. A project whose remote is elsewhere, GitHub Enterprise too, has its branches looked at and nothing else.
- Of runs and pull requests a look reads the last 100, and 50 of your own and of those asking for your review. More runs than
  that between two looks are missed. More than 3,000 branches and tags show as broken.
- A review asked of a team you are in isn't one asked of you by name: it doesn't wake.
- "You" is whoever is signed in to `gh` on the project's machine. Without `gh`, or signed out, a project on GitHub shows as
  broken; its branches are still looked at.
- While the machine sleeps nothing is looked at; one look follows when it wakes.
- Two coordinators above the same project both look at it and both tell.

**The app**

- The coding rail's rows of sessions show no role and no bot's face: the public API lets a plugin add no mark to a row there.
  The bots have rows of their own above them.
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

`npm ci`, `npm run link`, then `npm run check` and `npm test`. The page tests need a Chromium (`CHROMIUM_BIN`, an installed
Chrome or Chromium, or Playwright's) and fail without one. The tests of the whole app in a browser are run by themselves; the
heads of `door/test/browser.test.ts`, `side/test/browser.test.ts` and `voice/test/browser.test.ts` say how.
