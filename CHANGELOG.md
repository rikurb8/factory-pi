## [0.1.0]

### Added

- The kind **Factory runs**: the folder of one machine where Factory keeps its recorded runs. By default This device
  and `~/.local/state/factory/runs`.
- A view of it: the runs newest first, a run's steps with how long each took and how it ended, a step's flags and
  files, a file's text with Markdown rendered. The choice is part of the address, so Back works.
- A run's `notes.md` in an editor with Save, for people with the tick Write notes and Use on the machine. Save
  doesn't write over a file that changed since it was read.
- One agent tool, `rikurb8__factory__runs__make`, that makes the thing.
