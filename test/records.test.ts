// The pure functions of `records.ts`: names checked before a path is built, run.json and step.json read leniently, the
// order of runs and steps, text cut to a bound, how long a step took and how it ended.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	cutText,
	durationText,
	fileSegments,
	hasNotes,
	isRunFile,
	isRunName,
	isStepName,
	newestFirst,
	notesTemplate,
	parseRun,
	parseStep,
	stepEnding,
	stepOrder,
	stepSeconds,
	wholeUtf8,
} from "../records.ts";

describe("names", () => {
	it("takes a run as Factory names it, never files.git or a hidden folder", () => {
		for (const name of ["slug", "screen-police-settings", "2026-12-30T123314-review", "a.b_c-2", "7"])
			assert.equal(isRunName(name), true, name);
		for (const name of [
			"",
			".",
			"..",
			".files-x1",
			"files.git",
			"-x",
			"a/b",
			"a b",
			"ä",
			"../x",
			"a\\b",
			"x".repeat(201),
		])
			assert.equal(isRunName(name), false, name);
	});

	it("takes a step as a number, a dash and a module", () => {
		for (const name of ["01-implement", "2-review", "100-align_x-y"]) assert.equal(isStepName(name), true, name);
		for (const name of ["", "implement", "01-", "01", "01-a.b", "01-a/b", "../01-a", "x1-a", `${"1".repeat(200)}-a`])
			assert.equal(isStepName(name), false, name);
	});

	it("takes a file as one to three plain segments, none of them a dot name", () => {
		assert.deepEqual(fileSegments("log"), ["log"]);
		assert.deepEqual(fileSegments("out/review.md"), ["out", "review.md"]);
		assert.deepEqual(fileSegments("out/replies/1-a-v4.1.md"), ["out", "replies", "1-a-v4.1.md"]);
		for (const file of [
			"",
			"/log",
			"log/",
			"a//b",
			"..",
			"out/..",
			"out/../x",
			"./log",
			"a/b/c/d",
			"a b",
			"a\\b",
			"~",
		])
			assert.equal(fileSegments(file), undefined, file);
		assert.equal(fileSegments(`out/${"x".repeat(300)}`), undefined, "a long name");
	});

	it("knows the files of a run itself", () => {
		for (const file of ["notes.md", "run.json", "replay.md", "replay.json"])
			assert.equal(isRunFile(file), true, file);
		for (const file of ["step.json", "01-review/log", "files.git", ""]) assert.equal(isRunFile(file), false, file);
	});
});

describe("run.json", () => {
	it("is read with what it has", () => {
		assert.deepEqual(parseRun('{"started":"2026-12-30T12:33:14.664Z","by":"replay","replays":"slug/02-review"}'), {
			started: "2026-12-30T12:33:14.664Z",
			by: "replay",
			replays: "slug/02-review",
		});
		assert.deepEqual(parseRun('{"by":"call","started":7,"more":[1]}'), { by: "call" });
		assert.deepEqual(parseRun("{}"), {});
	});

	it("is unreadable when it is no JSON object, or missing", () => {
		for (const text of [undefined, "", "{", "[]", "null", '"x"', "7"]) assert.equal(parseRun(text), undefined);
	});

	it("keeps no more than a bounded text of a field", () => {
		assert.equal(parseRun(JSON.stringify({ by: "x".repeat(5000) }))?.by?.length, 500);
	});
});

describe("step.json", () => {
	it("is read with what it has", () => {
		const text = JSON.stringify({
			module: "review",
			flags: { "api-key": "env://OPENCODE_API_KEY", models: "one,two" },
			source: "abc",
			factory: { tree: "t1", commit: "c1" },
			missing: ["diff"],
			started: "2026-12-30T13:56:19.588Z",
			ended: "2026-12-30T14:01:01.042Z",
			exitCode: 0,
		});
		assert.deepEqual(parseStep(text), {
			module: "review",
			flags: { "api-key": "env://OPENCODE_API_KEY", models: "one,two" },
			source: "abc",
			factory: { tree: "t1", commit: "c1" },
			missing: ["diff"],
			started: "2026-12-30T13:56:19.588Z",
			ended: "2026-12-30T14:01:01.042Z",
			exitCode: 0,
		});
	});

	it("keeps a stopped call's null exit code, and leaves out what has another type", () => {
		assert.deepEqual(
			parseStep('{"module":"verify","flags":{"a":1,"b":"x"},"factory":7,"exitCode":null,"missing":"x"}'),
			{
				module: "verify",
				flags: { b: "x" },
				factory: {},
				missing: [],
				exitCode: null,
			},
		);
		assert.deepEqual(parseStep('{"exitCode":1.5}'), { flags: {}, factory: {}, missing: [] });
	});

	it("is unreadable when it is no JSON object, or missing", () => {
		for (const text of [undefined, "", "{", "[]", "null"]) assert.equal(parseStep(text), undefined);
	});
});

