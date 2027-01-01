// The runs view: the runs of the folder at one side (on top in a narrow pane), and the run the reader chose: its notes
// in an editor (Save with Write; read only without), and its record, one level at a time: the run's steps, a step's
// flags and files, a file's text (Markdown rendered, anything else as it is). The choice is the view's piece of the
// address (`runs-route.ts`), so Back undoes it. Everything is read when asked (`useLoad`): the list at the start and
// on Refresh, a step and a file when chosen.
import { githubTags } from "@earendil-works/elanor-markdown/core";
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, Heading, Text, TextArea } from "@earendil-works/elanor-react";
import { formatBytes } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	CodeText,
	codeLanguage,
	ErrorLine,
	NotAvailable,
	type ThingViewProps,
	useAction,
	useMessages,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import type { FileText, RunRow, RunsKind, StepRow } from "./contract.ts";
import { messages } from "./messages.ts";
import { durationText, NOTES_MAX, stepEnding, stepSeconds } from "./records.ts";
import type { Choice } from "./runs-route.ts";
import styles from "./runs-view.module.css";
import { useLoad } from "./use-load.ts";

/** What the view reads of the thing's state: nothing. The list answers the folder as the machine spells it. */
export const RUNS_READ = [] as const;

/** What Read gives a reader: the methods that read the folder. */
type Reading = Access<typeof RunsKind.contract, "read">;

/** What Write gives a reader: the notes' write. */
type Writing = Access<typeof RunsKind.contract, "write">;

/** The view's route: its choice, and the moves to another. */
type Route = ViewRoute<Choice>;

/** The view's translator. */
type T = ReturnType<typeof useTexts>["t"];

/** The plugin's texts in the reader's language. */
const useTexts = () => useMessages(messages);

/** The runs of a folder, and the one chosen (see the file's head). */
export function RunsScreen({ held, route }: ThingViewProps<typeof RunsKind, typeof RUNS_READ, Choice>) {
	const read = held.can.read;
	const write = held.can.write;
	const { t } = useTexts();
	const list = useLoad(read, read === undefined ? undefined : "list", (ctx) => read!.list({}, ctx));
	if (read === undefined) return <NotAvailable />;
	const choice = route.value;
	const runs = list.value?.runs;
	const chosen = choice.run === undefined ? undefined : runs?.find(({ run }) => run === choice.run);
	return (
		<div className={styles.screen} data-factory-runs="" data-factory-chosen={choice.run === undefined ? "no" : "yes"}>
			<div className={styles.head}>
				<span className={styles.folder} data-factory-folder="">
					{list.value?.folder ?? ""}
				</span>
				<Button data-factory-refresh="" hierarchy="secondary" pending={list.loading} onClick={list.reload}>
					{t("refresh")}
				</Button>
			</div>
			<ErrorLine text={list.error} />
			{list.value === undefined ? (
				list.error === undefined ? (
					<Text className={styles.note} data-factory-loading="">
						{t("loading")}
					</Text>
				) : null
			) : list.value.runs.length === 0 ? (
				<Text className={styles.note} data-factory-empty="">
					{t("noRuns", list.value.folder)}
				</Text>
			) : (
				<div className={styles.split}>
					<nav className={styles.runs} aria-label={t("view")}>
						{list.value.runs.map((run) => (
							<RunButton key={run.run} run={run} chosen={run.run === choice.run} route={route} t={t} />
						))}
						{list.value.more ? (
							<Text className={styles.note}>{t("moreRuns", list.value.runs.length)}</Text>
						) : null}
					</nav>
					<div className={styles.run}>
						{choice.run === undefined ? (
							<Text className={styles.note}>{t("pickRun")}</Text>
						) : (
							<>
								<Button
									className={styles.back}
									data-factory-back=""
									hierarchy="tertiary"
									onClick={() => route.go({})}
								>
									{t("allRuns")}
								</Button>
								{chosen === undefined ? (
									<Text className={styles.note} data-factory-no-run="">
										{t("noSuchRun", choice.run)}
									</Text>
								) : (
									<div className={styles.columns}>
										<Record choice={choice} read={read} route={route} run={chosen} t={t} />
										<Notes
											key={chosen.run}
											onSaved={list.reload}
											read={read}
											run={chosen.run}
											t={t}
											write={write}
										/>
									</div>
								)}
							</>
						)}
					</div>
				</div>
			)}
		</div>
	);
}

