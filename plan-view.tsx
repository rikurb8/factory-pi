// The plan's view: the title and the text of the draft, which everyone with Write edits at once, and below them where
// the issue would go and the button that creates it. The button sends the title and the text that the screen showed when
// it was pressed: the server compares them with the draft and creates nothing if anything else is there by now. Once
// there is an issue, its link stands in the button's place.
import { Button, Input, Text } from "@earendil-works/elanor-react";
import {
	type Access,
	type CollabText,
	ErrorLine,
	NotAvailable,
	TextEditor,
	type ThingViewProps,
	useAction,
	useCollabText,
	useErrorText,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useState, useSyncExternalStore } from "react";
import { type PlanIssue, type PlanKind, PlanText } from "./contract.ts";
import { messages } from "./messages.ts";
import { PLAN_TITLE_MAX, titleLine } from "./plan-draft.ts";
import styles from "./plan-view.module.css";
import { useLoad } from "./use-load.ts";

/** What the view reads of the plan's state. */
export const PLAN_READ = ["title", "issue"] as const;

/** What Write gives a reader: the draft's edits. */
type Writing = Access<typeof PlanKind.contract, "write">;

/** What Create issue gives a person. */
type Creating = Access<typeof PlanKind.contract, "create">;

/** The draft's text, open. */
type OpenText = Extract<CollabText, { readonly kind: "open" }>;

/** The plugin's texts in the reader's language. */
const useTexts = () => useMessages(messages);

/** A plan (see the file's head). */
export function PlanScreen({ held }: ThingViewProps<typeof PlanKind, typeof PLAN_READ>) {
	const { read, write, create } = held.can;
	const { title, issue } = held.data;
	const text = useCollabText(PlanText, read, write);
	const errorText = useErrorText();
	if (read === undefined || title === undefined || issue === undefined) return <NotAvailable />;
	switch (text.kind) {
		case "none":
		case "loading":
			return null;
		case "failed":
			return <ErrorLine text={errorText(text.error)} />;
		case "open":
			return <Draft create={create} issue={issue} text={text} title={title} write={write} />;
	}
}

/** The draft in its fields, and its issue. */
function Draft(props: {
	readonly title: string;
	readonly issue: PlanIssue;
	readonly text: OpenText;
	readonly write: Writing | undefined;
	readonly create: Creating | undefined;
}) {
	const { title, issue, text, write, create } = props;
	const { session } = text;
	const { t } = useTexts();
	const saving = useAction(write);
	// The title as typed until the server took it; none: the field shows the plan's.
	const [typed, setTyped] = useState<string>();
	const shown = typed ?? title;
	const body = useSyncExternalStore(
		useCallback((changed: () => void) => session.follow(changed), [session]),
		() => session.text,
	);
	const empty = titleLine(shown) === "" || body.toString().trim() === "";
	const saveTitle = async () => {
		if (write === undefined || typed === undefined) return;
		const result = await saving.overlap((ctx) => write.setTitle({ title: typed }, ctx));
		// Typed on since: that is saved when the field is left.
		if (result.kind === "done") setTyped((now) => (now === typed ? undefined : now));
	};
	return (
		<div className={styles.screen} data-factory-plan={issue.kind}>
			{empty && issue.kind === "none" ? (
				<Text className={styles.note} data-factory-draft-start="">
					{t("draftStart")}
				</Text>
			) : null}
			<Input
				aria-label={t("title")}
				data-factory-title=""
				maxLength={PLAN_TITLE_MAX}
				onBlur={() => void saveTitle()}
				onChange={(event) => setTyped(event.currentTarget.value)}
				placeholder={t("titleHint")}
				readOnly={write === undefined}
				value={shown}
			/>
			<ErrorLine text={saving.error} />
			<div className={styles.text} data-factory-draft="">
				<TextEditor className={styles.editor} label={t("draft")} language="markdown" text={text} />
			</div>
			<Issue
				create={create}
				empty={empty}
				issue={issue}
				seen={async () => {
					// As it is on the screen at the press, before anything that is still on its way is waited for.
					const draft = { title: titleLine(shown), text: body.toString() };
					await saveTitle();
					await session.flush();
					return draft;
				}}
			/>
		</div>
	);
}

/** What became of the draft: nothing yet (where the issue would go, and the button that creates it), or its issue. */
function Issue(props: {
	readonly issue: PlanIssue;
	readonly create: Creating | undefined;
	readonly empty: boolean;
	readonly seen: () => Promise<{ readonly title: string; readonly text: string }>;
}) {
	const { issue, create, empty, seen } = props;
	const { t } = useTexts();
	// Kept here, not beside the button: that one is away while the issue is being created, and a refusal comes after.
	const action = useAction(create);
	const [changed, setChanged] = useState(false);
	const open = issue.kind === "none" || issue.kind === "unknown";
	const place = useLoad(create, create === undefined || !open ? undefined : "repository", (ctx) =>
		create!.repository({}, ctx),
	);
	const press = async () => {
		const repository = place.value?.repository;
		if (create === undefined || repository === undefined) return;
		setChanged(false);
		const result = await action.run(async (ctx) =>
			// `again`: a call to GitHub went unanswered, and the press says that the person looked.
			create.createIssue({ ...(await seen()), repository, again: issue.kind === "unknown" }, ctx),
		);
		if (result.kind !== "done" || result.value.outcome !== "changed") return;
		setChanged(true);
		place.reload();
	};
	if (issue.kind === "created")
		return (
			<div className={styles.issue}>
				<Text>
					<a className={styles.link} data-factory-issue="" href={issue.url} rel="noreferrer" target="_blank">
						{t("created", `${issue.repository}#${issue.number}`)}
					</a>
				</Text>
				<Text className={styles.note}>{t("createdNote")}</Text>
			</div>
		);
	if (issue.kind === "creating")
		return (
			<div className={styles.issue}>
				<Text className={styles.note}>{t("creating")}</Text>
			</div>
		);
	return (
		<div className={styles.issue}>
			{issue.kind === "unknown" ? (
				<>
					<ErrorLine text={t("unknown", issue.repository)} />
					<Text>
						<a
							className={styles.link}
							data-factory-issues=""
							href={`https://github.com/${issue.repository}/issues`}
							rel="noreferrer"
							target="_blank"
						>
							{t("lookAtIssues")}
						</a>
					</Text>
				</>
			) : null}
			{changed ? (
				<div data-factory-changed="">
					<ErrorLine text={t("changed")} />
				</div>
			) : null}
			<ErrorLine text={action.error} />
			{create === undefined ? null : (
				<>
					{place.value !== undefined ? (
						<Text className={styles.note} data-factory-repository={place.value.isPublic ? "public" : "private"}>
							{t(place.value.isPublic ? "isPublic" : "isPrivate", place.value.repository)}
						</Text>
					) : place.error === undefined ? (
						<Text className={styles.note}>{t("lookingUp")}</Text>
					) : (
						<div className={styles.refused}>
							<ErrorLine text={place.error} />
							<Button hierarchy="tertiary" onClick={place.reload}>
								{t("retry")}
							</Button>
						</div>
					)}
					<Button
						className={styles.create}
						data-factory-create=""
						disabled={empty || place.value === undefined}
						hierarchy="primary"
						onClick={() => void press()}
						pending={action.pending}
					>
						{t(issue.kind === "unknown" ? "tryAgain" : "createIssue")}
					</Button>
				</>
			)}
		</div>
	);
}
