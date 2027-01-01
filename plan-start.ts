// "Plan something" on a project's row in the coding app's rail: one click makes a session in the project and a plan in
// that session, both as the person, and opens the two side by side. A menu item's `run` gets nothing to reach the
// server with, so an object of the page contributes it (`contribute`): its live context does, as the person signed in.
import {
	type Ctx,
	contribute,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	untilAborted,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { EditSquareIcon } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions } from "@earendil-works/pi-roam/v1/web/coding";
import { PlanKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { factoryPlugin } from "./plugin.ts";

/** The menu item's id, and its object's. */
export const PLAN_SOMETHING = factoryPlugin.id("plan-something");

/** What a new session is called until its first message names it. */
const SESSION_NAME = "New plan";

/** Contributes the menu item (see the file's head). */
export function planSomething(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, PLAN_SOMETHING, (self) => {
		// The object's context while it is live: what a click reaches the server with.
		let live: Ctx<PiRoamPrincipal> | undefined;
		self.onLive(async (ctx) => {
			live = ctx;
			await untilAborted(ctx);
			if (live === ctx) live = undefined;
		});
		self.contribute(CodingRailActions, [
			{
				id: PLAN_SOMETHING,
				title: messages.message("planSomething"),
				icon: EditSquareIcon,
				order: 70,
				appliesTo: (row) => row.kind === "workspace" && row.workspaceKind === Project.name,
				run: async ({ workspace }, _context, links) => {
					if (live === undefined) throw noPlanHere();
					const { session, plan } = await planIn(workspace, live);
					// The coding app's address of a thing in a session's area: beside the chat, or over it on a phone.
					links.open(
						{ kind: "workspace", workspace: session },
						{ kind: "app", app: CodingApp, piece: ["~thing", plan] },
					);
				},
			},
		]);
	});
}

/**
 * A new session in `project`, with what the project's session defaults say (its folder, its model), and a plan in it.
 * A session whose plan can't be made is taken away again.
 */
async function planIn(project: WorkspaceId, ctx: Ctx<PiRoamPrincipal>) {
	const place = await ctx.get(Workspace, { workspace: project });
	try {
		if (place.makeWorkspace === undefined) throw noPlanHere();
		const { workspace: session } = await place.makeWorkspace(
			{ kind: SessionWorkspace.name, name: SESSION_NAME, input: { nameFromFirstMessage: true } },
			ctx,
		);
		try {
			const inside = await ctx.get(Workspace, { workspace: session });
			try {
				if (inside.makeThing === undefined) throw noPlanHere();
				const { thing: plan } = await inside.makeThing({ kind: PlanKind.name, name: "Plan", input: {} }, ctx);
				return { session, plan };
			} finally {
				inside.release();
			}
		} catch (error) {
			await place.removeWorkspace?.({ workspace: session }, ctx).catch(() => {});
			throw error;
		}
	} finally {
		place.release();
	}
}

/** The refusal of a person who may not make a session in the project. */
function noPlanHere() {
	return forbidden("factory: no session can be made here", { message: messages.message("noPlanHere") });
}
