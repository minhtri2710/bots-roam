# Open points

Faults and limits that were known when work paused on 2026-12-31, and that nobody has mended. The README names the limits a person should know when using Bots; this page is for who goes on building. **Seen** means it happened in a trial, **read** that it follows from the code only.

## Bots

- **Bot's chat while the Inbox is opening** can choose the last chat before a request or its session's project is known. Waiting for every lookup could leave the menu waiting forever where a session is unavailable. Decide when a lookup is final (`rail/rail.tsx`, `PlaceOf` and `useLead`). (read)
- **Working sessions**: on a failed list as well as an unavailable one, the rail reads each open project separately. The failure alone doesn't say the reader is a guest. Check the cost and what should still be shown on failure before narrowing the retry (`rail/rail.tsx`, `isGuest`). (read)

- **The order under "Needs you"** isn't finished: [stuck jobs first](stuck-first.md).
- **The bot's face after the arrow on a touch screen** leans on how Pi 1.12.0 builds a project's line: `data-coding-fold`, the order of the elements in that button, and the columns of the line's grid (`rail/rail.module.css`, under `hover: none`). If Pi changes them, the face can vanish there or the line can shift. Run `rail/test/browser.test.ts` again after every update of Pi, and take the CSS out once Pi has a way of its own to show both. (read)
- **A question closes when the phone turns** or the window narrows. The text is kept, the sheet isn't. A mend would start in `door/door.tsx`. (seen)
- **An answer given on another device** drops the draft on this one without a word. (read)
- **After a Drop** an answer that still waited in line stays on its card, but the agent never gets it, and nothing says so. (seen)
- **A choice of Pi's own question can miss a press** in the moment Pi draws the question anew. The test "answers over the chat what a job waits for" failed now and then for this reason under load. (seen)
- **Stop all work** can take a stopped job off its list in the moment between a late message's end and the run of what others had in line behind it, as it reads the session's row before it asks whether such an end is under way (`stopall/server.ts`, `endJob`). Hundreds of tries didn't hit it. (read)
- **A message a person writes just after Stop all work** to the session of a job it stopped, while a late message is being ended there, joins a run that counts from before the press, and ends with it. The session of a closed job isn't touched. (read)
- **The coordinator's prompt** tells it to ask by a decision card and end its turn, as only then the answer counts as the person's word. Whether models follow that wasn't tried with a real one.

## Plugins beside Bots

These belong to their own repositories and are noted here so that they aren't lost.

- **claude-code-roam:** a `claude` process that survives being killed holds up the login check and Stop (`src/claude-cli.ts`). A mend: stop waiting shortly after the kill, with a limit on processes left over. (seen, with a kill that does nothing)
- **voice-roam:** the first sentence may be skipped after an answer that was broken off (read). After a stop, all text of that run stays silent (read).
- **schedule-roam:** a planned message that a Stop left waiting holds up the later ones (read). For up to ten seconds after a run by hand, "Run now" can give a wrong reason (read).
- **utils-roam:** a restart in the middle of a switch can leave no line about it (read).
- **swarm-roam:** the plan card shows a goal whole, up to 4,000 characters, so on a phone Approve can lie far down; the card of teamwork-roam cuts at 300 (read).
- **swarm-roam and teamwork-roam:** each waiting card costs one read of the server at the end of every run (read).