/** `started` as a day and a time; as written when it is no time. */
function when(started: string | undefined, t: T): string {
	if (started === undefined) return "";
	const time = Date.parse(started);
	return Number.isNaN(time) ? started : t("when", time);
}

/** A run in the list: its name, its start, who made it, its steps and a mark for its notes. Chooses it. */
function RunButton(props: { readonly run: RunRow; readonly chosen: boolean; readonly route: Route; readonly t: T }) {
	const { run, chosen, route, t } = props;
	return (
		<button
			aria-current={chosen ? "true" : undefined}
			className={styles.row}
			data-factory-notes={run.notes ? "yes" : "no"}
			data-factory-run={run.run}
			onClick={() => route.go({ run: run.run })}
			type="button"
		>
			<span className={styles.rowTitle}>
				<span className={styles.name}>{run.run}</span>
				{run.notes ? (
					<span className={styles.mark} role="img" aria-label={t("hasNotes")} title={t("hasNotes")}>
						✎
					</span>
				) : null}
			</span>
			<span className={styles.rowFacts}>
				{[
					when(run.started, t),
					run.by === undefined ? "" : t("by", run.by),
					t("stepCount", run.steps.length),
					run.unreadable ? t("unreadableRun") : "",
				]
					.filter((fact) => fact !== "")
					.join(" · ")}
			</span>
		</button>
	);
}

/** How step `step` ended, in words. */
function endingText(step: StepRow, t: T): string {
	const ending = stepEnding(step.unreadable ? undefined : step);
	switch (ending.kind) {
		case "done":
			return t("endDone");
		case "failed":
			return t("endFailed", ending.exitCode);
		case "stopped":
			return t("endStopped");
		case "open":
			return t("endOpen");
		case "unknown":
			return t("endUnknown");
	}
}

/** How long step `step` took, in words; nothing when the record doesn't say. */
function tookText(step: StepRow): string {
	const seconds = stepSeconds(step);
	return seconds === undefined ? "" : durationText(seconds);
}

/**
 * The record of run `run` at the level `choice` names: the run's steps, a step, or a file; with the way back up as
 * crumbs.
 */
function Record(props: {
	readonly run: RunRow;
	readonly choice: Choice;
	readonly read: Reading;
	readonly route: Route;
	readonly t: T;
}) {
	const { run, choice, read, route, t } = props;
	const { step, file } = choice;
	return (
		<section className={styles.record} data-factory-record={run.run}>
			<div className={styles.crumbs}>
				<Crumb current={step === undefined && file === undefined} onClick={() => route.go({ run: run.run })}>
					{run.run}
				</Crumb>
				{step === undefined ? null : (
					<Crumb current={file === undefined} onClick={() => route.go({ run: run.run, step })}>
						{step}
					</Crumb>
				)}
				{file === undefined ? null : <Crumb current>{file}</Crumb>}
			</div>
			{file !== undefined ? (
				<FileView file={file} key={`${step ?? ""}/${file}`} read={read} run={run.run} step={step} t={t} />
			) : step !== undefined ? (
				<StepView key={step} read={read} route={route} run={run.run} step={step} t={t} />
			) : (
				<RunOverview route={route} run={run} t={t} />
			)}
		</section>
	);
}

