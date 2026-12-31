// The runs view in a real browser (`openPage`: a test server and a headless Chromium), for its look: the three columns
// on a desktop, one column on a phone, and screenshots of each level (`PI_ROAM_SHOTS`, else /tmp/pi-roam-shots/).
// Skipped in a plain `npm test`: run it with `PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<a Chromium> npm test`. It shows a
// folder of its own; `FACTORY_PI_LOOK=<folder>` shows that runs folder instead (read, never written), with
// `FACTORY_PI_LOOK_AT=<run>/<step>/<file>` as the choice to look at.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	targetPath,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { RunsKind, RunsView } from "../contract.ts";
import { factoryPlugin } from "../plugin.ts";
import { RunsRoute } from "../runs-route.ts";
import { mirrored } from "./mirror.ts";

/** The plugin as the test server loads it: a copy outside this folder (`mirror.ts` says why). */
let plugin: Awaited<ReturnType<typeof mirrored>>;
/** The runs folder shown: the test's own, or the one `FACTORY_PI_LOOK` names. */
let runs: string;
let own: string | undefined;

/** A long Markdown text: a brief of many paragraphs. */
const BRIEF = `# Brief\n\nA toggle for the screen.\n\n${Array.from({ length: 40 }, (_, at) => `${at + 1}. A step of the plan, said in a sentence that is long enough to wrap in a narrow column.`).join("\n")}\n`;

before(async () => {
	if (BROWSER_SKIP !== false) return;
	plugin = await mirrored();
	if (process.env.FACTORY_PI_LOOK !== undefined) {
		runs = process.env.FACTORY_PI_LOOK;
		return;
	}
	own = await realpath(await mkdtemp(join(tmpdir(), "factory-look-")));
	runs = own;
	const file = async (path: string, text: string) => {
		await mkdir(join(runs, path, ".."), { recursive: true });
		await writeFile(join(runs, path), text);
	};
	for (let at = 0; at < 24; at++) {
		const run = at === 0 ? "toggle" : `run-${String(at).padStart(2, "0")}-with-a-long-name`;
		const started = new Date(Date.UTC(2026, 11, 30 - at, 12, 33)).toISOString();
		await file(`${run}/run.json`, JSON.stringify({ started, by: at % 3 === 2 ? "replay" : "call" }));
		await file(`${run}/notes.md`, `# ${run}\n\n- Was it merged?${at % 2 === 0 ? " Yes." : ""}\n`);
		await file(
			`${run}/01-align/step.json`,
			JSON.stringify({
				module: "align",
				flags: {
					model: "opencode-go/glm-5.4",
					"api-key": "env://OPENCODE_API_KEY",
					environment: "node:26-bookworm",
				},
				source: "5d1f0c2b7a",
				factory: {
					tree: "ba951a9bc207b283ca4bbd507e00998f85d6ffd7",
					commit: "3c18f1f2f379587d273d6f961be982695b3af9b7",
				},
				started,
				ended: new Date(Date.parse(started) + 105_000).toISOString(),
				exitCode: 0,
			}),
		);
		await file(`${run}/01-align/in/task`, "Add a toggle.");
		await file(`${run}/01-align/out/brief.md`, BRIEF);
		await file(`${run}/01-align/out/brief.json`, '{ "summary": "A toggle" }');
		await file(`${run}/01-align/log`, Array.from({ length: 200 }, (_, line) => `line ${line} of the log`).join("\n"));
		await file(`${run}/02-review/step.json`, JSON.stringify({ module: "review", flags: {}, factory: {}, started }));
	}
});

after(async () => {
	await plugin?.remove();
	if (own !== undefined) await rm(own, { recursive: true, force: true });
});

let page: OpenedPage | undefined;
afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The page at a new runs thing in Pi, signed in as the owner, at `viewport`; `go` opens a choice of its view. */
async function opened(viewport: Viewport): Promise<{ on: OpenedPage; go(piece: string): Promise<void> }> {
	const on = await openPage({ plugins: [plugin.root], as: owner, viewport }, context);
	page = on;
	const { pi, thing } = await on.server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const by = { kind: "plugin", plugin: factoryPlugin.name } as const;
		const made = await makeThing(things, RunsKind, { workspace: pi, name: "Runs", input: { folder: runs }, by }, ctx);
		return { pi, thing: made.thing };
	}, context);
	const go = (piece: string) =>
		on.open(
			targetPath(
				[pi],
				{ kind: "thing", workspace: pi, thing },
				{ kind: "view", view: RunsView },
				piece === "" ? [] : piece.split("/"),
			),
		);
	return { on, go };
}

/** The choice the screenshots look at: the test's own, or `FACTORY_PI_LOOK_AT`. */
const AT = process.env.FACTORY_PI_LOOK_AT ?? "toggle/01-align/out/brief.md";
const choice = RunsRoute.parse(AT.split("/"))?.value ?? {};

/** The pieces of the levels on the way to the choice: the list, the run, the step, the file. */
const LEVELS: readonly (readonly [string, string])[] = [
	["list", ""],
	["run", choice.run ?? ""],
	["step", choice.step === undefined ? "" : `${choice.run}/${choice.step}`],
	["file", choice.file === undefined ? "" : AT],
];

describe("the runs view in a browser", { skip: BROWSER_SKIP }, () => {
	for (const [name, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`shows each level on a ${name}`, async () => {
			const { on, go } = await opened(viewport);
			const seen = new Set<string>();
			for (const [level, piece] of LEVELS) {
				if (seen.has(piece)) continue;
				seen.add(piece);
				await go(piece);
				await on.browser.wait('document.querySelector("[data-factory-run]") !== null');
				if (level === "run")
					await on.browser.wait('document.querySelector("[data-factory-notes-of] textarea") !== null');
				if (level === "step")
					await on.browser.wait('document.querySelector("[data-factory-flag], [data-factory-file]") !== null');
				if (level === "file")
					await on.browser.wait(
						'document.querySelector("[data-factory-text] pre, [data-factory-text] h1, [data-factory-text] p") !== null',
					);
				await on.browser.screenshot(join(SHOTS, `factory-${name}-${level}.png`));
			}
			assert.deepEqual(on.browser.errors, []);
		});
	}
});
