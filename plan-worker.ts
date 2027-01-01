// The plan kind on a session's worker. A session that has a plan of its own gets how to plan, in its agents' prompt,
// and the tools that read and edit the draft; any other session gets neither. A plan that comes down from a place
// above (one that was moved out of its session) gives nothing. No tool creates the issue: that is a person's tick.
import { agentTool, arr, type FacetSelf, obj, opt, str, TextReplacement, withTicks } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	type HeldThing,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { PlanId, PlanKind } from "./contract.ts";
import { PLAN_TEXT_MAX, PLAN_TITLE_MAX } from "./plan-draft.ts";

/** Gives the sessions with a plan its prompt and its tools; `self` is the worker facet's. */
export function planHarness(self: FacetSelf): void {
	thingHarness(self, PlanKind, (things) => {
		const own = things.filter(({ depth, granted }) => depth === 0 && granted.has("read"));
		if (own.length === 0) return {};
		return {
			description: "The plan this session writes: the draft of one GitHub issue, edited live with the person.",
			tools: TOOLS,
			prompt: [{ key: "factory_plan", render: () => planning(own) }],
		};
	});
}

/** The agents' instructions for `plans`, those of their session. */
function planning(plans: readonly HeldThing<typeof PlanKind>[]): string {
	const listed = plans.map(({ thing, ref }) => {
		const issue = withTicks(ref, "read")?.issue.value;
		return issue?.kind === "created"
			? `- \`${thing}\`: its issue is created, ${issue.url}. Changes of the draft no longer reach it.`
			: `- \`${thing}\``;
	});
	return [HOW_TO_PLAN, `The plans of this session (\`plan\` in the tools):\n${listed.join("\n")}`].join("\n\n");
}

/** The tools' installed names: a part that depends on its things names them whole. */
const TOOL = { read: agentTool(PlanKind.name, "read"), edit: agentTool(PlanKind.name, "edit") };

// The questions and the sections are those of `align`, a module of Factory: its brief is the same text, and Factory's
// `implement` takes either as its task.
const HOW_TO_PLAN = `This session plans one change of the project you work in. You talk with a person about their idea until both of you agree on what to build, and keep the draft of a GitHub issue that says it. The draft is a plan, a title and a Markdown text beside the chat, which the person reads and edits too. Another engineer builds from the issue and sees only it and the project. A subagent does only what it was asked, and leaves the person and the draft to the main agent.

How to find out:

- Read the project's own instructions (AGENTS.md, CONTRIBUTING.md, README.md) first, then the code that the idea touches.
- Look up every fact that the project can tell you, and check what the person says about it. If the code shows something else, say so.
- Ask the person only what they alone can decide or know: what the product should do, what they prefer, or something you can't see. Never ask what the code can tell you.
- Settle small points yourself, the way the project does it elsewhere, and name them under Assumed.

How to ask:

- Ask in rounds. A round has the few questions that matter now, numbered, the one that changes the most first. Ask what depends on an answer in a later round.
- Give each question the answer that you recommend, and why in a sentence, so that the person writes only where they disagree. Recommend nothing if only they can know it.
- After each round, bring the draft up to date with what was decided, and say what is still open.
- When nothing is open, say so. The person then reads the draft and presses Create issue beside it.

What not to do:

- Don't edit the project: no change of its files, no commit, no branch. Try things out in a temporary folder.
- Don't create the issue, with \`gh\` or any other way, also when you are asked to: the person does it with the button, so that they have read what goes out.

How to write the draft:

- Change it with \`${TOOL.edit}\`, and read it with \`${TOOL.read}\` before, because the person may have changed it.
- The title says the change in a few words. The text has these sections, in this order: \`## Goal\` (what the person wants to reach and for whom, in your own words), \`## Change\` (the smallest change that reaches it, and where in the code), \`## Proof\` (how to see that it works: what to do or run and what must come out, with the case that fails today).
- Only when there is something to say, it also has: \`## Also found\` (what shapes the change, with the file that shows it), \`## Design\` (if it crosses several modules: how to build it and why so), \`## Assumed\` (what you settled yourself and the person could see differently), \`## Not part of it\` (what one would expect and is not), \`## Later\` (what should be a change of its own). Design goes between Change and Proof, the others after Proof.
- While a question is open, write the draft as if your recommended answer had been given.
- One change in one issue. If the idea is several, take the first one that is useful alone and put the others under Later.
- Name files and functions. Don't refer to this conversation. Results that you name have to be right: get them by trying, not in your head.
- Stay under 500 words: leave out every line that wouldn't make anyone decide differently.
- The repository can be public. Put no secret in the draft, and nothing from a private place.`;

/** Where a plan's id comes from, as the tools' descriptions say it. */
const PLAN_FROM = "`plan`: its id, from your instructions";

const TOOLS = [
	defineTool({
		name: TOOL.read,
		description: `Reads the draft of a plan as it is now (${PLAN_FROM}). Answers \`{ title, text }\`, the text in Markdown.`,
		parameters: obj({ plan: PlanId }),
		structuredOutputSchema: obj({ title: str(), text: str() }),
		replay: "safe",
		execute: async ({ plan }, _api, context) =>
			answered(
				await chord(async (ctx) => (await getThingWith(PlanKind, plan, "read", ctx)).readDraft({}, ctx), context),
			),
	}),
	defineTool({
		name: TOOL.edit,
		description:
			`Edits the draft of a plan (${PLAN_FROM}): \`title\` is a new title; \`edits\` replace exact text in the text as ` +
			"it is now, in order, each `old` occurring exactly once, merged with what the person types; `text` is a whole " +
			"new text instead of `edits`, for the first draft: later it would undo what was typed since you read it. It " +
			"doesn't create the issue: the person does. Answers `{}`.",
		parameters: obj({
			plan: PlanId,
			title: opt(str({ min: 1, max: PLAN_TITLE_MAX })),
			edits: opt(arr(TextReplacement, { min: 1, max: 100 })),
			text: opt(str({ max: PLAN_TEXT_MAX })),
		}),
		structuredOutputSchema: obj({}),
		execute: async ({ plan, title, edits, text }, _api, context) => {
			if (edits !== undefined && text !== undefined)
				throw new Error("factory: give `edits` or `text`, not both. Nothing was changed.");
			await chord(async (ctx) => {
				const draft = await getThingWith(PlanKind, plan, "write", ctx);
				// The text first: an edit that doesn't apply then changes nothing at all.
				if (edits !== undefined) await draft.edit({ edits }, ctx);
				if (text !== undefined) await draft.writeText({ text }, ctx);
				if (title !== undefined) await draft.setTitle({ title }, ctx);
			}, context);
			return answered({});
		},
	}),
];
