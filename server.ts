// The runs kind on the server: where a runs thing's folder is (a value per thing that the base stores and retires
// with it), and the files read on its machine at each call. A call names another thing, the machine, so it checks the
// caller there first (`placeReachNow`: Use or Read for a person, Work for an agent), then reaches the machine, and
// passes every path through `reachablePath` before it reads or writes it. Names are checked before a path is built
// from them (`records.ts`): a record can hold secrets, and nothing outside a run is read by name.
import {
	appendedPath,
	type Context,
	type Ctx,
	defineFacet,
	forbidden,
	invalid,
	isChordError,
	obj,
	type PiRoamPrincipal,
	str,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { type FileError, OneThing, type Result, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { type PlaceReach, placeReachNow, reachablePath } from "@earendil-works/pi-roam/v1/server/files";
import { type FileText, type RunRow, RunsKind, type StepFile, type StepRow } from "./contract.ts";
import { messages } from "./messages.ts";
import { factoryPlugin } from "./plugin.ts";
import {
	cutText,
	DEFAULT_FOLDER,
	FILES_MAX,
	fileSegments,
	hasNotes,
	isRunFile,
	isRunName,
	isStepName,
	newestFirst,
	parseRun,
	parseStep,
	READ_MAX,
	RUNS_MAX,
	type RunInfo,
	STEPS_MAX,
	type StepInfo,
	stepOrder,
	wholeUtf8,
} from "./records.ts";

/** Where a runs thing's folder is: its machine, and the folder as given (empty: Factory's own, in the home). */
const Where = factoryPlugin.thingValue(RunsKind, "where", {
	version: 1,
	schema: obj({ machine: str<MachineId>(), folder: str() }),
	empty: { machine: "" as MachineId, folder: "" },
});

export default defineFacet((host) => {
	thingServer(host, RunsKind, {
		values: [Where],
		implement: ({ thing, workspace, caller, self }) => {
			const where = Where.at(self, thing);
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			/**
			 * The runs folder for this caller, now: the caller's reach on the machine at the place read first (refused
			 * with the machine rule's words when it has none), then the machine reached. Nothing is read yet.
			 */
			const open = async (ctx: Ctx<PiRoamPrincipal>): Promise<Opened> => {
				const { machine, folder } = where.value.value;
				if (machine === "") throw noMachine();
				const reach = await placeReachNow(things, { workspace, machine }, caller, ctx);
				if (reach.kind === "none") throw forbidden(reach.denial.text, { message: reach.denial.message });
				let at: MachineHost | undefined;
				try {
					at = await reachMachine(things, keep.value, workspace, machine, ctx);
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					throw unreachable(machine, String(error));
				}
				if (at === undefined) throw unreachable(machine, "no machine");
				return {
					at,
					reach,
					// The home is a full path in its machine's spelling, so it has rules to join by.
					typed: folder === "" ? appendedPath(at.home, DEFAULT_FOLDER)! : folder,
					real: (path) => reachablePath(at, reach, workspace, path, ctx),
				};
			};
			return {
				machine: () => self.derive([where.value], ([{ machine }]) => machine),
				folder: () => self.derive([where.value], ([{ folder }]) => folder),
				list: async (_args, ctx) => {
					const opened = await open(ctx);
					let root: string;
					try {
						root = await opened.real(opened.typed);
					} catch (error) {
						// A folder that isn't there yet holds no runs: Factory makes it at its first call.
						if (isMissing(error)) return { folder: opened.typed, runs: [], more: false };
						throw error;
					}
					const names = must(await opened.at.env.listDir(root, ctx))
						.filter((entry) => entry.kind === "directory" && isRunName(entry.name))
						.map((entry) => entry.name);
					// Every run's start first (the order needs it), then the rest of the newest ones only.
					const started = await inTurns(names, 16, async (run) => {
						const info = parseRun((await smallText(opened, below(root, run, "run.json"), ctx))?.text);
						return { run, info, ...(info?.started === undefined ? {} : { started: info.started }) };
					});
					const newest = newestFirst(started);
					const runs = await inTurns(newest.slice(0, RUNS_MAX), 8, ({ run, info }) =>
						runRow(opened, root, run, info, ctx),
					);
					return { folder: root, runs, more: newest.length > RUNS_MAX };
				},
				step: async ({ run, step }, ctx) => {
					checkRun(run);
					checkStep(step);
					const opened = await open(ctx);
					const folder = await opened.real(below(opened.typed, run, step));
					const info = parseStep((await smallText(opened, below(folder, "step.json"), ctx))?.text);
					const files = [
						...(await fileAt(opened, folder, "log", ctx)),
						...(await fileAt(opened, folder, "conversation.jsonl", ctx)),
						...(await filesIn(opened, folder, "in", ctx)),
						...(await filesIn(opened, folder, "out", ctx)),
						...(await filesIn(opened, folder, "out/replies", ctx)),
					];
					return {
						step: stepRow(step, info),
						flags: info?.flags ?? {},
						...(info?.source === undefined ? {} : { source: info.source }),
						factory: info?.factory ?? {},
						missing: info?.missing ?? [],
						files,
					};
				},
				readFile: async ({ run, step, file }, ctx) => {
					checkRun(run);
					if (step !== undefined) checkStep(step);
					const segments = fileSegments(file);
					// Of a run itself only its own files: a step's are read through the step.
					if (segments === undefined || (step === undefined && !isRunFile(file))) throw badFile(file);
					const opened = await open(ctx);
					const path = below(opened.typed, run, ...(step === undefined ? [] : [step]), ...segments);
					// A log ends with what went wrong, so its end is kept.
					const keep = step !== undefined && file === "log" ? "end" : "start";
					return fileText(opened.at, await opened.real(path), keep, ctx);
				},
				writeNotes: async ({ run, was, text }, ctx) => {
					checkRun(run);
					const opened = await open(ctx);
					// As Files: a person with Read alone reads the place's folders and writes nothing.
					if (opened.reach.kind !== "use")
						throw forbidden("factory: writing notes needs Use on the machine", {
							message: messages.message("needsUse"),
						});
					// The run must be there: no folder is made for a name.
					const folder = await opened.real(below(opened.typed, run));
					let notes: string;
					let now = "";
					try {
						notes = await opened.real(below(folder, "notes.md"));
						// Read as `readFile` reads it, so the same file is the same text.
						now = (await fileText(opened.at, notes, "start", ctx)).text;
					} catch (error) {
						if (!isMissing(error)) throw error;
						// A run without notes yet: written into the run's folder, which was checked.
						notes = below(folder, "notes.md");
					}
					if (now !== was) return { written: false };
					must(await opened.at.env.writeFile(notes, text, ctx));
					return { written: true };
				},
			};
		},
		/** Where the new thing's runs are, before the commit that makes it: This device when no machine is given. */
		making: async ({ thing, input }, ctx) => {
			const machine = input.machine ?? (await thisDevice(ctx));
			await Where.start(thing, { machine, folder: input.folder ?? "" }, ctx);
		},
	});
});

/** A runs folder opened for one call: the machine, what the caller reaches there, and the check of each path. */
type Opened = {
	readonly at: MachineHost;
	readonly reach: Exclude<PlaceReach, { readonly kind: "none" }>;
	/** The runs folder as given, a full path, not checked yet. */
	readonly typed: string;
	/** `path` as the caller may name it, its links followed: the check before each read or write (`reachablePath`). */
	real(path: string): Promise<string>;
};

/** The most bytes read of a run.json, a step.json or a notes.md for the list. */
const SMALL_BYTES = 256 * 1024;

/** The most bytes read of a file for its text: a character of the answer has at most three in UTF-8. */
const READ_BYTES = 3 * READ_MAX;

/** This device's machine, refused when Pi has none. */
async function thisDevice(ctx: Ctx<PiRoamPrincipal>): Promise<MachineId> {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (device === "") throw noMachine();
	// This device's one thing implements the machine interface.
	return device as MachineId;
}

/** `names` below `folder`, a full path in its machine's spelling. The names are checked ones: none leads out. */
function below(folder: string, ...names: string[]): string {
	return appendedPath(folder, names.join("/"))!;
}

/** `result`'s value, or the machine's failure as the caller reads it. */
function must<T>(result: Result<T, FileError>): T {
	if (result.ok) return result.value;
	throw invalid("args", `factory: ${result.error.message}`, {
		message: messages.message("failed", result.error.message),
	});
}

/** Whether `error` is the refusal of a path that names nothing (Files' `notFound`, thrown by `reachablePath`). */
function isMissing(error: unknown): boolean {
	if (!isChordError(error)) return false;
	return (error.details as { readonly message?: { readonly key?: string } } | undefined)?.message?.key === "notFound";
}

/** `fn` of each of `items`, at most `limit` at a time, in their order. */
async function inTurns<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let next = 0;
	const turn = async () => {
		while (next < items.length) {
			const at = next++;
			results[at] = await fn(items[at]!);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, turn));
	return results;
}

/** The first `max` bytes of the file at `real`, or its last, and its size. */
async function bytesOf(
	at: MachineHost,
	real: string,
	max: number,
	keep: "start" | "end",
	context: Context,
): Promise<{ bytes: Uint8Array; offset: number; size: number }> {
	// The path is resolved already, so its last name is no link.
	const reader = must(await at.env.openBinaryReader(real, { noFollow: true }, context));
	try {
		const { size } = must(await reader.info(context));
		const length = Math.min(size, max);
		const offset = keep === "end" ? size - length : 0;
		return { bytes: must(await reader.read(offset, length, context)), offset, size };
	} finally {
		await reader.close(context);
	}
}

/**
 * The text of the small file at `path` (a run.json, a step.json, notes.md), `cut` when it is longer than what the list
 * reads; `undefined` when it can't be read, for whatever reason: the list then shows what is known.
 */
async function smallText(
	opened: Opened,
	path: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ text: string; cut: boolean } | undefined> {
	try {
		const { bytes, size } = await bytesOf(opened.at, await opened.real(path), SMALL_BYTES, "start", ctx);
		return { text: new TextDecoder().decode(bytes), cut: bytes.length < size };
	} catch {
		// A call that was cancelled ends; any other failure is this file's alone.
		ctx.abortSignal?.throwIfAborted();
		return undefined;
	}
}

/** The directory entries of `path`, none when it can't be listed (it isn't there, or is no folder). */
async function entriesOf(opened: Opened, path: string, ctx: Ctx<PiRoamPrincipal>) {
	try {
		const listed = await opened.at.env.listDir(await opened.real(path), ctx);
		return listed.ok ? listed.value : [];
	} catch {
		ctx.abortSignal?.throwIfAborted();
		return [];
	}
}

/** Run `run` of the folder `root` as the list shows it, `info` its run.json as read. */
async function runRow(
	opened: Opened,
	root: string,
	run: string,
	info: RunInfo | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<RunRow> {
	const notes = await smallText(opened, below(root, run, "notes.md"), ctx);
	const names = (await entriesOf(opened, below(root, run), ctx))
		.filter((entry) => entry.kind === "directory" && isStepName(entry.name))
		.map((entry) => entry.name)
		.sort(stepOrder)
		.slice(0, STEPS_MAX);
	const steps: StepRow[] = [];
	for (const step of names)
		steps.push(stepRow(step, parseStep((await smallText(opened, below(root, run, step, "step.json"), ctx))?.text)));
	return {
		run,
		...info,
		unreadable: info === undefined,
		// Notes longer than what is read here are no template.
		notes: notes !== undefined && (notes.cut || hasNotes(notes.text, run)),
		steps,
	};
}

/** Step `step` as a list shows it, `info` its step.json as read. */
function stepRow(step: string, info: StepInfo | undefined): StepRow {
	return {
		step,
		...(info?.module === undefined ? {} : { module: info.module }),
		...(info?.started === undefined ? {} : { started: info.started }),
		...(info?.ended === undefined ? {} : { ended: info.ended }),
		...(info?.exitCode === undefined ? {} : { exitCode: info.exitCode }),
		unreadable: info === undefined,
	};
}

/** File `name` of the step's folder `folder` when it is a file: one row, else none. */
async function fileAt(opened: Opened, folder: string, name: string, ctx: Ctx<PiRoamPrincipal>): Promise<StepFile[]> {
	try {
		const info = await opened.at.env.fileInfo(await opened.real(below(folder, name)), ctx);
		return info.ok && info.value.kind === "file" ? [{ file: name, size: info.value.size }] : [];
	} catch {
		ctx.abortSignal?.throwIfAborted();
		return [];
	}
}

/** The files right in `inner` (`in`, `out`, `out/replies`) of the step's folder `folder`, by name; no folders or links. */
async function filesIn(opened: Opened, folder: string, inner: string, ctx: Ctx<PiRoamPrincipal>): Promise<StepFile[]> {
	return (await entriesOf(opened, below(folder, inner), ctx))
		.filter((entry) => entry.kind === "file" && fileSegments(entry.name)?.length === 1)
		.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
		.slice(0, FILES_MAX)
		.map((entry) => ({ file: `${inner}/${entry.name}`, size: entry.size }));
}

/** The text of the file at `real`: at most `READ_MAX` characters, its start or its end; refused for a file of bytes. */
async function fileText(at: MachineHost, real: string, keep: "start" | "end", context: Context): Promise<FileText> {
	const { bytes, offset, size } = await bytesOf(at, real, READ_BYTES, keep, context);
	if (bytes.includes(0))
		throw invalid("args", "factory: the file is no text", { message: messages.message("notText") });
	const window = wholeUtf8(bytes, { start: offset > 0, end: offset + bytes.length < size });
	const { text, cut } = cutText(new TextDecoder().decode(window), READ_MAX, keep);
	return { text, cut: cut || bytes.length < size, size };
}

/** Refuses `run` unless it is a run's name. */
function checkRun(run: string): void {
	if (!isRunName(run))
		throw invalid("args", "factory: that is no run's name", { message: messages.message("badRun") });
}

/** Refuses `step` unless it is a step's name. */
function checkStep(step: string): void {
	if (!isStepName(step))
		throw invalid("args", "factory: that is no step's name", { message: messages.message("badStep") });
}

/** The refusal of `file`, which is no file of a run or a step that can be read. */
function badFile(file: string) {
	return invalid("args", `factory: ${JSON.stringify(file)} is no file of a run that can be read`, {
		message: messages.message("badFile"),
	});
}

/** The refusal when there is no machine to read on. */
function noMachine() {
	return forbidden("factory: no machine for the runs", { message: messages.message("noMachine") });
}

/** The refusal of a machine that can't be reached (`why`: how its connect failed). */
function unreachable(machine: MachineId, why: string) {
	return invalid("args", `factory: machine ${machine} can't be reached: ${why}`, {
		message: messages.message("unreachable"),
	});
}
