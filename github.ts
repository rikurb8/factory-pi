// What a plan does with GitHub: which repository a folder's `origin` is, and one new issue there, through the `git` and
// `gh` of the folder's machine. Each program is run by its arguments, never through a shell, and an issue's title and
// text go in a file, so nothing in them is ever read as a command. No token passes here: `gh` has its own login. Every
// answer says what happened; above all whether an issue that wasn't confirmed can exist anyway (`unknown`).
import { appendedPath, BACKGROUND_CONTEXT, type Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";

/** A repository on GitHub, as `gh` sees it. */
export type Repository = {
	/** `<owner>/<name>`, as GitHub spells it now. */
	readonly repository: string;
	/** Whether everyone can read it, and so an issue there. */
	readonly isPublic: boolean;
};

/**
 * Why there is no repository to make an issue in, or why GitHub made none: nothing was created. `noGit`: git can't run
 * in the folder. `noLogin`: `gh` has no login, or GitHub no longer takes it. `noAccess`: GitHub doesn't show that
 * repository to the account. `issuesOff`: it takes no issues. `github`: any other answer, in GitHub's words.
 */
export type Refusal =
	| { readonly kind: "noGit" | "noOrigin" | "notGitHub" | "noGh" | "noLogin" }
	| { readonly kind: "noAccess" | "issuesOff"; readonly repository: string }
	| { readonly kind: "github"; readonly words: string };

/** What a look at a repository answered. */
export type Looked = { readonly ok: true; readonly value: Repository } | { readonly ok: false; readonly why: Refusal };

/** What creating an issue answered. `unknown`: no answer that says whether there is one now. */
export type Created =
	| { readonly kind: "created"; readonly number: number; readonly url: string }
	| { readonly kind: "refused"; readonly why: Refusal }
	| { readonly kind: "unknown" };

/** How long one command may run, in seconds. */
const COMMAND_SECONDS = 30;

/** The most characters kept of what a command prints: a repository or an issue as JSON is far shorter. */
const OUTPUT_MAX = 1024 * 1024;

/** What every command runs with: plain English words, no question to a person, no news about a newer version. */
const ENV: Record<string, string> = {
	LC_ALL: "C",
	GIT_TERMINAL_PROMPT: "0",
	GH_PROMPT_DISABLED: "1",
	GH_NO_UPDATE_NOTIFIER: "1",
	NO_COLOR: "1",
};

/** An owner's or a repository's name on GitHub. */
const NAME = /^(?!\.{1,2}$)[A-Za-z0-9._-]+$/;

/** The repository on github.com that remote URL `url` names (`<owner>/<name>`), in any spelling git takes, else none. */
export function repositoryOf(url: string): string | undefined {
	const text = url.trim();
	let path: string;
	if (text.includes("://")) {
		let parsed: URL;
		try {
			parsed = new URL(text);
		} catch {
			return undefined;
		}
		if (!["github.com", "www.github.com", "ssh.github.com"].includes(parsed.hostname.toLowerCase())) return undefined;
		path = parsed.pathname;
	} else {
		// git's short form for SSH: `git@github.com:owner/name.git`.
		const short = /^(?:[^@/:]+@)?github\.com:(.+)$/i.exec(text);
		if (short === null) return undefined;
		path = short[1]!;
	}
	const names = path
		.replace(/^\/+|\/+$/g, "")
		.replace(/\.git$/, "")
		.split("/");
	return names.length === 2 && names.every((name) => NAME.test(name)) ? names.join("/") : undefined;
}

/** The repository of `origin` in `folder`, asked of GitHub now. */
export async function lookAtOrigin(env: ExecutionEnv, folder: string, context: Context): Promise<Looked> {
	const origin = await run(env, ["git", "remote", "get-url", "origin"], folder, COMMAND_SECONDS, context);
	if (origin.kind !== "ended") return { ok: false, why: { kind: "noGit" } };
	if (origin.exitCode !== 0) return { ok: false, why: { kind: "noOrigin" } };
	const named = repositoryOf(origin.stdout);
	if (named === undefined) return { ok: false, why: { kind: "notGitHub" } };
	const answer = await run(env, [...GH_API, `repos/${named}`], folder, COMMAND_SECONDS, context);
	if (answer.kind === "missing") return { ok: false, why: { kind: "noGh" } };
	if (answer.kind === "lost") return { ok: false, why: { kind: "github", words: answer.why } };
	if (answer.exitCode !== 0) return { ok: false, why: refusalOf(answer, named) };
	const found = jsonOf(answer.stdout);
	if (typeof found?.full_name !== "string")
		return { ok: false, why: { kind: "github", words: "its answer can't be read" } };
	if (found.has_issues === false) return { ok: false, why: { kind: "issuesOff", repository: found.full_name } };
	// A repository that doesn't say that it is private is taken as public: that is the warning a person needs.
	return { ok: true, value: { repository: found.full_name, isPublic: found.private !== true } };
}

/**
 * Creates an issue in `repository` with exactly `title` and `text`; `gh` runs in `folder`. Once it runs, only an
 * answer of GitHub that refuses the issue says that there is none; anything else that isn't the new issue is `unknown`.
 */
export async function createIssue(
	env: ExecutionEnv,
	folder: string,
	{ repository, title, text }: { readonly repository: string; readonly title: string; readonly text: string },
	context: Context,
	seconds = COMMAND_SECONDS,
): Promise<Created> {
	const made = await env.createTempDir("factory-plan-", context);
	if (!made.ok) return { kind: "refused", why: { kind: "github", words: made.error.message } };
	try {
		const input = appendedPath(made.value, "issue.json")!;
		const written = await env.writeFile(input, JSON.stringify({ title, body: text }), context);
		if (!written.ok) return { kind: "refused", why: { kind: "github", words: written.error.message } };
		const answer = await run(
			env,
			[...GH_API, "--method", "POST", `repos/${repository}/issues`, "--input", input],
			folder,
			seconds,
			context,
		);
		if (answer.kind === "missing") return { kind: "refused", why: { kind: "noGh" } };
		if (answer.kind === "lost") return { kind: "unknown" };
		if (answer.exitCode !== 0)
			return refuses(answer) ? { kind: "refused", why: refusalOf(answer, repository) } : { kind: "unknown" };
		const issue = jsonOf(answer.stdout);
		// The link is shown to people: only one on GitHub is taken.
		return typeof issue?.number === "number" &&
			typeof issue.html_url === "string" &&
			issue.html_url.startsWith("https://github.com/")
			? { kind: "created", number: issue.number, url: issue.html_url }
			: { kind: "unknown" };
	} finally {
		// Also after a cancel: the text may be private.
		await env.remove(made.value, { recursive: true, force: true }, BACKGROUND_CONTEXT);
	}
}

/** The start of every `gh` command: one request to github.com, whatever host `gh` is set to. */
const GH_API = ["gh", "api", "--hostname", "github.com"];

/** A command that ended. */
type Ended = {
	readonly kind: "ended";
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
};

/** What a command answered: that it ended, that it never started, or that nobody knows how far it came. */
type Ran = Ended | { readonly kind: "missing" } | { readonly kind: "lost"; readonly why: string };

/** Runs program `argv` in `folder`, for at most `seconds`. */
async function run(
	env: ExecutionEnv,
	argv: readonly string[],
	folder: string,
	seconds: number,
	context: Context,
): Promise<Ran> {
	const printed = { stdout: "", stderr: "" };
	const result = await env.exec(
		argv,
		{
			cwd: folder,
			timeout: seconds,
			env: ENV,
			onOutput: (text, _context, { stream }) => {
				const to = stream === "stderr" ? "stderr" : "stdout";
				if (printed[to].length < OUTPUT_MAX) printed[to] += text;
			},
		},
		context,
	);
	if (result.ok) return { kind: "ended", exitCode: result.value.exitCode, ...printed };
	if (result.error.code === "spawn_error") return { kind: "missing" };
	return { kind: "lost", why: result.error.code === "timeout" ? "it took too long" : result.error.message };
}

/** The HTTP status that `gh` says it got, if it got one: `gh: Not Found (HTTP 404)`. */
function statusOf({ stderr }: Ended): number | undefined {
	const said = /\(HTTP (\d{3})\)/.exec(stderr)?.[1];
	return said === undefined ? undefined : Number(said);
}

/** Whether a `gh` that failed says that GitHub did nothing: it had no login (its exit code 4), or was refused (4xx). */
function refuses(answer: Ended): boolean {
	const status = statusOf(answer);
	// 408 is a request that GitHub stopped waiting for: nobody knows.
	return answer.exitCode === 4 || (status !== undefined && status >= 400 && status < 500 && status !== 408);
}

/** Why a `gh` that failed did, asking about `repository`. */
function refusalOf(answer: Ended, repository: string): Refusal {
	const status = statusOf(answer);
	if (answer.exitCode === 4 || status === 401) return { kind: "noLogin" };
	if (status === 404) return { kind: "noAccess", repository };
	if (status === 410) return { kind: "issuesOff", repository };
	const said = jsonOf(answer.stdout)?.message;
	return {
		kind: "github",
		words: typeof said === "string" ? said : (answer.stderr.trim().split("\n")[0] ?? "") || "no reason given",
	};
}

/** `text` as a JSON object, if it is one. */
function jsonOf(text: string): Record<string, unknown> | undefined {
	try {
		const value: unknown = JSON.parse(text);
		return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
	} catch {
		return undefined;
	}
}
