// look_at on the server, for a coordinator's agents. Not here yet: it refuses.
import { invalid } from "@earendil-works/pi-roam/v1";

export const gateMembers = () => ({
	lookAt: () => {
		throw invalid("args", "bots: look_at isn't here yet");
	},
});
