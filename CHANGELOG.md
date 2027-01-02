# Changelog

## [Unreleased]

- A new switch in the Bots settings, off at first and only for a person with Admin: "Do ordinary work without asking", under Coordinators. A
  coordinator then runs ordinary `bash`, documents, messages, new sessions, schedules and free web searches at once, in every run, also one
  that a job's report started. Merging, tags, releases, publishing, deploys, forced pushes, production, Pi's plugins and settings,
  secrets, paid tools, and deleting projects and databases always ask. It counts only where the plugin Guards is on.
- No agent hides, moves or removes the settings of Bots by itself, since their place has others without them; in Pi that takes Admin now.
  A place that shows nothing from above goes by the settings above it too now, unless they are switched off there by themselves.
- Dream Mode reads a session before Bots archives it: one idle for long, and the session of a closed job. Before, what was said there
  since the last dream was never read. Bots waits 3 days and two intervals at most, then archives it and says on the bot's page that it was
  not read to its end. Sessions that a person archives stay unread. An accepted job's session that a person wrote in meanwhile stays.
- What doesn't fit into a dream is read in the next ones, and no longer skipped. Only what is older than three whole runs' worth of a
  session, or than its last 5,000 entries, is left out; the run says so.
- Bots archives no session while a dream that read it is under way, which cost the whole answer before.
- A dream sends nothing from a session in a project that may not use the dream's model. Before, a coordinator's dream asked that only of the
  coordinator's own place, and a dream without a picked model not at all. The run says how many sessions it left out,
  reads the others, and asks exactly the model it looked at, also where the session that lends it is set to another meanwhile. Without
  a picked model the sessions with news lend theirs in turn, no longer always the one that was active last.
- By itself a dream runs only with about 2,000 tokens of news, or once some has waited for 3 days. "Dream now" always runs.
- A bot's page lists its last dreams: sessions read, tokens, entries added, changed and removed, or why there was nothing.
- The settings say that without a pick Dream Mode runs on the model and thinking level of a session, which may be expensive.
- A bot's face shows how it is: surprised when it needs someone, sad over a job that failed, sleepy while paused, focused at work, and
  happy for 4 seconds when a job was just done. At rest it has the expression you picked, which stays as it is. The words beside the face
  always say the same. The larger faces blink, unless their motion is Still or your device asks for less motion.
- A job that failed says "Failed" in the rail until you opened its session or its Details, or it is closed or sent back. Before, it
  said "Needs you" at once; now it does once you looked. A bot that is paused says so also while a job of it still runs.
- A coordinator's line in the rail says first how many of its jobs need you, then how many failed, before those at work.
- A bot's page and its line in the app say how it is now, with its jobs too and not only its sessions.
- The gate asks less about what does no harm. In every run of a session without a calendar's mark these pass now: a `bash` command that surely only
  reads (`git log`, `git rev-parse`, `git merge-base`, `gh pr view`, `gh pr checks`, `ls`, `wc`, `pwd`), Web search's read, code, docs and repo without a sign of a
  secret or a private address, the session's own documents and boards, and its own subagents. So does asking for plugin updates.
- Before a call that a person allowed runs, the server is asked whether they did, for that very call. Until now another plugin's code in the
  session's worker could say so in their place.
- A coordinator's `look_at` reads a long file, diff or any other answer to its end: it gives 20,000 characters at once, says when there is
  more, and goes on from there. Before, the rest was out of its reach. Indents and empty lines at either end stay now.
- `look_at` can look at a repository inside a project's folder that is none itself, and lists them when none was named. It takes only one
  that lies in that folder with its files and its git data; a path or a link that leads out is refused.
- `look_at` tells the commit a pull request stands at.
- `look_at` runs no hook that a repository's configuration names, and no filter without a name; before, a diff could. It writes no index.
- A coordinator is told to ask with `ask_person` and not with Pi's own question, whose answer has never counted as your start, so you were
  asked a second time; and to give a script no time limit where a call in it may wait for your yes, since the limit runs on meanwhile.
- Applying a role or soul that an agent proposed no longer gives a bot the one face all bots start with: it keeps its own until someone
  picks another. Bots this happened to have their own face back after the update. A colour of your own, given to a coordinator as it is
  made, now shows at once.
