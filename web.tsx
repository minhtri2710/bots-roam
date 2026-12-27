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
import { CodingRailActions, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { composerPart, entryRenderer, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { BriefEntry } from "./brief/contract.ts";
import { BriefEntryView } from "./brief/view.tsx";
import { messages as calendarMessages } from "./calendar/messages.ts";
import { BotKind, BotsApp, CoordinatorKind, JobRequest, messages, ProfileRequest, SettingsKind } from "./contract.ts";
import { Door, OpenDoor } from "./door/door.tsx";
import { messages as doorMessages, vietnamese as doorVietnamese } from "./door/messages.ts";
import { CallRequest } from "./gate/contract.ts";
import { messages as gateMessages } from "./gate/messages.ts";
import { AskDescription, AskForm } from "./looks/ask.tsx";
import { PersonRequest } from "./looks/contract.ts";
import { messages as looksMessages } from "./looks/messages.ts";
import { NoticesHold } from "./notices/hold.tsx";
import { messages as noticesMessages } from "./notices/messages.ts";
import { botsPlugin } from "./plugin.ts";
import { MoveDown, MoveUp } from "./rail/arranging.tsx";
import { messages as railMessages } from "./rail/messages.ts";
import { BotsRail } from "./rail/rail.tsx";
import { messages as remindMessages } from "./remind/messages.ts";
import { messages as sideMessages } from "./side/messages.ts";
import { BotSide, BotSideView, ComposerVoice, HeaderButton, SideName, sideRoute, TitleButton } from "./side/side.tsx";
import { messages as stopMessages } from "./stopall/messages.ts";
import { BotsAppView, botsRoute } from "./view/app.tsx";
import { BotPage, CoordinatorPage } from "./view/bot.tsx";
import { BOT_READ, COORDINATOR_READ } from "./view/data.ts";
import { vietnamese, messages as viewMessages } from "./view/messages.ts";
import { BotsButton, RAIL_ACTIONS } from "./view/rail.tsx";
import {
	CallDescription,
	CallForm,
	JobDescription,
	JobForm,
	ProfileDescription,
	ProfileForm,
} from "./view/requests.tsx";
import { MakeSettings, SETTINGS_READ, Settings } from "./view/settings.tsx";
import { messages as voiceMessages } from "./voice/messages.ts";
import { messages as waitsMessages } from "./waits/messages.ts";

export default defineFacet((_host, self) => {
	// A plugin adds its translations in one call.
	const parts = [
		...[messages, viewMessages, doorMessages, looksMessages, voiceMessages, sideMessages, railMessages],
		...[calendarMessages, noticesMessages, stopMessages, gateMessages, waitsMessages, remindMessages],
	];
	self.contribute(Translations, [...parts.flatMap(({ translations }) => translations), vietnamese, doorVietnamese]);
	appView(self, {
		id: BotsApp,
		title: viewMessages.message("bots"),
		icon: SmartToyIcon,
		component: BotsAppView,
		route: botsRoute,
	});
	self.contribute(CodingRailSections, [
		{ slot: "header", part: botsPlugin.id("open"), order: 3, component: BotsButton },
		// Below the pins, above the places.
		{ slot: "body", part: botsPlugin.id("rail"), order: 20, component: BotsRail },
	]);
	self.contribute(CodingRailActions, RAIL_ACTIONS);
	// A row listens for them itself: they mean the bot that has the focus.
	command(self, MoveUp);
	command(self, MoveDown);
	requestForm(self, JobRequest, JobForm, { icon: SmartToyIcon, description: JobDescription });
	requestForm(self, ProfileRequest, ProfileForm, { icon: SmartToyIcon, description: ProfileDescription });
	requestForm(self, PersonRequest, AskForm, { icon: SmartToyIcon, description: AskDescription });
	requestForm(self, CallRequest, CallForm, { icon: SmartToyIcon, description: CallDescription });
	entryRenderer(self, BriefEntry, BriefEntryView);
	pageHold(self, Door);
	pageHold(self, NoticesHold);
	command(self, OpenDoor);
	self.contribute(SessionParts, [
		{ slot: "header", part: botsPlugin.id("open-side"), component: HeaderButton },
		sidePart({
			token: BotSide,
			title: sideMessages.message("title"),
			icon: SmartToyIcon,
			component: BotSideView,
			route: sideRoute,
			// The "+" menu would offer it in every session, also where no bot belongs to it.
			opens: "open",
			tabName: SideName,
			commands: TitleButton,
		}),
	]);
	composerPart(self, { slot: "below", part: botsPlugin.id("voice"), component: ComposerVoice });
	thingPage(self, BotKind, {
		title: messages.message("bot"),
		icon: SmartToyIcon,
		views: [
			{
				id: botsPlugin.view("bot"),
				title: messages.message("bot"),
				area: "main",
				component: BotPage,
				read: BOT_READ,
			},
		],
	});
	thingPage(self, CoordinatorKind, {
		title: messages.message("coordinator"),
		icon: GroupIcon,
		views: [
			{
				id: botsPlugin.view("coordinator"),
				title: messages.message("coordinator"),
				area: "main",
				component: CoordinatorPage,
				read: COORDINATOR_READ,
			},
		],
	});
	thingPage(self, SettingsKind, {
		title: messages.message("settings"),
		icon: SmartToyIcon,
		views: [],
		configuration: true,
		make: { component: MakeSettings },
		settings: { component: Settings, read: SETTINGS_READ },
	});
});
