// The runs view's piece of the address: nothing, a run, its step, a file of the step, or a file of the run itself.
// Anything else is malformed (the host falls back to the view's start): an address is typed by anyone.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Choice, RunsRoute } from "../runs-route.ts";

/** What `segments` parse to. */
const parsed = (...segments: string[]) => RunsRoute.parse(segments)?.value;

it("parses a run, its step and a file, and writes them back", () => {
	const choices: [string[], Choice][] = [
		[[], {}],
		[["toggle"], { run: "toggle" }],
		[["toggle", "01-align"], { run: "toggle", step: "01-align" }],
		[["toggle", "01-align", "log"], { run: "toggle", step: "01-align", file: "log" }],
		[
			["toggle", "02-review", "out", "replies", "1-a-v4.1.md"],
			{ run: "toggle", step: "02-review", file: "out/replies/1-a-v4.1.md" },
		],
		[["settings", "replay.md"], { run: "settings", file: "replay.md" }],
	];
	for (const [segments, choice] of choices) {
		assert.deepEqual(RunsRoute.parse(segments), { value: choice, inner: [] }, segments.join("/"));
		assert.deepEqual(RunsRoute.format(choice), segments);
	}
});

it("takes no piece that names no run, step or file", () => {
	assert.equal(parsed("files.git"), undefined);
	assert.equal(parsed(".hidden"), undefined);
	assert.equal(parsed("toggle", "secret.md"), undefined, "no file of a run itself");
	assert.equal(parsed("toggle", "out"), undefined, "no step");
	assert.equal(parsed("toggle", "01-align", "a b"), undefined);
	assert.equal(parsed("toggle", "01-align", "a", "b", "c", "d"), undefined, "a file too deep");
	assert.equal(parsed("toggle", "replay.md", "x"), undefined, "nothing below a run's file");
});

it("writes a choice without a run as the start, and a file only below its run", () => {
	assert.deepEqual(RunsRoute.format({ step: "01-align", file: "log" }), []);
	assert.deepEqual(RunsRoute.format({ run: "toggle", file: "log" }), ["toggle", "log"]);
});
