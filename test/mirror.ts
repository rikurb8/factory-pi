// A copy of the plugin's own files in a temporary folder, for a test server (`testServer({ plugins })`). The plugin's
// folder itself can't be given there: the test's Pi Roam is in its `node_modules`, so the built-in plugins lie inside
// it, and Chord refuses plugins that lie inside one another. The copy holds the files a Pi builds (the top level
// without `node_modules`, `test` and hidden files); the plugin imports nothing but Pi Roam's host packages.
import { cp, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** What is never copied: the dependencies, the tests, the lock file. */
const LEFT_OUT = new Set(["node_modules", "test", "package-lock.json"]);

/** The plugin copied into a new folder named after it; `remove` deletes the copy. */
export async function mirrored(): Promise<{ readonly root: string; remove(): Promise<void> }> {
	const parent = await realpath(await mkdtemp(join(tmpdir(), "factory-pi-")));
	const root = join(parent, "factory-pi");
	for (const entry of await readdir(ROOT, { withFileTypes: true })) {
		if (LEFT_OUT.has(entry.name) || entry.name.startsWith(".")) continue;
		await cp(join(ROOT, entry.name), join(root, entry.name), { recursive: true });
	}
	return { root, remove: () => rm(parent, { recursive: true, force: true }) };
}
