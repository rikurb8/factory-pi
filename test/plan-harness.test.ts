// A plan with an agent on a faux model (`testHarness` on a real server): only a session with a plan of its own gets how
// to plan, and the tools that read and edit the draft. None of them creates the issue.
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type PlanId, PlanKind } from "../contract.ts";
import { factoryPlugin } from "../plugin.ts";
import { mirrored } from "./mirror.ts";

/** The plugin as the test server loads it: a copy outside this folder (`mirror.ts` says why). */
let plugin: Awaited<ReturnType<typeof mirrored>>;
before(async () => {
	plugin = await mirrored();
});
after(() => plugin?.remove());

/** Who makes the test's things: the plugin, as server code. */
const BY = { kind: "plugin", plugin: factoryPlugin.name } as const;

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [plugin.root, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [plugin.root] }, context);
});
afterEach(async () => {
	// The server closes also when the harness's close throws (that failure still fails the case).
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** A plan in `workspace`, made as server code. */
const planIn = (workspace: WorkspaceId): Promise<PlanId> =>
	t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		return (await makeThing(things, PlanKind, { workspace, name: "Plan", input: {}, by: BY }, ctx)).thing;
	}, context);

/** What the agent was told, all sections, when it is asked something. */
async function told(): Promise<string> {
	h.respond([fauxAssistantMessage([fauxText("Done.")])]);
	assert.equal((await h.ask("I have an idea.", context)).status, "done");
	return [...h.sections().values()].join("\n");
}

/** Runs `code` as the agent's script; its output. */
async function script(code: string): Promise<string> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Go on.", context)).status, "done");
	return h.results().at(-1)!.text;
}

it("tells only the agents of the plan's session how to plan", async () => {
	// A plan in another session, and this one without any.
	await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const input = { folder: ids.folder(t.home) };
		const { workspace } = await makeWorkspace(things, Project, { workspace: pi, name: "Shop", input, by: BY }, ctx);
		const other = { workspace, name: "Other", input: {}, by: BY };
		await planIn((await makeWorkspace(things, SessionWorkspace, other, ctx)).workspace);
	}, context);
	const without = await told();
	assert.ok(without.includes("rikurb8__factory__runs"), "the plugin's other tools are there");
	assert.ok(!without.includes("factory_plan") && !without.includes("rikurb8__factory__plan"));

	const plan = await planIn(h.workspace);
	await h.held(plan, (held) => held !== undefined, context);
	const planning = await told();
	assert.ok(planning.includes("factory_plan") && planning.includes(plan), "how to plan, and which plan");
	assert.ok(planning.includes("Don't edit the project") && planning.includes("Don't create the issue"));

	// Moved out of the session, it comes down to it from above, as to every other session there.
	await t.host.root(async (ctx) => {
		const pi = await (await ctx.get(Things, {})).pi({}, ctx);
		await (await ctx.get(Workspace, { workspace: pi })).moveThing!({ thing: plan, from: h.workspace }, ctx);
	}, context);
	await h.held(plan, (held) => held?.depth !== 0, context);
	assert.ok(!(await told()).includes("<factory_plan>"));
});

it("gives them tools that read and edit the draft, and none that creates the issue", async () => {
	const plan = await planIn(h.workspace);
	await h.held(plan, (held) => held !== undefined, context);
	const output = await script(
		`const plan = ${JSON.stringify(plan)}; const on = tools; ` +
			'await on.rikurb8__factory__plan__edit({ plan, title: "A  toggle", text: "## Goal\\n\\nOne." }); ' +
			'await on.rikurb8__factory__plan__edit({ plan, edits: [{ old: "One.", new: "Two." }] }); ' +
			"return await on.rikurb8__factory__plan__read({ plan });",
	);
	assert.deepEqual(JSON.parse(output.slice(output.indexOf("{"))), { title: "A toggle", text: "## Goal\n\nTwo." });
	const offered = await script('return await api("rikurb8__factory__plan");');
	assert.deepEqual([...new Set(offered.match(/rikurb8__factory__plan__\w+/g))].sort(), [
		"rikurb8__factory__plan__edit",
		"rikurb8__factory__plan__read",
	]);
	// An edit that doesn't apply changes nothing, the title neither.
	await script(
		`await tools.rikurb8__factory__plan__edit({ plan: ${JSON.stringify(plan)}, title: "B", edits: [{ old: "Nine.", new: "" }] });`,
	);
	await t.host.root(async (ctx) => {
		const ref = await ctx.get(PlanKind.contract, { workspace: h.workspace, thing: plan });
		assert.equal(await until(ref.title!, (title) => title !== "", within("the title", ctx)), "A toggle");
	}, context);
});