describe("notes", () => {
	it("are none while they are the template Factory writes", () => {
		assert.equal(
			notesTemplate("slug"),
			"# slug\n\n- Was it merged?\n- What did you change first?\n- Which findings were wrong, and what was missed?\n",
		);
		assert.equal(hasNotes(notesTemplate("slug"), "slug"), false);
		assert.equal(hasNotes(`${notesTemplate("slug").replaceAll("\n", "\r\n")}\n`, "slug"), false, "line ends");
		assert.equal(hasNotes(undefined, "slug"), false, "no file");
		assert.equal(hasNotes("  \n", "slug"), false, "an empty file");
	});

	it("are there once the text differs", () => {
		assert.equal(hasNotes(notesTemplate("slug").replace("merged?", "merged? Yes."), "slug"), true);
		assert.equal(hasNotes(notesTemplate("other"), "slug"), true);
	});
});

describe("the order", () => {
	it("of runs is newest first, those without a start last by name", () => {
		const runs = [
			{ run: "b" },
			{ run: "old", started: "2026-12-30T12:00:00.000Z" },
			{ run: "a" },
			{ run: "new", started: "2026-12-31T19:09:14.566Z" },
			{ run: "same", started: "2026-12-30T12:00:00.000Z" },
			{ run: "odd", started: "yesterday" },
		];
		assert.deepEqual(
			newestFirst(runs).map(({ run }) => run),
			["new", "old", "same", "a", "b", "odd"],
		);
		assert.equal(runs[0]?.run, "b", "the list given stays as it was");
	});

	it("of steps is by number, then by name, as Factory's", () => {
		assert.deepEqual(["10-review", "02-verify", "9-align", "02-align"].sort(stepOrder), [
			"02-align",
			"02-verify",
			"9-align",
			"10-review",
		]);
	});
});

describe("text", () => {
	it("is whole within the bound", () => {
		assert.deepEqual(cutText("abc", 3, "start"), { text: "abc", cut: false });
		assert.deepEqual(cutText("", 3, "end"), { text: "", cut: false });
	});

	it("keeps its start, or its end for a log", () => {
		assert.deepEqual(cutText("abcdef", 4, "start"), { text: "abcd", cut: true });
		assert.deepEqual(cutText("abcdef", 4, "end"), { text: "cdef", cut: true });
	});

	it("never keeps half a character", () => {
		assert.deepEqual(cutText("ab😀cd", 3, "start"), { text: "ab", cut: true });
		assert.deepEqual(cutText("ab😀cd", 3, "end"), { text: "cd", cut: true });
	});

	it("loses the bytes of a character cut in half at a window's edge", () => {
		const bytes = new TextEncoder().encode("é😀ab€");
		const text = (from: number, to: number, start: boolean, end: boolean) =>
			new TextDecoder().decode(wholeUtf8(bytes.subarray(from, to), { start, end }));
		assert.equal(text(0, bytes.length, false, false), "é😀ab€");
		assert.equal(text(1, bytes.length, true, false), "😀ab€", "the rest of é");
		assert.equal(text(3, bytes.length, true, false), "ab€", "the rest of 😀");
		assert.equal(text(0, bytes.length - 1, false, true), "é😀ab", "the start of €");
		assert.equal(text(0, 4, false, true), "é", "the start of 😀");
		assert.equal(text(0, 8, false, true), "é😀ab", "a whole end stays");
		assert.equal(text(3, 4, true, true), "", "nothing whole");
	});
});

describe("a step", () => {
	it("took the time between its start and its end", () => {
		assert.equal(stepSeconds({ started: "2026-12-30T13:56:19.588Z", ended: "2026-12-30T14:01:01.042Z" }), 281);
		assert.equal(stepSeconds({ started: "2026-12-30T13:56:19.588Z" }), undefined);
		assert.equal(stepSeconds({ started: "x", ended: "2026-12-30T14:01:01.042Z" }), undefined);
		assert.equal(stepSeconds({ started: "2026-12-30T14:01:01.042Z", ended: "2026-12-30T13:56:19.588Z" }), undefined);
	});

	it("reads its time as Factory's table does, with minutes and hours", () => {
		assert.equal(durationText(0), "0 s");
		assert.equal(durationText(13), "13 s");
		assert.equal(durationText(281), "4 min 41 s");
		assert.equal(durationText(3600), "1 h 0 min");
		assert.equal(durationText(3 * 3600 + 125), "3 h 2 min");
	});

	it("ended done, failed or stopped; without an end it runs or was killed", () => {
		assert.deepEqual(stepEnding({ started: "a", ended: "b", exitCode: 0 }), { kind: "done" });
		assert.deepEqual(stepEnding({ started: "a", ended: "b", exitCode: 2 }), { kind: "failed", exitCode: 2 });
		assert.deepEqual(stepEnding({ started: "a", ended: "b", exitCode: null }), { kind: "stopped" });
		assert.deepEqual(stepEnding({ started: "a", ended: "b" }), { kind: "unknown" }, "an end without an exit code");
		assert.deepEqual(stepEnding({ started: "a" }), { kind: "open" });
		assert.deepEqual(stepEnding({ started: "a", exitCode: 0 }), { kind: "open" }, "no end, whatever else it says");
		assert.deepEqual(stepEnding(undefined), { kind: "unknown" });
	});
});
