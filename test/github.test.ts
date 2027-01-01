// GitHub through a stand-in for `gh` (`stand-in-gh.ts`): which repository an `origin` names, what a look at it answers,
// that an issue's title and text arrive as they are, and, for each way a call can fail, whether an issue can exist.
import assert from "node:assert/strict";
import { access, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { createIssue, lookAtOrigin, repositoryOf } from "../github.ts";
import {
	type Answer,
	gitFolder,
	httpError,
	ISSUE_URL,
	NO_LOGIN,
	REPOSITORY,
	repositoryAnswer,
	type StandInGh,
	standInGh,
} from "./stand-in-gh.ts";

describe("an origin's repository", () => {
	it("is read from every spelling git takes", () => {
		for (const url of [
			"https://github.com/ann/web.shop",
			"https://github.com/ann/web.shop.git\n",
			"https://user:secret@github.com/ann/web.shop.git",
			"https://www.github.com/ann/web.shop/",
			"git@github.com:ann/web.shop.git",
			"GitHub.com:ann/web.shop",
			"ssh://git@github.com/ann/web.shop.git",
			"ssh://git@ssh.github.com:443/ann/web.shop.git",
			"git://github.com/ann/web.shop.git",
		])
			assert.equal(repositoryOf(url), "ann/web.shop", url);
	});

	it("is none anywhere else, or where the path is no repository", () => {
		for (const url of [
			"",
			"/srv/git/webshop.git",
			"../webshop",
			"https://gitlab.com/ann/webshop.git",
			"https://github.com.evil.example/ann/webshop.git",
			"https://evil.example/github.com/ann/webshop",
			"git@gitlab.com:ann/webshop.git",
			"git@evil.example:github.com:ann/webshop",
			"https://github.com/ann",
			"https://github.com/ann/webshop/issues",
			"https://github.com/ann/..",
			"git@github.com:ann/web shop",
			"git@github.com:ann/webshop?x=1",
		])
			assert.equal(repositoryOf(url), undefined, url);
	});
});

describe("with a stand-in for gh", () => {
	let gh: StandInGh;
	let folder: string;
	let env: NodeExecutionEnv;
	beforeEach(async () => {
		gh = await standInGh();
		folder = await realpath(await mkdtemp(join(tmpdir(), "factory-project-")));
		env = new NodeExecutionEnv({ cwd: folder });
	});
	afterEach(async () => {
		await env.cleanup(context);
		await gh.remove();
		await rm(folder, { recursive: true, force: true });
	});

	/** An issue with `answer` from GitHub. */
	const created = async (answer?: Answer, seconds?: number) => {
		await gh.answer({ ...(answer === undefined ? {} : { issue: answer }) });
		return createIssue(env, folder, { repository: REPOSITORY, title: "A", text: "B" }, context, seconds);
	};

	it("looks at the repository of origin, as GitHub spells it, and says if it is public", async () => {
		gitFolder(folder, "git@github.com:nobody-/old-name.git");
		assert.deepEqual(await lookAtOrigin(env, folder, context), {
			ok: true,
			value: { repository: REPOSITORY, isPublic: true },
		});
		assert.deepEqual(await gh.calls(), [
			{ args: ["api", "--hostname", "github.com", "repos/nobody-/old-name"], cwd: folder },
		]);
		await gh.answer({ repository: repositoryAnswer({ private: true }) });
		const looked = await lookAtOrigin(env, folder, context);
		assert.equal(looked.ok && looked.value.isPublic, false);
	});

	it("says why there is no repository to create an issue in", async () => {
		const why = async () => {
			const looked = await lookAtOrigin(env, folder, context);
			return looked.ok ? undefined : looked.why;
		};
		assert.deepEqual(await why(), { kind: "noOrigin" }, "no git repository");
		gitFolder(folder);
		assert.deepEqual(await why(), { kind: "noOrigin" }, "no remote");
		gitFolder(folder, "https://gitlab.com/ann/webshop.git");
		assert.deepEqual(await why(), { kind: "notGitHub" });
		assert.deepEqual(await gh.calls(), [], "gh isn't asked about any of these");
		await rm(join(folder, ".git"), { recursive: true });
		gitFolder(folder, `https://github.com/${REPOSITORY}.git`);
		await gh.answer({ repository: NO_LOGIN });
		assert.deepEqual(await why(), { kind: "noLogin" });
		await gh.answer({ repository: httpError(401, "Bad credentials") });
		assert.deepEqual(await why(), { kind: "noLogin" });
		await gh.answer({ repository: httpError(404, "Not Found") });
		assert.deepEqual(await why(), { kind: "noAccess", repository: REPOSITORY });
		await gh.answer({ repository: repositoryAnswer({ has_issues: false }) });
		assert.deepEqual(await why(), { kind: "issuesOff", repository: REPOSITORY });
		await gh.answer({ repository: httpError(503, "Unavailable") });
		assert.deepEqual(await why(), { kind: "github", words: "Unavailable" });
		await gh.uninstall();
		assert.deepEqual(await why(), { kind: "noGh" });
	});

	it("sends the title and the text as they are, and leaves no file behind", async () => {
		const title = `--title "it's" \`id\` $(id) $HOME; rm -rf / é 🛒`;
		const text = `## Goal\n\n"quoted" 'single' \`code\` $(touch pwned) \${HOME} \\n\r\n@file --input x\n\u0001 é 🛒\n`;
		assert.deepEqual(await createIssue(env, folder, { repository: REPOSITORY, title, text }, context), {
			kind: "created",
			number: 7,
			url: ISSUE_URL,
		});
		const [call, ...more] = await gh.calls();
		assert.deepEqual(more, []);
		assert.deepEqual(JSON.parse(call!.input!), { title, body: text });
		assert.deepEqual(call!.args.slice(0, -1), [
			"api",
			"--hostname",
			"github.com",
			"--method",
			"POST",
			`repos/${REPOSITORY}/issues`,
			"--input",
		]);
		assert.equal(call!.cwd, folder);
		await assert.rejects(access(join(call!.args.at(-1)!, "..")), "the folder of the input file is gone");
		assert.deepEqual(await readdir(folder), []);
	});

	it("says that there is no issue only when GitHub refused it, or gh never asked", async () => {
		assert.deepEqual(await created(NO_LOGIN), { kind: "refused", why: { kind: "noLogin" } });
		assert.deepEqual(await created(httpError(404, "Not Found")), {
			kind: "refused",
			why: { kind: "noAccess", repository: REPOSITORY },
		});
		assert.deepEqual(await created(httpError(410, "Issues has been disabled in this repository.")), {
			kind: "refused",
			why: { kind: "issuesOff", repository: REPOSITORY },
		});
		assert.deepEqual(await created(httpError(422, "Validation Failed")), {
			kind: "refused",
			why: { kind: "github", words: "Validation Failed" },
		});
		await gh.uninstall();
		assert.deepEqual(await created(), { kind: "refused", why: { kind: "noGh" } });
	});

	it("says that nobody knows after any other failure", async () => {
		for (const [what, answer] of Object.entries({
			"a server error": httpError(502, "Bad Gateway"),
			"a request GitHub gave up on": httpError(408, "Request Timeout"),
			"a lost connection": { stderr: 'Post "https://api.github.com": connection reset by peer\n', exitCode: 1 },
			"an answer that is no issue": { stdout: "<html>" },
			"a link somewhere else": { stdout: JSON.stringify({ number: 7, html_url: "https://evil.example/7" }) },
		}))
			assert.deepEqual(await created(answer), { kind: "unknown" }, what);
		assert.deepEqual(await created({ after: 60_000 }, 1), { kind: "unknown" }, "no answer in time");
	});
});
