# Bots

Gives each Pi Roam project a bot: a name, a role, a character and a memory that all its sessions share. Coordinators work
across projects, and a session can have a standing role such as Reviewer that the project's other sessions know about.

## Use

**The chat** is where you work with bots: a press on one in the coding rail opens its chat, and what there is to know and change
about it opens beside that. **The Bots app** has all of them on one page, and is where you make a coordinator: give it a name and
a look, and Save opens its chat; its role, soul and the details of the look are folded below. The first one you can also make in
the Coordinator sheet, with "Make a coordinator". Who may make a coordinator there but no session gets its page instead. A new
chat begins with one line from the coordinator, in English or Vietnamese; no model reads it and no run starts. The app is in Switch
app, and opens from "Whole page" in the "..." menu of a bot in the rail, "Bot" in a project's menu and the settings of Bots.
"Special thread" in a session's menu opens the view beside its chat. In the app, left are the coordinators and the projects with
their bots, what their sessions do in words, and the sessions; right is the one you picked: who it is, its memory with the
changes and Undo, its special threads (sessions with a role) and its dreams. Everyone sees what they may see in Pi Roam;
changing a bot needs Editor.

**Needs you**, on top of the app, lists across projects the open requests you can answer, each opening over the page you are on,
with a link to the session that asks (of one that read [a calendar](#google-calendar) only that link), and the jobs that wait for you: waiting, failed, stopped, or reported and not accepted yet.
Accept or drop them there, or open their session. A job's report is its agent's word; one whose run ended without a report
shows its last answer, marked as without evidence. It shows five, the rest with a press. All jobs of a bot or a coordinator are
on its page, the closed ones folded, each with who accepted or dropped it: you, a person or an agent. It says no more than
accepted or dropped where Bots closed it by itself or you can't open its session. Beside "Needs you" the page only counts those that stand there.

**Jobs** are how a coordinator hands out work. Its agent opens one in a project with a title, a goal and how to tell that it
is done (`beowulf__bots__coordinator__open_job`). A person with Editor in the project approves it in Pi's Inbox, declines it,
or picks "Always allow in this project". That covers jobs asked for in a run people started: one a coordinator wants in a run
of its own, after a look or a job's change, asks first unless [that is allowed too](#allowed-in-advance). The job then gets a new session there, with the project's
defaults for folder, machine and model. That session is told that the work comes from a coordinator and not from a person, to
leave uncommitted work alone, and to use a git worktree of its own. It may push, publish, deploy, merge or delete only when a
person approved that very job in the Inbox, and then only what the goal names; the request says so. In a job that started
without a question it may do only what the project [allows in advance](#allowed-in-advance), at first nothing, whatever the goal
says a person asked for: where it needs more it ends as blocked and names what you have to do. It ends with a report: done with evidence, or blocked. The coordinator is told once when a job is
reported, failed, stopped or declined, at once: the looks' quiet hours and wakes a day don't hold these messages back. It
looks at it (`jobs`) and closes it (`close_job`). Reported is not accepted.
Accepting, by the coordinator or a person, archives the session once it is idle with no terminal open, its subagents too;
it stops nothing. Stop and Drop end the job's agents, its subagents and theirs among them. After a Stop the session stays. Drop ends
all agents at work in the session when it is pressed, also what you or somebody else started there after a Stop or a report,
and then archives the session under the same conditions as Accept, whatever "Archive idle sessions" says. It stays where a person
wrote or answered a question after the job had stopped, failed or reported. An open question or terminal keeps it waiting, for a day at
most; then it stays too. Until all
have ended the job shows as "Stopping" with the names of those still at work, and its session in the project list as "Stopping"
too; the coordinator is told so, and again once they have ended. It is tried again until then, also after a restart of Pi. What you start yourself in the session after a
Stop goes on, until the job is dropped; what you start after the Drop goes on too. An
answer to Pi's own question that was still open doesn't start the agent again; answering or dismissing a decision card of Inbox
does, as a message would, and the session stays. On a project's bot page people with Editor say whether coordinators may open jobs (ask first, on, off),
and stop or close a job.

**Where a job stands**: while a job is at work, its row shows the last line its agent said about it, such as "tests pass, writing the
README", and how long ago. The line is the agent's word, and an agent may forget to say one. Only who may open the job's session sees it,
it goes once the job ends, and a session that read [a calendar](#google-calendar) can say none.

<a id="model-of-a-job"></a>**The model of a job**: a coordinator can ask for a job on one model (provider, model and thinking level), for
example because you told it to. The job's session is made with it, so its first run is on it already, and so is each later one, also
after **Send back** or a retry. A model that new sessions of the project aren't offered, or a thinking level it doesn't have, is
refused as the job is asked for. The request to approve the job shows the model, and who may approve can pick another first; the
job's row names it. If the model is gone by the time the job opens, the job fails and says so: no other is taken in its place.
Without one, a job runs on what new sessions of the project start with.

<a id="allowed-in-advance"></a>**Allowed in advance**: where coordinators may open jobs without asking, the bot's page has five more switches, all off at first.
Only a person with Editor in the project can change them, never an agent. The page and the job's agent are told who allowed each, and when.

| Switch | What each job of the project may then do without a question |
|---|---|
| Push the job's own branch | ordinary pushes of the branch it made |
| Open and edit its pull request | that of its own branch |
| Merge its pull request | only while the checks are green for exactly the commit that is merged |
| Delete its own branch and worktree | once that pull request is merged |
| Start jobs that no person asked for | also a job a coordinator opens after a schedule, a look or another job's report begins at once |

<a id="allowed-for-one-job"></a>**Allowed for one job**: the first four of these can also be allowed for a single job. A coordinator says as it opens a job
which of them the goal needs. What the project doesn't allow in advance people are asked in one question: with the job's own
approval where it asks first, else in Pi's Inbox while the job is at work already. Until somebody answers, the job does what needs no
permission; with nothing else left it waits, and goes on by itself after the answer. A job that reports or stops first asks for nothing
any more; sent back, it asks anew. The question leaves the Inbox by itself once it is settled: allowed on the job's row, or the job is over. Its agent can ask for more in the same way
(`beowulf__bots__bot__ask_leave`), and on the job's row under Details you can allow it more unasked.

- Only a person with Editor in the project allows it. What an agent writes, in the goal too, allows nothing, also where it says that you agreed.
- It is for that job's own work alone and ends once the job is closed. The row shows who allowed what, and when.
- What you decline isn't asked again for that job; you can still allow it on the row.
- What was allowed can't be taken back while the job is at work: stop or drop the job.

<a id="questions-of-a-job"></a>**Questions of a job**: a job's agent asks its coordinator first about a technical matter that the goal and the code leave
open (`beowulf__bots__bot__ask_coordinator`), with the answers it could go on with and what it would do itself. Meanwhile it goes on
with the rest, or rests, and the job's row says that it waits for its coordinator. The question wakes the coordinator, which answers without
your yes (`beowulf__bots__coordinator__answer_question`), only where the answer follows from the goal, the code or what you told it, or
leaves the question to a person. Then it is in Pi's Inbox, and your answer goes to the job.

- A person is asked by itself when the coordinator is paused or its session let it go, when either session has read a calendar, after 10 minutes
  without an answer, and from the 11th question of one job within an hour on. At most 5 questions of
  one job are open at once. One that is still in your Inbox when the job is over leaves it by itself.
- Each question is answered once, and is over when the job reports, stops or is closed. Under Details the job's row shows all of them, with who answered, to
  who can open the job's session.
- **No answer on this way allows a job anything**, neither the coordinator's nor yours: it changes no permission that Bots keeps. The coordinator's
  is told to the job as an agent's word. The agents are told to leave permissions, plans, deploys, production, secrets and deleting
  data to people; nothing sorts the questions by their words, which could be got round. An agent that takes an answer for more than it is, nothing stops: see below.

<a id="merging-without-ci"></a>**Merging without CI**: where a repository has no CI, nothing is ever green, so the merge switch above helps nobody there.
Instead Bots itself can merge a job's pull request, on evidence it gathers itself. Each repository is switched on by itself under
**Merging without CI** on the bot's page, and all are off at first. Only a person who may edit the bot can add one, write the command that runs its
whole suite, or switch it. No tool of an agent does any of this.

The job's agent can only name the repository and the pull request (`beowulf__bots__bot__merge_without_ci`). Then Bots' server does the rest:

1. It looks at GitHub: the pull request is open, into the main branch, of the branch that this job made from the main branch in its own worktree, and its head holds
   the main branch as it is now. So what is merged is exactly the files that were tested.
2. A new reviewer, on the model of the job's session, reads the change at that commit, before anything of the branch runs. It can only read. It isn't
   shown the pull request's text, the commits' messages or anything the agent said, and it is asked above all whether tests, or what runs them, were loosened.
3. It makes a clean checkout of that commit on Pi's own machine, waits for its turn in the Heavy lane if that plugin answers, and runs your command. It
   keeps the commit, its tree, the command, the exit code, the number of tests where the output tells it, and the output.
4. It looks at everything in step 1 and at your switch again, merges with `gh pr merge --merge --match-head-commit`, and compares the merge's files and
   both its parents with what was tested.

- Only a suite that ended with 0 and a plain "no blocker" count. Failed, cancelled, too long, still running or unclear don't, and nothing an agent
  says or leaves in a file does.
- The same files are tried once. Another try of them is yours to press on the page, and a try that failed stays in the list.
- A new commit, a change of the main branch, a changed or switched-off rule, a paused bot, a job that is over or a restart of Pi ends the evidence.
- A merge is sent once. When nobody can tell how it ended, Bots asks GitHub and doesn't send it again for that commit.
- A repository with any workflow, check, status or required check keeps the rule above: only while the checks are green. A skipped check is a check too.
- A person still merges: a change to workflows or to files of a deploy that Bots knows by their names; in a repository with a webhook, GitHub Pages, deployments or a service
  that deploys by itself; in Bots itself any change but to its documents
  and to the views (`.tsx`, `.css`) in `view/`, `door/`, `side/` and `rail/` and their tests; in Guards any change; and any change of a file that isn't text, as no reviewer can read it.
- The page lists each try with its evidence, when it was merged and how to undo it. Switch the repository off there and it ends at once, also in the middle of
  a suite. Only a merge that was sent already can't be called back.

**What this can't promise**: it keeps out mistakes, not an agent that sets out to cheat.

- A job's agent has a shell under the same system account as Pi. It could run `gh pr merge` itself, change files while the suite runs, write into Pi's
  database, or make itself a sign-in link and press the switch as you. Only an account of its own for Pi, or a rule on GitHub, prevents that.
- Tests are the branch's own code and run with your command: they can say that they passed. Only the reviewer can notice.
  A test can also start a process apart, which Bots doesn't find and end. Bots goes by your command's exit code: tests that were all skipped pass, if the command says so.
- The reviewer is a model. It can overlook something, or be talked round by what is written in the change. It reads the
  end of the branch, not each commit: of files that came and went on the way it is told only the names, and lines that did stay in the history unseen.
- GitHub can't be told to hold the main branch still. If it changes in the second between the last look and the merge, Bots
  finds that out afterwards and says so on the page; it doesn't undo the merge.
- What starts at a merge outside of what GitHub shows, such as a server that fetches the main branch by itself, Bots can't see. Don't switch on a repository like that.

Everything else has no switch and needs your yes to that very job: a deploy, publishing, a tag or release, anything in production, a
force-push, deleting anything else, changing a secret or a setting. So does a push or merge that by itself starts one of these.
**All of this is an instruction to the job's agent, not a wall**: nothing stops an agent that doesn't keep to it. What must never
happen without you belongs behind a lock outside Pi, such as branch protection or a deploy that GitHub holds for your approval.

- Take a switch back, and each job that was asked for under it and hasn't begun asks. One at work isn't told, nor one
  you send back: stop it, or say so in your note. A second try is told what is still allowed of what it was given; what was allowed since
  counts for later jobs only. If the job's own session has read words from a calendar by then, it is told that nothing is allowed in advance.
- Any change of who may open jobs switches all five off.
- The switches count for a job you approve in the Inbox too, besides what its goal names; the request lists them.
- If a coordinator opens more than 10 jobs within an hour in runs that no person started, in all projects together, each further one asks for
  an hour, and the coordinator is told so once. None is refused. Jobs people ask for aren't counted and don't wait.
- A job of a session that [read a calendar](#google-calendar) always asks, and gets nothing of this.

<a id="quiet-jobs"></a>**A job with nothing new**: when a job at work had nothing new for 20 minutes, everyone with Editor in its project finds it in
Pi's Inbox, once, and its row says it too: for how long, and the last thing known, such as the tool that runs or how many commands go first
in the heavy lane. Whether it hangs Bots can't tell and doesn't say. Nothing is stopped by itself, and no agent is told or can answer.

- New is: text or thinking of a model as it comes, a tool or command that begins or ends, output of a running one, a new turn, and all of that
  in subagents. A failed model request that is tried again isn't, nor is a program in the background or in a terminal.
- **Stop** ends the job as the Stop on its row does, for the same people. **Keep waiting** asks again after another hour without anything new.
- With something new the notice goes by itself, within seconds while it is open. So it does when the job waits for a person or its coordinator,
  also while its agent goes on beside the question, reports, stops or is closed, its bot or coordinator is paused, or the switch in the settings is off.
- One that nobody answers ends after 12 hours and comes anew an hour later. Before you go back to an older Bots, switch this off and wait a
  minute: that version can't take an open one back, and shows its job as waiting until the 12 hours are over.
- Time counts only while the server looks, each minute: when the machine slept or the server was down, that time doesn't.
- A long command that prints nothing, such as a build that keeps its output in a file, is told of though all is well. One that
  hangs but prints something now and then is never told of.

**Jobs side by side**: any number of jobs may be at work in one project. Each one's agent is told to look which other sessions are
at work there before it changes files, and to message those it could collide with, by Pi's Agent to agent: who does which part,
and whose work is merged first. The later one brings the main branch in and runs the tests again; none changes another's
worktree, and one that can't agree ends as blocked. What another agent writes allows no push or merge. An agent finds only
sessions that are open to it, by name, so by default none that is Private.

**Send back** on a reported job is for when it isn't right yet: write what is missing, and the job goes on in the same session.
Your note is sent there as your own message, and the job reports anew. The agent takes the note as your word: if you ask for a
push in it, it may push. What it reports before it has read the note doesn't count. The report you sent back stays under Details with your
note. Only a person who is Editor in the project and may open the session can press it, never an agent. If the job changed since
you opened the form, or was closed, nothing is sent, the form says so, and your text stays there until you close it. The key for the coordinator's sheet closes the form
too; the text is there again at the next **Send back**, until the page is loaded again. If the coordinator can't see the
job's session any more, as when it was made Private, nothing is sent and the form says so; you can write in that session yourself.
If that happens after the press and before your note is sent, or the session is deleted then, the job is closed, says that the note
was not sent, and keeps it under Details for who may open the session. If you wrote the note, you are told so and find it there
also when you can't open the session any more, without the report; others who can't open it aren't told of a note.
It counts like a new job: not while the bot or the coordinator is paused or jobs are off. If the job is stopped before your note is sent, or an older version of this plugin ends it without the note, the row says that the note was not sent, and keeps
it under Details.

**What a job changed**: until it is closed, a job's row names the branch it works on, with a link to the diff in Pi's Changes
pane. The diff is Pi's and shows the whole branch since it left the main one, so work of others that was merged into it, or that
it began on, can be in it; the row counts nothing. Only who may open the job's session sees the branch. A job's agent is told to
make a git worktree of its own and to move its session there. While the session stands in the project's own folder, in another
ordinary checkout, or in a worktree older than the job, the row says that its changes can't be told apart, and links to none.
It says so too, without a link, for a job that rightly works in another repository than the project's folder is in, and for
every job of a project whose folder is in no repository, is on another machine than the session, was switched to another
repository since, or can't be read. A viewer who can't read the folder the session stands in is told only that it can't be read
now. The link shows where the session stands; it is no proof of who made the changes. If the session stands in a worktree of the
project's repository that somebody else made after the job was asked for, or in an older one that was moved or repaired since,
the row links to that.
Pull requests and checks aren't shown.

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
days is marked stale. Agents and Dream Mode see both marks on every entry. The page shows the confidence only where it is medium
or low, and never calls a preference stale. What a person adds is high; when they edit an entry, its confidence stays as it was. Agents change it with `beowulf__bots__bot__remember`; people read, edit, clear and undo. The prompt
gives it as notes, below what a person says and what the code shows. A memory, also the one about you, takes no private keys,
access keys, passwords, PINs and one-time codes, card numbers or links with a sign-in in them, whoever writes them: nothing is
saved then, and the refusal says of what kind it is without repeating it. Entries from before that check stay as they are,
but once removed, an undo doesn't bring one with a secret back: it brings back the others and says how many it left out. If there
are no others, the undo is refused, also for a harmless entry that only looks like a secret, such as "Pin: 2600".

An entry can have a last day ("Last day it counts" in the form), set by a person, or by an agent for what is plainly temporary.
Through that day it counts; the day is that of the time zone of the machine Pi runs on. From the next day on the memory that
agents and dreams are given leaves the entry out. A session that was given it before still has it in its earlier messages, which
go to its model again, as with an entry a person removes; a dream that reads what was said there can remember it anew. The page
lists it under "Ended", where people renew or remove it. For a day already past the form says that the entry would end at once,
and saves it all the same; as long as no entry of that memory has a last day, it goes by the browser's time zone there. Nothing
is deleted by itself, so it still counts toward the size of the memory; when that is full, the refusal names what has ended as
the first to remove. Dream Mode sets no last day, and keeps the one of an entry it rewords.

Under Changes, a text that no entry says any more has "Forget for good", for who may edit the memory. After one question it goes
from every change kept, with the notes of those changes, and can't be undone. Undo still takes back the rest of such a change.

Where an agent changes a memory in a chat, one line there says what it remembered, changed or forgot; a press on it shows the
rest and why. Who may edit the memory has Undo beside it. "Changed since" stands there instead once nothing of the change is as
it was left; an undo leaves alone what changed since. The line reads the memory, so it shows only to people who may read that
memory, and goes when the change is no longer kept or its text was forgotten for good. Where [the calendar's rule](#google-calendar)
asks before a session remembers, the line comes only after the yes. A change made before this version has none, and a dream's stay on the bot's
page.

**Standing roles**: Reviewer, Lander, Deployer, Design Reviewer, Critic, or your own. A role has an instruction for the
project's other sessions (when to ask it, and what to send it) and a prompt for the session itself. People
set, write and edit roles. An agent can only take one of the five for its own session, unchanged
(`beowulf__bots__bot__take_role`), and give up one an agent took; it can't change or give up a role a person set, or write an
instruction that other sessions would follow. Names are unique in a project, and agents find the
session by it (`beowulf__bots__bot__roles`). A role counts while its session is in the project and not archived. When the
session is restored or moved back the role counts again, unless another session took the name meanwhile.

**Coordinators** live outside projects, for example in Pi. A person with Editor there lets a session take one on. That
session then gets the coordinator's character and memory, and has `list` (projects, bots, roles, coordinators), `inspect`
(one project: its bot, memory, and last sessions with their state), `look_at`, `wait_for`, `pause_bot`,
`check_removal`, `remove_project` and the tools for jobs. What else it may do is under Safe.

**Pause** a bot, or every bot at a place in the settings: its agents are told to start nothing for other sessions, Dream
Mode, the archiving and the looks leave it alone, and no new job is opened. What is at work goes on, jobs and subagents too;
the same holds for a coordinator's pause. What the Schedule plugin sends meanwhile in a session of the project, or in the
coordinator's, is skipped: no model is asked, then or later, and a line below the prompt says so. A session whose job is at work
keeps its schedules. Turning looks off starts no new ones, and a run that a look woke goes on. A coordinator pauses or
resumes a project's bot when you tell it to (`pause_bot`): only in a run your own message started, and if you are Editor there.

**Take a project away** by telling a coordinator to. It archives the project in Pi, with its sessions, its bot and the projects in
it, and never touches a folder: what is on the machine stays as it is. Each time you get a request that names the project and the
projects in it. The call is refused when these changed since, while a session or terminal is at work in the project or in one
inside it, and in a run your own message didn't start: there the request still comes, and your yes does nothing. Both who started
the run and who says yes must be allowed to archive the project; a yes from anyone else does nothing. To take it back,
press Restore in Pi's Archive.

**The settings** are the thing "Bots" in Pi; what runs by itself and the notices are off at first, but for the one retry of
a job that failed, which is on. Changing them needs Admin. A project may have its own, which then apply there instead; of Dream
Mode they have only the switch.

**Dream Mode** reads, at an interval or on "Dream now", what was said in a bot's sessions since the last time, asks a model
once what is worth keeping, and changes the memory. By itself it runs only once there are about 2,000 tokens of news, or some
has waited for 3 days; "Dream now" always runs. What doesn't fit into a run is read in the next ones, each message once and the
oldest first, while the other sessions of the same run, 8 at most in all, get their share. Of one session it keeps three whole runs'
worth, from its last 5,000 entries (tool calls count too); what is older is left out for good, and the run says so. After each dream that failed the next one by itself waits twice as long, 12
hours at most or the interval where that is longer, until one goes well. How often, how much it reads and with which model is set in Pi's own Bots
settings, for every bot; a project's own settings can only switch it off there. Off in Pi, no bot dreams by itself. "Dream now"
works with the switch off too, on the same model. It has no tools, never changes an entry a person wrote, and never reads
Private sessions or one that a person archived. If a session it read is made Private, moved or archived by a person before the model is asked, it is not asked; before the
memory changes, the answer is dropped. The run says so. It also leaves out every session whose agent was ever told what is
known about a person, and every session with a coordinator that only one person can open. The same goes for a session that read
a calendar, or was given words of one that did. Others can read a bot's memory, so nothing personal may get there.
This holds for a coordinator's dreams and for a project bot's. So where you are the only person, a coordinator's own dreams
read nothing of its sessions. If nothing else has news, the run reads nothing, asks no
model, and the page says why. The bot's page lists the last runs: each with the number of sessions read, its tokens, how many entries it added, changed
and removed, or why there was nothing, and what it left for the next run; a change can be undone under Changes. When a bot's
last 5 dreams went well and changed nothing, its page says so. When all 5 failed, it says that instead, with why the last one did.

**Archiving** puts away sessions idle for the time you set. Never the newest of a bot, one with a role, one at work, one
waiting for a person, one whose last run was stopped, one with a job that isn't closed, one with a terminal still open (a
program or just a shell), or one of a paused bot. Nor one that a bot's Dream Mode is still to read, as nobody can read an archived
session: Bots archives it once it was read, also the session of a closed job. It waits 3 days and two intervals of Dream Mode at most,
5 days at the usual one; then it archives the session all the same, and the bot's page says that it was not read to its end. A session
of an accepted job that a person wrote in meanwhile stays. Nothing is deleted: restore a session from the coding rail's Archive,
and it has the full idle time again.

### Safe

A session that took a coordinator on, its subagents too, does by itself in every run only what reads (files, docs, its earlier
messages, places and things, what other sessions answered; boards, documents, widgets, terminals, review comments, models,
plugins and their errors, skills, schedules, plans, swarms and Teamwork projects; which tools are switched off at a place,
what a new session starts with, and whether a session's inbox is open), what its coordinator's own tools do, and Pi's own
question to a person. In a session without the calendar's rule or the lighter one it also does in every run, without asking:
ask by a decision card of Inbox; write, tick off, drop and finish a plan; plan a swarm, its tasks and notes, and finish it;
propose, plan, assign and halt a Teamwork project; start, message, change and stop its own subagents, whose calls the same gate holds, on
another machine too, with a model of its choice; ask whether plugins have updates; make documents and boards in the session itself, write and edit them, draw on them and change what is there. In a run that people's messages alone started, and in such a session, its main
agent also does without asking: make and cancel a schedule; the same with documents and boards that lie elsewhere; comment and reply in a
review, resolve a thread or open it again; message and stop other sessions; make sessions and projects, unless the call says who can see
them; rename, archive and restore. Review comments sent with Send don't count as such a message: in the run they start each of these
asks, answering and resolving them too. A message or a new session can so have another session work with that session's own rights,
`bash` among them, and what a schedule sends later is a run that no person started.

**Commands that only read**: without the calendar's rule, a session also runs these with `bash` by itself, in every run: `git log`, `git rev-parse`
and `git merge-base`, `gh pr view` and `gh pr checks` with a pull request's number or address, `ls`, `wc` and `pwd`, each with the few
options the gate knows. A fixed reader decides this, no model. It takes one plain command: with a second command, a pipe, a redirection, a
variable, `$(…)`, a pattern, a line break, an option it doesn't know or one that comes after a path, a person is asked. So they are where a path, or what it leads to,
is hidden or named like a secret (`.env`, `.ssh`, a key, Pi's own data), and where it isn't there. What runs is the command written anew, each word in
quotes, and for git with options that keep it from starting a program the repository's configuration names; the transcript shows it so.
`git status`, `diff` and `show` ask, since a repository's filters could run: `look_at` has those.

**The web**: in the same sessions and runs, Web search's read, code, docs and repo pass where nothing in the call looks like a secret, it has
2,000 characters at most, and the address read is a public one by its name and no part of it reads like `hook`, `deploy` or `publish`. Its search asks, since it costs
money where a person turned a paid service on, which the gate can't tell; so does what reads pages for credits.

A person's answer to a decision card of Inbox counts as a message he typed, whoever started the run that asked. The server looks
the card up in Pi's own record: it must be a card of this session that this one person answered, and he must be someone who may
write to the session. It counts only for the run it comes into, and as with a typed message it doesn't count where a job, a
schedule or another agent started that run or wrote into it. A dismissal is no yes: it changes nothing in a run that the same
person's message or answer is in, and any other run it comes into asks. What an agent, a job, a schedule or a plugin writes
counts for nothing, in a card's title and text too. Nor does a card that was withdrawn, that expired or that several people
answered, an answer in a subagent's conversation, or any answer while the server can't tell. An answer to Pi's own question
(`pi__things__workspace__ask`) doesn't count either: in the run it starts, these calls and a new job ask again, until you type a message into that run.
The agent is told to ask with `ask_person` instead.

Your answer to what a coordinator asked with `ask_person` counts in the same way and within the same bounds, for the run it comes into. The
server looks up that this session's coordinator asked it, and who answered. A dismissed one sends nothing and counts for nothing.

**Messages to its own jobs**: in every run, without asking, a coordinator's main agent also sends messages to the session of a job that this very
session opened, while the job is at work or reported. The server checks whose job it is and its state, not the agent's word. It asks as
before for any other session, for a job that failed, was stopped or is closed, for stopping a session, while the coordinator or the project's
bot is paused, and once the session has read a calendar. After 10 such messages to one job within an hour the next one asks you once, and others are refused meanwhile;
your yes sends it and lets 10 more go, and after a no none goes for up to an hour. When the job is stopped just as such a message is on its way, Bots ends the run
that this message alone started, unless a person's own message had the coordinator send it; what others have in line there is answered next, in a run of its own, and that run isn't ended. The job's agent sees that the message is from another session's agent, and is told that it allows nothing, also where it says
that a person agreed. No permission Bots keeps changes by it. But that is an instruction, not a wall: the job's session works with its own rights, `bash` among them.

The approval of a plan comes as that person's message too, but the run it starts counts as started by a person only where the
plan came from a run that people's messages alone started. A decision on a Teamwork project never counts so, since another
session may have rewritten the project, and neither does the approval of a plan in a session that has such a project, or of one
made before this version. Then these calls ask again while the plan or project is carried out, and a job waits for a person's yes.

In a run that a job's report, a look, a schedule, a subagent's report or another session's agent started or wrote into, and in a
subagent that an agent set to work, each of these waits, but for what is said above to pass in every run. `edit` and `write` are refused. Some calls that only read
wait too, since what they show can hold a key, a command line or another session's things: the settings of a session, the configuration of an MCP server, a model provider or the
plugins, the text of instructions, the list of port forwards, and a swarm's workflow. The switches of mcp.json and the public
address wait as well. Every other call, any other `bash`, making or changing a widget, starting a swarm, typing into a terminal, moving,
deleting
and sharing, settings and plugins, any other tool of a plugin and any that a plugin wraps among them, waits: a person
sees the tool and everything it is called with, in the Inbox and with "Look at it"
under the call, and allows that one call there or declines it. The card under the call says what it does, or shows the start of
what it is called with, and says when that is only a part, and that there is a warning where the whole call has one; of a session that has read the calendar, or words of one that has,
it shows neither. For the calls a coordinator makes most, one sentence above that says in English or
Vietnamese what the call will do and to what: a message to a session or stopping its work; making a session or a project;
renaming, moving, archiving, restoring or deleting a place or a thing; a session's settings; taking a project out of Pi;
turning plugins on or off. Pi looks the names up from the ids as the card is shown, and shows only what that person may see:
an id it can't name is said to be so. When it finds something else of the same kind with a similar name, both are shown with
their place, their last change and their id. It catches only common lookalikes, so no warning doesn't mean there is none: the
place and the id on the card tell which one it is. A name the call will give stands on lines of its own, with every sign that doesn't
plainly show written out by its number. Who can see a session or a project after the call is said where the call sets it; a
model, a folder, a machine, a thinking level or a view is only named, and its value is in the full call below. Of any other
call the card says nothing more. Where a subagent changes its own settings, the card says that only that one subagent's change,
not the session's. Of settings that a branch of the conversation changes it says nothing, because those may be its own alone.
Before an allowed call runs, the server is asked whether a person allowed this very call of this session, not only one like it; where it says no or can't tell, the call
doesn't run. A call that differs from the one shown when it comes to run is refused; what this can't notice is under
[Limits](#limits). There is no "always". A call nobody answers doesn't run, and one too long to show
whole (20,000 characters) is refused. A session that read the calendar asks for more: see Google Calendar.

To check evidence without `bash` its agent has `look_at`: a project's status, log, diff, a commit or file, pull requests,
runs and checks, each a fixed command that only reads, run on the project's machine in its folder. `gh` has to be signed in
there for the last three. At most 20,000 characters come at once; the answer then says that there is more, and the agent asks for
the rest from there on, to the end. A pull request comes with the commit it stands at (`headRefOid`).

Where the project's folder holds several repositories, or is none itself, the agent names one by its path in the folder (`repo`);
without that the error lists those right in the folder. Only a repository that lies in the project's folder itself is taken, with its
files and its git data: no `..`, no full path, no link or worktree that leads out of the folder, none whose git data hold
a link (hooks aside) or borrow objects from another repository (`git clone --shared`), and none in, or around, the folder of a
project that is Private to the coordinator.

**A script that waits for your yes** rests and goes on after it, also hours later and after a restart of Pi; what ran before isn't run
again. Its own time limit (`timeout_ms`) runs on meanwhile: when it is over, the call is dropped, what ran before stays done, and
the request stays open though a yes to it then runs nothing. When you decline a call, the script ends there unless it catches
the error, and other calls of it that still wait are dropped in the same way. A coordinator's agent is told to set no limit where a call may wait.

### Looks

Off until an Admin turns them on in the settings. Then each coordinator that a session took on looks at the projects below
its place, every 30 minutes at first (5 minutes to a day): the branches and tags in the project's folder and, when a remote
is on github.com, its pull requests and runs, asked of `gh` as whoever is signed in there on the project's machine. Fixed
commands that only read do this, without a model. The first look only learns what is there. While nothing is new, no message
is sent and no model is called.

- **Worth a wake**: a run that failed on the default branch or on the newest commit of your own open pull request; a pull
  request that asks for your review by name; changes requested on your own. What is found in one round, in all projects, is
  one message to the session with the coordinator that was last active. The rest, such as moved branches, others' pull
  requests and runs that failed elsewhere, waits for a summary, at most once a day, or for the daily brief where that is on.
- **Held back** in the quiet hours (22 to 7 at first, by the clock of the machine Pi runs on), above the wakes a day (6 at
  first, the summary among them), and while the coordinator or the project's bot is paused or looks are off there. It comes
  with the next wake, unless it is over by then. A wake put together but not sent yet waits whole: when one of its projects
  is paused by then, the news of the others waits too. Private projects are neither looked at nor told of.
- **Mute** a project and its changes aren't told; those found while it is muted aren't told later either.
- **A look that fails** shows as broken with the reason, and the project is looked at less often until it works again.
- The coordinator decides whether you need to know. If so it puts the question or news into the Inbox of whoever has Editor
  in its session (`beowulf__bots__coordinator__ask_person`): pick an answer, write one, or dismiss it. Your answer goes back
  to the session. What you have written and not sent is there again when you come back to the question, also after a failed
  send or a turned phone, until the page is loaded again; it stays in your browser's page and shows in no other question.
  An answer can be taken back for 3 seconds, here and in a job's question. Pi's server keeps it meanwhile and then sends it, also
  when you have closed the page; a page you leave or hide has it sent at once. If you lost the right to answer by then, or somebody
  else was first, it isn't sent.
  There is one open request for each matter, and one you dismissed comes back only when the pull request, run or job it is
  about changed. A coordinator asks about 20 matters in 24 hours at most.

### Waits

A coordinator can wait for one of three things (`beowulf__bots__coordinator__wait_for`): a pull request is merged or closed, a
CI run has finished, or a job of its own is closed. It gives a number or a job, and a deadline of 1 hour to 14 days; it can't
write a condition or a script. The server checks about every 5 minutes with fixed commands that only read, without a model, whether
looks are on or not. When it happens, or the deadline passes, the coordinator is woken once and told which.

It can take longer when GitHub doesn't answer. Such a check gives up after 20 seconds, and 4 run at a time, so the waits of one
coordinator take up to about a minute. Coordinators are checked one after another, after the looks that are due (up to 90
seconds for each 4 projects of a coordinator). All of that adds up and holds up every other wait, also one for a job. A wait
whose check failed is tried again after 10 minutes, then less and less often, at least about once an hour.

- **You see them** on the coordinator's page, under "Waits for", and can cancel each. A cancelled one wakes nobody.
- **At most** 10 are open for a coordinator, and it makes at most 30 in 24 hours.
- **Not your word**: a job it opens after such a wake waits for your yes, also where jobs may start by themselves, unless the
  project lets [jobs that no person asked for](#allowed-in-advance) start. Titles
  from GitHub reach it in quotes.
- **Held back** in the quiet hours and above the wakes a day, which waits and looks share. While the coordinator or the
  project's bot is paused, or all work is stopped, nothing is checked or told. After Resume or **Go on** each wait that is due
  is normally checked within half a minute, later for the reasons above: what happened meanwhile is told, else a deadline that
  passed meanwhile. A deadline isn't moved.
- **Rights** are read at each check and again before it is told: of a project made Private since, the coordinator reads only
  that a wait ended.
- **[A calendar's rule](#google-calendar)** goes on with a wake: the session that is woken gets the rule of the one that asked for
  the wait, and of the one that wrote the title of a job it is told, also once those are deleted. The page then shows no title,
  only what kind of thing is waited for, its number and its project; the same where Bots can't tell. An open page follows within
  a few seconds.

### Daily brief

Off until an owner of this Pi turns it on, for each coordinator, beside the looks in the settings. Then the coordinator gives
that owner one short message a day, at the time picked there (08:00 at first), in Vietnamese or English: what needs him, what
finished since the last one, what is still at work or stopping, and what the looks held back. It is put together from
what is stored, without a model, and starts no run. With nothing to say, no message comes. What agents and repositories
wrote is plain text: titles in quotes, the name of the project or session after the dot without them.

- **It takes the place of the looks' daily summary.** Whoever gets that summary now keeps it until an owner turns the brief on.
  While the brief is on, the summary stays away, also on days when the brief can't come. Turned off, the summary is back a day
  after the last brief. What is worth a wake still wakes the coordinator at once, and may show in the brief too.
- **Asleep at that time**, the machine gives it once after it wakes, on the same day. Days missed are dropped; what finished in
  them is in the next one. The time is that of the device it was turned on or last timed at, daylight saving included. A
  restart neither repeats nor loses one, nor does a server that is killed while it sends one: the session knows by the brief's
  day whether it has it. Should that session be archived before the server is back, the brief comes in another one of the
  coordinator: rather twice than not at all.
- **Where**: the coordinator's session that this owner alone can open. Without one, while the coordinator or every bot is paused,
  or once he is no longer an owner, none comes, and the settings say why.
- **Stop all work** doesn't keep it back: while that holds, the brief says at the top when it was pressed, and names the jobs of
  this coordinator that it stopped or is still stopping. With nothing else to say it says that once, not every day. A pause that a person set keeps it back as always.
- **Only what he may see**: what is Private, or inside a Private place, is left out.
- **Show me one now** shows on the page how one would look. It sends nothing, and the next brief still has it all.

### Notices on your devices

Off until you press **Notify this device** in the settings of Bots, on each device by itself. Then a notice comes, also
with Pi's page closed, for two things:

- **Something new waits for you**: a request of Bots, a request of a coordinator's session or of a job's, half a minute after
  it came; or a job that is reported, failed or stopped and still not closed after 10 minutes, which its coordinator has to
  look at it first. A job that is still stopping brings none, and one you stopped yourself on the Bots page none to you. A
  run stopped in its session doesn't say by whom, so that one does.
- **A coordinator finished an answer nobody has seen**, half a minute after.

**Every question that waits for me**, off at first and yours alone, adds the requests of all other sessions you can open: a
question, a decision card or a plan to approve that came after you turned it on, half a minute after it came. Such a notice says
only that something waits, also with **Show details** on, for the session may be Private, have read a calendar, or name
one that is or did. At most as many of these come a day as the wakes a day allow, counted apart: they never use up those of Bots,
its coordinators and jobs. One notice for both kinds counts as one of the latter.

One notice for each matter, and several that are due together make one. None on a device for what waited before you turned
it on, and none for what was answered, or for what you had on screen: its session, the Inbox, or a list of Bots that shows
it, while you were at that page in the last minute. The looks' quiet hours and wakes a day hold for notices too, as set for
the place it is about, counted apart from the looks: what came in the quiet hours is told after them, if it still waits.
Pressing a notice opens the place. It never approves or answers anything.

A notice says only that something waits. **Show details** adds what, such as a question or a job's title: whoever sees the lock
screen can read it. It adds nothing where [a calendar](#google-calendar) may be behind it. **Send a test** and **Remove** stand at each of your devices. Only you see yours, and signing a
device out, removing its person, or the browser ending its subscription ends its notices. What you may no longer see in Pi you are no longer
told of.

**What leaves the machine.** Each notice goes to the push service of the browser's maker: Apple (Safari, iPhone), Google
(Chrome), Mozilla (Firefox) or Microsoft (Edge), encrypted for that one device. The service can't read it. It sees when it is sent,
its size, the device's push address, this machine's internet address, and the https address you opened Pi at. Bots contacts
those services' hosts only, over https. The key that signs the notices stays in Pi's vault.

**On an iPhone** (iOS 16.4 or later) you do this yourself; Bots does none of it. It is **untested on a real iPhone**, as is a push
through any real push service: the tests use a stand-in for the services and a real Chromium for the rest.

1. Pi needs an https address the phone reaches. With Tailscale on this machine and on the phone, and https certificates on in the
   tailnet: `tailscale serve --bg --https=8443 http://127.0.0.1:8799` (8799 is Pi's port; take another than 8443 if it is
   used). Everyone in your tailnet can then open Pi's sign-in page. `tailscale serve --https=8443 off` ends it.
2. In Pi, open **Settings → Public address** and add the name with its port, such as `my-mac.my-tailnet.ts.net:8443`.
3. On the phone, with Tailscale on, open `https://my-mac.my-tailnet.ts.net:8443` in Safari, then **Share → Add to Home Screen**.
4. Open Pi from the new icon: only there does an iPhone allow notices. It probably asks you to sign in again. **Sign in another
   device** on the Mac makes a one-time link; whether the app on the Home Screen takes it is untested too.
5. In the settings of Bots press **Notify this device**, allow it, and press **Send a test**.

Tailscale has to be on to open Pi from a notice, not to get one. While this machine sleeps, nothing is sent; what still waits is told
when it wakes.

### The door

**Coordinator** is a sheet that Cmd+Shift+J (Ctrl+Shift+J elsewhere) opens on every page; you can change that in Pi's keys.
Where the coding rail doesn't show a coordinator, as on a phone, on other apps' pages or with the rail collapsed, a small
button in the title bar opens it too. The number of what needs you stands once: at your coordinator in the rail, else at that
button, or at the coordinator's face while you are in its chat. On a phone the sheet fills the screen, and its lists are one
line until you press it, such as "8 need you, 6 running", so that the conversation comes first; "Stop all work" stays beside
it, and what is folded there hasn't been seen: its notice still comes. The sheet shows over all projects you may see what
needs you, the jobs at work, and those closed in the last 24 hours. Below is the coordinator's own session: what you write
there is your message, as in the session itself, and a call that waits for a yes can be allowed or declined there. With
several coordinators it begins with the first that has a chat; you pick one, and Pi remembers it on all your devices; when it
is gone, the sheet asks whom to talk to. "Looks at projects" has the last and the next look, what failed, how often the
coordinator was woken, and Mute for a project; under it are "Reminder" and "What it knows about you".

**Reminder** is each person's own and off at first. Pick how long a request may wait for you, 1 hour to 3 days. After that a
notice on every page of Pi names the requests, with a link to each. A request is named in one reminder and never in another; the
notice stays until you close it or answer. It is silent in the quiet hours of Pi's own Bots settings, and there are at most as
many reminders in 24 hours as the wakes a day set there. It calls no model, and a pause doesn't hold it.
Where [a calendar](#google-calendar) may be behind a request, it says only that something waits, with the link.

**Stop all work**, at the top beside "Needs you" in that sheet and beside a coordinator's chat, is for the owners of this Pi alone; no agent
can press or lift it. After one confirmation it pauses every coordinator and bot you may pause and stops every open job you may
stop, its subagents too. The sheet shows the jobs that still end, and what it leaves alone: jobs it didn't stop, sessions where
an agent still works, such as a coordinator's own, and sessions with a program in a terminal. **Go on** lifts these pauses and
no other: a bot you had paused before stays paused, and a stopped job stays stopped. Until then nobody can resume a single bot.
It holds after a restart. Schedules of the paused bots and coordinators are skipped as under **Pause**: after Go on nothing comes
late, and a repeating one runs at its next time. In the session of a job that it stops, schedules are held only once the job has
really stopped. The daily brief still comes meanwhile, as no agent works for it. A job that was just being opened
isn't opened, and counts as stopped by whoever pressed the button, also where its bot was paused before. This part, a job's row,
the request to open a job and the lines on failed dreams are also in Vietnamese, where the browser or Pi's settings ask for it.

### In the coding rail

Each project has one line, its own in the tree, and that line shows its bot:

- **The face** stands where the folder was. With the mouse on it, or the focus, it is the arrow that folds the project. On a
  phone the arrow is always there, and the face stands after it, before the name.
- **A word** at the end says how the bot is: "Needs you", "Failed", "Waits", "Paused", "Working", "Opening", "Stopping" or "Just done". If none is
  true, the bot's name is there where it isn't the project's. Hover it, left of "...", for the whole, such as which job.
- **A press** opens the project, as before.
- **"..." at its end** has "Bot's chat", which opens where the bot needs you, in its session or in the Inbox, else its job, else a session at work, else its last
  active chat; "Bot", its page; and "Arrange bot…", to pin it, put it into a section or take it out again. Under the bot's name
  you see what it does, did last today or is for, if any.

Above the tree, under the heading "Bots", are the coordinators with a larger face and the bots you pinned or put into sections.
A project's bot that needs you or has a job at work is there too, but only while its project's line isn't in sight: in a folded
place, or further down than the tree has read. So is a bot you may open without its project, whose line then has no menu. Without
any of them nothing is there, no heading either. A coordinator's session has its own line in the tree besides: Pi has no way for a plugin to leave a line out.

- **The name** of a project's bot has the project beside it where the two differ.
- **The line** below a name says the first of these that is true: needs you, and for what, or of a coordinator how many of its jobs
  do, or waits for another person; a job that failed, or of a coordinator how many; paused, and what still goes on; what it works on, a job with the time since
  ("Stopping" until a stopped one has ended), or of a coordinator how many of its jobs are at work and how many stopping; just
  done, for 4 seconds; the last job of the last 24 hours that was accepted; its role. If none is, there is no line.
- **The face** shows the same as the words beside it, here, in the tree, in the app and on the bot's page: surprised when it needs
  someone, sad over a job that failed, sleepy while paused, focused at work, happy when just done, else the expression you picked.
  The picked look stays as it is, and the form shows that one. Faces of coordinators in the rail and on a bot's page blink now and
  then, the smaller ones don't. One whose motion is Still, or where your device asks for less motion, doesn't move at all, but
  still shows how the bot is.
- **Failed** lasts until the job is closed or sent back, or until you opened its session or its Details. Then it is one that needs
  you, as it still waits for your decision. If it fails again, it is failed again. Whether you looked counts for you alone, on
  all your devices.
- **Just done** is a job that is accepted while the page is open. Loading the page celebrates no job from before.
- **A press** opens the chat. A coordinator's is the session you picked for it in the door, else its first. A project's bot
  opens the session its line is about, else the last active one. For a job without a session you can open it opens the view
  beside its last active chat, else beside the coordinator's, which has the job. If one of them waits for your answer, it opens
  where you answer. A coordinator without a session gets one with that press, if you may give it one; a project without one
  opens the project, where you start one.
- **The bar and the bold name** mark the bot whose chat is open. The rail's own row of that session is the one that is filled.
- **The number** at a coordinator counts what waits for you over all projects. With several it stands at the one the door shows;
  "?" says that not all of it could be read.
- **Each bot is there once.** The number of jobs in a coordinator's line is of all its jobs at work, also a second one of the same
  bot and one of a bot that has no row here. Beside its chat each is named, under "Running" or, when it needs you, under "Needs
  you". A coordinator without a chat you can open has no such number: its line says that, or lets you start one. The sheet names
  its jobs too.
- More than 3 coordinators are folded, but none that needs you or has a job at work.
- **Arrange them** with "..." at the end of a row, by hover or Tab, and always there on a phone, where it opens a sheet: Pin,
  Move up and Move down, New section, Move to a section and Take out of it. A bot that is there for a while only has no place in an
  order, and so no Move up and Move down. "Whole page" there opens the bot in the Bots app.
  With a mouse, drag a bot beside another or onto the name of a section. With the focus on a bot, Alt+Up and Alt+Down move it
  inside its list; both keys can be changed in Pi.
- **A section** has a name of yours, and "..." beside it to rename or remove it. Removing one deletes no bot: they go back to the
  others, a project's bot to its project's line. A press on its name folds it; a bot in it that needs you or has a job at work stays there to see until that
  is over.
- Outside pins and sections the coordinators you moved come first, in your order, and the others follow by name.

The arrangement is yours alone, on all your devices; nobody else's rail changes. It keeps only which bot is where, by id, and the
names of your sections: a bot you may no longer open, or that is archived, is not shown, and is back at its place once you can
open it again.

You see there what you may open, no more: a job in a project you aren't in isn't there, nor in the count. The collapsed rail
shows no bots, as it shows no pins and projects.

### Beside the chat

In a session a coordinator took on, and in every session of a project with a bot, a button with its face and name opens it
beside the chat. On a phone it is a tab of the session. While that view is in sight, the button is gone.

- A coordinator's session shows what needs you, its own jobs at work and those closed in the last 24 hours, its memory, what
  it knows about you, who it is, its other jobs and its looks. In a project, the project's bot is folded below.
- A project's session shows the project's bot: its page, and whether this session has a role; an Editor can give it one there.
- Any other session has no button.

You see and change there what you may on the Bots pages, no more. Making or listing coordinators is on the Bots page alone.

### Voice

Bots does no speech any more: no microphone, no Talk live, nothing read aloud. The plugin
[Voice](https://github.com/minhtri2710/voice-roam) does it, in every session, a coordinator's and the sheet's among them.

If you used speech in Bots, install Voice and press "Take over from Bots" in its settings; **until then nobody does speech.** It
copies which places had listening and speaking on, in which language, and whether Hex was chosen. Bots keeps these as they were
and shows them nowhere; it tells them to an Admin of this Pi alone, Private places among them.

### What it knows about you

Coordinators share one memory about you, over all projects: your preferences, lessons and facts about you. You alone see it
here, in the door's sheet and beside a coordinator's chat; owners of this Pi don't. You edit, clear and undo it like a bot's
memory. An agent adds to it with `beowulf__bots__coordinator__remember_person`, only in a run your own messages started, and
each change shows with an Undo, there and as a line in the chat that only you see.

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
- **Where it goes**: what the coordinator reads goes to its model provider and stays in that conversation, also in the summary
  that a compaction makes of it. Dream Mode leaves the session out. What its agent then writes, a question or a job, can repeat an
  event. The brief's own entry is read by no agent.
- **What it asks shows in its own chat alone**, its subagents' requests too. "Needs you", the sheet that opens over the page, the
  rail, the door, the view beside the chat and the daily brief say only that something waits for you, with a link to the session;
  you answer there. The same where Bots can't tell whether it read the calendar. A list or a form that is open when the session
  comes under this rule loses the words as well. An answer you were writing there stays to be copied until you close the sheet, and
  can't be sent from it. One that was on its way goes on, and the sheet says that it was sent, or to look in the session before you
  answer again. The same for a Decline or Dismiss, in words of its own: what you
  wrote is not sent with it. A choice
  you had only picked is dropped, and the sheet says so. Only a brief that stands in that session itself names what it asks. Pi's own
  Inbox is not Bots' and still shows the request whole.
- **What it says in a job** stays there too: a job's row shows no last answer, report, earlier report, error or branch of a session under
  this rule or the lighter one below. In place of the report it has one sentence, which leads to the session: read it there before
  you accept. Accept can still be pressed, as the row can't tell whether you read it. A job that a session which read the calendar
  asked for is treated this way too: its goal brings the lighter rule along, whether or not you allowed the report. A role or
  character it proposes stands on the request alone.
- **A job it asks for** shows its title, goal and "done when" on the request to open it, in the Inbox of those who may answer, and
  in the session's own conversation. Until one of them allows it, every other place says "A job nobody has said yes to": the rail,
  the door, the view beside the chat, the Bots page, the brief, and what other agents read of jobs and waits. That stays so for a
  job that was declined, expired or dropped before a yes, once the session is deleted, and where Bots can't tell whether it read
  the calendar. A list that is open when the session comes under this rule follows.
  After a yes everyone who can open the project sees these words in those places, and the job's session is named after the title.
  The request says so. Where jobs are always allowed, such a session's job still waits for a yes; only a job of a session without
  this rule opens, and shows, at once.
- **A job dropped before a yes** leaves its request in the Inbox, with these words for those who may answer it, until someone
  answers it. A yes no longer opens the job.
- **A notice carries none of it**, also with **Show details** on: where a session under this rule or the lighter one below asks,
  answers, or asked for, worked on or closed the job it is about, the notice says only that something waits and links there. It
  names no session, question or job, whoever wrote them, also once that session is deleted. The same where Bots can't tell. The
  **Reminder** and the list of what a coordinator waits for keep to this too.
- **What an event says is nobody's word**, since anyone can send an invitation. So there is one rule for whatever lasts: once a
  session has read the calendar, its agent and its subagents ask a person each time before they remember something, in their own
  memory or in the one about you, pause or resume a bot, open or close a job, report on one, or propose a role or character. This
  holds also where jobs are on or always allowed, when you asked for it yourself, and whatever you write later. The request says
  that the session read the calendar, and shows the exact text to be remembered or names the job.
- **Names** show in every list, Pi's own too. So once a session has read the calendar, each rename by its agent or a subagent, of the
  session, a place or a thing, waits for a yes. The new name shows on that request alone. The lighter rule below holds
  renames too, and the making of a session or a project: Pi asks for a name each time, so each one waits. Left open: a name from
  before stays, one you allow shows everywhere, and under the lighter rule an agent still makes other things with a title by
  itself, such as a document, a board or a widget. Your own renames, and the name Pi makes from your first message, never wait.
- **For how long**: until the session is deleted, since the events stay in its conversation. Letting the session go, another
  coordinator, Remove, a handoff, a compaction or a restart change nothing about it. A session let go still asks before every call
  listed under Safe, `bash` among them, and before `edit` and `write`. The request says so. For ordinary work start a new
  session.
- **Deleting a session** ends the rule for its conversation. Whoever is given words it left in a job, as who asked for it, worked
  on it or closed it, still gets the rule, for as long as the job is kept. So does a session woken by a wait it asked for. The words
  of a role or character it proposed stay withheld too. Once no job, no wait and no proposal needs it, Bots forgets that the
  deleted session had the rule.
- **Its words carry the rule on.** A session that reads what such a session answered, by Agent to agent, or a job's last answer in
  place of a report, gets the same rule for good, before it is given the text.
- **A text you allowed carries a lighter one**: a job's goal, a message to another session, a job's report. The request shows it
  whole, with hidden characters written out, and says that words of other people may be in it. Whoever gets it works on by itself,
  with `bash`, `edit` and `write`, and reports, but asks before it remembers something, renames anything, makes a session or a
  project, pauses a bot, opens or closes a job or proposes a role or character. Whatever call it has to ask for, the request says
  that it read the calendar or words of a session that has. What it passes on carries the lighter rule too. A yes to the text allows no push, publish,
  deploy, merge or delete that the job's goal doesn't name.
- **A proposed role or character you apply carries no rule on.** So the request to apply it says first that its session read the
  calendar or words of a session that has, or that Bots couldn't read whether it did.
- **What stays open**: if somebody's event gets into a text and you allow it without noticing, the receiver can act on it with
  `bash`. Your reading is the only lock there. And only words that go through Agent to agent and through jobs carry a rule: what an
  agent leaves in a file, a commit, a document, a board, a widget or a session's name carries none, nor does what you allowed into a memory, a role or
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

- A pause and "Stop all work" skip only what the Schedule plugin sends, and only where it alone started the run. A run already at
  work goes on, and a schedule that comes in together with a person's message, or into a run at work, is answered with it. A
  reminder that comes only once is lost when it is skipped, and a skipped time counts toward `maxIterations`. In a very full chat
  Pi may ask a model to shorten it before the run is ended. What other plugins send isn't held, nor are schedules in sessions
  without a bot or coordinator. If Pi ends in the moment a run is skipped, a message that waited behind it stays in the queue
  until the next one comes.
- Messages to a paused bot are not held back: a plugin can't stop Agent to agent's messages from arriving.
- A coordinator's session sees the names, bots, memories and sessions of every project below the coordinator's place, also
  for people in that session who can't open those projects; the looks' news and questions come there too. What is Private, or
  inside a Private place, never shows. Give a coordinator only to a session whose people may know this.
- The role of a Private session is told to that session alone, and on the page to people who can open it. So is that it took a
  coordinator on, and only they can let it go or remove its role. In what others read of memories, dreams, jobs and proposals its
  id is left out; that an agent wrote an entry, and how many sessions a dream read, stays.
- The gate guards against mistakes and careless agents. It doesn't stop an agent with a shell that sets out to get round it, since
  Pi trusts every program of the owner's system account.
- What a person allows runs as it is: a `bash` command can change files.
- A plugin that puts its own code in a tool's place can do something else with an allowed call than the card shows, and this
  plugin can't notice it where that code runs closer to the tool than its own check. The card of such a call has no sentence,
  and when the code comes only after the card was shown, the call is refused.
- The gate goes by the id a plugin declares. A plugin made to deceive can take the id of one that isn't installed, or withdraw
  its own tools while the gate looks; such a plugin can run its own code without tools anyway. When the server fails at this
  check, the call is refused, not let pass.
- A plugin whose hook comes after this one's can change a call that passed without a question before it runs. Only the reading
  of a session's inbox, a message to a job's session, a command that only reads and a look at the web are checked for that; what a person allowed always is.
- A question to the web or an address can carry out what doesn't look like a secret: the gate knows the forms of keys, passwords and the like, and
  nothing of what is confidential. Reading an address can also set something off where a site acts on a mere visit; only the plainest
  names of such addresses ask. Whether a name leads to a private address only Web search looks up, as it reads.
- Whether a path may hide a secret goes by names alone, and is checked just before the command runs: who may write there can put a
  link in its place in between. A folder's `.git` can name a repository elsewhere, whose commits `git log` then shows. `ls` and `wc` tell names, sizes and counts; the `read` tool, which passes as before, shows any file.
- Which `git`, `gh` or `ls` runs is the shell's to say: a program of that name earlier in its `PATH` runs instead.
- In a run that no person started, an agent can overwrite a document of the session itself, and documents keep no versions; what
  people put on its boards it can change or move. Its subagents cost what their model costs.
- An allowed call goes to the id on the card. What has that id can be renamed or moved between the yes and the run.
- An agent that may move things in both places can move a session's Orchestrator plan out, have it rewritten elsewhere and move it
  back; your approval then still counts as your start, as if the plan were the one your own run wrote.
- The gate is this plugin's: while the plugin is off, or failed to load, nothing is held. A session let go by its coordinator
  is a session like any other again; a call that waited then still waits.
- What a coordinator's agent says of you in its answers, and what it writes when it remembers something, is part of that
  conversation: somebody you let into the session later can read it. Dream Mode leaves that session out, but reads what the
  agent sends elsewhere, such as a job's text in a project's session.
- Where a repository in a project's folder lies is checked just before `look_at` reads it. Who may write there can put a link in its
  place in between. The repository that the project's own folder is in is taken as it is, wherever its git data lie
  and also where its working tree is a folder around the project's.
- A repository's own data can still name files elsewhere that git reads as settings (`include.path`), as names to ignore
  (`core.excludesFile`) or as its list of branches (a reftable's `tables.list`). None of them is shown, but what git answers can
  confirm a guess at what such a file holds.
- `look_at` gives no status and no diff of a repository where a tracked folder was replaced by a link that leads out of it, until that is
  staged, and none where the configuration puts the working tree in another folder that isn't around the project's; log and show work.
- `look_at` runs no filter, so files that one changes on the way, such as those of Git LFS, can show as changed when they aren't.
- What was committed in a worktree can be read in the repository that it shares, also where the worktree's folder is a Private
  project's. A Private project that is archived no longer keeps `look_at` out of its folder, when that lies in the folder of a
  project the coordinator sees.
- `look_at` finds pull requests, runs and checks only for a repository on github.com, and `log`, `diff` and `show` don't go into
  submodules.
- Removing or clearing entries keeps their text under Changes, so that you can undo it; it goes as newer changes push it out, or
  at once with "Forget for good".
- "Forget for good" takes a text out of the memory's changes only. The chat it came from, what other sessions' agents wrote after
  reading it, and backups of Pi made before still have it, and an entry worded differently stays. The database may keep the bytes
  on the disk until it writes over them. A dream that began before is dropped with its answer, but a later dream that reads the
  chat for the first time can remember the text again.
- A version before last days opens a memory that has them, but knows none: there an entry that has ended goes to its model again
  and looks like any other. Its last day is kept, and counts again back in this version. If an undo there puts an old state of an
  entry beside the one changed since, only the changed one is kept back in this version; the other's text stays under Changes for
  as long as that change is kept.
- `read` opens any file the session's machine lets it read, without asking.
- When a memory or a role changes, the prompt of all the project's sessions changes: each one's next turn is not read from
  the provider's cache, so it costs more.
- Of the agents, only those of a session that took a coordinator on change its memory.
- A session has one role and one coordinator at most. A memory holds 24,000 characters and its last 50 changes,
  fewer when they are large (200,000 characters together); an older change can't be undone. An
  undo that would make the memory larger than that is refused: shorten the memory, then undo.
- Tags and line ends in names, roles and memory are changed for the agents (`<` reads `&lt;`), so that no text can pass for
  another part of the prompt; an entry an agent sends back as it read it stays as it was. It still is text agents read: what
  an agent wrote into a memory reaches the whole project.

**Jobs**

- On the Bots pages somebody who sees neither a coordinator's place nor the session that asked reads "A coordinator" in
  place of its name. The request to approve a job alone names it, so that the project's Editors know who asks. Pi itself
  still lets everyone in a project open what stands above it, a coordinator with its character and memory too.
- Nothing limits how many jobs are open in a project or for a coordinator, or how many it opens in a day; each costs what its
  session costs.
- That jobs of one project keep out of each other's way is up to their agents: nothing holds two of them off the same file. They
  can't message each other where [Agent to agent](#what-to-open-so-that-sessions-can-message-each-other) is off or cut apart,
  and Pi's list of sessions doesn't say which project one is in: an agent goes by its name, or asks.
- A job that a version with a limit approved but didn't open, "Too many jobs were open", opens by itself after the update, unless
  it was closed. While the bot or the coordinator is paused or jobs are off, it waits. Go back to such a version, and it keeps to
  its limit again, by the number set there before; jobs that are open stay so.
- An older version knows nothing of what is [allowed in advance](#allowed-in-advance): there no job is told of it, and one that no
  person asked for waits for a yes. Back in this version the switches stand as you left them. Change who may open jobs there, and
  they aren't switched off: look at them when you return.
- The rules a job's session gets (its own worktree, no push, no deploy, what is allowed in advance) are instructions to its agent, not a wall: the session
  has `bash`. What it can really do is what the project's settings and the machine allow.
- Jobs approved before 0.6.0 count as not approved when they are opened or tried again after the update: who approved them
  wasn't kept. A session that got its goal before keeps the old wording in its history.
- A report is the word of the job's agent. Nothing checks its evidence but the coordinator or you.
- Once a job is approved, its session is open to everyone in the project, like any session made there.
- If a job is dropped before it was approved, or a proposal replaced, while its request is still open, the request stays in the
  Inbox: a plugin can't take one back that no session at work raised. Approving it then does nothing. So does what a job at work
  asked before this version, or while the agents of its session had less than Participant there,
  or where of several owners of Pi only some have a role of their own there and no other Editor can be asked: the form says that it is over, and
  declining it takes it out.
- A job whose session is archived, deleted or made Private is closed as dropped. The coordinator learns only that it can't be
  seen any more.
- A coordinator's agent reads the report of an accepted job as long as it may read the job's session. After that its list says
  that the report is no longer open to it. The session of an accepted job is archived, and Pi tells no plugin whether an
  archived session is Private: so the report stays open only while the session stays archived as Bots did it. Where you archived
  it yourself, before Bots did or again after you restored it, or where 0.6.0 or an older version archived it, it is closed to
  the agent, though not to people who can open the session. One gap is left: if you make the session Private in the moment Bots
  archives it, and in that same moment the server ends or Bots is loaded anew, the report can stay open to the agent.
- You can go back to 0.6.0 on the same data: it has all jobs, and what came after it is kept for your return, but it knows
  nothing of "Stop all work". While that is on, your coordinators and bots simply run again there, except those you paused
  yourself, and a coordinator is told of its stopped jobs. Stopped jobs stay stopped. To keep the bots still, pause each one
  there. Back in this version the stop holds again until you press Go on: the bots are paused, and a job opened under
  0.6.0 that is at work by then goes on, and the sheet names it. One that is only just being opened isn't opened.
- Back under 0.6.0 on data this version has used, a coordinator can make no call that needs a yes: a new one is blocked and
  nobody is asked, and one that waited can be neither allowed nor declined there. It still waits when you return.
- Back under 0.7.0 on the same data, waits and the reminder rest: nothing is checked, told or reminded there. Back in this version
  they count again, and a wait whose deadline passed meanwhile is told then.
- Back in a version before schedules were skipped, they run also while work is paused. A skipped prompt stays hidden from the
  model there, and the chat has an empty message from "Someone" in place of the line.
- Back under 0.8.0, 0.8.1 or 0.9.0 on the same data, the calendar rests, and **its rule doesn't hold there**: a session that read
  it remembers and pauses without asking, what it passes on there carries no rule, also not later, and notices and reminders may
  name it. Back in this version the link and the rule of each session that had it are there again.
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
- Stop and Drop end agents and the commands they wait for, not a terminal or a program left running in the background. Pi tells
  no plugin of such a program, so every dropped job that was at work says that one may still run. A Drop also takes
  out of the line there what a plugin sent, such as a schedule's reminder; after a Stop that waits for the next run. An
  answer that still waited there, to Pi's own question or to a decision card of Inbox, is taken out too: it stays on the card, in
  the session and under History in the Inbox, but the agent doesn't get it, and nothing says so. Write it again if you go on there. A schedule that comes later starts the session again, until it is archived. One
  try takes up to 5 seconds, and other jobs wait for it; after a minute it is tried once a minute.
- "Stop all work" can't see programs an agent left running in the background, and says so. It looks for terminals only in the
  sessions of jobs and coordinators, and only on machines that answer. A bot or coordinator made after it was pressed isn't
  paused, and neither is a session that has nothing to do with a job or a coordinator. A job that waits for approval stays
  open: approved before Go on, it fails as paused, but if Go on follows within moments of the approval, it may run.
- If the server dies between the press and its look at the jobs, they are told apart by time: a job opened up to 60 seconds
  after the press is stopped too, also one opened under an older version.
- A job closed because its session was made Private or moved is not stopped: its agents go on there, and the job says so. Whoever
  took the session away can stop them in it. "Stop all work" names such a session while an agent works there.
- The session of a dropped job is archived although a program in the background may still run there, since Bots can't see one.
  A job that an older version dropped keeps its session.
- What a person did in a job's session after the job had ended is not seen, and a Drop archives it, when it was only a review
  comment in Changes, the approval of a single call, or a message that Pi's own Stop gave back to them unsent.
- Go back to a version that doesn't archive dropped jobs' sessions yet while such a session still waits for it, and that
  version archives it once it rests, also where a person wrote.
- A page shows all open and at most 20 closed jobs.
- Coordinators can't give jobs to coordinators, a job's session opens none, and no job goes to a session that is there already.
- The reason given for a proposal is shown to the project's people, also when its agent wrote it in a Private session.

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

**Daily brief**

- It is a note in the session, not an answer: the coordinator's agent doesn't read it, and the session doesn't show as unread.
- Finished means accepted. A job that was dropped isn't in it.
- Each part shows its first lines and how many more there are.
- The words of a look about something of a kind the brief doesn't know stay in English.
- Another owner's change of the time or language of a brief that is on keeps it with who turned it on.

**Waits and the reminder**

- Only github.com, asked of `gh` as whoever is signed in there on the project's machine. A check that fails shows on the page
  with the reason and is tried less often, at least about once an hour. If it still fails at the deadline, the coordinator is told so.
- What happens is normally told within about 5 minutes, later after failed checks or while slow ones hold it up. A pull request that was closed and opened again
  between two checks is missed. A run that is started again after it finished counts as finished.
- A project's bot that is paused holds back a message put together before with news of other projects too.
- The reminder shows where Pi is open. It sends nothing to a phone or a closed browser.
- The reminder's number a day is counted for itself: reminders use up no wakes, and wakes no reminders.

**The app**

- The coding rail's rows of sessions show no role and no bot's face: the public API lets a plugin add no mark to a row there.
  The bots have rows of their own above them.
- A guest of one project sees that project only.
- If the connection breaks after Pi made a new coordinator or its session and before the page heard of it, the next press makes
  a second one: Pi lets a page give no key that tells the two presses are one. Delete the one you don't want.
- If another request arrives while you press a button on a question or a held call, the press may not count: press again.
- Arranging bots on two devices in the same moment keeps the later change alone.
- After a return to Bots 0.6.0 the star, flower, heart and leaf shapes show as the round one there, and the rail is in its old
  order, as that version knows neither. Both are kept and are back with the newer Bots, except the shape of a bot whose look was
  given another shape in between. It doesn't know "Stop all work" either: what that paused is no longer paused there. Versions
  before 0.6.0 can't open the jobs that 0.6.0 or a newer one stored.

**Notices**

- If a push service refuses a notice that another of your devices got, that device alone is tried again: 8 times in all, 30
  seconds after the first and then twice as long each time, and only while the matter still waits unseen. A restart of Pi
  ends these tries. What no device got is tried on, at least once an hour.
- Where Bots can't tell whether an answer was read, it counts as unread: a notice too many rather than one too few.
- A notice may come twice when Pi crashes or restarts between sending it and noting that; the second replaces the first on
  the device.
- A notice on its way isn't taken back: a device that was offline can show one, up to 12 hours later but not in the quiet hours,
  for what was answered meanwhile.
- Safari on a page opened at localhost sends Apple no address to reach you at, which Apple may refuse; open Pi at its https
  address there.
- An answer counts as seen by anyone who opened its session since, also in the coordinator's sheet.
- Back in the version before "Every question that waits for me", the notices of other sessions already sent count toward the
  most a day of Bots and its coordinators, for up to 24 hours.

**Dream Mode and archiving**

- A dream uses tokens on its own. The limit in the settings is on what it reads; the memory, the instructions and up to
  16,000 tokens of answer come on top. It reads 8 sessions a run at most, the others next time.
- A model you pick is called in one session named Dream, for every bot. Bots makes it in Pi when the first dream needs it, keeps
  it, takes it back out of the archive, and makes another only after it was deleted. It is Private: owners and other Admins of
  Pi can open it, and see an empty chat and the tokens used. What was read and what the model answered never gets there. Its folder is an
  empty one of its own. Dreams don't read it, Bots doesn't archive it and no coordinator can take it on, also after you wrote in it. If you moved it
  to a project, the next dream takes it back to Pi. Where you archived that whole project with it inside, another is made.
- Where the model is gone, only a project has it, its provider isn't signed in, or a project may not use that provider, the run ends with an error and
  nothing is sent. The same holds for each session: what was said in a project that may not use the model is left out, also of a
  coordinator's dream and without a pick, and so is one where that can't be told. The other sessions are read, and the run says how
  many it left out; where nothing else is new, one run says so and no further ones begin for it. Such a session is read once its
  project may use the model. Bots waits with archiving it as with any other: 5 days at the usual interval, then the page says it wasn't read.
- A run keeps to the model it began to ask. Without a pick the sessions with news that may still use their own model lend it
  in turn, with its thinking level, however expensive those are: the one that was read or lent its own longest ago, or is oldest, comes next. A run reads the sessions that may use that model, and the others get their turn in a later one. To
  spend less, pick a cheap model in the settings; Bots never switches by itself.
- A dream or the check before archiving starts a session's worker. A model call cut off by a restart may be paid twice; its
  changes are made once.
- What looks like a secret is left out of what a dream reads and writes, also of old entries and of the names of the bot and its
  sessions. It goes by the same list as the check on what is written into a memory, and has the same gaps; beyond it there is only
  the instruction to the model not to keep secrets.
- That list is a net, not a guarantee: it knows forms and the words beside a value, in English and Vietnamese. In our tests it
  missed: a password with no such word before it ("admin/...", "ann / ... is the login", `ann:...@h.com`), or in the next sentence;
  one that is itself a word such sentences often have there ("the password is temporary", "the password is default"); after "pass"
  alone, four or five digits or a word with digits ("pass 4821", "pass hunter22"), and digits before a word like "users" or "rows";
  after every short word for a password, also with a colon, digits before a currency or another short counted word ("mk email:
  24681012 đồng", "wifi pass 24681012 k", "pass laptop: 24681012 events"), and before "đồng ý" ("mk két: 24681012 đồng ý nhé");
  a year from 2020 to 2039 right after "mk" ("mk 2026"), which is mostly marketing's; what a password is for and then the password without a colon, after "pass" ("pass for the tablet 24681012") and, for one of small
  letters and digits, after "mk" or "mật khẩu" too ("mk két hunter22"); digits, or small letters and digits, after "pass", what it
  is for and "=" ("pass laptop=24681012"); a plain word where the text says what it is for ("mk email: sunflower") or who has it
  ("Password: sunflower has it"), and a password on the line after that ("Password: Lan has it", then the password);
  a sign-in pair whose password is a plain word ("Login for staging: ann / sunshine") or stands after a dash or only a space;
  one that looks like a path or a variable (`MY_PASS_2024`), stands in brackets with "my" or "your", has a bracket right behind it
  ("password: ...("), or is said to be for a password manager; the word itself misspelt, spaced out, in tags or in another language
  ("p4ssword", "Passwort"); a PIN in words, or with only a place or a device beside it ("Garage: 4821",
  "phone unlock is 4821"); a key that begins with "SK-" in capitals or is spaced out, a license key, and a key of plain letters shorter than 24
  ("Cookie secret: ..."); a card number with letters
  right before it, or one whose check digit is wrong; an IBAN; a PuTTY key file; and a secret in the path of a link.
- In doubt it refuses, since a refused text can be written again without the value. In our tests it also refused these harmless ones:
  "Pin: 2600", "PIN 5432 is used", "The confirmation code for booking is ..." with a number, "Pass: node26", "Pass 200000 as the limit", "Pass this to the runner: node26",
  "Pass threshold for e2e: 1200", settings and amounts in that form ("pw timeout: 30000", "pw tests: chrome130",
  "mk ngân sách: 50000000"), "Wifi in the office: WPA2 / WPA3", "MK: Mekong2",
  "Mã cổng 8080 là của web", "Kubernetes secret: shop-prod-tls-2026", "The password is Ann's job" and other sentences that go on
  after "password is" with a word it doesn't know, "Sign in with GitHub and Google2FA", order and tracking numbers that are also valid
  card numbers, links with `key=`, `auth=` or `token=` and a value, and "Bearer" or "key" before a long word with digits.
- A secret that an agent tried to keep still stands in its session, as the call it made.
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

## Develop

`npm ci`, `npm run link`, then `npm run check` and `npm test`. `merge/test/lane.test.ts` runs only where `LANE_ROAM` names a checkout of lane-roam. The page tests need a Chromium (`CHROMIUM_BIN`, an installed
Chrome or Chromium, or Playwright's) and fail without one. The tests of the whole app in a browser are run by themselves; the
heads of `brief/test/browser.test.ts`, `chat/test/browser.test.ts`, `door/test/browser.test.ts`, `notices/test/browser.test.ts`,
`side/test/browser.test.ts`, `stopall/test/browser.test.ts`, `view/test/memory-browser.test.ts` and
`waits/test/browser.test.ts` say how.