/** One level of the way to what is shown: a button to go there, or plain when it is where the reader is. */
function Crumb(props: { readonly current: boolean; readonly onClick?: () => void; readonly children: ReactNode }) {
	return props.current || props.onClick === undefined ? (
		<span aria-current="page" className={styles.crumb} data-factory-crumb="">
			{props.children}
		</span>
	) : (
		<button className={styles.crumb} data-factory-crumb="" onClick={props.onClick} type="button">
			{props.children}
		</button>
	);
}

/** A run's own facts and its steps, each with how long it took and how it ended. A step chooses it. */
function RunOverview({ run, route, t }: { readonly run: RunRow; readonly route: Route; readonly t: T }) {
	return (
		<>
			<Text className={styles.facts}>
				{[
					when(run.started, t),
					run.by === undefined ? "" : t("by", run.by),
					run.unreadable ? t("unreadableRun") : "",
				]
					.filter((fact) => fact !== "")
					.join(" · ")}
			</Text>
			{run.replays === undefined && run.by !== "replay" ? null : (
				<div className={styles.replay}>
					{run.replays === undefined ? null : <Text data-factory-replays="">{t("replays", run.replays)}</Text>}
					<Button
						data-factory-replay-table=""
						hierarchy="tertiary"
						onClick={() => route.go({ run: run.run, file: "replay.md" })}
					>
						{t("replayTable")}
					</Button>
				</div>
			)}
			<Heading level={3} size={5}>
				{t("steps")}
			</Heading>
			{run.steps.length === 0 ? <Text className={styles.note}>{t("noSteps")}</Text> : null}
			<div className={styles.rows}>
				{run.steps.map((step) => (
					<button
						className={styles.row}
						data-factory-ending={stepEnding(step.unreadable ? undefined : step).kind}
						data-factory-step={step.step}
						key={step.step}
						onClick={() => route.go({ run: run.run, step: step.step })}
						type="button"
					>
						<span className={styles.rowTitle}>
							<span className={styles.name}>{step.step}</span>
							<span className={styles.ending}>{endingText(step, t)}</span>
						</span>
						<span className={styles.rowFacts}>
							{[step.module ?? "", tookText(step), step.unreadable ? t("unreadableStep") : ""]
								.filter((fact) => fact !== "")
								.join(" · ")}
						</span>
					</button>
				))}
			</div>
		</>
	);
}

/** A step in full: when it ran and how it ended, its flags, and the files that can be read. A file chooses it. */
function StepView(props: {
	readonly run: string;
	readonly step: string;
	readonly read: Reading;
	readonly route: Route;
	readonly t: T;
}) {
	const { run, step, read, route, t } = props;
	const detail = useLoad(read, `${run}/${step}`, (ctx) => read.step({ run, step }, ctx));
	if (detail.value === undefined)
		return detail.error === undefined ? (
			<Text className={styles.note}>{t("loading")}</Text>
		) : (
			<Refused error={detail.error} retry={detail.reload} t={t} />
		);
	const { flags, source, factory, missing, files } = detail.value;
	const row = detail.value.step;
	const facts: [string, string][] = [
		[t("started"), when(row.started, t)],
		[t("took"), tookText(row)],
		[t("ended"), endingText(row, t)],
		[t("source"), source ?? ""],
		[t("factoryTree"), factory.tree ?? ""],
		[t("factoryCommit"), factory.commit ?? ""],
	];
	return (
		<div className={styles.step} data-factory-step-detail={step}>
			{row.unreadable ? <Text className={styles.note}>{t("unreadableStep")}</Text> : null}
			<dl className={styles.pairs}>
				{facts
					.filter(([, value]) => value !== "")
					.map(([name, value]) => (
						<div className={styles.pair} key={name}>
							<dt>{name}</dt>
							<dd>{value}</dd>
						</div>
					))}
			</dl>
			<Heading level={3} size={5}>
				{t("flags")}
			</Heading>
			{Object.keys(flags).length === 0 ? <Text className={styles.note}>{t("noFlags")}</Text> : null}
			<dl className={styles.pairs}>
				{Object.entries(flags).map(([flag, value]) => (
					<div className={styles.pair} data-factory-flag={flag} key={flag}>
						<dt>--{flag}</dt>
						<dd>{value}</dd>
					</div>
				))}
			</dl>
			{missing.length === 0 ? null : (
				<Text className={styles.note} data-factory-missing="">
					{t("notSaved", missing.map((flag) => `--${flag}`).join(", "))}
				</Text>
			)}
			<Heading level={3} size={5}>
				{t("files")}
			</Heading>
			{files.length === 0 ? <Text className={styles.note}>{t("noFiles")}</Text> : null}
			<div className={styles.rows}>
				{files.map(({ file, size }) => (
					<button
						className={styles.row}
						data-factory-file={file}
						key={file}
						onClick={() => route.go({ run, step, file })}
						type="button"
					>
						<span className={styles.rowTitle}>
							<span className={styles.name}>{file}</span>
							<span className={styles.ending}>{formatBytes(size)}</span>
						</span>
					</button>
				))}
			</div>
		</div>
	);
}

