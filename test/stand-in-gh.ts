// A stand-in for `gh` on the PATH of a test server's machine, so no test reaches GitHub. It notes each call (its
// arguments and the file given by `--input`) and answers as its `plan.json` says. The PATH holds this folder alone, and
// `gh`'s own login is pointed at an empty folder, so a mistake here finds no other `gh` and no login either.
import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** What the stand-in answers to a look at the repository and to a new issue. */
export type Answers = {
	/** The repository as GitHub has it, or how the look fails. */
	readonly repository?: Answer;
	/** How a new issue is answered; left out: created, its number 7. */
	readonly issue?: Answer;
};

/** One answer: what is printed, the exit code, and how many milliseconds later. */
export type Answer = {
	readonly stdout?: string;
	readonly stderr?: string;
	readonly exitCode?: number;
	readonly after?: number;
};

/** One call of `gh`: its arguments after the name, the folder it ran in, and the input file's text. */
export type Call = { readonly args: readonly string[]; readonly cwd: string; readonly input?: string };

/** The repository the tests use. Its owner's name can't be one on GitHub: it has a dash at its end. */
export const REPOSITORY = "nobody-/webshop";

/** A repository's answer, public unless told otherwise. */
export const repositoryAnswer = (fields: Record<string, unknown> = {}): Answer => ({
	stdout: JSON.stringify({ full_name: REPOSITORY, private: false, has_issues: true, ...fields }),
});

/** How `gh api` fails with an HTTP status: GitHub's JSON on stdout, its own line on stderr. */
export const httpError = (status: number, message: string): Answer => ({
	stdout: JSON.stringify({ message, status: String(status) }),
	stderr: `gh: ${message} (HTTP ${status})\n`,
	exitCode: 1,
});

/** `gh` without a login. */
export const NO_LOGIN: Answer = {
	stderr: "To get started with GitHub CLI, please run:  gh auth login\n",
	exitCode: 4,
};

/** The link of the issue the stand-in creates. */
export const ISSUE_URL = `https://github.com/${REPOSITORY}/issues/7`;

const CREATED: Answer = { stdout: JSON.stringify({ number: 7, html_url: ISSUE_URL }) };

/** The program: it reads and writes beside itself. */
const PROGRAM = `const fs = require("node:fs");
const path = require("node:path");
const here = path.dirname(fs.realpathSync(process.argv[1]));
const args = process.argv.slice(2);
const at = args.indexOf("--input");
const call = { args, cwd: process.cwd(), ...(at < 0 ? {} : { input: fs.readFileSync(args[at + 1], "utf8") }) };
fs.appendFileSync(path.join(here, "calls.jsonl"), JSON.stringify(call) + "\\n");
const answers = JSON.parse(fs.readFileSync(path.join(here, "plan.json"), "utf8"));
const { stdout = "", stderr = "", exitCode = 0, after = 0 } = args.includes("POST") ? answers.issue : answers.repository;
setTimeout(() => {
	process.stdout.write(stdout);
	process.stderr.write(stderr);
	process.exitCode = exitCode;
}, after);
`;

/** The stand-in in a folder of its own. */
export type StandInGh = {
	/** Sets what it answers from now on; what is left out answers well. */
	answer(answers: Answers): Promise<void>;
	/** Every call so far, or only those for a new issue. */
	calls(which?: "issues"): Promise<readonly Call[]>;
	/** Takes `gh` off the PATH: a machine without it. */
	uninstall(): Promise<void>;
	/** Puts the process's environment back, and deletes the folder. */
	remove(): Promise<void>;
};

/** Makes the stand-in and puts it on this process's PATH; a test server started from now on finds it. */
export async function standInGh(): Promise<StandInGh> {
	const bin = await realpath(await mkdtemp(join(tmpdir(), "factory-gh-")));
	const git = execFileSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
	const before = { ...process.env };
	const executable = async (name: string, text: string) => {
		await writeFile(join(bin, name), text);
		await chmod(join(bin, name), 0o755);
	};
	await writeFile(join(bin, "gh.cjs"), PROGRAM);
	// Through a shell, as a path with a space in it can't stand after `#!`.
	await executable("gh", `#!/bin/sh\nexec "${process.execPath}" "${join(bin, "gh.cjs")}" "$@"\n`);
	await executable("git", `#!/bin/sh\nexec "${git}" "$@"\n`);
	await writeFile(join(bin, "calls.jsonl"), "");
	const answer = ({ repository = repositoryAnswer(), issue = CREATED }: Answers) =>
		writeFile(join(bin, "plan.json"), JSON.stringify({ repository, issue }));
	await answer({});
	Object.assign(process.env, { PATH: bin, GH_CONFIG_DIR: join(bin, "no-config"), GIT_CONFIG_GLOBAL: "/dev/null" });
	delete process.env.GH_TOKEN;
	delete process.env.GITHUB_TOKEN;
	return {
		answer,
		calls: async (which) =>
			(await readFile(join(bin, "calls.jsonl"), "utf8"))
				.split("\n")
				.filter((line) => line !== "")
				.map((line) => JSON.parse(line) as Call)
				.filter(({ args }) => which === undefined || args.includes("POST")),
		uninstall: () => rm(join(bin, "gh")),
		remove: async () => {
			for (const name of ["PATH", "GH_CONFIG_DIR", "GIT_CONFIG_GLOBAL", "GH_TOKEN", "GITHUB_TOKEN"])
				if (before[name] === undefined) delete process.env[name];
				else process.env[name] = before[name];
			await rm(bin, { recursive: true, force: true });
		},
	};
}

/** Makes `folder` a git repository whose `origin` is `url` (none: no remote). */
export function gitFolder(folder: string, url?: string): void {
	const git = (...args: string[]) => execFileSync("git", args, { cwd: folder, stdio: "ignore" });
	git("init");
	if (url !== undefined) git("remote", "add", "origin", url);
}