- The faces are drawn anew. Each bot keeps its shape, expression, colour and motion, and looks a little different; the expressions can
  be told apart where they are small, and no eye sticks out of its shape any more. Three shapes are called Round, Blob and Rounded
  square now.
- The ready-made roles have new texts. What each may do is unchanged. A session that has such a role already keeps the text it was given:
  take the role away and give it again for the new one.
- An agent that proposes a role is told that it may have 120 characters.
- An answer to a question of a coordinator or a job can be taken back for 3 seconds: **Take back** stands where the buttons were. Then it
  goes out by itself, at once when you leave the page or hide it, and also when the page is closed or Pi restarts meanwhile. Declining, and a
  yes to anything else, goes out with the press as before.
- Each request under "Needs you" says since when it waits.
- After a dream that failed, the next one waits twice as long, and twice as long again after each further one, 12 hours at most. After
  one that went well the interval holds again. An interval of 12 hours or more stays as it is.
- "Bot's chat", pressed just after the page loaded, no longer opens another job's session than the one that needs you. Where what a job
  asks waits in the Inbox alone, it opens that request and not the job's session.
- What a job at work asks you, to be allowed more or a question, leaves the Inbox, "Needs you" and the counts by itself once it is settled:
  you allowed it on the job's row, or the job reported, stopped or was closed. An answer you gave before that counts. A request
  that is just being asked no longer says that it is over. One left from an earlier version stays until you decline it.
- In the coding rail a project and its bot are one line: "Bots of projects" is gone. The menu of the project's line has "Bot's chat", which
  opens where the bot needs you, and "Arrange bot…" to pin it or put it into a section. Above stay the coordinators and the bots you
  arranged; a bot that needs you or has a job at work is there only while its project's line isn't in sight. Pins and sections stay as they
  were; an order you gave to the bots in "Bots of projects" has no place any more.
- On a phone a long name of a bot no longer covers the name of its project.
- On a phone a project's line in the rail has its bot's face at its start, between the arrow and the name, and no longer at its end.
- A job at work that had nothing new for 20 minutes is in the Inbox of everyone with Editor in its project, and its row says so: for how
  long, and the last thing known. **Stop** ends it as the Stop on its row does, **Keep waiting** leaves you alone for another hour like
  this. It claims no more than that: a command that hangs and a long one look the same. No job is stopped by itself, no model is asked,
  and the notice goes by itself once there is something new. The time the machine slept doesn't count. It has a switch in the settings,
  on at first.
- A coordinator messages the sessions of its own open jobs without asking you, also in a run that a job's report started. After 10 to one job
  within an hour it asks once. Such a message allows the job nothing.
- A coordinator's message that reaches a job's session just after the job was stopped ends only the run it started itself. What other
  agents had in line there is answered next; before, it could wait for ever, and the session of a dropped job then wasn't archived.
- Your answer to what a coordinator asks you in the Inbox counts as your own message in the run it starts, as an answer to a decision card
  does: what you chose is carried out without a second question.
- A job's agent can ask its coordinator a technical question. The coordinator answers without your yes, or leaves it to you; if it can't, or
  doesn't within 10 minutes, the question comes to your Inbox by itself. The job's row shows the questions and who answered. No answer
  allows the job anything.
- One job can be allowed to push its own branch, open and merge its own pull request and clean up after the merge, with one yes: in its
  approval, or, where it began without one, in a single question in the Inbox or on its row while it goes on with the rest. Only a person
  with Editor can allow it, and it ends with the job.
- A coordinator can choose the model of a job, with its thinking level: the job's session runs on it from its first run. A model the
  project doesn't offer is refused at once; who approves the job sees the model and can pick another before.
- A job at work shows where it stands: the last line its agent said about it, with its age, to who may open its session.
- A project can allow its jobs some things in advance, each with a switch on the bot's page, off at first and only for people with
  Editor: push the job's own branch, open and edit its pull request, merge it once the checks are green for that very commit, and
  delete its own branch and worktree after the merge. A deploy, a release, a force-push and everything else still need a yes to
  that very job. The job's agent is told what is allowed, by whom and since when; it is an instruction, not a wall.
