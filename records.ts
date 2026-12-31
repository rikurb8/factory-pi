// What Factory keeps of a run, read without Pi: the names checked before a path is built from them, run.json and
// step.json read leniently, the order of runs and steps, text cut to a bound, how long a step took and how it ended.
// Pure functions: the server facet reads the files and the page draws what these answer. The format is Factory's
// (its docs/record-and-replay.md, "What is kept", and runs/record.ts: `Run`, `Step`, `newRun`).

/** The most runs a list answers. */
export const RUNS_MAX = 200;

/** The most steps a run is listed with. */
export const STEPS_MAX = 100;

/** The most files a step's folder (`in`, `out`, `out/replies`) is listed with. */
export const FILES_MAX = 200;

/** The most characters a read answers of a file. */
export const READ_MAX = 200_000;

/** The most characters notes may have. */
export const NOTES_MAX = 100_000;

/** The most characters kept of a text field of run.json or step.json. */
export const FIELD_MAX = 500;

/** The most flags kept of a step, and the most characters of a flag's value. */
export const FLAGS_MAX = 100;
export const FLAG_VALUE_MAX = 2_000;

/** The most characters a run's, a step's or a file segment's name may have. */
export const NAME_MAX = 200;

/** Where Factory keeps its runs, from the home folder, unless `FACTORY_RUNS` names another folder. */
export const DEFAULT_FOLDER = ".local/state/factory/runs";

/** The folder beside the runs that holds each source file once: never a run. */
const FILES_REPOSITORY = "files.git";

/** The files of a run itself that can be read. */
export const RUN_FILES = ["notes.md", "run.json", "replay.md", "replay.json"] as const;

/** Whether `name` is a run's name as Factory takes one: no path, no hidden folder, not `files.git`. */
export function isRunName(name: string): boolean {
	return name.length <= NAME_MAX && /^\w[\w.-]*$/.test(name) && name !== FILES_REPOSITORY;
}

/** Whether `name` is a step's folder: a number, a dash and the module. */
export function isStepName(name: string): boolean {
	return name.length <= NAME_MAX && /^\d+-[\w-]+$/.test(name);
}

/**
 * The segments of `file`, a path below a run or a step with `/` between them: one to three, each of letters, digits,
 * `_`, `.` and `-`, none `.` or `..`. `undefined` for anything else, so no name leads out of its folder.
 */
export function fileSegments(file: string): string[] | undefined {
	const segments = file.split("/");
	if (segments.length > 3) return undefined;
	const plain = (segment: string) =>
		segment.length <= NAME_MAX && /^[\w.-]+$/.test(segment) && segment !== "." && segment !== "..";
	return segments.every(plain) ? segments : undefined;
}

/** Whether `file` is one of a run's own files (`RUN_FILES`). */
export function isRunFile(file: string): boolean {
	return (RUN_FILES as readonly string[]).includes(file);
}

/** What is known of a run.json: each field only when it is a text. */
export type RunInfo = { started?: string; by?: string; replays?: string };

/** What is known of a step.json: each field only when it has its type. */
export type StepInfo = {
	module?: string;
	flags: Record<string, string>;
	source?: string;
	factory: { tree?: string; commit?: string };
	missing: string[];
	started?: string;
	ended?: string;
	exitCode?: number | null;
};

/** `text` as a JSON object, `undefined` when it is none. */
function objectOf(text: string | undefined): Record<string, unknown> | undefined {
	if (text === undefined) return undefined;
	try {
		const value: unknown = JSON.parse(text);
		return typeof value === "object" && value !== null && !Array.isArray(value)
			? (value as Record<string, unknown>)
			: undefined;
	} catch {
		return undefined;
	}
}

/** `{ [name]: value }` when `value` is a text (at most `max` characters of it), else nothing. */
function field<N extends string>(name: N, value: unknown, max = FIELD_MAX): { [K in N]?: string } {
	return (typeof value === "string" ? { [name]: value.slice(0, max) } : {}) as { [K in N]?: string };
}

/** run.json's `text` with what it has; `undefined` when it is no JSON object (or there is no file). */
export function parseRun(text: string | undefined): RunInfo | undefined {
	const run = objectOf(text);
	if (run === undefined) return undefined;
	return { ...field("started", run.started), ...field("by", run.by), ...field("replays", run.replays) };
}

/** step.json's `text` with what it has; `undefined` when it is no JSON object (or there is no file). */
export function parseStep(text: string | undefined): StepInfo | undefined {
	const step = objectOf(text);
	if (step === undefined) return undefined;
	const flags: Record<string, string> = {};
	const given = typeof step.flags === "object" && step.flags !== null && !Array.isArray(step.flags) ? step.flags : {};
	for (const [flag, value] of Object.entries(given).slice(0, FLAGS_MAX))
		if (typeof value === "string") flags[flag.slice(0, FIELD_MAX)] = value.slice(0, FLAG_VALUE_MAX);
	const factory = typeof step.factory === "object" && step.factory !== null ? step.factory : {};
	const missing = Array.isArray(step.missing) ? step.missing : [];
	const exitCode =
		step.exitCode === null || Number.isInteger(step.exitCode) ? (step.exitCode as number | null) : undefined;
	return {
		...field("module", step.module),
		flags,
		...field("source", step.source),
		factory: {
			...field("tree", (factory as Record<string, unknown>).tree),
			...field("commit", (factory as Record<string, unknown>).commit),
		},
		missing: missing
			.filter((flag) => typeof flag === "string")
			.slice(0, FLAGS_MAX)
			.map((flag) => flag.slice(0, FIELD_MAX)),
		...field("started", step.started),
		...field("ended", step.ended),
		...(exitCode === undefined ? {} : { exitCode }),
	};
}

