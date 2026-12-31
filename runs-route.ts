// The runs view's piece of the address: what the reader chose. `<run>`, `<run>/<step>`, `<run>/<step>/<file…>` (a
// file's one to three names), or `<run>/<file>` for a file of the run itself (`replay.md`). The names are checked as
// the server checks them (`records.ts`), so a typed address that names nothing falls back to the view's start.
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { fileSegments, isRunFile, isRunName, isStepName } from "./records.ts";

/** What the reader chose: a run, a step of it, and a file (of the step, or without a step of the run itself). */
export type Choice = { readonly run?: string; readonly step?: string; readonly file?: string };

/** The view's piece (see the file's head); nothing is hosted below it. */
export const RunsRoute: RouteShape<Choice> = {
	parse: (segments) => {
		const [run, second, ...rest] = segments;
		if (run === undefined) return { value: {}, inner: [] };
		if (!isRunName(run)) return undefined;
		if (second === undefined) return { value: { run }, inner: [] };
		if (!isStepName(second))
			return isRunFile(second) && rest.length === 0 ? { value: { run, file: second }, inner: [] } : undefined;
		if (rest.length === 0) return { value: { run, step: second }, inner: [] };
		const file = rest.join("/");
		return fileSegments(file) === undefined ? undefined : { value: { run, step: second, file }, inner: [] };
	},
	format: ({ run, step, file }) =>
		run === undefined
			? []
			: [run, ...(step === undefined ? [] : [step]), ...(file === undefined ? [] : file.split("/"))],
};
