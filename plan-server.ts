// The plan kind on the server: a draft (its title a value per plan, its text a shared one) and the one issue it can
// become. The project is the one the plan's session is in: its session defaults name its machine and folder, read at
// each call, and `github.ts` runs there.
//
// An issue is created at most once. The plan notes that it is creating in the same transaction that looks whether it
// may, before anything reaches GitHub, so of two clicks at once one finds the other's note. The note names this run of
// this code (`RUN`): one left by a run that ended before its answer (a restart) reads as `unknown`, never as free. The
// call to GitHub and the note of its answer go on when the person who clicked leaves.
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	type FacetHost,
	forbidden,
	int,
	invalid,
	lit,
	obj,
	type PiRoamPrincipal,
	type Static,
	str,
	union,
	until,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things, thingServer, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type PlanIssue, PlanKind, PlanText } from "./contract.ts";
import { createIssue, lookAtOrigin, type Refusal } from "./github.ts";
import { reachFor } from "./machine.ts";
import { messages } from "./messages.ts";
import { PLAN_TEXT_MAX, titleLine } from "./plan-draft.ts";
import { factoryPlugin } from "./plugin.ts";

/** This run of this code: a `creating` note of another run has nobody left who waits for its answer. */
const RUN = uuidv7();

/** What is kept of an issue: as a reader gets it (`PlanIssue`), a `creating` one with its run and its repository. */
const KeptIssue = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("creating"), run: str(), repository: str() }),
	obj({ kind: lit("unknown"), repository: str() }),
	obj({ kind: lit("created"), repository: str(), number: int(), url: str() }),
]);
type KeptIssue = Static<typeof KeptIssue>;

/** A plan's title and what became of its draft: one value, so the title is compared where the issue is claimed. */
const Draft = factoryPlugin.thingValue(PlanKind, "draft", {
	version: 1,
	schema: obj({ title: str(), issue: KeptIssue }),
	empty: { title: "", issue: { kind: "none" } },
});

/** Every plan's text, kept by the base. */
const Text = factoryPlugin.textServer(PlanKind, PlanText, {
	maxLength: PLAN_TEXT_MAX,
	check: (text) => {
		if (text.length > PLAN_TEXT_MAX)
			throw invalid("args", `factory: an issue's text has at most ${PLAN_TEXT_MAX} characters`, {
				message: messages.message("draftTooLong", PLAN_TEXT_MAX),
			});
	},
});

/** Serves the plan kind on `host`. */
export function servePlans(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, PlanKind, {
		values: [Draft],
		texts: [Text],
		implement: ({ thing, workspace, caller, self }) => {
			const draft = Draft.at(self, thing);
			const text = Text.at(self, thing, caller);
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);
			/** The project's folder on its machine, for a person with Use there; an agent is refused whatever it holds. */
			const project = async (ctx: Ctx<PiRoamPrincipal>) => {
				if (caller.kind !== "person")
					throw forbidden("factory: only a person creates a plan's issue", {
						message: messages.message("onlyPeople"),
					});
				// As the server: the defaults are the project's, whether or not the caller may read them.
				const { location } = await runtime.value.host.root((root) => nearestDefaults(workspace, root), ctx);
				if (location?.kind !== "folder")
					throw invalid("args", "factory: the plan is in no project with a folder", {
						message: messages.message("noFolder"),
					});
				const { machine, folder } = location.location;
				const { at, reach } = await reachFor(things, keep.value, { workspace, machine }, caller, ctx);
				if (reach.kind !== "use")
					throw forbidden("factory: creating an issue needs Use on the machine", {
						message: messages.message("createNeedsUse"),
					});
				return { env: at.env, folder };
			};
			return {
				...text.members,
				title: () => self.derive([draft.value], ([{ title }]) => title),
				issue: () => self.derive([draft.value], ([{ issue }]) => shownIssue(issue)),
				readDraft: async (_args, ctx) => ({
					title: draft.value.value.title,
					text: (await text.read(ctx)).text,
				}),
				setTitle: async ({ title }, ctx) => draft.update((now) => ({ ...now, title: titleLine(title) }), ctx),
				writeText: async (args, ctx) => {
					await text.setText(args.text, ctx);
					return null;
				},
				edit: async ({ edits }, ctx) => {
					await text.replace(edits, ctx);
					return null;
				},
				repository: async (_args, ctx) => {
					const { env, folder } = await project(ctx);
					const looked = await lookAtOrigin(env, folder, ctx);
					if (!looked.ok) throw refused(looked.why);
					return looked.value;
				},
				createIssue: async (seen, ctx) => {
					const { env, folder } = await project(ctx);
					if (seen.title.trim() === "" || seen.text.trim() === "")
						throw invalid("args", "factory: an issue needs a title and a text", {
							message: messages.message("draftEmpty"),
						});
					// `origin` and the draft as they are now: what the person saw is what is created, or nothing is.
					const looked = await lookAtOrigin(env, folder, ctx);
					if (!looked.ok) throw refused(looked.why);
					const { repository } = looked.value;
					if (repository !== seen.repository || (await text.read(ctx)).text !== seen.text)
						return { outcome: "changed" };
					const claim: { stopped?: "changed" | "taken" } = {};
					await draft.update((now) => {
						const { kind } = shownIssue(now.issue);
						if (kind !== "none" && !(kind === "unknown" && seen.again)) claim.stopped = "taken";
						else if (now.title !== seen.title) claim.stopped = "changed";
						else return { ...now, issue: { kind: "creating", run: RUN, repository } };
						return now;
					}, ctx);
					if (claim.stopped !== undefined) return { outcome: claim.stopped };
					// From here on without the caller: see the file's head.
					const created = await runtime.value.host.root(async (root) => {
						const answer = await createIssue(env, folder, { ...seen, repository }, root).catch(
							() => ({ kind: "unknown" }) as const,
						);
						const issue: KeptIssue =
							answer.kind === "created"
								? { ...answer, repository }
								: answer.kind === "unknown"
									? { kind: "unknown", repository }
									: { kind: "none" };
						// Only in place of this run's own note: after a reload, a person may have tried again meanwhile.
						await draft.update(
							(now) => (now.issue.kind === "creating" && now.issue.run === RUN ? { ...now, issue } : now),
							root,
						);
						return answer;
					}, BACKGROUND_CONTEXT);
					if (created.kind === "refused") throw refused(created.why);
					return { outcome: created.kind };
				},
			};
		},
		/** Only in a session: its agents are the ones a plan instructs. */
		making: async ({ workspace }, ctx) => {
			const place = await ctx.get(WorkspaceKindOf, { workspace });
			if ((await until(place.kind, () => true, ctx)) !== SessionWorkspace.name)
				throw invalid("args", "factory: a plan is made in a session", {
					message: messages.message("onlyInSession"),
				});
		},
	});
}

/** `issue` as a reader gets it: one that another run of this code was creating is `unknown`. */
function shownIssue(issue: KeptIssue): PlanIssue {
	if (issue.kind !== "creating") return issue;
	return issue.run === RUN ? { kind: "creating" } : { kind: "unknown", repository: issue.repository };
}

/** `why` as the caller reads it: nothing was created. */
function refused(why: Refusal) {
	const message =
		why.kind === "github"
			? messages.message("githubSaid", why.words)
			: why.kind === "noAccess" || why.kind === "issuesOff"
				? messages.message(why.kind, why.repository)
				: messages.message(why.kind);
	return invalid("args", `factory: no issue: ${why.kind === "github" ? why.words : why.kind}`, { message });
}