/** The notes.md Factory writes for a new run `run` (`newRun` in its runs/record.ts). */
export function notesTemplate(run: string): string {
	return `# ${run}\n\n- Was it merged?\n- What did you change first?\n- Which findings were wrong, and what was missed?\n`;
}

/** Whether notes `text` of run `run` say anything: not missing, not empty, not the template (line ends aside). */
export function hasNotes(text: string | undefined, run: string): boolean {
	if (text === undefined) return false;
	const plain = (notes: string) => notes.replaceAll("\r\n", "\n").trim();
	return plain(text) !== "" && plain(text) !== plain(notesTemplate(run));
}

/** `started` as a time, `undefined` when it is none. */
function timeOf(started: string | undefined): number | undefined {
	const time = started === undefined ? Number.NaN : Date.parse(started);
	return Number.isNaN(time) ? undefined : time;
}

/** `runs` newest first by their start; those without one after them, by name. A new list. */
export function newestFirst<T extends { readonly run: string; readonly started?: string }>(runs: readonly T[]): T[] {
	const byName = (a: T, b: T) => (a.run < b.run ? -1 : a.run > b.run ? 1 : 0);
	return [...runs].sort((a, b) => {
		const [at, bt] = [timeOf(a.started), timeOf(b.started)];
		if (at === undefined || bt === undefined) return at === bt ? byName(a, b) : at === undefined ? 1 : -1;
		return bt - at || byName(a, b);
	});
}

/** The order of two steps' folders: by number, then by name (Factory's `stepsOf`). */
export function stepOrder(a: string, b: string): number {
	return Number.parseInt(a, 10) - Number.parseInt(b, 10) || (a < b ? -1 : a > b ? 1 : 0);
}

/** Whether `unit` is the first half of a character of two units. */
const isHigh = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;

/** Whether `unit` is the second half of a character of two units. */
const isLow = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;

/**
 * At most `max` characters of `text`: its start, or its end (`keep`), and whether anything was left out. A character
 * of two units is kept whole or not at all.
 */
export function cutText(text: string, max: number, keep: "start" | "end"): { text: string; cut: boolean } {
	if (text.length <= max) return { text, cut: false };
	if (keep === "start") {
		const end = isHigh(text.charCodeAt(max - 1)) ? max - 1 : max;
		return { text: text.slice(0, end), cut: true };
	}
	const from = text.length - max;
	return { text: text.slice(isLow(text.charCodeAt(from)) ? from + 1 : from), cut: true };
}

/**
 * `bytes`, a window of a UTF-8 file, without the bytes of a character the window cut in half: at its start when the
 * file goes on before it (`cut.start`), at its end when it goes on after (`cut.end`). A view of the same bytes.
 */
export function wholeUtf8(bytes: Uint8Array, cut: { readonly start: boolean; readonly end: boolean }): Uint8Array {
	let from = 0;
	let to = bytes.length;
	// A character's later bytes are 10xxxxxx: at most three of them start a window that begins inside one.
	if (cut.start) while (from < to && from < 3 && (bytes[from]! & 0xc0) === 0x80) from++;
	if (cut.end) {
		// The last character's first byte says how many bytes it has: dropped when the window holds fewer.
		let lead = to - 1;
		while (lead >= from && to - lead <= 3 && (bytes[lead]! & 0xc0) === 0x80) lead--;
		if (lead >= from) {
			const first = bytes[lead]!;
			const length = first >= 0xf0 ? 4 : first >= 0xe0 ? 3 : first >= 0xc0 ? 2 : 1;
			if (to - lead < length) to = lead;
		}
	}
	return bytes.subarray(from, to);
}

/** The whole seconds between a step's start and its end; `undefined` without both, or when they make no sense. */
export function stepSeconds(step: { readonly started?: string; readonly ended?: string }): number | undefined {
	const [from, to] = [timeOf(step.started), timeOf(step.ended)];
	return from === undefined || to === undefined || to < from ? undefined : Math.round((to - from) / 1000);
}

/** `seconds` as Factory's table writes a time ("13 s"), with minutes and hours for a long one. */
export function durationText(seconds: number): string {
	if (seconds < 60) return `${seconds} s`;
	const minutes = Math.floor(seconds / 60);
	return minutes < 60 ? `${minutes} min ${seconds % 60} s` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/**
 * How a step ended: `done` (exit code 0), `failed` (another exit code), `stopped` (ended without one: Dagger was
 * stopped, as after its time limit), `open` (no end: it still runs, or the call was killed; the record can't tell
 * which), `unknown` (no step.json that can be read, or an end without an exit code).
 */
export type StepEnding =
	| { readonly kind: "done" }
	| { readonly kind: "failed"; readonly exitCode: number }
	| { readonly kind: "stopped" }
	| { readonly kind: "open" }
	| { readonly kind: "unknown" };

/** How the step of step.json `step` ended (`undefined`: none that can be read). */
export function stepEnding(
	step: { readonly started?: string; readonly ended?: string; readonly exitCode?: number | null } | undefined,
): StepEnding {
	if (step === undefined) return { kind: "unknown" };
	if (step.ended === undefined) return { kind: "open" };
	if (step.exitCode === undefined) return { kind: "unknown" };
	if (step.exitCode === null) return { kind: "stopped" };
	return step.exitCode === 0 ? { kind: "done" } : { kind: "failed", exitCode: step.exitCode };
}
