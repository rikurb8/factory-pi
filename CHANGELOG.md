## [Unreleased]

### Added

- **Plan something** in the menu of a project in the coding app: a new session in the project's folder, with a plan
  beside the chat.
- The kind **Plan**: the draft of one GitHub issue, a title and a Markdown text that people and the session's agents
  edit together. Only the agents of its session are told how to plan: look up facts, ask in rounds, keep the draft.
- **Create issue** on a plan, for people with Use on the project's machine: one issue with exactly the title and text on
  the screen, in the repository of `origin`, through the machine's own `gh`.
- Two agent tools, `rikurb8__factory__plan__read` and `rikurb8__factory__plan__edit`. None creates the issue.

## [0.1.0]

### Added

- The kind **Factory runs**: the folder of one machine where Factory keeps its recorded runs. By default This device
  and `~/.local/state/factory/runs`.
- A view of it: the runs newest first, a run's steps with how long each took and how it ended, a step's flags and
  files, a file's text with Markdown rendered. The choice is part of the address, so Back works.
- A run's `notes.md` in an editor with Save, for people with the tick Write notes and Use on the machine. Save
  doesn't write over a file that changed since it was read.
- One agent tool, `rikurb8__factory__runs__make`, that makes the thing.
