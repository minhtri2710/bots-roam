import { agentTool } from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";

export const A2A_SEND = agentTool(MessagesKind.name, "send");
