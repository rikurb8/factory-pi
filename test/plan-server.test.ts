// The plan kind on a real server, its project a git folder on This device and `gh` a stand-in (`stand-in-gh.ts`): the
// draft people and agents write, and the one issue a person with Use on the machine creates of it. Exactly what the
// person saw is created; two clicks create one; an agent, a person without Use and a changed draft create nothing; and
// every failure keeps the draft, saying whether an issue can be there anyway.
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	sessionOf,
	until,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner,
	type PagePerson,
	person,
	refused,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type PlanId, type PlanIssue, PlanKind } from "../contract.ts";
import { PLAN_TEXT_MAX } from "../plan-draft.ts";
import { factoryPlugin } from "../plugin.ts";
import { mirrored } from "./mirror.ts";
import {
	gitFolder,
	httpError,
	ISSUE_URL,
	NO_LOGIN,
	REPOSITORY,
	repositoryAnswer,
	type StandInGh,
	standInGh,
} from "./stand-in-gh.ts";

/** The plugin as the test server loads it: a copy outside this folder (`mirror.ts` says why). */
let plugin: Awaited<ReturnType<typeof mirrored>>;
before(async () => {
	plugin = await mirrored();
});
after(() => plugin?.remove());

/** Who makes the test's things: the plugin, as server code. */
const BY = { kind: "plugin", plugin: factoryPlugin.name } as const;

const TITLE = `Say "why" in \`total()\`, not $(null)`;
const TEXT = "## Goal\n\nThe till shows `why` a total is \"missing\".\n\n## Proof\n\n$(npm test) says 'ok'.\n";

let gh: StandInGh;
let t: TestServer;
let folder: string;
let project: WorkspaceId;
let session: WorkspaceId;
let plan: PlanId;
/** An Editor of the project: Use on its machine. */
let ann: PagePerson;

beforeEach(async () => {
	gh = await standInGh();
	folder = await realpath(await mkdtemp(join(tmpdir(), "factory-project-")));
	gitFolder(folder, `git@github.com:${REPOSITORY}.git`);
	t = await testServer({ plugins: [plugin.root] }, context);
	const by = { kind: "person", person: (await owner(t, context)).person } as const;
	({ project, session } = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const shop = { workspace: pi, name: "Shop", input: { folder: ids.folder(folder) }, by };
		const { workspace: project } = await makeWorkspace(things, Project, shop, ctx);
		const planning = { workspace: project, name: "New plan", input: {}, by };
		return { project, session: (await makeWorkspace(things, SessionWorkspace, planning, ctx)).workspace };
	}, context));
	plan = await planIn(session);
	ann = await person(t, { name: "Ann", in: [project] }, context);
});

afterEach(async () => {
	await t?.close(context);
	await gh?.remove();
	await rm(folder, { recursive: true, force: true });
});

/** A plan in `workspace`, made as server code. */
const planIn = (workspace: WorkspaceId): Promise<PlanId> =>
	t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		return (await makeThing(things, PlanKind, { workspace, name: "Plan", input: {}, by: BY }, ctx)).thing;
	}, context);

type Plan = Reference<typeof PlanKind.contract>;