/** A file's text, read when chosen: said when it is only a part of the file. */
function FileView(props: {
	readonly run: string;
	readonly step: string | undefined;
	readonly file: string;
	readonly read: Reading;
	readonly t: T;
}) {
	const { run, step, file, read, t } = props;
	const text = useLoad(read, `${run}/${step ?? ""}/${file}`, (ctx) =>
		read.readFile({ run, file, ...(step === undefined ? {} : { step }) }, ctx),
	);
	return (
		<div className={styles.file} data-factory-text={file}>
			{text.value === undefined ? (
				text.error === undefined ? (
					<Text className={styles.note}>{t("loading")}</Text>
				) : (
					<Refused error={text.error} retry={text.reload} t={t} />
				)
			) : (
				<>
					{text.value.cut ? (
						<Text className={styles.note} data-factory-cut="">
							{t(step !== undefined && file === "log" ? "cutEnd" : "cutStart", text.value.text.length)}
						</Text>
					) : null}
					<FileBody file={file} text={text.value} />
				</>
			)}
		</div>
	);
}

/**
 * The raw HTML drawn in a record's Markdown: what GitHub draws (a review folds its details in `<details>`), nothing
 * else. Any other tag shows as written.
 */
const TAGS = githubTags;

/** The files Factory's modules get as Markdown without saying so in their names (kept under their flags' names). */
const MARKDOWN_INPUTS: ReadonlySet<string> = new Set(["in/task", "in/brief", "in/discussion", "in/rubric"]);

/** The name `file` is colored by: a patch and a diff as a diff, a conversation's lines as JSON, else its own. */
function coloredAs(file: string): string {
	if (file === "in/diff" || file === "in/patch") return "change.diff";
	return file.endsWith(".jsonl") ? "lines.json" : file;
}

/** `text` of `file`: Markdown rendered, anything else as it is, in the code typeface. */
function FileBody({ file, text }: { readonly file: string; readonly text: FileText }) {
	return file.endsWith(".md") || MARKDOWN_INPUTS.has(file) ? (
		<div className={styles.markdown} data-selectable="">
			<Markdown allowedTags={TAGS} text={text.text} />
		</div>
	) : (
		<pre className={styles.code} data-selectable="">
			<CodeText code={text.text} language={codeLanguage(coloredAs(file))} />
		</pre>
	);
}

/** A refusal's words in place of what was asked for, and a way to ask again. */
function Refused({ error, retry, t }: { readonly error: string; readonly retry: () => void; readonly t: T }) {
	return (
		<div className={styles.refused}>
			<ErrorLine text={error} />
			<Button hierarchy="tertiary" onClick={retry}>
				{t("retry")}
			</Button>
		</div>
	);
}

