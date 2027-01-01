// The runs kind on a real server, This device the runs' machine and a temporary folder the runs: a person with Use
// (an Editor of Pi) lists the runs, reads a step and its files, and writes notes; names that lead out of a run are
// refused before anything is read; a Viewer has no notes to write, a Participant (Read on the machine) may not write
// them, and a person who doesn't reach the machine at the place reads nothing.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	type Rung,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { person, refused, type TestServer, testServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { type RunsId, RunsKind } from "../contract.ts";
import { factoryPlugin } from "../plugin.ts";
import { notesTemplate, READ_MAX } from "../records.ts";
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
let device: MachineId;
let pi: WorkspaceId;
/** The case's runs folder, and a folder beside it. */
let runs: string;
let outside: string;

/** Writes `text` to `path` below the runs folder, with its folders. */
async function file(path: string, text: string): Promise<void> {
	await mkdir(join(runs, path, ".."), { recursive: true });
	await writeFile(join(runs, path), text);
}

beforeEach(async () => {
	t = await testServer({ plugins: [plugin.root] }, context);
	({ device, pi } = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing implements the machine interface.
		const machine = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
		return { device: machine, pi: await (await ctx.get(Things, {})).pi({}, ctx) };
	}, context));
	runs = await realpath(await mkdtemp(join(tmpdir(), "factory-runs-")));
	outside = await realpath(await mkdtemp(join(tmpdir(), "factory-out-")));
	await writeFile(join(outside, "secret.md"), "Not a record.");
	// Not runs: the files repository, a folder Factory is still making, a file.
	await file("files.git/HEAD", "ref: refs/heads/main\n");
	await file(".files-x1/HEAD", "");
	await file("loose.txt", "x");
	// A run of two steps, with notes.
	await file("toggle/run.json", JSON.stringify({ started: "2026-12-30T12:33:14.664Z", by: "call" }));
	await file("toggle/notes.md", "# toggle\n\n- Was it merged? Yes.\n");
	await file(
		"toggle/01-align/step.json",
		JSON.stringify({
			module: "align",
			flags: { model: "opencode-go/glm-5.4", "api-key": "env://OPENCODE_API_KEY" },
			source: "5d1f",
			factory: { tree: "ba95", commit: "3c18" },
			missing: ["session"],
			started: "2026-12-30T12:33:15.000Z",
			ended: "2026-12-30T12:35:00.000Z",
			exitCode: 0,
		}),
	);
	await file("toggle/01-align/in/task", "Add a toggle.");
	await file("toggle/01-align/in/session/session.sqlite", "\u0000\u0001");
	await file("toggle/01-align/out/brief.md", "# Brief\n\nA toggle.");
	await file("toggle/01-align/out/brief.json", "{}");
	await file("toggle/01-align/out/has space.md", "x");
	await file("toggle/01-align/out/session/progress.json", '{"turns":3}');
	await file("toggle/01-align/conversation.jsonl", '{"entry":1}\n');
	await file("toggle/01-align/log", "align: done\n");
	await file(
		"toggle/02-review/step.json",
		JSON.stringify({ module: "review", flags: {}, factory: {}, started: "2026-12-30T12:36:00.000Z" }),
	);
	await file("toggle/02-review/out/replies/1-a-v4.1.md", "No findings.");
	// A newer run, a replay, its notes as Factory wrote them.
	await file(
		"settings/run.json",
		JSON.stringify({ started: "2026-12-31T19:09:14.566Z", by: "replay", replays: "toggle/02-review" }),
	);
	await file("settings/notes.md", notesTemplate("settings"));
	await file("settings/replay.md", "| Step | Side |\n");
	// A run whose JSON can't be read.
	await file("broken/run.json", "{");
	await file("broken/01-verify/step.json", "nope");
});

afterEach(async () => {
	await t?.close(context);
	await rm(runs, { recursive: true, force: true });
	await rm(outside, { recursive: true, force: true });
});

