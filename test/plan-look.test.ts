// "Plan something" in the real coding app (`openPage`: a test server and a headless Chromium), `gh` a stand-in: one
// click on a project's menu makes the session and its plan and shows the two beside each other; the draft is typed; a
// click creates nothing when the repository changed or GitHub refuses, and then the issue, whose link takes its place.
// Skipped in a plain `npm test`, as `look.test.ts` says; screenshots go beside its own.
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	targetPath,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { type PlanId, PlanKind } from "../contract.ts";
import { PLAN_SOMETHING } from "../plan-start.ts";
import { factoryPlugin } from "../plugin.ts";
import { mirrored } from "./mirror.ts";
import {
	gitFolder,
	httpError,
	ISSUE_URL,
	REPOSITORY,
	repositoryAnswer,
	type StandInGh,
	standInGh,
} from "./stand-in-gh.ts";

/** The plugin as the test server loads it: a copy outside this folder (`mirror.ts` says why). */
let plugin: Awaited<ReturnType<typeof mirrored>>;
before(async () => {
	if (BROWSER_SKIP === false) plugin = await mirrored();
});
after(() => plugin?.remove());

let gh: StandInGh;
let folder: string;
let page: OpenedPage | undefined;
beforeEach(async () => {
	if (BROWSER_SKIP !== false) return;
	gh = await standInGh();
	folder = await realpath(await mkdtemp(join(tmpdir(), "factory-project-")));
	gitFolder(folder, `git@github.com:${REPOSITORY}.git`);
});
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	await gh?.remove();
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
});

const MENU_ITEM = `[data-coding-action='${PLAN_SOMETHING}']`;
const there = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

const CREATE_DISABLED = 'document.querySelector("[data-factory-create]").disabled';

/** The coding app, signed in as the owner, at a project with a folder; the click on its menu item made. */
async function planned(viewport: Viewport, name: string) {
	const on = await openPage({ plugins: [plugin.root], as: owner, viewport }, context);
	page = on;
	const { pi, project } = await on.server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const by = { kind: "plugin", plugin: factoryPlugin.name } as const;
		const shop = { workspace: pi, name: "Shop", input: { folder: ids.folder(folder) }, by };
		return { pi, project: (await makeWorkspace(things, Project, shop, ctx)).workspace };
	}, context);
	await on.open(targetPath([pi], { kind: "workspace", workspace: pi }, { kind: "app", app: CodingApp }));
	// On a phone the rail is a drawer behind ☰.
	if (viewport === PHONE) await on.browser.click("[data-coding-rail-open]");
	const row = `[data-coding-row='${project}']`;
	await on.browser.wait(there(row));
	await on.browser.evaluate(
		`document.querySelector(${JSON.stringify(row)}).parentElement.querySelector("[data-coding-more]").click()`,
	);
	await on.browser.wait(there(MENU_ITEM));
	await on.browser.screenshot(join(SHOTS, `plan-${name}-menu.png`));
	await on.browser.click(MENU_ITEM);
	await on.browser.wait(there("[data-factory-plan]"));
	// `/w/<pi>/<project>/<session>/-/~thing/<plan>`: the session is in the project, the plan in the session.
	const path = (await on.browser.evaluate("location.pathname")) as string;
	const [, , , inProject, session, , view, plan] = path.split("/");
	assert.deepEqual([inProject, view], [project, "~thing"]);
	return { on, session: session as WorkspaceId, plan: plan as PlanId };
}

describe("a plan in a browser", { skip: BROWSER_SKIP }, () => {
	it("starts beside the chat, and becomes an issue as the person saw it", async () => {
		const { on, session, plan } = await planned(DESKTOP, "desktop");
		const { browser } = on;
		await browser.wait(there("[data-factory-repository='public']"));
		// The chat's composer, left of the plan.
		await browser.wait(`(() => {
			const plan = document.querySelector("[data-factory-plan]");
			const chat = [...document.querySelectorAll("textarea, [contenteditable=true]")].find((at) => !plan.contains(at));
			return chat?.checkVisibility() && chat.getBoundingClientRect().right <= plan.getBoundingClientRect().left;
		})()`);
		await browser.screenshot(join(SHOTS, "plan-desktop-start.png"));
		assert.equal(await browser.evaluate(CREATE_DISABLED), true, "nothing to create yet");
		await browser.type("[data-factory-title]", "Say why a total is missing");
		await browser.type("[data-factory-draft]", "## Goal");
		await browser.wait(`!${CREATE_DISABLED}`);
		await browser.screenshot(join(SHOTS, "plan-desktop-draft.png"));

		// Moved on GitHub since the page looked: nothing is created, and the page shows where it would go now.
		const moved = { ...repositoryAnswer({ full_name: "nobody-/shop" }) };
		await gh.answer({ repository: moved });
		await browser.click("[data-factory-create]");
		await browser.wait(there("[data-factory-changed]"));
		await browser.wait(
			`document.querySelector("[data-factory-repository]")?.textContent.includes("nobody-/shop") === true`,
		);
		assert.deepEqual(await gh.calls("issues"), []);
		// Refused by GitHub: the words stay, and so does the draft.
		await gh.answer({ repository: moved, issue: httpError(403, "Resource not accessible") });
		await browser.click("[data-factory-create]");
		await browser.wait(
			`document.querySelector("[data-factory-plan]").textContent.includes("Resource not accessible")`,
		);
		await browser.screenshot(join(SHOTS, "plan-desktop-refused.png"));

		await gh.answer({ repository: moved });
		await browser.click("[data-factory-create]");
		await browser.wait(there("[data-factory-issue]"));
		assert.equal(await browser.evaluate('document.querySelector("[data-factory-issue]").href'), ISSUE_URL);
		assert.equal(await browser.evaluate(there("[data-factory-create]")), false);
		await browser.screenshot(join(SHOTS, "plan-desktop-created.png"));
		const [, created, ...more] = await gh.calls("issues");
		assert.deepEqual(more, []);
		const draft = await on.server.host.root(
			async (ctx) => (await ctx.get(PlanKind.contract, { workspace: session, thing: plan })).readDraft!({}, ctx),
			context,
		);
		assert.deepEqual(draft, { title: "Say why a total is missing", text: "## Goal" });
		assert.deepEqual(JSON.parse(created!.input!), { title: draft.title, body: draft.text });
		assert.deepEqual(browser.errors, []);
	});

	it("starts at the plan on a phone, which shows one of the two at a time", async () => {
		const { on } = await planned(PHONE, "phone");
		await on.browser.wait(there("[data-factory-repository='public']"));
		await on.browser.wait('document.querySelector("[data-factory-plan]").checkVisibility()');
		await on.browser.screenshot(join(SHOTS, "plan-phone-start.png"));
		assert.deepEqual(on.browser.errors, []);
	});
});
