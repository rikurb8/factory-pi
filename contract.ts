// The runs kind (`rikurb8.factory.runs`): the folder of one machine where Factory keeps its recorded runs. Read lists
// the runs and reads their files; Write also writes a run's notes. An Editor of a place may make one there. The files
// are read at each call (methods, no live state): Factory writes them, and nothing tells Pi when.
// The plan kind (`rikurb8.factory.plan`): the draft of one GitHub issue, a title and a Markdown text that the people
// and the agents of a session write together, and what became of it. Creating the issue is a person's tick.
// Data only: every facet imports it.
import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	lit,
	map,
	method,
	nullable,
	obj,
	opt,
	participant,
	type Static,
	str,
	TextReplacement,
	TypedPath,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { messages } from "./messages.ts";
import { PLAN_TEXT_MAX, PLAN_TITLE_MAX } from "./plan-draft.ts";
import { factoryPlugin } from "./plugin.ts";
import { NAME_MAX, NOTES_MAX } from "./records.ts";

/** The runs' one view (`rikurb8.factory.runs`). */
export const RunsView = factoryPlugin.view("runs");

/** A run's, a step's or a file's name in a call: checked on the server before a path is built (`records.ts`). */
const Name = str({ min: 1, max: NAME_MAX });

/** A file below a run or a step: one to three names with `/` between them. */
const FileName = str({ min: 1, max: 3 * NAME_MAX + 2 });

/** A step as a list shows it: its folder, and of its step.json what could be read (`unreadable`: nothing). */
export const StepRow = obj({
	step: str(),
	module: opt(str()),
	started: opt(str()),
	ended: opt(str()),
	exitCode: opt(nullable(int())),
	unreadable: bool(),
});
export type StepRow = Static<typeof StepRow>;

/**
 * A run as a list shows it: its folder, of its run.json what could be read (`unreadable`: nothing), whether its notes
 * say more than the template Factory writes, and its steps in the order they started.
 */
export const RunRow = obj({
	run: str(),
	started: opt(str()),
	by: opt(str()),
	replays: opt(str()),
	unreadable: bool(),
	notes: bool(),
	steps: arr(StepRow),
});
export type RunRow = Static<typeof RunRow>;

/** The runs of a folder, newest first: `folder` as the machine spells it, `more` when there are more than listed. */
export const RunList = obj({ folder: str(), runs: arr(RunRow), more: bool() });
export type RunList = Static<typeof RunList>;

/** A file of a step that can be read: its path below the step (`out/review.md`) and its size in bytes. */
export const StepFile = obj({ file: str(), size: int() });
export type StepFile = Static<typeof StepFile>;

/** A step in full: its row, the rest of its step.json, and its files. */
export const StepDetail = obj({
	step: StepRow,
	flags: map(str()),
	source: opt(str()),
	factory: obj({ tree: opt(str()), commit: opt(str()) }),
	missing: arr(str()),
	files: arr(StepFile),
});
export type StepDetail = Static<typeof StepDetail>;

/** A file's text: `cut` when the file is longer than what is answered, `size` its size in bytes. */
export const FileText = obj({ text: str(), cut: bool(), size: int() });
export type FileText = Static<typeof FileText>;

/** The runs folder of one machine: where it is, and methods that read it now. */
export const RunsKind = factoryPlugin.thing("runs", {
	version: 1,
	make: { atLeast: editor },
	state: {
		/** The machine the folder is on. */
		machine: str<MachineId>(),
		/** The folder as given at the make; empty for Factory's own (`~/.local/state/factory/runs`). */
		folder: str(),
	},
	methods: {
		/** The runs, newest first, each with its steps. A run or step that can't be read is listed by its name. */
		list: method(obj({}), RunList),
		/** Step `step` of run `run`: its step.json and the files that can be read. */
		step: method(obj({ run: Name, step: Name }), StepDetail),
		/**
		 * The text of `file` of step `step` of run `run` (`log`, `out/review.md`), or without `step` of the run itself
		 * (notes.md, run.json, replay.md, replay.json): at most 200,000 characters, the end of a `log`, else the start.
		 * Named `readFile`, not `read`: a name is a member or a tick, never both.
		 */
		readFile: method(obj({ run: Name, step: opt(Name), file: FileName }), FileText),
		/**
		 * Writes notes.md of run `run`, if it still says `was`, the text the writer read (empty: there was no file). Else
		 * it writes nothing and answers `written: false`. Needs Use on the machine.
		 */
		writeNotes: method(
			obj({ run: Name, was: str({ max: NOTES_MAX }), text: str({ max: NOTES_MAX }) }),
			obj({ written: bool() }),
		),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["machine", "folder", "list", "step", "readFile"],
			atLeast: viewer,
		},
		write: { label: messages.message("tickWrite"), gives: ["read", "writeNotes"], atLeast: participant },
	},
	input: obj({
		/** The machine the runs are on; This device when left out. */
		machine: opt(MachineId),
		/** The runs folder, a full path; Factory's own (`~/.local/state/factory/runs`) when left out. */
		folder: opt(TypedPath),
	}),
});

