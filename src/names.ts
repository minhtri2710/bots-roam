import { agentTool, uuidv7 } from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { botsPlugin } from "../plugin.ts";

export const A2A_SEND = agentTool(MessagesKind.name, "send");
/** The name of an extension of this plugin, new with each start: Pi leaves out the second of a name, so none may be taken. */
export const ownExtension = (name: string) => botsPlugin.id(`${name}-${uuidv7()}`);
