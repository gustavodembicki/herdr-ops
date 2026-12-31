# herdr-ops

A setup for [Herdr](https://herdr.dev) for people who run many coding agents at once: one space per task, with its priority, its history, its pull requests, and a note of where you left off. Every feature has a switch.

[![A tour of the main features](docs/demo.gif)](docs/demo.mp4)

[See every feature and setting, with images](docs/features.md) · [Watch the video with a pause button](docs/demo.mp4)

## Install

You need Herdr, Python 3.9+, and [`gh`](https://cli.github.com) logged in for the pull request features. On Windows, run this inside WSL.

```sh
git clone <this repository> herdr-ops && cd herdr-ops
./ops.py install --dry-run   # what would change
./ops.py install             # asks first, and keeps a copy of what it replaces
```

In Herdr, open **Settings > Look** and pick the `ops` layout: its card has a switch for every feature. `./ops.py restore` undoes the last install and keeps your `config.json`.

| | App | Tests | Tried in the live app |
|---|---|---|---|
| Windows + WSL | yes | Windows and Linux in CI | yes |
| Linux, macOS | yes | in CI | not yet |

## Features

Switch them in **Settings > Look**, in the **Operations settings** window, in `config.json`, or with a command: `herdr-app do ops-status.<name>-on`, `-off` or `-toggle`, with the name in dashes (`ops-status.pr-panel-off`). Commands also work as shortcuts in `keys.json`.

Click a name to see what it looks like.

| Feature | Default | What it does |
|---|---|---|
| [`workspaces`](docs/features.md#workspaces) | on | Named groups of spaces in the sidebar |
| [`statuses`](docs/features.md#priorities) | on | Priority labels, grouping and sorting |
| [`tags`](docs/features.md#tags) | on | What kind of work a space is |
| [`needsYouBar`](docs/features.md#needs-you-bar) | on | Every agent that waits for you, above the tabs |
| [`newSpaceDialog`](docs/features.md#new-space-dialog) | on | Name, tag, workspace and folder for a new space |
| [`focus`](docs/features.md#focus) | on | Why you left a space, and what comes next |
| [`briefings`](docs/features.md#ai-briefings) | **off** | An AI summary when you leave. Sends terminal text to the AI you chose |
| [`contextTab`](docs/features.md#context-tab) | on | Session history as the first tab of each space |
| [`sessionSummaries`](docs/features.md#ai-session-summaries) | **off** | AI summaries of sessions. Sends conversations to the AI you chose |
| [`prPanel`](docs/features.md#pull-request-panel) | on | Your open pull requests |
| [`prOwnership`](docs/features.md#pull-requests-by-space) | on | Which space each pull request belongs to |
| [`spaceGuard`](docs/features.md#close-guard) | on | Warns before closing a space with open pull requests |
| [`prRebaseAgent`](docs/features.md#rebase-agent) | **off** | An agent that rebases. **Can force-push** |
| [`prReviewAgent`](docs/features.md#ai-review-agent) | **off** | An agent that fixes and answers AI review comments. Pushes and replies |
| [`prValidateAgent`](docs/features.md#human-review-agent) | **off** | An agent that checks human review comments. **Can push** |
| [`tracker`](docs/features.md#task-tracker) | **off** | Links spaces to task cards |

## config.json

It lives in Herdr's folder (`~/.config/herdr-app`, in your Windows profile on Windows) and is never copied into this repository. [`config.example.json`](config.example.json) has every value, and [the guide](docs/features.md#configjson) explains each one.

- `githubOrg`: show only this organization's pull requests. Empty shows all.
- `projectsDir`: the folder with your clones, for the pull request agents.
- `ai.summaries`, `ai.pullRequests`: `agent` is `claude`, `codex` or `devin`; an empty `model` uses that tool's default. `unattended: true` lets pull request agents act without asking permission. `singleCommit: true` requires one commit per pull request before a merge.
- `reviewBots`: names of the bots whose comments count as AI reviews.
- `tracker`: how a card is recognised in text, and the command that prints it as JSON (`{id}` is the card). Monday is the example.

## AI tools

| | Briefings and pull request agents | Session history |
|---|---|---|
| Claude Code | yes | yes |
| Codex | yes | no, it is not read |
| Devin | yes, not tried in this version | yes |

Summaries run without your hooks, skills or MCP servers, and with secrets redacted. Claude Code gets no tools at all; Codex can still read files, in its read-only sandbox.

`./ops.py hooks claude` (or `devin`) prints the hooks that record which space each session ran in; add them yourself. For Devin summaries, also copy `agent/summarizer-config.example.json` to `~/.local/state/herdr-focus/summarizer-config.json` with your organization id. The `/park` and `/where-was-i` skills are installed for the tools found on your computer.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) has the short way to change something and prove it works.

## License

[MIT](LICENSE)
