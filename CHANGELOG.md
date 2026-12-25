# Changelog

## [0.3.0]

- A coordinator's session, its subagents too, does by itself only what reads, its own tools and asking a person. Every other
  call, `bash` and messages to other sessions among them, waits for a person's yes to that one call.
- A coordinator checks a project's repository, pull requests, runs and checks with `look_at`, without `bash`.
- A job a coordinator wants in a run no person started asks first, also where jobs are always allowed.
- A job that failed or ended without a report is tried once more before its coordinator hears of it. Never one a person
  stopped or dropped, and none that had ended before this version.
- Coordinators keep a memory about you, over all projects. Only you see it, with every change and Undo, and agents are told it
  only in a session nobody else can open. Dream Mode never reads a session that was told it.
- The settings have looks, the retry of failed jobs and voice. What runs by itself, and the microphone, is off until you
  turn it on, but for the one retry of a job that failed, which is on; the settings, bots, memories and jobs of 0.2.0 are kept.
- Looks: a coordinator notices failed runs, reviews asked of you, changes requested on your pull requests, and once a day
  what else changed, without a model call while nothing is new. Quiet hours, a daily cap and a mute per project hold it back.
- A coordinator can put a question or news into your Inbox, one open request for each matter.
- An agent gives up only a role an agent took. One a person set stays until a person removes it.
- An accepted job's report stays readable after its session is archived, for whoever could open the session.
- Roles, coordinators and lists of open jobs no longer lose what comes after the first 200.
- A session whose agent proposed a role or character that nobody answered can be archived.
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