/** A runs thing in Pi for `input` (the case's folder on This device when left out), made as server code. */
function thingIn(input: { machine?: MachineId; folder?: string } = { folder: runs }): Promise<RunsId> {
	return t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		return (await makeThing(things, RunsKind, { workspace: pi, name: "Runs", input, by: BY }, ctx)).thing;
	}, context);
}

/** Runs `fn` with `who` holding `thing` in Pi. */
function holding<T>(
	who: PiRoamPrincipal,
	thing: RunsId,
	fn: (ref: Reference<typeof RunsKind.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return t.host.root(async (ctx) => fn(await ctx.get(RunsKind.contract, { workspace: pi, thing }), ctx), context, {
		principal: who,
	});
}

/** A person named `name` with `role` in Pi (Editor: Use on This device there). */
const inPi = (name: string, role: Rung = "editor") => person(t, { name, in: [pi], role }, context);

describe("the list", () => {
	it("has the runs newest first with their steps, and nothing that is no run", async () => {
		const thing = await thingIn();
		const list = await holding(await inPi("Ann"), thing, (ref, ctx) => ref.list!({}, ctx));
		assert.equal(list.folder, runs);
		assert.equal(list.more, false);
		assert.deepEqual(
			list.runs.map(({ run }) => run),
			["settings", "toggle", "broken"],
		);
		assert.deepEqual(list.runs[0], {
			run: "settings",
			started: "2026-12-31T19:09:14.566Z",
			by: "replay",
			replays: "toggle/02-review",
			unreadable: false,
			notes: false,
			steps: [],
		});
		assert.deepEqual(list.runs[1], {
			run: "toggle",
			started: "2026-12-30T12:33:14.664Z",
			by: "call",
			unreadable: false,
			notes: true,
			steps: [
				{
					step: "01-align",
					module: "align",
					started: "2026-12-30T12:33:15.000Z",
					ended: "2026-12-30T12:35:00.000Z",
					exitCode: 0,
					unreadable: false,
				},
				{ step: "02-review", module: "review", started: "2026-12-30T12:36:00.000Z", unreadable: false },
			],
		});
	});

	it("lists a run and a step whose JSON can't be read by their names", async () => {
		const thing = await thingIn();
		const list = await holding(await inPi("Ann"), thing, (ref, ctx) => ref.list!({}, ctx));
		assert.deepEqual(list.runs[2], {
			run: "broken",
			unreadable: true,
			notes: false,
			steps: [{ step: "01-verify", unreadable: true }],
		});
	});

	it("is empty for a folder that isn't there", async () => {
		const thing = await thingIn({ folder: join(runs, "none") });
		const list = await holding(await inPi("Ann"), thing, (ref, ctx) => ref.list!({}, ctx));
		assert.deepEqual(list, { folder: join(runs, "none"), runs: [], more: false });
	});

	it("reads Factory's own folder in the machine's home when none is given, on This device", async () => {
		const thing = await thingIn({});
		const ann = await inPi("Ann");
		const home = join(t.home, ".local/state/factory/runs");
		await holding(ann, thing, async (ref, ctx) => {
			assert.equal(await until(ref.machine!, (machine) => machine !== "", within("the machine", ctx)), device);
			assert.equal(await until(ref.folder!, () => true, within("the folder", ctx)), "");
			assert.deepEqual((await ref.list!({}, ctx)).runs, []);
			await mkdir(join(home, "slug"), { recursive: true });
			await writeFile(
				join(home, "slug/run.json"),
				JSON.stringify({ started: "2026-12-30T12:00:00.000Z", by: "call" }),
			);
			const list = await ref.list!({}, ctx);
			assert.equal(list.folder, await realpath(home));
			assert.deepEqual(
				list.runs.map(({ run }) => run),
				["slug"],
			);
		});
	});
});

describe("a step", () => {
	it("answers its step.json and the files that can be read, one level of in, out and out/replies", async () => {
		const thing = await thingIn();
		const ann = await inPi("Ann");
		const align = await holding(ann, thing, (ref, ctx) => ref.step!({ run: "toggle", step: "01-align" }, ctx));
		assert.deepEqual(align, {
			step: {
				step: "01-align",
				module: "align",
				started: "2026-12-30T12:33:15.000Z",
				ended: "2026-12-30T12:35:00.000Z",
				exitCode: 0,
				unreadable: false,
			},
			flags: { model: "opencode-go/glm-5.4", "api-key": "env://OPENCODE_API_KEY" },
			source: "5d1f",
			factory: { tree: "ba95", commit: "3c18" },
			missing: ["session"],
			files: [
				{ file: "log", size: 12 },
				{ file: "conversation.jsonl", size: 12 },
				{ file: "in/task", size: 13 },
				{ file: "out/brief.json", size: 2 },
				{ file: "out/brief.md", size: 18 },
			],
		});
		const review = await holding(ann, thing, (ref, ctx) => ref.step!({ run: "toggle", step: "02-review" }, ctx));
		assert.deepEqual(review.files, [{ file: "out/replies/1-a-v4.1.md", size: 12 }]);
		assert.deepEqual(review.step, {
			step: "02-review",
			module: "review",
			started: "2026-12-30T12:36:00.000Z",
			unreadable: false,
		});
	});

	it("is listed with its files when its step.json can't be read, and refused when it isn't there", async () => {
		const thing = await thingIn();
		const ann = await inPi("Ann");
		const broken = await holding(ann, thing, (ref, ctx) => ref.step!({ run: "broken", step: "01-verify" }, ctx));
		assert.deepEqual(broken, {
			step: { step: "01-verify", unreadable: true },
			flags: {},
			factory: {},
			missing: [],
			files: [],
		});
		await refused(
			holding(ann, thing, (ref, ctx) => ref.step!({ run: "toggle", step: "09-gate" }, ctx)),
			"invalid",
			"notFound",
		);
	});
});

describe("a file", () => {
	it("is read as text: a step's, and a run's own", async () => {
		const thing = await thingIn();
		const ann = await inPi("Ann");
		await holding(ann, thing, async (ref, ctx) => {
			assert.deepEqual(await ref.readFile!({ run: "toggle", step: "01-align", file: "out/brief.md" }, ctx), {
				text: "# Brief\n\nA toggle.",
				cut: false,
				size: 18,
			});
			assert.equal(
				(await ref.readFile!({ run: "toggle", step: "02-review", file: "out/replies/1-a-v4.1.md" }, ctx)).text,
				"No findings.",
			);
			assert.equal(
				(await ref.readFile!({ run: "toggle", step: "01-align", file: "out/session/progress.json" }, ctx)).text,
				'{"turns":3}',
				"a file deeper than the list shows, still inside the step",
			);
			assert.equal(
				(await ref.readFile!({ run: "toggle", file: "notes.md" }, ctx)).text,
				"# toggle\n\n- Was it merged? Yes.\n",
			);
			assert.equal((await ref.readFile!({ run: "settings", file: "replay.md" }, ctx)).text, "| Step | Side |\n");
		});
	});

	it("is cut past 200,000 characters: a log keeps its end, any other file its start", async () => {
		const thing = await thingIn();
		const long = `start ${"é".repeat(READ_MAX)} end`;
		await file("toggle/01-align/log", long);
		await file("toggle/01-align/out/long.md", long);
		const big = `first ${"x".repeat(900_000)} last`;
		await file("toggle/02-review/log", big);
		await holding(await inPi("Ann"), thing, async (ref, ctx) => {
			const log = await ref.readFile!({ run: "toggle", step: "01-align", file: "log" }, ctx);
			assert.equal(log.cut, true);
			assert.equal(log.text.length, READ_MAX);
			assert.ok(log.text.endsWith("é end") && log.text.startsWith("é"), "the log's end");
			assert.equal(log.size, Buffer.byteLength(long));
			const other = await ref.readFile!({ run: "toggle", step: "01-align", file: "out/long.md" }, ctx);
			assert.equal(other.cut, true);
			assert.equal(other.text.length, READ_MAX);
			assert.ok(other.text.startsWith("start é") && other.text.endsWith("é"), "the file's start");
			// Past what is read of the file at all: the end still, never the whole file.
			const tail = await ref.readFile!({ run: "toggle", step: "02-review", file: "log" }, ctx);
			assert.equal(tail.cut, true);
			assert.equal(tail.text.length, READ_MAX);
			assert.ok(tail.text.endsWith("x last"));
			assert.equal(tail.size, big.length);
		});
	});

	it("is refused when it is no text, or a folder", async () => {
		const thing = await thingIn();
		const ann = await inPi("Ann");
		await refused(
			holding(ann, thing, (ref, ctx) =>
				ref.readFile!({ run: "toggle", step: "01-align", file: "in/session/session.sqlite" }, ctx),
			),
			"invalid",
			"notText",
		);
		await refused(
			holding(ann, thing, (ref, ctx) => ref.readFile!({ run: "toggle", step: "01-align", file: "out" }, ctx)),
			"invalid",
		);
	});
});

describe("names", () => {
	it("that are no run, step or file are refused before anything is read", async () => {
		const thing = await thingIn();
		const ann = await inPi("Ann");
		await file("toggle/secret.md", "A run's file that is none of its four.");
		await holding(ann, thing, async (ref, ctx) => {
			for (const run of ["..", "../x", "files.git", ".files-x1", "a/b", "toggle/01-align"]) {
				await refused(ref.step!({ run, step: "01-align" }, ctx), "invalid", "badRun");
				await refused(ref.readFile!({ run, file: "notes.md" }, ctx), "invalid", "badRun");
				await refused(ref.writeNotes!({ run, was: "", text: "x" }, ctx), "invalid", "badRun");
			}
			for (const step of ["..", "out", "01-align/out", "01-"]) {
				await refused(ref.step!({ run: "toggle", step }, ctx), "invalid", "badStep");
				await refused(ref.readFile!({ run: "toggle", step, file: "log" }, ctx), "invalid", "badStep");
			}
			for (const file of ["..", "../01-align/log", "out/../../notes.md", "/etc/hosts", "a/b/c/d", "out//x"])
				await refused(ref.readFile!({ run: "toggle", step: "01-align", file }, ctx), "invalid", "badFile");
			// Of a run itself only its four files, never a step's through the run.
			for (const file of ["secret.md", "01-align/log", "01-align/out/brief.md", "../toggle/notes.md"])
				await refused(ref.readFile!({ run: "toggle", file }, ctx), "invalid", "badFile");
		});
	});
});

describe("notes", () => {
	it("are written by a person with Write and Use on the machine", async () => {
		const thing = await thingIn();
		await holding(await inPi("Ann"), thing, async (ref, ctx) => {
			const was = notesTemplate("settings");
			assert.deepEqual(await ref.writeNotes!({ run: "settings", was, text: "# settings\n\nMerged.\n" }, ctx), {
				written: true,
			});
			assert.equal(await readFile(join(runs, "settings/notes.md"), "utf8"), "# settings\n\nMerged.\n");
			assert.equal((await ref.list!({}, ctx)).runs[0]?.notes, true);
			// A run without a notes.md gets one; a run that isn't there gets none.
			await ref.writeNotes!({ run: "broken", was: "", text: "Broken." }, ctx);
			assert.equal(await readFile(join(runs, "broken/notes.md"), "utf8"), "Broken.");
			await refused(ref.writeNotes!({ run: "nope", was: "", text: "x" }, ctx), "invalid", "notFound");
		});
	});

	it("are not written over a change made since they were read", async () => {
		const thing = await thingIn();
		const notes = join(runs, "settings/notes.md");
		await holding(await inPi("Ann"), thing, async (ref, ctx) => {
			const was = (await ref.readFile!({ run: "settings", file: "notes.md" }, ctx)).text;
			await writeFile(notes, "Written in a terminal.\n");
			assert.deepEqual(await ref.writeNotes!({ run: "settings", was, text: "Mine." }, ctx), { written: false });
			assert.equal(await readFile(notes, "utf8"), "Written in a terminal.\n");
			// Read again, they can be written.
			const now = (await ref.readFile!({ run: "settings", file: "notes.md" }, ctx)).text;
			assert.deepEqual(await ref.writeNotes!({ run: "settings", was: now, text: "Both." }, ctx), { written: true });
			assert.equal(await readFile(notes, "utf8"), "Both.");
			// Gone since they were read is a change too.
			await rm(notes);
			assert.deepEqual(await ref.writeNotes!({ run: "settings", was: "Both.", text: "Mine." }, ctx), {
				written: false,
			});
		});
	});

	it("are not a Viewer's to write: Read gives no writeNotes", async () => {
		const thing = await thingIn();
		await holding(await inPi("Ben", "viewer"), thing, async (ref) => {
			assert.equal(ref.writeNotes, undefined);
			assert.ok(ref.list !== undefined, "Read lists");
		});
	});

	it("are refused to a Participant: Write on the runs, but only Read on the machine", async () => {
		const thing = await thingIn();
		await holding(await inPi("Pat", "participant"), thing, async (ref, ctx) => {
			await refused(ref.writeNotes!({ run: "settings", was: "", text: "Mine." }, ctx), "forbidden", "needsUse");
		});
		assert.equal(await readFile(join(runs, "settings/notes.md"), "utf8"), notesTemplate("settings"));
	});
});

describe("the machine", () => {
	it("is not read for a person who reaches the runs but not the machine there", async () => {
		const thing = await thingIn();
		// A role on the thing alone: none at the place, so none on its machine.
		const cara = await person(t, { name: "Cara" }, context);
		const party = { kind: "person", person: cara.person } as const;
		await (await thingsStore(t.host, context)).setRole(
			{ workspace: pi, thing, party, role: "participant", source: BY, by: BY },
			context,
		);
		await holding(cara, thing, async (ref, ctx) => {
			await refused(ref.list!({}, ctx), "forbidden", "notHere");
			await refused(ref.step!({ run: "toggle", step: "01-align" }, ctx), "forbidden", "notHere");
			await refused(ref.readFile!({ run: "toggle", file: "notes.md" }, ctx), "forbidden", "notHere");
			await refused(ref.writeNotes!({ run: "toggle", was: "", text: "x" }, ctx), "forbidden", "notHere");
		});
	});

	it("is read for a person with Read alone only in the place's folders, which Pi has none of", async () => {
		const thing = await thingIn();
		await holding(await inPi("Ben", "viewer"), thing, async (ref, ctx) => {
			await refused(ref.list!({}, ctx), "forbidden", "outsideFolders");
			await refused(ref.readFile!({ run: "toggle", file: "notes.md" }, ctx), "forbidden", "outsideFolders");
		});
	});

	it("follows a link for a person with Use, who reaches all of the machine", async () => {
		const thing = await thingIn();
		await symlink(join(outside, "secret.md"), join(runs, "toggle/01-align/out/link.md"));
		await holding(await inPi("Ann"), thing, async (ref, ctx) => {
			const read = await ref.readFile!({ run: "toggle", step: "01-align", file: "out/link.md" }, ctx);
			assert.equal(read.text, "Not a record.");
			// The list shows files only: a link is none.
			const { files } = await ref.step!({ run: "toggle", step: "01-align" }, ctx);
			assert.ok(!files.some(({ file }) => file === "out/link.md"));
		});
	});

	it("is refused when the thing names something that is no machine", async () => {
		const other = await thingIn();
		const thing = await thingIn({ machine: other as string as MachineId, folder: runs });
		await holding(await inPi("Ann"), thing, async (ref, ctx) => {
			await refused(ref.list!({}, ctx), "forbidden", "notHere");
		});
	});
});
