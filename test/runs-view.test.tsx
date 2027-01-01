// The runs view on page stand-ins (`/v1/testing/page`): the page draws the thing at its address through the real page
// host, and the test plays the kind's server. The list with each run's maker, steps and notes mark; a run, a step and
// a file chosen, each a step of the history that Back undoes; notes saved with Write and no Save without it; the empty
// folder and a refusal in its own words; Refresh reads again. Run with `npm run test:page`.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, forbidden } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type FileText, type RunList, RunsKind, RunsView, type StepDetail } from "../contract.ts";
import { messages } from "../messages.ts";
import { notesTemplate } from "../records.ts";
import runsWeb from "../web.tsx";

const pi = ids.workspace("pi");
const thing = ids.thing("r1", RunsKind);
const FOLDER = "/home/ann/.local/state/factory/runs";
/** The machine the stand-in's folder is on: an id, never reached. */
const MACHINE = ids.thing("m1") as string as MachineId;

/** The page: what its address shows, drawn by the page host (as the chrome's frame draws it). */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** The runs the stand-in lists: a replay with Factory's own notes, and a run of two steps with notes. */
const RUNS: RunList = {
	folder: FOLDER,
	more: false,
	runs: [
		{
			run: "settings",
			started: "2026-12-31T19:09:14.566Z",
			by: "replay",
			replays: "toggle/02-review",
			unreadable: false,
			notes: false,
			steps: [],
		},
		{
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
				{
					step: "02-implement",
					module: "implement",
					started: "2026-12-30T12:35:10.000Z",
					ended: "2026-12-30T12:35:23.000Z",
					exitCode: 2,
					unreadable: false,
				},
				{ step: "03-review", module: "review", started: "2026-12-30T12:36:00.000Z", unreadable: false },
				{ step: "04-verify", unreadable: true },
			],
		},
	],
};

/** Step `01-align` of `toggle` in full. */
const ALIGN: StepDetail = {
	step: RUNS.runs[1]!.steps[0]!,
	flags: { model: "opencode-go/glm-5.4", "api-key": "env://OPENCODE_API_KEY" },
	source: "5d1f",
	factory: { tree: "ba95", commit: "3c18" },
	missing: ["session"],
	files: [
		{ file: "log", size: 12 },
		{ file: "out/brief.md", size: 18 },
	],
};

/** The files the stand-in reads, by `<run>/<step>/<file>` (or `<run>/<file>`). */
const FILES: Record<string, FileText> = {
	"toggle/notes.md": { text: "# toggle\n\n- Was it merged? Yes.\n", cut: false, size: 33 },
	"settings/notes.md": { text: notesTemplate("settings"), cut: false, size: 90 },
	"settings/replay.md": { text: "| Step | Side |\n| --- | --- |\n| 02-review | as it was |\n", cut: false, size: 50 },
	"toggle/01-align/out/brief.md": { text: "# Brief\n\nA toggle for the screen.", cut: false, size: 18 },
	"toggle/01-align/log": { text: "end of the log", cut: true, size: 900_000 },
};

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/**
 * What a case's server does: the list it answers (a function: read at each call), the notes it wrote, and whether it
 * refuses to write any.
 */
type World = { list: () => RunList; readonly written: Record<string, string>; refusing?: boolean };

/** The page at the runs thing (the reader's ticks `ticks`), its view's piece `piece`, the server played by `world`. */
async function opened(
	world: World,
	{ ticks = ["read", "write"], piece = "" }: { ticks?: ("read" | "write")[]; piece?: string } = {},
): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing, kind: RunsKind.name, name: "Factory runs", ticks }],
			},
			serve: [
				standIn(RunsKind, ({ self }) => ({
					machine: () => standInValue(MACHINE).watch(self),
					folder: () => standInValue("").watch(self),
					list: async () => world.list(),
					step: async () => ALIGN,
					readFile: async ({ run, step, file }) => {
						const text = FILES[[run, ...(step === undefined ? [] : [step]), file].join("/")];
						if (text === undefined) throw forbidden("factory: no such file", { message: UNREACHABLE });
						// What was written is what is read from then on.
						const written = step === undefined && file === "notes.md" ? world.written[run] : undefined;
						return written === undefined ? text : { text: written, cut: false, size: written.length };
					},
					writeNotes: async ({ run, was, text }) => {
						if (world.refusing) throw forbidden("factory: needs Use", { message: messages.message("needsUse") });
						if (was !== (world.written[run] ?? FILES[`${run}/notes.md`]?.text)) return { written: false };
						world.written[run] = text;
						return { written: true };
					},
				})),
			],
			// `coding`: the plugin adds an item to its menus.
			builtIns: ["things", "transcript", "mentions", "preferences", "coding"],
			facets: [{ name: "rikurb8.factory", facet: runsWeb }],
			address: `/w/${pi}/t/${thing}${piece === "" ? "" : `/-/${piece}`}?view=${RunsView}`,
		},
		context,
	);
	page.render(<Page />);
	return page;
}

