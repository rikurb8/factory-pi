// A machine reached for one call of a thing of this plugin (a runs folder, a plan): the caller's reach on it at the
// place first, refused with the machine rule's words when there is none, then the machine itself.
import { type Ctx, forbidden, invalid, type PiRoamPrincipal, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type MachineHost, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { type PlaceReach, placeReachNow } from "@earendil-works/pi-roam/v1/server/files";
import { messages } from "./messages.ts";

/** A machine for one call, and what the caller reaches there. */
export type Reached = {
	readonly at: MachineHost;
	readonly reach: Exclude<PlaceReach, { readonly kind: "none" }>;
};

/** `machine` as `caller` reaches it at `workspace`, now (see the file's head); `keep` is `MachineConnections`' value. */
export async function reachFor(
	things: Parameters<typeof reachMachine>[0],
	keep: Parameters<typeof reachMachine>[1],
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: MachineId },
	caller: Parameters<typeof placeReachNow>[2],
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Reached> {
	const reach = await placeReachNow(things, { workspace, machine }, caller, ctx);
	if (reach.kind === "none") throw forbidden(reach.denial.text, { message: reach.denial.message });
	let at: MachineHost | undefined;
	try {
		at = await reachMachine(things, keep, workspace, machine, ctx);
	} catch (error) {
		ctx.abortSignal?.throwIfAborted();
		throw unreachable(machine, String(error));
	}
	if (at === undefined) throw unreachable(machine, "no machine");
	return { at, reach };
}

/** The refusal of a machine that can't be reached (`why`: how its connect failed). */
function unreachable(machine: MachineId, why: string) {
	return invalid("args", `factory: machine ${machine} can't be reached: ${why}`, {
		message: messages.message("unreachable"),
	});
}
