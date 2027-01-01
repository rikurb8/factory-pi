# Factory

Shows the runs that Factory recorded on a machine: each step, what went in and what came out, and your notes.

[Factory](https://github.com/rikurb8/factory) keeps every call of its modules as plain files in
`~/.local/state/factory/runs`. This plugin adds one kind of thing to Pi, **Factory runs**: that folder on one machine,
as a page. Make one with "+ New" in a place, or ask an agent:

```js
const { runs } = await tools.rikurb8__factory__runs__make({ name: "Factory runs" });
await tools.pi__things__workspace__open({ thing: runs });
```

Without `machine` it reads This device. Without `folder` it reads `~/.local/state/factory/runs`. If you set
`FACTORY_RUNS`, give that folder as `folder`, a full path.

## Why

Factory's plan asks you to read about 30 recorded runs and write notes on each, before any model scores them. The
files are made for `grep`. Reading 30 runs in a terminal and keeping notes next to them is slow. Here the runs, a step's
files and the notes are on one page, and Back goes where you were.

## What it shows

- **The runs**, newest first, at most 200: name, start, who made it (call, climb, evals or replay), the number of steps,
  and a mark when `notes.md` says more than the template that Factory writes.
- **A run**: its notes in an editor with Save, and its steps with how long each took and how it ended: done, failed
  with its exit code, stopped, or "running or killed" when it has no end. The record can't tell these two apart. A
  replay also links its table, `replay.md`.
- **A step**: its start, its flags, the trees of the source and of Factory, the flags that could not be saved, and its
  files: `log`, `conversation.jsonl`, and what is right in `in/`, `out/` and `out/replies/`.
- **A file**: its text. Markdown is rendered. Anything else is shown as it is. Of a long file you get 200,000
  characters: the end of a `log`, the start of any other file.

**Refresh** reads the list again. Nothing updates by itself, because Factory writes the files and doesn't tell Pi.

Two ticks: **Read** (a Viewer has it) lists and reads. **Write notes** (a Participant has it) also saves notes.

## Limits

- **It needs Use on the machine** for the usual folder. A person with Read alone on the machine reads only a folder
  inside the place's folders, as in Files, and Factory's folder is in your home. Saving notes always needs Use.
- **A record can hold secrets** that were in the source, in a task or in what a command printed. Everyone who can
  read the thing and use the machine at its place can read them here. Think before you share the thing or its place.
- **It only reads, except for notes.** Save writes `notes.md` of a run and nothing else. If the
  file changed since you opened it, Save writes nothing and says so. You can then load the file, which drops what you
  typed. Two saves in the same moment are not kept apart.
- **Notes that you didn't save are lost** when you choose another run or leave the page. The page says "Not saved yet".
- **No calls and no replays yet.** There is no button and no agent tool that calls a module or replays a step. The one
  agent tool makes the thing. An agent that works on the machine reads the files itself.
- **Only names that Factory makes.** A run, a step or a file with another kind of name, such as one with a space, is
  not listed and can't be read. `files.git` is never read.
- **Folders in a step are not listed**, such as `out/session/`. A file that is no text can't be shown.
- **A run without `notes.md`** shows no editor. Factory writes the file for each run that it starts.
- **English only.**
- **Tested with Pi Roam 1.11.0.** It loads in Pi Roam 1.10.0, where nobody has read a run with it yet.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

- `records.ts` has what needs no Pi: the checks of names, the lenient reading of `run.json` and `step.json`, the
  order, the cuts. `test/records.test.ts` tests it.
- `test/server.test.ts` and `test/harness.test.ts` start a real test server with a copy of the plugin
  (`test/mirror.ts` says why a copy) and a temporary runs folder. They never read your own runs.
- `test/runs-view.test.tsx` draws the view on page stand-ins.
- `test/look.test.ts` opens the view in a headless Chromium and takes screenshots. It runs only when asked:

  ```sh
  PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/path/to/chromium PI_ROAM_SHOTS=/tmp/shots/ npm test
  ```

  With `FACTORY_PI_LOOK=<runs folder>` it shows that folder instead of its own, and reads it only.