/** A runs thing's id. */
export type RunsId = IdOf<typeof RunsKind>;
export const RunsId = str<RunsId>();

/** The plan's one view (`rikurb8.factory.plan`). */
export const PlanView = factoryPlugin.view("plan");

/** The plan's shared text: its members `text`, `textOpen`, `textEdit`, `textSelect`, `textCursors`. */
export const PlanText = factoryPlugin.text("text");

/** An issue's title, one line. */
const Title = str({ max: PLAN_TITLE_MAX });

/** An issue's text in a call: Markdown. */
const IssueText = str({ max: PLAN_TEXT_MAX });

/**
 * What became of the draft. `creating`: a call to GitHub is out. `unknown`: one went out and nobody knows if it made an
 * issue in `repository`. `created`: the issue, for good.
 */
export const PlanIssue = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("creating") }),
	obj({ kind: lit("unknown"), repository: str() }),
	obj({ kind: lit("created"), repository: str(), number: int(), url: str() }),
]);
export type PlanIssue = Static<typeof PlanIssue>;

/** The repository an issue of the plan would go to (`<owner>/<name>`), and whether everyone can read it. */
export const PlanRepository = obj({ repository: str(), isPublic: bool() });
export type PlanRepository = Static<typeof PlanRepository>;

/**
 * A plan: the draft of one issue and what became of it. Read follows both; Write edits the draft; Create issue, which
 * only people can have, looks at the project's repository and creates the issue there. Both of these need Use on the
 * project's machine.
 */
export const PlanKind = factoryPlugin.thing("plan", {
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: {
		title: str(),
		issue: PlanIssue,
		...PlanText.state,
	},
	methods: {
		...PlanText.methods,
		/** The draft now, whole. */
		readDraft: method(obj({}), obj({ title: str(), text: str() })),
		/** Sets the title: its line breaks and runs of spaces become one space. */
		setTitle: method(obj({ title: Title })),
		/** Writes a whole new text, applied as the one stretch that differs, merged with whoever types. */
		writeText: method(obj({ text: IssueText })),
		/** Replaces exact text in the text now, each `old` occurring exactly once, merged with whoever types. */
		edit: method(obj({ edits: arr(TextReplacement, { min: 1, max: 100 }) })),
		/** The repository of the project's `origin`, asked of GitHub now. */
		repository: method(obj({}), PlanRepository),
		/**
		 * Creates the issue with `title` and `text`, the draft as the person saw it, in `repository`, the one they saw.
		 * `changed`: one of the three is no longer so; `taken`: an issue is being created, or there is one, or nobody
		 * knows (then only `again`, a person's word that they looked, tries once more). Neither of these creates anything.
		 * Refused when GitHub makes none, which leaves the plan as it was.
		 */
		createIssue: method(
			obj({ title: Title, text: IssueText, repository: str({ min: 1, max: 200 }), again: bool() }),
			obj({ outcome: union([lit("created"), lit("changed"), lit("taken"), lit("unknown")]) }),
		),
	},
	events: { ...PlanText.events },
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["title", "issue", "readDraft", ...PlanText.reads],
			atLeast: viewer,
		},
		write: {
			label: messages.message("tickWriteDraft"),
			gives: ["read", "setTitle", "writeText", "edit", ...PlanText.writes],
			atLeast: participant,
		},
		create: {
			label: messages.message("tickCreate"),
			for: "people",
			gives: ["read", "repository", "createIssue"],
			atLeast: participant,
		},
	},
	input: obj({}),
});

/** A plan's id. */
export type PlanId = IdOf<typeof PlanKind>;
export const PlanId = str<PlanId>();
