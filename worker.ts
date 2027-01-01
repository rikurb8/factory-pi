// The runs kind on a session's worker: one tool, `make`, in the kind's code-mode namespace `rikurb8__factory__runs`,
// so an agent can make a runs thing and show it to the person. Nothing is held for the kind. No tool reads a run,
// calls a module or replays a step in this version: an agent with Work on the machine reads the files themselves. The
// plan kind's worker part is `plan-worker.ts`.
import { agentTool, defineFacet, obj, opt, str, TypedPath, Workspace, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { RunsId, RunsKind } from "./contract.ts";
import { planHarness } from "./plan-worker.ts";

export default defineFacet((_host, self) => {
	thingTools(self, RunsKind, {
		description:
			"Factory runs: a viewer of the runs Factory recorded on a machine (each step, its inputs and results), with notes a person writes.",
		tools: ({ here }) => [make(here)],
	});
	planHarness(self);
});

/** rikurb8__factory__runs__make: a runs thing in the session, or in `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a viewer of Factory's recorded runs in your session, or in a place (${WORKSPACE_FROM}). ` +
			"`machine`: the machine the runs are on (a row's `thing` from " +
			`${agentTool(Workspace.name, "things")}({ kind: "pi__environments__machine" }); This device when left out). ` +
			"`folder`: the runs folder, a full path (Factory's own, `~/.local/state/factory/runs`, when left out; give " +
			"the folder in `FACTORY_RUNS` if that is set). A person reads it with Use on the machine there; with Read " +
			"alone only a folder inside the place's folders. The viewer reads files and writes only a run's notes.md; it " +
			"calls and replays nothing. Needs Editor at the place. Answers `{ runs }`: show it with " +
			`${agentTool(Workspace.name, "open")}({ thing: runs }). ${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			name: str({ min: 1, max: 200 }),
			machine: opt(MachineId),
			folder: opt(TypedPath),
		}),
		structuredOutputSchema: obj({ runs: RunsId }),
		execute: async ({ workspace, name, ...input }, _api, context) =>
			answered({
				runs: await chord((ctx) => makeAsAgents(here, workspace, RunsKind, { name, input }, ctx), context),
			}),
	});
}