/** A refusal's words, as the server sends them. */
const UNREACHABLE = messages.message("unreachable");

/** A world that lists `RUNS`. */
const world = (): World => ({ list: () => RUNS, written: {} });

/** The element `selector` names, once it is there. */
const shown = (selector: string) =>
	waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} shows`);
		return found;
	});

/** Whether nothing matches `selector`. */
const gone = (selector: string) => document.querySelector(selector) === null;

/** The page's piece of the address now. */
const piece = (on: PageStandIns) => new URL(on.history.url, "http://pi").pathname.split("/-/")[1] ?? "";

/** The calls of `method` the page made, by their arguments. */
const calls = (on: PageStandIns, method: string) =>
	on.log.calls.filter((call) => call.method === method).map((call) => call.args);

describe("the list", () => {
	it("shows each run with who made it, its steps and a mark when it has notes", async () => {
		const on = await opened(world());
		const toggle = await shown('[data-factory-run="toggle"]');
		const rows = [...document.querySelectorAll<HTMLElement>("[data-factory-run]")];
		assert.deepEqual(
			rows.map((row) => row.dataset.factoryRun),
			["settings", "toggle"],
		);
		assert.match(toggle.textContent, /toggle/);
		assert.match(toggle.textContent, /call/);
		assert.match(toggle.textContent, /4 steps/);
		assert.match(toggle.textContent, /2026/);
		assert.equal(toggle.dataset.factoryNotes, "yes");
		assert.equal(rows[0]?.dataset.factoryNotes, "no");
		assert.match(rows[0]?.textContent ?? "", /replay/);
		assert.match(rows[0]?.textContent ?? "", /0 steps/);
		assert.equal((await shown("[data-factory-folder]")).textContent, FOLDER);
		assert.deepEqual(on.errors, []);
	});

	it("says so when the folder has no runs", async () => {
		const on = await opened({ list: () => ({ folder: FOLDER, runs: [], more: false }), written: {} });
		assert.equal((await shown("[data-factory-empty]")).textContent, `No runs in ${FOLDER}`);
		assert.ok(gone("[data-factory-run]"));
		assert.deepEqual(on.errors, []);
	});

	it("shows a refusal in its words, and reads again on Refresh", async () => {
		let refusing = true;
		const on = await opened({
			list: () => {
				if (refusing) throw forbidden("factory: unreachable", { message: UNREACHABLE });
				return RUNS;
			},
			written: {},
		});
		assert.equal((await shown("[data-error-line]")).textContent, "The machine can't be reached now.");
		assert.ok(gone("[data-factory-run]") && gone("[data-factory-empty]"), "no list, and no empty folder either");
		refusing = false;
		await on.user.click(await on.screen.findByRole("button", { name: "Refresh" }));
		await shown('[data-factory-run="toggle"]');
		assert.ok(gone("[data-error-line]"), "the refusal's line is gone");
	});

	it("reads the list again on Refresh, and shows what changed", async () => {
		let runs = RUNS;
		const on = await opened({ list: () => runs, written: {} });
		await shown('[data-factory-run="toggle"]');
		const before = calls(on, "list").length;
		runs = { ...RUNS, runs: [{ ...RUNS.runs[0]!, run: "newest" }, ...RUNS.runs] };
		await on.user.click(await on.screen.findByRole("button", { name: "Refresh" }));
		await shown('[data-factory-run="newest"]');
		assert.equal(calls(on, "list").length, before + 1, "one read per Refresh");
	});
});

describe("a choice", () => {
	it("of a run shows its notes and steps: how long each took and how it ended", async () => {
		const on = await opened(world());
		await on.user.click(await shown('[data-factory-run="toggle"]'));
		assert.equal(piece(on), "toggle");
		await waitFor(async () =>
			assert.equal(
				((await shown("[data-factory-notes-text]")) as HTMLTextAreaElement).value,
				"# toggle\n\n- Was it merged? Yes.\n",
			),
		);
		const steps = [...document.querySelectorAll<HTMLElement>("[data-factory-step]")];
		assert.deepEqual(
			steps.map((step) => [step.dataset.factoryStep, step.dataset.factoryEnding]),
			[
				["01-align", "done"],
				["02-implement", "failed"],
				["03-review", "open"],
				["04-verify", "unknown"],
			],
		);
		assert.match(steps[0]?.textContent ?? "", /align/);
		assert.match(steps[0]?.textContent ?? "", /1 min 45 s/);
		assert.match(steps[1]?.textContent ?? "", /13 s/);
		assert.match(steps[1]?.textContent ?? "", /exit code 2/);
		assert.match(steps[2]?.textContent ?? "", /running or killed/);
		assert.equal(document.querySelector('[data-factory-run="toggle"]')?.getAttribute("aria-current"), "true");
		assert.deepEqual(on.errors, []);
	});

	it("of a step shows its flags and files, of a file its text; Back undoes each", async () => {
		const on = await opened(world());
		await on.user.click(await shown('[data-factory-run="toggle"]'));
		await on.user.click(await shown('[data-factory-step="01-align"]'));
		assert.equal(piece(on), "toggle/01-align");
		assert.deepEqual(calls(on, "step").at(-1), { run: "toggle", step: "01-align" });
		assert.match((await shown('[data-factory-flag="model"]')).textContent, /opencode-go\/glm-5.4/);
		assert.match((await shown('[data-factory-flag="api-key"]')).textContent, /env:\/\/OPENCODE_API_KEY/);
		assert.match((await shown("[data-factory-missing]")).textContent, /session/);
		const files = [...document.querySelectorAll<HTMLElement>("[data-factory-file]")];
		assert.deepEqual(
			files.map((file) => file.dataset.factoryFile),
			["log", "out/brief.md"],
		);
		// A Markdown file is rendered: its heading is a heading.
		await on.user.click(files[1]!);
		assert.equal(piece(on), "toggle/01-align/out/brief.md");
		assert.equal((await on.screen.findByRole("heading", { name: "Brief" })).textContent, "Brief");
		assert.ok(gone("[data-factory-cut]"), "a whole file says nothing about a cut");
		on.back();
		await shown('[data-factory-file="log"]');
		assert.equal(piece(on), "toggle/01-align");
		assert.ok(gone("[data-factory-text]"), "the file is closed");
		// Any other file is shown as it is, and says when it is only a part.
		await on.user.click(await shown('[data-factory-file="log"]'));
		assert.equal((await shown("[data-factory-text] pre")).textContent, "end of the log");
		assert.match((await shown("[data-factory-cut]")).textContent, /Only the last 14 characters are shown/);
		on.back();
		on.back();
		await shown('[data-factory-step="01-align"]');
		assert.equal(piece(on), "toggle");
		assert.ok(gone("[data-factory-flag]"), "the step is closed");
		// The notes stay while the reader looks around the run.
		assert.ok(!gone("[data-factory-notes-text]"));
		assert.deepEqual(on.errors, []);
	});

	it("is read from the address the page arrives at", async () => {
		const on = await opened(world(), { piece: "toggle/01-align/out/brief.md" });
		await on.screen.findByRole("heading", { name: "Brief" });
		assert.equal(document.querySelector('[data-factory-run="toggle"]')?.getAttribute("aria-current"), "true");
		assert.ok(
			calls(on, "readFile").some((args) => (args as { file: string; step?: string }).file === "out/brief.md"),
			"the file was read",
		);
		assert.ok(!gone('[data-factory-notes-of="toggle"]'), "the run's notes beside it");
	});

	it("of a replay offers its table, a file of the run itself", async () => {
		const on = await opened(world());
		await on.user.click(await shown('[data-factory-run="settings"]'));
		assert.match((await shown("[data-factory-replays]")).textContent, /toggle\/02-review/);
		await on.user.click(await on.screen.findByRole("button", { name: "Replay table" }));
		assert.equal(piece(on), "settings/replay.md");
		await on.screen.findByRole("table");
	});

	it("of a file that can't be read shows the refusal's words", async () => {
		await opened(world(), { piece: "toggle/01-align/out/none.md" });
		assert.equal(
			(await shown("[data-factory-text] [data-error-line]")).textContent,
			"The machine can't be reached now.",
		);
	});
});

describe("notes", () => {
	it("are saved with Write, and the list then shows the run's mark", async () => {
		const served = world();
		const on = await opened(served);
		await on.user.click(await shown('[data-factory-run="settings"]'));
		const field = (await shown("[data-factory-notes-text]")) as HTMLTextAreaElement;
		await waitFor(() => assert.equal(field.value, notesTemplate("settings")));
		const save = await on.screen.findByRole("button", { name: "Save" });
		assert.equal(
			save.hasAttribute("disabled") || save.getAttribute("aria-disabled") === "true",
			true,
			"nothing to save",
		);
		await on.user.type(field, "Merged.");
		assert.equal((await shown("[data-factory-unsaved]")).textContent, "Not saved yet");
		// The list answers the mark once the notes are written.
		served.list = () => ({
			...RUNS,
			runs: RUNS.runs.map((run) => (run.run === "settings" ? { ...run, notes: "settings" in served.written } : run)),
		});
		await on.user.click(save);
		await waitFor(() => assert.deepEqual(served.written, { settings: `${notesTemplate("settings")}Merged.` }));
		assert.deepEqual(calls(on, "writeNotes"), [
			{ run: "settings", was: notesTemplate("settings"), text: `${notesTemplate("settings")}Merged.` },
		]);
		await waitFor(() =>
			assert.equal(
				document.querySelector<HTMLElement>('[data-factory-run="settings"]')?.dataset.factoryNotes,
				"yes",
			),
		);
		await shown("[data-factory-saved]");
		assert.ok(gone("[data-factory-unsaved]"));
		assert.equal(field.value, `${notesTemplate("settings")}Merged.`, "what was typed stays");
		assert.deepEqual(on.errors, []);
	});

	it("have no Save for a reader with Read alone, who reads them all the same", async () => {
		const on = await opened(world(), { ticks: ["read"], piece: "toggle" });
		const notes = await shown("[data-factory-notes-of]");
		await waitFor(() => assert.match(notes.textContent, /Was it merged\? Yes\./));
		assert.ok(on.screen.queryByRole("button", { name: "Save" }) === null, "no Save");
		assert.ok(gone("[data-factory-notes-text]"), "no field to type in");
		assert.deepEqual(calls(on, "writeNotes"), []);
		assert.deepEqual(on.errors, []);
	});

	it("lose their Save when Write is taken back", async () => {
		const on = await opened(world(), { piece: "toggle" });
		await on.screen.findByRole("button", { name: "Save" });
		on.behavior.setTicks(thing, ["read"]);
		await waitFor(() => assert.ok(on.screen.queryByRole("button", { name: "Save" }) === null));
	});

	it("that changed since they were read are not written over: the page says so, and reads them when asked", async () => {
		const served = world();
		const on = await opened(served, { piece: "toggle" });
		const field = (await shown("[data-factory-notes-text]")) as HTMLTextAreaElement;
		await on.user.type(field, "More.");
		served.written.toggle = "Written in a terminal.";
		await on.user.click(await on.screen.findByRole("button", { name: "Save" }));
		await shown("[data-factory-changed]");
		assert.match(field.value, /More\.$/, "what was typed stays");
		assert.equal(served.written.toggle, "Written in a terminal.");
		assert.ok(gone("[data-factory-saved]"));
		// Reading the file drops what was typed, and a save works again.
		await on.user.click(await on.screen.findByRole("button", { name: "Load the file" }));
		await waitFor(() =>
			assert.equal(
				document.querySelector<HTMLTextAreaElement>("[data-factory-notes-text]")?.value,
				"Written in a terminal.",
			),
		);
		assert.ok(gone("[data-factory-changed]"));
		await on.user.type(await shown("[data-factory-notes-text]"), " Mine.");
		await on.user.click(await on.screen.findByRole("button", { name: "Save" }));
		await shown("[data-factory-saved]");
		// The next save goes by what this one wrote.
		await on.user.type(await shown("[data-factory-notes-text]"), " Again.");
		await on.user.click(await on.screen.findByRole("button", { name: "Save" }));
		await waitFor(() => assert.equal(served.written.toggle, "Written in a terminal. Mine. Again."));
		assert.deepEqual(on.errors, []);
	});

	it("say why a save was refused, and keep what was typed", async () => {
		const served = world();
		const on = await opened(served, { piece: "toggle" });
		const field = (await shown("[data-factory-notes-text]")) as HTMLTextAreaElement;
		await waitFor(() => assert.notEqual(field.value, ""));
		served.refusing = true;
		await on.user.type(field, "More.");
		await on.user.click(await on.screen.findByRole("button", { name: "Save" }));
		assert.equal(
			(await shown("[data-factory-notes-of] [data-error-line]")).textContent,
			"Writing notes needs Use on the machine.",
		);
		assert.match(field.value, /More\.$/);
		assert.ok(gone("[data-factory-saved]"));
	});
});
