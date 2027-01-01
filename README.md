# Factory

Two things for work with [Factory](https://github.com/rikurb8/factory), on Pi's pages:

- **[Plan](#plan)**: talk an idea through with an agent, and create its GitHub issue with one click. Factory's
  `implement` can take the issue's text as its task.
- **[Factory runs](#factory-runs)**: the runs that Factory recorded on a machine: each step, what went in and what came
  out, and your notes.

## Plan

In the coding app, open the menu of a project (right click, or ⋯) and choose **Plan something**. You get a new session
in the project's folder, with a plan beside the chat. Say your idea in the chat. In a session of a project that is
there already, add a **Plan** with the "+" of its tabs.

1. **The agent asks.** It looks up what the project can tell it, and asks you only for decisions, in rounds, each
   question with the answer it recommends.
2. **The draft grows beside the chat**: a title and a Markdown text that you and the agent both edit. It has the
   sections of a brief of Factory's `align`: goal, change and proof, and others when there is something to say.
3. **You create the issue.** Below the draft you see the repository and if it is public. **Create issue** sends the title
   and the text that you see, and then shows the issue's link in place of the button.

It needs, on the project's machine, [`gh`](https://cli.github.com), logged in (`gh auth login`), and a project folder
whose `origin` is on github.com. The plan says which of these is missing, and keeps the draft.

### What you can rely on

- **The agent can't press the button.** Creating is a tick of its own, **Create the issue**, which only people can have
  (a Participant has it), and it needs Use on the machine.
- **You create what you saw.** If the title, the text or the repository changed since, nothing is created and you see
  how it is now.
- **One plan makes one issue**, also when two people press at once. If GitHub didn't confirm it, for example after a
  timeout or a restart of Pi, the plan says that the issue may be there. Look on GitHub before you try again.
- **No token is kept.** The plugin runs `gh` with its own login. Title and text go in a file that is deleted right after,
  never in a shell command.

### Limits of a plan

- **"Don't edit the project" and "don't create the issue" are instructions.** An agent with `bash` can still do both,
  with your `gh` login.
- **Everyone who can use the button uses the same `gh` login**, that of the machine, so the issue has its name.
- **The draft stays when the issue is created**, and changes of it no longer reach the issue.
- **github.com only**, and only the remote named `origin`. In a fork that is the fork. An SSH alias for github.com
  isn't recognized.
- **The title has no live typing**: if two people change it at once, the last one counts. The text merges.
- **Typing in the draft shows Markdown as written**, not rendered.
- **Pi must find `gh`** on the PATH that it runs with on the machine.
- **On a phone** the plan shows first, and the chat is the tab beside it.
- **A plan lives in a session.** Moved to a project, it instructs nobody.

## Factory runs

Factory keeps every call of its modules as plain files in `~/.local/state/factory/runs`. **Factory runs** is that folder
on one machine, as a page. Make one with "+ New" in a place, or ask an agent:

```js
const { runs } = await tools.rikurb8__factory__runs__make({ name: "Factory runs" });
await tools.pi__things__workspace__open({ thing: runs });
```

Without `machine` it reads This device. Without `folder` it reads `~/.local/state/factory/runs`. If you set
`FACTORY_RUNS`, give that folder as `folder`, a full path.

### Why

Factory's plan asks you to read about 30 recorded runs and write notes on each, before any model scores them. The
files are made for `grep`. Reading 30 runs in a terminal and keeping notes next to them is slow. Here the runs, a step's
files and the notes are on one page, and Back goes where you were.

### What it shows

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

### Limits of the runs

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

## Both

- **English only.**
- **Tested with Pi Roam 1.11.0.** The runs load in Pi Roam 1.10.0, where nobody has read one yet. Plans were not tried
  there.

## Develop

Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

- `records.ts` has what needs no Pi: the checks of names, the lenient reading of `run.json` and `step.json`, the
  order, the cuts. `test/records.test.ts` tests it.
- `github.ts` is all that reaches GitHub: it runs `git` and `gh`, and says if an issue can exist. The tests put a stand-in
  for `gh` on the PATH (`test/stand-in-gh.ts`), so they create no real issue.
- `test/plan-server.test.ts` has the rules of a plan: what is created, once, and by whom. `test/plan-harness.test.ts`
  has what an agent is told and which tools it gets.
- `test/server.test.ts` and `test/harness.test.ts` start a real test server with a copy of the plugin
  (`test/mirror.ts` says why a copy) and a temporary runs folder. They never read your own runs.
- `test/runs-view.test.tsx` and `test/plan-view.test.tsx` draw the views on page stand-ins.
- `test/look.test.ts` opens the runs in a headless Chromium and takes screenshots; `test/plan-look.test.ts` clicks
  **Plan something** in the real coding app and goes on to the issue. They run only when asked:

  ```sh
  PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/path/to/chromium PI_ROAM_SHOTS=/tmp/shots/ npm test
  ```

  With `FACTORY_PI_LOOK=<runs folder>` the first one shows that folder instead of its own, and reads it only.
