// How a page or a worker of the version before last days is served while it is still open. It gets what is in force, without the
// day, which it couldn't tell its agents; and as it names no day in what it writes, every entry keeps the one it has.
import type { Static } from "@earendil-works/pi-roam/v1";
import type { Ask, Entry, EntryV1, Inspected, Memory, MemoryChange, MemoryEditV1 } from "../contract.ts";
import type { LookedAt } from "../gate/contract.ts";
import { inForce } from "./until.ts";

const entry = ({ until: _, ...rest }: Entry): EntryV1 => rest;
const memory = (now: Memory) => ({ rev: now.rev, entries: inForce(now, Date.now()).map(entry) });
const answer = (now: { change: string | null; memory: Memory }) => ({ ...now, memory: memory(now.memory) });
const edit = (old: MemoryEditV1) => old;
/** One that asks for a job without what came since asks for a job without it. */
const openJob = { args: <A>(old: A) => old };

/** One that can't ask for the rest is told that there is some. */
const lookAt = {
	args: <A>(old: A) => old,
	result: ({ next, ...seen }: Static<typeof LookedAt>) =>
		next === undefined ? seen : { ...seen, text: `${seen.text}\n[cut]` },
};

const members = {
	state: { memory },
	methods: {
		changeMemory: { args: edit, result: answer },
		memoryChanges: {
			result: (now: MemoryChange[]) =>
				now.map((one) => ({ ...one, removed: one.removed.map(entry), added: one.added.map(entry) })),
		},
		undoMemory: { result: answer },
	},
};

/** By the version each contract had then. */
export const OLDER_BOT = { 4: members, 5: {} };
export const OLDER_ABOUT = { 2: members };
/** Without since when it waits; the first one names no job either: a page of then has a line for the request and one for the job. */
export const OLDER_ASKS = {
	1: { methods: { open: { result: (now: Ask[]) => now.map(({ job: _, raisedAt: __, ...rest }) => rest) } } },
	2: { methods: { open: { result: (now: Ask[]) => now.map(({ raisedAt: _, ...rest }) => rest) } } },
};
export const OLDER_COORDINATOR = {
	7: {
		...members,
		methods: {
			...members.methods,
			openJob,
			lookAt,
			inspect: {
				result: (now: Inspected) => ({
					...now,
					bot: now.bot && { ...now.bot, memory: now.bot.memory.map(entry) },
				}),
			},
			aboutPerson: { result: (now: Memory | null) => now && memory(now) },
			rememberPerson: { args: <A extends { edit: MemoryEditV1 }>(old: A) => old, result: answer },
		},
	},
	8: { methods: { openJob, lookAt } },
	9: { methods: { lookAt } },
	10: { methods: { lookAt: { args: lookAt.args } } },
};