- A fifth switch lets jobs begin that a coordinator opens in a run no person started. After 10 within an hour the next ones ask, for
  an hour. A session that read a calendar always asks.
- A model picked for Dream Mode works without a session of the bot running on it: Bots makes one private session named Dream in Pi
  and calls the model there, for every bot. No text of a dream is stored in it.
- Dream Mode is set in one place, Pi's own Bots settings: the switch, how often, how much it reads and the model. A project's own
  settings keep only the switch, and one that was off stays off. **What a project had set for the rest counts no more, and where
  Dream Mode is off in Pi, a project that had it on no longer dreams by itself.**
- The settings say when the model picked for Dream Mode can't be used.
- In the coding rail each project has one line instead of two: its line in the tree has its bot's face and says in a word whether
  it needs you, works or is paused. Above are the coordinators and the bots you pinned or put into sections. Pins, sections and their order stay as
  they were. The rail is in Vietnamese too.
- Any number of jobs may be open in one project: the limit of 1 to 3 and its setting are gone. A job you approved that didn't open
  because "Too many jobs were open" opens by itself after the update; drop it before if you don't want it any more.
- A job's agent is told to look which other sessions work in the project before it changes files, and to agree with them by
  message who does what and whose work is merged first.
- A coordinator may have any number of jobs open and open any number a day: the limits of 6 open and 20 in 24 hours are gone, also
  for **Send back**. The lists of jobs closed in the last 24 hours show all of them, no longer only the last 50.
- Notices on your devices can tell of every question that waits for you, not only those of coordinators and jobs: **Every question
  that waits for me** in the settings, off at first. Such a notice never says what is asked, and these have a daily limit of their
  own.
- On a phone the coordinator's sheet begins with the conversation: its lists are one line, such as "8 need you, 6 running", also in
  Vietnamese, and a press unfolds them. "Stop all work" stays beside that line. A question folded there doesn't count as seen.
- Drop ends everything at work in the job's session when it is pressed, also where the job had been stopped before and somebody,
  you too, had started its session again. Before, such a run went on though the job said that it was dropped. A dropped job says
  that a program left running in the background or in a terminal may go on. Stop alone still leaves what you start after it.
- A dropped job's session is archived once all its agents have ended and no terminal is open, as after Accept. It stays where a
  person wrote or answered after the job had ended, or where something is still open there after a day. Nothing is deleted.
