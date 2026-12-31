// The runs kind's one agent tool with an agent on a faux model (`testHarness` on a real server): a script makes a runs
// thing in its session, with This device and Factory's own folder when it names neither, and with the folder it names.
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type RunsId, RunsKind } from "../contract.ts";
import { mirrored } from "./mirror.ts";

/** The plugin as the test server loads it: a copy outside this folder (`mirror.ts` says why). */
let plugin: Awaited<ReturnType<typeof mirrored>>;
before(async () => {
	plugin = await mirrored();
});
after(() => plugin?.remove());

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

/** Runs `code` as the agent's script; what it returned. */
async function script(code: string): Promise<unknown> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Show me the runs.", context)).status, "done");
	const text = h.results()[0]!.text;
	return JSON.parse(text.slice(text.indexOf("{")));
}

/** Where runs thing `thing` of the agent's session reads, as the server sees it. */
function whereOf(thing: RunsId): Promise<{ machine: string; folder: string }> {
	return t.host.root(async (ctx) => {
		const ref = await ctx.get(RunsKind.contract, { workspace: h.workspace, thing });
		return {
			machine: await until(ref.machine!, (machine) => machine !== "", within("the machine", ctx)),
			folder: await until(ref.folder!, () => true, within("the folder", ctx)),
		};
	}, context);
}

it("makes a runs thing in the session: This device and Factory's own folder unless the call names them", async () => {
	const device = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		return until(one.thing, (thing) => thing !== "", within("This device", ctx));
	}, context);
	const made = (await script(
		'const own = await tools.rikurb8__factory__runs__make({ name: "Factory runs" }); ' +
			'const named = await tools.rikurb8__factory__runs__make({ name: "Other runs", folder: "/srv/factory/runs" }); ' +
			"return { own: own.runs, named: named.runs };",
	)) as { own: RunsId; named: RunsId };
	assert.deepEqual(await whereOf(made.own), { machine: device, folder: "" });
	assert.deepEqual(await whereOf(made.named), { machine: device, folder: "/srv/factory/runs" });
});
