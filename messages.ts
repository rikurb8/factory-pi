// The plugin's texts people read: the kind's and the view's titles, the ticks' labels, the view's words, the refusals.

import { formatNumber, formatTime } from "@earendil-works/pi-roam/v1";
import { factoryPlugin } from "./plugin.ts";

/** A run's or a step's start: its day and time. */
const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export const messages = factoryPlugin.messages({
	en: {
		kindTitle: "Factory runs",
		view: "Runs",
		tickRead: "Read",
		tickWrite: "Write notes",

		// The view.
		refresh: "Refresh",
		loading: "Loading…",
		retry: "Try again",
		noRuns: (folder: string) => `No runs in ${folder}`,
		moreRuns: (shown: number) => `Only the newest ${formatNumber(shown)} runs are shown.`,
		allRuns: "All runs",
		pickRun: "Pick a run to read it.",
		noSuchRun: (run: string) => `There is no run ${run} in the list.`,
		when: (time: number) => formatTime(time, WHEN),
		by: (who: string) => `by ${who}`,
		stepCount: (steps: number) => (steps === 1 ? "1 step" : `${formatNumber(steps)} steps`),
		hasNotes: "Has notes",
		unreadableRun: "Its run.json can't be read.",
		unreadableStep: "Its step.json can't be read.",
		replays: (step: string) => `Replays ${step}`,
		replayTable: "Replay table",
		notes: "Notes",
		save: "Save",
		saved: "Saved",
		unsaved: "Not saved yet",
		notesChanged:
			"Not saved: notes.md changed since you opened it. Loading the file drops what you typed, so copy that first.",
		loadFile: "Load the file",
		notesTooLong: "These notes are too long to change here.",
		steps: "Steps",
		noSteps: "This run has no steps.",
		endDone: "done",
		endFailed: (exitCode: number) => `failed, exit code ${exitCode}`,
		endStopped: "stopped",
		endOpen: "running or killed",
		endUnknown: "unknown",
		started: "Started",
		took: "Took",
		ended: "Ended",
		flags: "Flags",
		noFlags: "It got no flags.",
		notSaved: (flags: string) => `Not saved: ${flags}`,
		source: "Source",
		factoryTree: "Factory",
		factoryCommit: "Commit",
		files: "Files",
		noFiles: "It has no files that can be read here.",
		cutStart: (shown: number) => `Only the first ${formatNumber(shown)} characters are shown.`,
		cutEnd: (shown: number) => `Only the last ${formatNumber(shown)} characters are shown.`,

		// Refusals.
		badRun: "That is no name of a run.",
		badStep: "That is no name of a step.",
		badFile: "That is no file of a run that can be read.",
		notText: "This file is no text, so it can't be shown here.",
		needsUse: "Writing notes needs Use on the machine.",
		noMachine: "There is no machine to read the runs on.",
		unreachable: "The machine can't be reached now.",
		failed: (why: string) => `The machine answered: ${why}`,
	},
});
