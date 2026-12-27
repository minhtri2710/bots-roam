# Changelog

## [Unreleased]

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