- Bots does no speech any more: the microphone, Talk live, reading answers aloud and their settings are gone from it. The plugin
  Voice (https://github.com/minhtri2710/voice-roam) does them. **Before you update, install Voice and press "Take over from Bots" in
  its settings;** without that nobody does speech. It can still be pressed afterwards: Bots keeps what was set.
- What a look, a wait or an answer to a question sends to a session deleted at that moment is given up within seconds, and so is
  reading a job's last answer there. Before, each held up the others for a minute.
- A closed job says who accepted or dropped it: you, a person or an agent, also in Vietnamese. One that Bots closed by itself, or
  whose session you can't open, only says that it was accepted or dropped.
- A job's row names no branch where the project's own folder is itself the git worktree its session stands in.
- The check for secrets in a memory finds a password before "đồng ý", before a comma and a counted word, and one of letters and
  digits before a currency.
- What you are writing in a memory stays when you go to another session and come back, until you save or cancel it or load the page
  again. A Save that is refused after you left says so where that memory is shown, with your text.
- What you are writing to a coordinator's question stays when another request arrives, when you close the sheet or the Inbox and
  come back, and when sending fails. Turning the phone or resizing the window may close the question; open it again and your text
  is there. It goes once your answer or the dismissal went out, or when the page is loaded again.
- The key for the coordinator's sheet no longer drops a note you are writing under **Send back**: it is there when you press that
  again. Cancel still drops it.
- An entry of a memory, a bot's, a coordinator's or the one about you, can have a last day, set in the form or by an agent for what
  is plainly temporary. From the next day on it is no longer given to agents or to Dream Mode; a session that was given it before
  still has it in its earlier messages. The page lists it under "Ended", to renew or remove; nothing is deleted by itself.
- The form of a memory's entry says when the last day you set is past already, so that the entry would end at once. Save still
  takes it.
- A pause and "Stop all work" also hold schedules of the Schedule plugin, in a coordinator's session and in a project's. What falls
  due meanwhile is skipped, not sent late, and the chat says so below the prompt, also in Vietnamese. A person's message is
  answered as before.
- Save on a new coordinator opens its chat, for who may make a session there; before, you had to make a session and let it take the
  coordinator on. If the chat can't be started, the next press goes on from there. The form then says that the coordinator is
  made, with a button that opens it, and shows what someone else changed on it before Save replaces that. For the first 0.8
  seconds of that notice Save takes nothing, and a key held down doesn't count. If the coordinator is gone by then, the form says
  so, and the next Save makes a new one.
- Where a new coordinator's chat was made but not given to it, and you change the name before the next Save, that chat gets the new
  name too. One that somebody renamed meanwhile keeps its name.
- Cancel while a new coordinator is being saved no longer closes the next form or moves you when that Save ends. The coordinator
  stays in the list.
- The form for a new coordinator shows its name and look first; role, soul and the details of the look are folded. Editing shows
  every field, as before.
- A coordinator's new chat begins with one line, "I'm Goat. What should I take care of?", also in Vietnamese. No model reads it.
- A coordinator's session no longer asks before every call of another plugin. What only reads passes in any run, and
  so do decision cards and plans. Schedules, documents, boards, review comments, messages, subagents, new sessions and projects,
  and rename, archive and restore pass in a run that people's messages alone started. A person's approval of a plan counts as such
  a start only where the plan came from one; a decision on a Teamwork project never does.
  Under the calendar's rule or the lighter one those still ask. What
  runs commands, deletes, shares or changes settings asks as before.
- Your answer to a decision card of Inbox counts as your own word in a coordinator's session, as if you had typed it, also where a
  job, a schedule or another agent started the run that asked: the message you just said yes to is no longer held for a second yes.
  The server checks in Pi's record that you answered that card. An answer that joins a run which others started or wrote into
  doesn't count, and neither does one to Pi's own question, a card withdrawn, expired or answered by several people, or what a card
  says. Dismissing a card changes nothing in a run that your own message or answer is in. What asks after a typed message still asks. The gate guards against mistakes and
  careless agents, not against an agent with a shell that sets out to get round it.
- A coordinator's session also reads without asking which tools are switched off at a place, what a new
  session starts with and whether a session's inbox is open. In a run that people's messages alone started, and without the
  calendar's rule or the lighter one, it also resolves a review thread or opens it again.
- A tool that a plugin gives under the name of another plugin's kind no longer passes in a coordinator's session as if it were
  that kind's own: it asks. The gate goes by the id each plugin declares.
- "Forget for good" under a memory's Changes takes a removed text out of every change kept, after one question. The chat it came
  from still has it. A dream that began before is dropped with its answer; a later one that reads that chat can remember it again.
- A memory on the page says how sure an entry is only where that is medium or low, never calls a preference stale, and no longer
  asks for a confidence. Editing an entry leaves its confidence as it was. Agents and Dream Mode still see both marks.
- Where an agent changes a memory during a run, the chat shows one quiet line: what it remembered, changed or forgot, with Undo for
  who may edit that memory. It says when the entry has changed since. What is known about a person shows to that person alone.
- No memory takes a private key, an access key, a password, a PIN or one-time code, a card number or a link with a sign-in in it,
  whether an agent, a dream or a person writes it. The refusal says of what kind it is and never repeats it. Dream Mode leaves out
  the same.
- A failed job says why in its row, and each job how long ago it changed; the full date shows when the pointer rests on it.
- A question under "Needs you", and one a job waits for, opens over the page, so you answer it without leaving the chat. The
  session that asks is one link away. After an answer the focus is at the list, not behind the sheet.
- Without a coordinator the sheet has one button, "Make a coordinator", which makes it and starts its chat, for who may make one
  in Pi. If its chat can't be started, the next press goes on from there.
- The settings hide how often to look, how often to dream and how long a session is idle while that part is off. What was set
  stays.
- "Stop all work" and how many jobs run stand at the top, beside "Needs you", so a long list doesn't push them down.
- The rail says a bot's project beside its name where the two differ, also where a long name is cut off, and marks the bot whose
  chat is open with a bar.
- In the Bots app a job under "Needs you" is no longer on the bot's page a second time; the page says how many are there.
- The button that opens a bot beside the chat is gone while that view is in sight.
- Accept says that it archives the job's session.
- A job that waits for an answer has "Answer" on its bot's page too.
- The bots in the coding rail stand under the heading "Bots".
- When either click of a double click is on a part of Bots, its sheets and menus too, and the two land on different buttons, the
  second one is dropped, so it no longer stops a job or declines a question that came under the pointer.
- A quick tap on Talk goes on recording also when the page is busy: whether it was a tap or a hold is told by when you pressed
  and let go, not by when the page came to it.
- A reported job can be sent back with a note: it goes on in its session, reports anew, and keeps the earlier report under
  Details.
- A job's row names the branch it works on, with a link to its diff. A job's agent is told to move its session to a worktree of
  its own.
- A coordinator can read your Google Calendar, once an owner pasted the calendar's secret iCal address on its page. It is off until
  then, reads only, and only in a session nobody else can open.
- A session that read the calendar asks a person before anything that lasts, until the session is deleted: before it remembers
  something, pauses a bot, opens a job, also where jobs open by themselves, closes one, reports on one or proposes a role or
  character. This stays when the session is let go; the request then says that a new session is the way out.
- A session that reads what such a session answered asks in the same way. One that gets a text of it that a person allowed, a job's
  goal or a message, works on by itself but asks before what lasts. The request for such a text says that words of other people may
  be in it.
- Every call such a session has to ask for says so in the request, `bash` too. Where Bots can't tell, the call is refused.
- The request to apply a role or character that such a session proposed says so too, or that Bots couldn't tell.
- A notice about such a session, or about a job it asked for, worked on or closed, says only that something waits, also with "Show
  details" on.
- A wake after a wait carries the same rule on to the session it wakes. The reminder and the list of waits name nothing of such a
  session or its jobs.
- No list of jobs shows the title, goal or "done when" of a job that such a session asks for until a person allows the job. Then
  everyone who can open the project sees them, and the request says so.
- What a session that read the calendar asks shows in its own chat alone. "Needs you", the answer sheet, the rail, the door, the
  view beside the chat and the daily brief say only that something waits, with a link to the session, and answer nothing in place.
  A job's row shows no last answer, report, error or branch of such a session: in place of the report one sentence leads to the
  session, to read it there before you accept. Pages that are open follow, and keep an answer you were writing, to copy it.
- A session that got words of one that read the calendar, in a job, a message or a report you allowed, asks before it renames
  anything or makes a session or a project, its subagents too: a name shows in every list. A session that read the calendar itself did so already.
- Deleting a coordinator's session while it is being told of a job no longer holds up all other jobs for a minute.
- The card of a held call in the chat says what the call does, or shows its start, and says when that is only a part. Where the
  full view has a warning, about a similar name for one, the card says that there is one. You still allow it only where the
  whole call is shown. Of a session with the calendar's rule the card shows nothing of the call.
- Dream Mode looks again right before it asks the model: if a session it read was made Private, moved or archived by then, was told
  something personal or read a calendar, nothing is sent.
- The request to open a job and the one to apply a proposed role or character write out hidden characters in their text.
- What you are writing in a memory's Add or Edit form beside a chat is still there when you turn the phone or resize the window and
  open the form again. Cancelling drops it. While it is being saved its button is off. If the save is refused, or no answer comes, the
  text is kept and a line says so; saving the same text again doesn't store it twice. It stays in this page and is never stored
  unless you save it.

## [0.9.0]

- The chat is the one place for bots: a press on one in the coding rail opens its chat, and starts one for a coordinator that has
  none. What there is to know about a bot opens beside the chat. The Bots page stays, under "Whole page" in the "..." menu of a
  bot; the "Bots" button at the head of the rail and the button at the end of each row are gone.
- The Coordinator button is gone where the rail shows a coordinator: the number of what needs you stands at it there. Elsewhere,
  as on a phone, a small button stays, and in a coordinator's chat the number is at its face. The key still opens the sheet.
- Talk is a button in the message box. It says where a recording goes before the first one on a device, and records nothing until
  "Start talking".
- Beside a coordinator's chat come first what needs you, what runs, what was done today, its memory and what it knows about you;
  each job is there once. "Stop all work" stands beside "Running", and at the top once it was pressed.
- What needs you stands out in the rail, and Pi's own list there no longer has each bot a second time. Old links still open.
- "Needs you" shows five questions and jobs together, the rest with a press; a notice still comes for what is folded there.
- Each bot is in the rail once: the list of who works for a coordinator is gone from under it. Its row counts the jobs, and beside
  its chat each is named.
- Only one row in the rail is filled: that of the open session. The bot it belongs to has its name in bold.
- On a phone the "..." of a bot in the rail and the buttons of a job are larger.
- With several coordinators and none picked, the sheet begins with the first that has a chat.
- An accepted job's report is closed to its coordinator also when you make the session Private at the moment Bots archives it,
  or make it Private and archive it right after a restart that kept Bots from archiving it.

## [0.8.1]

- Another plugin can no longer switch off a Stop's hooks or Dream Mode by giving its own extension the name of this plugin's.
- A project is taken out of Pi only when the person who allows the call may archive it. Before, it was enough that the person who
  started the run may, and anyone with Participant in the session could say yes.
- The id of a Private session no longer reaches people who can't open it, nor other sessions' agents: not in a coordinator's
  sessions, nor in memories, dreams, jobs and proposals. They can't let such a session go or remove its role either.
- The card of a held call says when a subagent changes only its own settings.
- An answer read aloud no longer fails after a silent minute because macOS's `say` hung: it is ended after 10 seconds and
  tried again, up to three times in all.
- When an Admin turns Hex on or off, an open coordinator's sheet says at once who hears you and whether the microphone works.
- An accepted job's report stays open to its coordinator also when the server ends just as Bots archives the session.
- When a bot's last 5 dreams failed, its page says so and why the last one did. It no longer says that they changed nothing,
  nor advises to turn Dream Mode off for it.
- When two people change a bot's look at the same time, the later change decides the shape too.

## [0.8.0]

- A coordinator can wait for a pull request to be merged or closed, a CI run to finish or one of its jobs to be closed. The
  server checks it without a model and wakes the coordinator once, when it happens or when the deadline passes. Its page lists
  the waits, each with Cancel. A job that such a wake leads to waits for your yes.
- A reminder, off at first: under Coordinator each person picks how long a request may wait for them. Then a notice on any page
  of Pi names it, once for each request.
- Under Coordinator, the lists no longer move when Stop all work, what runs or the looks are read after them: what stands
  below such a part comes once it is read, at the latest 3 seconds after opening.

## [0.7.0]

- Daily brief: once a day, at a time you pick, a coordinator tells its owner what needs him, what finished, what is still at
  work and what the looks held back, in Vietnamese or English. Without a model, and only when there is something to say.
- It is off until an owner turns it on, beside the looks in the settings, with "Show me one now". While it is on it takes the
  place of the looks' daily summary; whoever has that summary keeps it until then.
- Notices on your own devices, an iPhone among them, also with Pi closed: when something new waits for you in Bots or in a
  coordinator's session, and when a coordinator finished an answer nobody has seen. Off until you press **Notify this
  device** in the settings of Bots. A real iPhone is untested.
- A coordinator's agent no longer reads the report of an accepted job whose session it may not read, also once that session is
  archived. Its list says that the report is no longer open to it. For jobs accepted before this version it says so too.
- "Stop all work" under Coordinator, for the owners of this Pi alone: one button with one confirmation pauses the coordinators
  and bots and stops the open jobs, subagents included. It shows what still ends and what it leaves alone. Go on lifts only the
  pauses it set; it holds after a restart, and no agent can press or lift it. The daily brief still comes and says what was
  stopped.
- A job closed because its session was made Private or moved says that its agents were not stopped and may go on there.
- The project list and the rail say "Stopping", no longer "Working", of a job that was stopped or dropped and has not ended yet.
- The rail counts a coordinator's stopping jobs apart from those at work.
- "Stop all work", a job's row and the request to open a job are also in Vietnamese.
- The bots in the coding rail can be arranged, each person for themselves: pin a bot, put bots into sections with a name of your
  own, and move them with the mouse, with Alt+Up and Alt+Down, or in the "..." menu of each row, on a phone too. A bot that needs
  you or has a job at work stays to see in a folded section.
- Four more shapes for a bot's face: star, flower, heart and leaf. An older Bots shows them as the round one.
- Hex, a dictation program for the Mac, can turn what you say into text instead of macOS: one choice for the whole Pi, off
  until an Admin of this Pi picks it. When Hex can't, macOS does it and the page says so, or says that neither could.
- An answer is no longer read aloud after its view was closed. Before, one whose sound was still being made then started
  afterwards, also into an open microphone.
- The coordinator's sheet stays with the coordinator it shows when that one gets or loses a session, or another one is made.
  When the one you picked is gone, it asks whom to talk to; before, it went to the first one, and so could your next message.
- When the sheet opens and can't read which coordinator you picked, it says so and shows none. Before, it showed the first
  one. While the conversation takes long to load, the sheet says after ten seconds that you can reload the page.
- When the Inbox can't be read, the sheet and its button say so, also beside the number of what waits. Before, they said that
  nothing waits for you, or only how much of the rest does.
- A very long answer no longer holds up the server while its first sentences are found for reading aloud.
- A recording ends, and what there is of it is written down, when the microphone is taken away. Before, the page went on
  saying "Recording".
- Talk goes away, and a recording is dropped, when listening is turned off in the settings while the page is open.
- A server that closes ends the Swift compiler it started for the microphone.
- The sheet and the rail know every coordinator, not only the first 50.
- The looks' summary names the newest branches and tags when it can't name all. Before, it named the newest or the oldest,
  depending on how many looks had gone by, and of more than 100 changes held back it could lose the newest.
- A coordinator that asks about many matters at once is held to 20 in 24 hours too.
- Dreams that read nothing because the sessions may hold what is known about a person no longer push the others out of the
  last 20 that are kept.
- A press on Talk records also when the browser refuses to follow the finger or the mouse.
- An undo that would make a memory larger than 24,000 characters is refused and says so: shorten the memory, then undo. Before,
  it went through. This holds for what coordinators know about you too.
- A held call says in one sentence, in English or Vietnamese, what it will do and to which session, project, thing or plugin,
  by the names the person who looks may see. Something else with a commonly confused name is shown beside it, and a new name
  is shown with every sign that doesn't plainly show written out.
- An allowed call that differs from the one shown when it comes to run is refused. The README's Limits say what this can't
  notice.
- A plugin can no longer switch off the holding of calls by giving its own extension the name of this plugin's.

## [0.6.0]

- The coding rail shows the bots: coordinators first, then the projects' bots, each with its face, its name and what it does
  now. A press opens its chat, the button at the end of the row its page.
- Under a coordinator is who works for it now, on which job and since when.
- Stop and Drop on a job end its subagents too, with their commands, and what their reports would start. Before, a subagent
  went on with its work after either. Until all have ended the job shows as "Stopping" and names who is still at work, its
  coordinator is told, and it is tried again, also after a restart. What you start in the session after a Stop goes on.
- A job's agent may push, publish, deploy, merge or delete only when a person approved that very job, and only what its goal
  names. Before, it was enough that the goal, which an agent writes, said that a person asked for it. The request to approve
  a job says what a yes allows.
- The note of a closed job is hidden, as its report is, from people who can't open the job's session.
- The page says that a pause leaves running work alone, and a job stopped in its own session that its subagents go on.
- The text of an answer that is read aloud no longer shows in the Mac's process list, nor in the error when speaking fails.

## [0.5.0]

- A session shows its coordinator, or its project's bot, beside the chat: a button with the bot's face opens it.
- A project's session can be given a role from there.
- The microphone and the spoken answers are also at the message box of a coordinator's own session.
- The microphone no longer stays on when the browser cancels a touch on Talk while it still asks for the microphone, or while
  the recording is being written down, and Talk is pressed again.

## [0.4.2]

- Speech to text works again by itself after a program that cleans up emptied Pi's cache folder while Pi runs.

## [0.4.1]

- On a wide window the coordinator's sheet is larger, with its lists beside the talk.
- A coordinator only takes a project out of Pi: `remove_project` archives it and no longer moves its folder to the Trash.
- `look_at` and the looks say that a project's folder isn't there, no longer that git may not be installed.

## [0.4.0]

- A coordinator takes a project away when you ask: archived in Pi and, if you want, its folder in the Trash. You allow each one,
  and the request says what only that folder has.
- The coordinator's sheet gives the talk most of the room: what is empty takes one line, and what was done today is folded.
- Git and gh are stopped after 20 seconds, as meant; before, only the looks had a limit, of 90 seconds in all.

## [0.3.1]

- A coordinator pauses and resumes a project's bot when a person who is Editor there asks it to.

## [0.3.0]

- A button and a key on every page open the coordinator: what needs you, what runs, what was done today, and the talk with it.
- A coordinator's session, its subagents too, does by itself only what reads, its own tools and asking a person. Every other
  call, `bash` and messages to other sessions among them, waits for a person's yes to that one call.
- A coordinator checks a project's repository, pull requests, runs and checks with `look_at`, without `bash`.
- A job a coordinator wants in a run no person started asks first, also where jobs are always allowed.
- A job that failed or ended without a report is tried once more before its coordinator hears of it. Never one a person
  stopped or dropped, and none that had ended before this version.
- Looks: a coordinator notices failed runs, reviews asked of you, changes requested on your pull requests, and once a day
  what else changed, without a model call while nothing is new. Quiet hours, a daily cap and a mute per project hold it back.
- A coordinator can put a question or news into your Inbox, one open request for each matter.
- Coordinators keep a memory about you, over all projects. Only you see it, with every change and Undo, and agents are told it
  only in a session nobody else can open. Dream Mode never reads a session that was told it.
- The settings have looks, the retry of failed jobs and voice. What runs by itself, and the microphone, is off until you
  turn it on, but for the one retry of a job that failed, which is on; the settings, bots, memories and jobs of 0.2.0 are kept.
- Voice: talk to a coordinator, in Vietnamese or English, and hear its answers. macOS on the machine Pi runs on turns the
  recording into text, which waits in the message box until you send it.
- A person who may read a bot but not follow its jobs sees its page without them, no longer "not available".
- Somebody who sees neither a coordinator's place nor its session no longer reads its name on a job or in the Bots app's list.
- On a phone, a guest of one project gets from its bot to the list and to what needs them.
- What needs you still shows the open requests when the jobs can't be read, and a form you cancel forgets its error.
- An agent gives up only a role an agent took. One a person set stays until a person removes it.
- An accepted job's report stays readable after its session is archived, for whoever could open the session.
- Roles, coordinators and lists of open jobs no longer lose what comes after the first 200.
- A session whose agent proposed a role or character that nobody answered can be archived. That closes the proposal: a later
  yes is refused.
- Of two proposals made shortly after each other, the replaced one is never applied.
- A job that waits for somebody is looked at once a minute, not every 2 seconds.
- A dream's update that would grow a memory past its limit is left out, and the rest still counts.
- A project that was given a bot before the plugin made one no longer keeps later projects from getting theirs.

## [0.2.0]

- Coordinators hand out work as jobs: each in a session of its own in a project, approved by a person or always allowed
  there, and ending with a report and its evidence that the coordinator or a person accepts or drops.
- Agents can propose a new role or character for a bot or coordinator; it changes only when a person applies it.
- The Bots app shows on top what needs you across projects, and a job list on each bot's and coordinator's page.
- Requests to open a job or to change a role or soul have their own forms in Pi's Inbox.
- A session you restore counts as used from then on: archiving waits the full idle time again.
- Archiving leaves alone a session whose last run was stopped, and one with a job that isn't closed.
- An agent that sends a memory entry back as it read it no longer changes its text or its author.
- Memory errors tell people what happened in plain words.
- A coordinator is told that edit and write are refused and that bash is for reading only.
- A bot's page says when its last 5 dreams changed nothing.

## [0.1.0]

- First version.
