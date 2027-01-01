// The open requests of a person's Inbox for Bots' pages: the words of a session with a calendar's mark never leave the server.
import { createHash } from "node:crypto";
import {
	type Ctx,
	type FacetHost,
	type Host,
	type PersonId,
	type PiRoamPrincipal,
	RequestInbox,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { marksOf } from "../calendar/mark.ts";
import { type Ask, AsksForMe } from "../contract.ts";
import { jobOf, mayName } from "../notices/matters.ts";
import { OLDER_ASKS } from "./older.ts";
import { peopleOnly } from "./people.ts";
import { refused } from "./stored.ts";

/** What `person` may answer now, the newest first. */
export async function asksOf(
	person: PersonId,
	server: Pick<Host<PiRoamPrincipal>, "root">,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Ask[]> {
	const { rows } = await server.root(
		async (own) => (await own.get(RequestInbox, {})).actionablePage({ limit: 100 }, own),
		ctx,
		{ principal: { kind: "person", person, name: "" } },
	);
	// The marks after the words: one may be written meanwhile.
	return server.root(
		(root) =>
			Promise.all(
				rows.map(async (view): Promise<Ask> => {
					const { request, type, conversation, workspace, description, place, raisedAt } = view;
					const named = await mayName(view, server, root);
					const job = jobOf(view);
					return {
						...{ request, type, session: conversation?.session ?? null, workspace, named, raisedAt },
						...(job !== undefined && { job }),
						...(named ? { description, place } : { description: "", place: "" }),
					};
				}),
			),
		ctx,
	);
}

export function serveAsks(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		AsksForMe,
		(_params, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			if (caller.kind !== "person") throw refused(new Error("people only"));
			const runtime = self.registry(ServerRuntime);
			return {
				// Not which sessions: a reader may not know of them.
				marks: self.derive([marksOf(self)], ([{ rows }]) =>
					createHash("sha256")
						.update(
							rows
								.map(({ session }) => session)
								.sort()
								.join(),
						)
						.digest("hex"),
				),
				open: (_args, ctx) => asksOf(caller.person, runtime.value.host, ctx),
			};
		},
		{ ...peopleOnly, accepts: OLDER_ASKS },
	);
}