/** Runs `fn` with `who` holding the plan in its session. */
function holding<T>(
	who: PiRoamPrincipal,
	fn: (ref: Plan, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	on = context,
): Promise<T> {
	return t.host.root(
		async (ctx) => fn(await ctx.get(PlanKind.contract, { workspace: session, thing: plan }), ctx),
		on,
		{
			principal: who,
		},
	);
}

/** The agents of the plan's session. */
const agents = (): PiRoamPrincipal => ({ kind: "worker", session: sessionOf(session) });

/** Writes the draft as Ann. */
const draft = () =>
	holding(ann, async (ref, ctx) => {
		await ref.setTitle!({ title: TITLE }, ctx);
		await ref.writeText!({ text: TEXT }, ctx);
	});

/** What a person saw who creates the issue of `draft`. */
const SEEN = { title: TITLE, text: TEXT, repository: REPOSITORY, again: false };

/** What became of the draft, once it is no longer loading. */
const issueOf = (ref: Plan, ctx: Ctx<PiRoamPrincipal>, done: (issue: PlanIssue) => boolean = () => true) =>
	until(ref.issue!, done, within("the issue", ctx));

/** That the draft is as `draft` wrote it, its issue `issue`. */
const kept = (issue: PlanIssue) =>
	holding(ann, async (ref, ctx) => {
		assert.deepEqual(await ref.readDraft!({}, ctx), { title: TITLE, text: TEXT });
		assert.deepEqual(await issueOf(ref, ctx), issue);
	});

describe("the draft", () => {
	it("is written by people and the session's agents, its title one line", async () => {
		await holding(ann, async (ref, ctx) => {
			assert.deepEqual(await ref.readDraft!({}, ctx), { title: "", text: "" });
			await ref.setTitle!({ title: "  Two\nlines \t of it " }, ctx);
			await ref.writeText!({ text: "## Goal\n\nOne.\n" }, ctx);
		});
		await holding(agents(), async (ref, ctx) => {
			await ref.edit!({ edits: [{ old: "One.", new: "Two." }] }, ctx);
			assert.deepEqual(await ref.readDraft!({}, ctx), { title: "Two lines of it", text: "## Goal\n\nTwo.\n" });
			await refused(ref.edit!({ edits: [{ old: "Nine.", new: "" }] }, ctx), "invalid");
			await refused(ref.writeText!({ text: "é".repeat(PLAN_TEXT_MAX + 1) }, ctx), "invalid");
		});
	});

	it("is a Viewer's to read, not to write or to create", async () => {
		const ben = await person(t, { name: "Ben", in: [project], role: "viewer" }, context);
		await draft();
		await holding(ben, async (ref, ctx) => {
			assert.deepEqual(await ref.readDraft!({}, ctx), { title: TITLE, text: TEXT });
			for (const member of ["setTitle", "writeText", "edit", "repository", "createIssue"] as const)
				assert.equal(ref[member], undefined, member);
		});
	});

	it("is made in a session only", async () => {
		await refused(planIn(project), "invalid", "onlyInSession");
	});
});

describe("creating the issue", () => {
	it("sends exactly the title and the text, once, and keeps the issue's link", async () => {
		await draft();
		await holding(ann, async (ref, ctx) => {
			assert.deepEqual(await ref.repository!({}, ctx), { repository: REPOSITORY, isPublic: true });
			assert.deepEqual(await ref.createIssue!(SEEN, ctx), { outcome: "created" });
		});
		const issue = { kind: "created", repository: REPOSITORY, number: 7, url: ISSUE_URL } as const;
		await kept(issue);
		const calls = await gh.calls("issues");
		assert.equal(calls.length, 1);
		assert.deepEqual(JSON.parse(calls[0]!.input!), { title: TITLE, body: TEXT });
		assert.ok(calls[0]!.args.includes(`repos/${REPOSITORY}/issues`));
		assert.equal(calls[0]!.cwd, folder);
		// There is no second one, whatever is asked.
		await holding(ann, async (ref, ctx) => {
			assert.deepEqual(await ref.createIssue!(SEEN, ctx), { outcome: "taken" });
			assert.deepEqual(await ref.createIssue!({ ...SEEN, again: true }, ctx), { outcome: "taken" });
		});
		assert.equal((await gh.calls("issues")).length, 1);
	});

	it("makes one issue of two clicks at once, by two people", async () => {
		await draft();
		const bea = await person(t, { name: "Bea", in: [project] }, context);
		await gh.answer({ issue: { stdout: JSON.stringify({ number: 7, html_url: ISSUE_URL }), after: 300 } });
		const click = (who: PiRoamPrincipal) => holding(who, (ref, ctx) => ref.createIssue!(SEEN, ctx));
		const outcomes = (await Promise.all([click(ann), click(bea), click(ann)])).map(({ outcome }) => outcome);
		assert.deepEqual(outcomes.sort(), ["created", "taken", "taken"]);
		assert.equal((await gh.calls("issues")).length, 1);
	});

	it("is refused to an agent, which has no such tick, and to a person without Use on the machine", async () => {
		await draft();
		await holding(agents(), async (ref) => {
			assert.ok(ref.edit !== undefined, "the agents write the draft");
			assert.equal(ref.createIssue, undefined);
			assert.equal(ref.repository, undefined);
		});
		const pat = await person(t, { name: "Pat", in: [project], role: "participant" }, context);
		await holding(pat, async (ref, ctx) => {
			await refused(ref.createIssue!(SEEN, ctx), "forbidden", "createNeedsUse");
			await refused(ref.repository!({}, ctx), "forbidden", "createNeedsUse");
		});
		assert.deepEqual(await gh.calls(), []);
		await kept({ kind: "none" });
	});

	it("creates nothing when the title, the text or the repository is no longer what the person saw", async () => {
		await draft();
		await holding(ann, async (ref, ctx) => {
			for (const seen of [{ title: "Older" }, { text: `${TEXT} ` }, { repository: "nobody-/other" }])
				assert.deepEqual(await ref.createIssue!({ ...SEEN, ...seen }, ctx), { outcome: "changed" });
			// The agent edits while Ann reads: her click is for the text before.
			await holding(agents(), (theirs, their) =>
				theirs.edit!({ edits: [{ old: "## Proof", new: "## Test" }] }, their),
			);
			assert.deepEqual(await ref.createIssue!(SEEN, ctx), { outcome: "changed" });
			assert.deepEqual(await issueOf(ref, ctx), { kind: "none" });
		});
		assert.deepEqual(await gh.calls("issues"), []);
	});

	it("needs a title and a text", async () => {
		await holding(ann, async (ref, ctx) => {
			await refused(ref.createIssue!({ ...SEEN, title: "", text: "" }, ctx), "invalid", "draftEmpty");
		});
	});

	it("says what is missing, and keeps the draft to try again", async () => {
		await draft();
		const fails = async (key: string) => {
			await holding(ann, async (ref, ctx) => {
				await refused(ref.repository!({}, ctx), "invalid", key);
				await refused(ref.createIssue!(SEEN, ctx), "invalid", key);
			});
			await kept({ kind: "none" });
		};
		const git = join(folder, ".git");
		await rm(git, { recursive: true });
		await fails("noOrigin");
		gitFolder(folder, "https://gitlab.com/ann/webshop.git");
		await fails("notGitHub");
		await rm(git, { recursive: true });
		gitFolder(folder, `https://github.com/${REPOSITORY}`);
		await gh.answer({ repository: NO_LOGIN });
		await fails("noLogin");
		await gh.answer({ repository: httpError(404, "Not Found") });
		await fails("noAccess");
		await gh.answer({ repository: repositoryAnswer({ has_issues: false }) });
		await fails("issuesOff");
		// The repository is there, but GitHub refuses the issue.
		await gh.answer({ issue: httpError(403, "Resource not accessible") });
		await holding(ann, async (ref, ctx) => {
			await refused(ref.createIssue!(SEEN, ctx), "invalid", "githubSaid");
		});
		await kept({ kind: "none" });
		await gh.answer({});
		await holding(ann, async (ref, ctx) => {
			assert.deepEqual(await ref.createIssue!(SEEN, ctx), { outcome: "created" });
		});
	});

	it("says so when the machine has no gh", async () => {
		await draft();
		await gh.uninstall();
		await holding(ann, async (ref, ctx) => {
			await refused(ref.createIssue!(SEEN, ctx), "invalid", "noGh");
		});
		await kept({ kind: "none" });
	});

	it("says so when nobody knows if there is an issue, and tries again only for a person who looked", async () => {
		await draft();
		await gh.answer({ issue: httpError(502, "Bad Gateway") });
		await holding(ann, async (ref, ctx) => {
			assert.deepEqual(await ref.createIssue!(SEEN, ctx), { outcome: "unknown" });
		});
		await kept({ kind: "unknown", repository: REPOSITORY });
		await gh.answer({});
		await holding(ann, async (ref, ctx) => {
			assert.deepEqual(await ref.createIssue!(SEEN, ctx), { outcome: "taken" });
			assert.equal((await gh.calls("issues")).length, 1);
			assert.deepEqual(await ref.createIssue!({ ...SEEN, again: true }, ctx), { outcome: "created" });
		});
	});

	it("goes on when the person who clicked leaves", async () => {
		await draft();
		await gh.answer({ issue: { stdout: JSON.stringify({ number: 7, html_url: ISSUE_URL }), after: 500 } });
		const leaves = new AbortController();
		const click = holding(
			ann,
			async (ref, ctx) => {
				const answer = ref.createIssue!(SEEN, ctx);
				await issueOf(ref, ctx, ({ kind }) => kind === "creating");
				leaves.abort();
				return answer;
			},
			withAbortSignal(leaves.signal, context),
		);
		await assert.rejects(click);
		await holding(ann, async (ref, ctx) => {
			assert.equal((await issueOf(ref, ctx, ({ kind }) => kind !== "creating")).kind, "created");
		});
		assert.equal((await gh.calls("issues")).length, 1);
	});

	it("is unknown, not free, when Pi stopped before the answer", async () => {
		await draft();
		await gh.answer({ issue: { after: 60_000 } });
		const click = holding(ann, (ref, ctx) => ref.createIssue!(SEEN, ctx)).catch(() => undefined);
		await holding(ann, (ref, ctx) => issueOf(ref, ctx, ({ kind }) => kind === "creating"));
		// The call is out: GitHub may have made the issue.
		while ((await gh.calls("issues")).length === 0) await sleep(10);
		t = await t.restart(context);
		await click;
		await kept({ kind: "unknown", repository: REPOSITORY });
		await holding(ann, async (ref, ctx) => {
			assert.deepEqual(await ref.createIssue!(SEEN, ctx), { outcome: "taken" });
		});
		assert.equal((await gh.calls("issues")).length, 1);
	});
});