/**
 * Run `run`'s notes: read once, then an editor with Save for a reader with Write, the text rendered for anyone else.
 * `onSaved` runs after a save (the list's mark may have changed). Keyed by the run: another run is another mount.
 */
function Notes(props: {
	readonly run: string;
	readonly read: Reading;
	readonly write: Writing | undefined;
	readonly onSaved: () => void;
	readonly t: T;
}) {
	const { run, read, write, onSaved, t } = props;
	// Another round is another key: the editor goes, and a new one starts with what the file says then.
	const [round, setRound] = useState(0);
	const notes = useLoad(read, `${run}/${round}`, (ctx) => read.readFile({ run, file: "notes.md" }, ctx));
	// Notes that are only a part of the file, or longer than a write takes, are never written back.
	const whole = notes.value !== undefined && !notes.value.cut && notes.value.text.length <= NOTES_MAX;
	return (
		<section className={styles.notes} data-factory-notes-of={run}>
			<Heading level={3} size={5}>
				{t("notes")}
			</Heading>
			{notes.value === undefined ? (
				notes.error === undefined ? (
					<Text className={styles.note}>{t("loading")}</Text>
				) : (
					<Refused error={notes.error} retry={notes.reload} t={t} />
				)
			) : write !== undefined && whole ? (
				<NotesEditor
					onReload={() => setRound((before) => before + 1)}
					onSaved={onSaved}
					run={run}
					t={t}
					text={notes.value.text}
					write={write}
				/>
			) : (
				<>
					{write !== undefined ? <Text className={styles.note}>{t("notesTooLong")}</Text> : null}
					<div className={styles.markdown} data-selectable="">
						<Markdown allowedTags={TAGS} text={notes.value.text} />
					</div>
				</>
			)}
		</section>
	);
}

/**
 * The notes' field and Save: what is typed stays until saved, and a refused save says why. A file that changed since it
 * was read is not written over: `onReload` reads it again, in place of what was typed.
 */
function NotesEditor(props: {
	readonly run: string;
	readonly text: string;
	readonly write: Writing;
	readonly onReload: () => void;
	readonly onSaved: () => void;
	readonly t: T;
}) {
	const { run, text, write, onReload, onSaved, t } = props;
	const action = useAction(write);
	const [draft, setDraft] = useState(text);
	// What the file holds as far as this editor knows: what was read, then what was last saved.
	const [stored, setStored] = useState(text);
	const [saved, setSaved] = useState(false);
	const [changed, setChanged] = useState(false);
	const save = async () => {
		const wanted = draft;
		const result = await action.run((ctx) => write.writeNotes({ run, was: stored, text: wanted }, ctx));
		if (result.kind !== "done") return;
		if (!result.value.written) {
			setChanged(true);
			return;
		}
		setStored(wanted);
		setSaved(true);
		onSaved();
	};
	return (
		<>
			<TextArea
				aria-label={t("notes")}
				className={styles.field}
				data-factory-notes-text=""
				maxLength={NOTES_MAX}
				monospace
				onValueChange={(value) => {
					setDraft(value);
					setSaved(false);
				}}
				value={draft}
			/>
			<div className={styles.save}>
				<Button
					data-factory-save=""
					disabled={draft === stored}
					hierarchy="primary"
					onClick={() => void save()}
					pending={action.pending}
				>
					{t("save")}
				</Button>
				{draft !== stored ? (
					<Text className={styles.note} data-factory-unsaved="">
						{t("unsaved")}
					</Text>
				) : saved ? (
					<Text className={styles.note} data-factory-saved="">
						{t("saved")}
					</Text>
				) : null}
			</div>
			{changed ? (
				<div className={styles.refused} data-factory-changed="">
					<ErrorLine text={t("notesChanged")} />
					<Button hierarchy="tertiary" onClick={onReload}>
						{t("loadFile")}
					</Button>
				</div>
			) : null}
			<ErrorLine text={action.error} />
		</>
	);
}
