import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	appView,
	command,
	GroupIcon,
	pageHold,
	requestForm,
	SmartToyIcon,
	thingPage,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { entryRenderer, SessionParts, sidePart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { BriefEntry } from "./brief/contract.ts";
import { BriefEntryView } from "./brief/view.tsx";
import { messages as calendarMessages } from "./calendar/messages.ts";
import { GreetingEntry } from "./chat/contract.ts";
import { GreetingView } from "./chat/greeting.tsx";
import { messages as chatMessages } from "./chat/messages.ts";
import {
	BotKind,
	BotsApp,
	CoordinatorKind,
	JobRequest,
	LeaveRequest,
	messages,
	ProfileRequest,
	QuestionRequest,
	QuietRequest,
	SettingsKind,
} from "./contract.ts";
import { Door, OpenDoor } from "./door/door.tsx";
import { messages as doorMessages, vietnamese as doorVietnamese } from "./door/messages.ts";
import { CallRequest } from "./gate/contract.ts";
import { messages as gateMessages } from "./gate/messages.ts";
import { messages as jobsMessages } from "./jobs/messages.ts";
import { AskDescription, AskForm } from "./looks/ask.tsx";
import { PersonRequest } from "./looks/contract.ts";
import { messages as looksMessages } from "./looks/messages.ts";
import { vietnamese as sharedVietnamese } from "./messages.ts";
import { NoticesHold } from "./notices/hold.tsx";
import { messages as noticesMessages, vietnamese as noticesVietnamese } from "./notices/messages.ts";
import { botsPlugin } from "./plugin.ts";
import { MoveDown, MoveUp } from "./rail/arranging.tsx";
import { messages as railMessages } from "./rail/messages.ts";
import { BotsRail } from "./rail/rail.tsx";
import { PROJECT_ROWS } from "./rail/tree.tsx";
import { messages as remindMessages } from "./remind/messages.ts";
import { messages as sideMessages } from "./side/messages.ts";
import { BotSide, BotSideView, HeaderButton, SideName, sideRoute, TitleButton } from "./side/side.tsx";
import { SkippedEntry } from "./stopall/contract.ts";
import { messages as stopMessages } from "./stopall/messages.ts";
import { SkippedView } from "./stopall/skipped.tsx";
import { UpdateRequest } from "./updates/contract.ts";
import { messages as updatesMessages } from "./updates/messages.ts";
import { UpdateAskForm } from "./updates/view.tsx";
import { BotsAppView, botsRoute } from "./view/app.tsx";
import { BotSettings, CoordinatorSettings } from "./view/bot.tsx";
import { BOT_READ, COORDINATOR_READ } from "./view/data.ts";
import { vietnamese, messages as viewMessages } from "./view/messages.ts";
import { QuestionDescription, QuestionForm } from "./view/questions.tsx";
import { QuietDescription, QuietForm } from "./view/quiet.tsx";
import { RAIL_ACTIONS } from "./view/rail.tsx";
import { REMEMBER_TOOLS, rememberCard } from "./view/remembered.tsx";
import { messages as rememberedMessages } from "./view/remembered-messages.ts";
import {
	CallDescription,
	CallForm,
	JobDescription,
	JobForm,
	LeaveDescription,
	LeaveForm,
	ProfileDescription,
	ProfileForm,
} from "./view/requests.tsx";
import { SeesFailures } from "./view/seen.tsx";
import { MakeSettings, SETTINGS_READ, Settings } from "./view/settings.tsx";
import { ofBots, StrayClicks } from "./view/stray.tsx";
import { elsewhere, VoiceElsewhere } from "./voice/aside.ts";
import { messages as voiceMessages } from "./voice/messages.ts";
import { messages as waitsMessages } from "./waits/messages.ts";

export default defineFacet((host, self) => {
	host.serve(VoiceElsewhere, { compose: elsewhere });
	// A plugin adds its translations in one call.
	const parts = [
		...[messages, viewMessages, doorMessages, looksMessages, voiceMessages, sideMessages, railMessages],
		...[
			calendarMessages,
			noticesMessages,
			stopMessages,
			gateMessages,
			waitsMessages,
			remindMessages,
			chatMessages,
			updatesMessages,
		],
		...[jobsMessages, rememberedMessages],
	];
	self.contribute(Translations, [
		...parts.flatMap(({ translations }) => translations),
		vietnamese,
		doorVietnamese,
		noticesVietnamese,
		sharedVietnamese,
	]);
	appView(self, {
		id: BotsApp,
		title: viewMessages.message("bots"),
		icon: SmartToyIcon,
		component: ofBots(BotsAppView),
		route: botsRoute,
	});
	self.contribute(CodingRailSections, [
		// Below the pins, above the places.
		{ slot: "body", part: botsPlugin.id("rail"), order: 20, component: ofBots(BotsRail) },
	]);
	self.contribute(CodingRailRows, [PROJECT_ROWS]);
	self.contribute(CodingRailActions, RAIL_ACTIONS);
	// A row listens for them itself: they mean the bot that has the focus.
	command(self, MoveUp);
	command(self, MoveDown);
	requestForm(self, JobRequest, ofBots(JobForm), { icon: SmartToyIcon, description: JobDescription });
	requestForm(self, LeaveRequest, ofBots(LeaveForm), { icon: SmartToyIcon, description: LeaveDescription });
	requestForm(self, QuestionRequest, ofBots(QuestionForm), {
		icon: SmartToyIcon,
		description: QuestionDescription,
		keepDraft: true,
	});
	requestForm(self, QuietRequest, ofBots(QuietForm), { icon: SmartToyIcon, description: QuietDescription });
	requestForm(self, ProfileRequest, ofBots(ProfileForm), { icon: SmartToyIcon, description: ProfileDescription });
	requestForm(self, PersonRequest, ofBots(AskForm), {
		icon: SmartToyIcon,
		description: AskDescription,
		keepDraft: true,
	});
	requestForm(self, UpdateRequest, ofBots(UpdateAskForm), {
		icon: SmartToyIcon,
		description: AskDescription,
		keepDraft: true,
	});
	requestForm(self, CallRequest, ofBots(CallForm), { icon: SmartToyIcon, description: CallDescription });
	entryRenderer(self, BriefEntry, ofBots(BriefEntryView));
	entryRenderer(self, GreetingEntry, ofBots(GreetingView));
	entryRenderer(self, SkippedEntry, ofBots(SkippedView));
	for (const tool of REMEMBER_TOOLS) toolCard(self, tool, rememberCard);
	pageHold(self, ofBots(Door));
	pageHold(self, ofBots(NoticesHold));
	pageHold(self, ofBots(SeesFailures));
	pageHold(self, StrayClicks);
	command(self, OpenDoor);
	self.contribute(SessionParts, [
		{ slot: "header", part: botsPlugin.id("open-side"), component: ofBots(HeaderButton) },
		sidePart({
			token: BotSide,
			title: sideMessages.message("title"),
			icon: SmartToyIcon,
			component: ofBots(BotSideView),
			route: sideRoute,
			// The "+" menu would offer it in every session, also where no bot belongs to it.
			opens: "open",
			tabName: SideName,
			commands: ofBots(TitleButton),
		}),
	]);
	// Without a view of its own a thing isn't in the rail's own list, where it would stand twice; its link opens its settings.
	thingPage(self, BotKind, {
		title: messages.message("bot"),
		icon: SmartToyIcon,
		views: [],
		settings: { component: ofBots(BotSettings), read: BOT_READ },
	});
	thingPage(self, CoordinatorKind, {
		title: messages.message("coordinator"),
		icon: GroupIcon,
		views: [],
		settings: { component: ofBots(CoordinatorSettings), read: COORDINATOR_READ },
	});
	thingPage(self, SettingsKind, {
		title: messages.message("settings"),
		icon: SmartToyIcon,
		views: [],
		configuration: true,
		make: { component: ofBots(MakeSettings) },
		settings: { component: ofBots(Settings), read: SETTINGS_READ },
	});
});
