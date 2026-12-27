// What the bots in the coding app's rail say.
import type { CatalogShape, Translator } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

const en = {
	coordinators: "Coordinators",
	bots: "Bots of projects",
	needs: "Needs you",
	needsFor: (what: string) => `Needs you: ${what}`,
	workingOn: (what: string) => `Working on ${what}`,
	working: "Working",
	stopping: (job: string) => `Stopping ${job}`,
	opening: (job: string) => `Opening ${job}`,
	waits: (job: string) => `Waits for a person: ${job}`,
	atWork: (n: number) => (n === 1 ? "1 job at work" : `${n} jobs at work`),
	jobsStopping: (n: number) => (n === 1 ? "1 job stopping" : `${n} jobs stopping`),
	paused: "Paused",
	lastDone: (job: string) => `Last done: ${job}`,
	openPage: (name: string) => `Open the page of ${name}`,
	workingFor: (name: string) => `Working for ${name}`,
	more: (n: string) => `${n} more ${n === "1" ? "bot" : "bots"}`,
	moreJobs: (n: number) => (n === 1 ? "1 more job" : `${n} more jobs`),
	load: "Show more bots",
	less: "Show fewer bots",

	pinned: "Pinned",
	others: "Other bots",
	actions: (name: string) => `Arrange ${name}`,
	pin: "Pin",
	unpin: "Unpin",
	up: "Move up",
	down: "Move down",
	keyUp: "Move the focused bot up in the sidebar",
	keyDown: "Move the focused bot down in the sidebar",
	moveTo: (section: string) => `Move to ${section}`,
	takeOut: (section: string) => `Take out of ${section}`,
	newSection: "New section…",
	firstName: "New section",
	sectionLine: "Section",
	renameSection: "Rename",
	removeSection: "Remove section",
	removeTitle: (section: string) => `Remove ${section}?`,
	removeText: "Its bots go back to the others. No bot is deleted.",
	place: (at: number, of: number) => `, ${at} of ${of}`,
	movedTo: (name: string, group: string, place: string) => `${name}: ${group}${place}`,
};

export const messages = botsPlugin.messages<typeof en, "rail">({ en }, "rail");
export type Words = Translator<"beowulf.bots.rail", CatalogShape<typeof en>>;
