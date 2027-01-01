// The plan's view on page stand-ins (`/v1/testing/page`): the test plays the kind's server, with a text nobody else
// writes. The button sends the title and the text on the screen; what comes back is a link, a refusal's words, a
// changed draft, or nobody knowing, which only a person who looked tries again; without the tick there is no button.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, invalid } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type PlanIssue, PlanKind, type PlanRepository, PlanView } from "../contract.ts";
import { messages } from "../messages.ts";
import factoryWeb from "../web.tsx";

const pi = ids.workspace("pi");
const plan = ids.thing("p1", PlanKind);
const TEXT = '## Goal\n\n"Why" a `total` is $(missing).\n';
const CREATED: PlanIssue = {
	kind: "created",
	repository: "ann/webshop",
	number: 7,
	url: "https://github.com/ann/webshop/issues/7",
};

/** The page: what its address shows, drawn by the page host (as the chrome's frame draws it). */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** `text` as a page opens it: its state, every character of one piece, and the page's own number on it. */
const openedText = (text: string) => ({
	snapshot: {
		lineage: "l1",
		counter: 0,
		clients: 1,
		text,
		ids: { bunchIds: ["0.0"], signedCounts: [text.length], startCounterDeltas: [], startCounterValues: [] },
	},
	client: 1,
	taken: 0,
});

type Seen = { readonly title: string; readonly text: string; readonly repository: string; readonly again: boolean };
type Outcome = "created" | "changed" | "taken" | "unknown";

/** What a case's server does: where the issue would go, and what it answers to a click. */
type World = {
	repository: () => PlanRepository;
	create: (seen: Seen) => Outcome;
};

const WORLD: World = { repository: () => ({ repository: "ann/webshop", isPublic: true }), create: () => "created" };

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The page at a plan whose issue is `issue`, the reader's ticks `ticks`, the server played by `world`. */
async function opened({
	world = WORLD,
	issue = { kind: "none" },
	title = "Say why",
	ticks = ["read", "write", "create"],
}: {
	world?: World;
	issue?: PlanIssue;
	title?: string;
	ticks?: ("read" | "write" | "create")[];
} = {}) {
	const state = { title: standInValue(title), issue: standInValue<PlanIssue>(issue) };
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: plan, kind: PlanKind.name, name: "Plan", ticks }],
			},
			serve: [
				standIn(PlanKind, ({ self }) => ({
					title: () => state.title.watch(self),
					issue: () => state.issue.watch(self),
					text: () => standInValue({ lineage: "l1", first: 0, rows: [] }).watch(self),
					textCursors: () => self.events(),
					textOpen: async () => openedText(TEXT),
					textSelect: async () => null,
					textEdit: async () => {
						throw new Error("nobody types here");
					},
					readDraft: async () => ({ title: state.title.value, text: TEXT }),
					setTitle: async (args) => {
						state.title.set(args.title);
						return null;
					},
					writeText: async () => null,
					edit: async () => null,
					repository: async () => world.repository(),
					createIssue: async (seen) => {
						const outcome = world.create(seen);
						if (outcome === "created") state.issue.set(CREATED);
						if (outcome === "unknown") state.issue.set({ kind: "unknown", repository: seen.repository });
						return { outcome };
					},
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences", "coding"],
			facets: [{ name: "rikurb8.factory", facet: factoryWeb }],
			address: `/w/${pi}/t/${plan}?view=${PlanView}`,
		},
		context,
	);
	page.render(<Page />);
	return page;
}

/** The element `selector` names, once it is there. */
const shown = (selector: string) =>
	waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} shows`);
		return found;
	});

/** The button, once it can be pressed. */
const button = () =>
	waitFor(() => {
		const found = document.querySelector<HTMLButtonElement>("[data-factory-create]");
		assert.ok(found?.disabled === false, "the button can be pressed");
		return found;
	});

/** What the page asked to create. */
const asked = (on: PageStandIns) =>
	on.log.calls.filter((call) => call.method === "createIssue").map((call) => call.args);

describe("the button", () => {
	it("creates the issue with the title and the text on the screen, and gives its place to the link", async () => {
		const on = await opened();
		assert.match((await shown('[data-factory-repository="public"]')).textContent, /ann\/webshop is public/);
		const title = await shown("[data-factory-title]");
		await on.user.clear(title);
		await on.user.type(title, "  Say why  a total is missing ");
		await on.user.click(await button());
		const link = await shown("[data-factory-issue]");
		assert.equal(link.getAttribute("href"), "https://github.com/ann/webshop/issues/7");
		assert.match(link.textContent, /ann\/webshop#7/);
		assert.ok(document.querySelector("[data-factory-create]") === null, "no button any more");
		assert.deepEqual(asked(on), [
			{ title: "Say why a total is missing", text: TEXT, repository: "ann/webshop", again: false },
		]);
		assert.deepEqual(on.errors, []);
	});

	it("can't be pressed without a title, or while there is no repository, which it says in the server's words", async () => {
		const on = await opened({
			title: "",
			world: {
				...WORLD,
				repository: () => {
					throw invalid("args", "factory: noOrigin", { message: messages.message("noOrigin") });
				},
			},
		});
		await waitFor(() => assert.match(document.body.textContent, /no git remote named origin/));
		await on.user.type(await shown("[data-factory-title]"), "Say why");
		assert.equal((await shown("[data-factory-create]")).hasAttribute("disabled"), true);
		assert.deepEqual(asked(on), []);
	});

	it("is not there for a reader who may not create the issue", async () => {
		await opened({ ticks: ["read"] });
		assert.equal((await shown("[data-factory-title]")).hasAttribute("readonly"), true);
		assert.ok(document.querySelector("[data-factory-create]") === null);
	});
});

describe("when no issue is created", () => {
	it("says so when the draft or the repository changed, and shows where it would go now", async () => {
		let repository = "ann/webshop";
		const on = await opened({
			world: {
				repository: () => ({ repository, isPublic: false }),
				create: () => {
					repository = "ann/shop";
					return "changed";
				},
			},
		});
		await on.user.click(await button());
		assert.match((await shown("[data-factory-changed]")).textContent, /Nothing was created/);
		await waitFor(async () => assert.match((await shown("[data-factory-repository]")).textContent, /ann\/shop/));
		assert.deepEqual(on.errors, []);
	});

	it("shows GitHub's refusal, and the button stays", async () => {
		const on = await opened({
			world: {
				...WORLD,
				create: () => {
					throw invalid("args", "factory: no", { message: messages.message("githubSaid", "Validation Failed") });
				},
			},
		});
		await on.user.click(await button());
		await waitFor(() => assert.match(document.body.textContent, /Validation Failed/));
		await button();
	});

	it("asks to look on GitHub when nobody knows, and tries again only from there", async () => {
		const answers: Outcome[] = ["unknown", "created"];
		const on = await opened({ world: { ...WORLD, create: () => answers.shift()! } });
		await on.user.click(await button());
		const link = await shown("[data-factory-issues]");
		assert.equal(link.getAttribute("href"), "https://github.com/ann/webshop/issues");
		const again = await button();
		assert.match(again.textContent, /It isn't there/);
		await on.user.click(again);
		await shown("[data-factory-issue]");
		assert.deepEqual(
			asked(on).map((args) => (args as Seen).again),
			[false, true],
		);
	});
});
