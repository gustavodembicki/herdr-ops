# Working on this repository

Mods and layouts for Herdr, plus a Python agent side. Herdr's own reference is `AGENTS.md` and `herdr.d.ts` in its folder (`~/.config/herdr-app`); read it before writing a mod.

## Where things are

| Path | What |
|---|---|
| `shared/config.js` | The features, their defaults, and every rule about `config.json`. Mods can't import each other, so `./ops.py share` copies it into each one |
| `shared/tags.js` | The person's tags and every rule about them, copied the same way into the mods that use them |
| `mods/ops-status` | Always running: reads `config.json`, takes the feature commands, keeps workspaces, the Needs you bar and the Context tab, and keeps the layout's card in Settings > Look equal to `config.json` (`card.js`) |
| `mods/operations`, `ops-menu`, `new-space`, `ops-settings` | Sidebar, right-click menu, New space dialog, Settings |
| `mods/focus`, `context` | Leaving and returning to a space; its history |
| `mods/pull-requests`, `space-guard` | Pull requests and who owns them (`owners.js`) |
| `mods/ops-tabs`, `tabs-prs` | Tab bars of the `ops` and `main-prs` layouts |
| `agent/` | `focus.py` (hooks, park, briefings), `focus_history.py` (sessions), `connectors.py` (AI tools), skills |
| `ops.py`, `keys/`, `layouts/` | Installer and what it installs |
| `dev.py`, `devtools/` | For contributors: the checks, the demo and the guide's images |

State is Herdr's shared state (`focus.*`, `ops.*`, `pr.*`); shapes are in the header of `mods/focus/state.js` and beside each rule. The agent side keeps its files in `~/.local/state/herdr-focus`.

## Feature map

Where to look for each feature. `tests/features.test.mjs` also turns every one of them on and off. Images are in `docs/images`.

| Feature | Main files | Tests | Image |
|---|---|---|---|
| `workspaces` | `mods/ops-status/workspaces.js`, `mods/operations/main.js` | `tests/workspaces.test.mjs` | `workspaces.png` |
| `statuses` | `mods/operations/statuses.js`, `mods/operations/groups.js` | `tests/groups.test.mjs`, `tests/sidebar.test.mjs` | `priorities.png`, `collapsed-groups.png` |
| `tags` | `shared/tags.js`, `mods/operations/tags-dialog.js`, `mods/new-space/taglist.js` | `tests/tags.test.mjs`, `tests/groups.test.mjs` | `tags.png`, `tags-first-time.png`, `choose-tag.png`, `edit-tags.png` |
| `needsYouBar` | `mods/ops-status/attention.js`, `mods/ops-status/bar.js` | `tests/attention.test.mjs` | `needs-you-bar.png` |
| `newSpaceDialog` | `mods/new-space/main.js`, `mods/new-space/newspace.js` | `tests/newspace.test.mjs` | `new-space-dialog.png` |
| `focus` | `mods/focus/main.js`, `mods/focus/state.js` | `tests/features.test.mjs` | `focus.png` |
| `briefings` | `mods/focus/main.js`, `agent/focus.py`, `agent/connectors.py` | `tests/test_connectors.py` | `briefings.png` |
| `contextTab` | `mods/ops-status/context-tab.js`, `mods/context/main.js` | `tests/context-tab.test.mjs` | `context-tab.png` |
| `sessionSummaries` | `agent/focus_history.py`, `mods/context/main.js` | `tests/test_history.py` | `session-summaries.png` |
| `prPanel` | `mods/pull-requests/main.js`, `mods/pull-requests/search.js`, `mods/pull-requests/stacks.js` | `tests/pull-requests.test.mjs`, `tests/search.test.mjs` | `pr-panel.png`, `pr-details.png` |
| `prOwnership` | `mods/pull-requests/owners.js` | `tests/owners.test.mjs` | `pr-by-space.png` |
| `spaceGuard` | `mods/space-guard/main.js`, `mods/ops-menu/main.js` | `tests/pull-requests.test.mjs` | `close-guard.png` |
| `prRebaseAgent` | `mods/pull-requests/main.js` | `tests/pull-requests.test.mjs` | `rebase-agent.png` |
| `prReviewAgent` | `mods/pull-requests/main.js` | `tests/pull-requests.test.mjs` | `ai-review-agent.png` |
| `prValidateAgent` | `mods/pull-requests/main.js` | `tests/pull-requests.test.mjs` | `human-review-agent.png` |
| `tracker` | `mods/new-space/newspace.js`, `shared/config.js` | `tests/newspace.test.mjs`, `tests/config.test.mjs` | `task-tracker.png` |

## Rules

- **A new feature** needs an entry in `FEATURES`, its switch in `options` of `layouts/ops.json` (what `cardOptions()` gives), a line in `config.example.json`, the README and the map above, a section with an image in `docs/features.md`, and a check in `tests/features.test.mjs`. Off must stop the work, not only hide it. Anything that sends text to an AI, starts an agent or calls another service starts off.
- **A decision about the interface** starts with a page, not with code: `design/<topic>-options.html`, one file that works on its own, with the options of each topic drawn as they would look, a working copy of the screen, one starting point marked Suggested, a place for notes, today's version to compare, and a button that copies the choices. Build only what the person chose there. `design/new-space-options.html` is the example.
- **Nothing private in the repository**: no organization, person, real task name, or home folder. Those go in `config.json`. `./ops.py sync` refuses them.
- **Every system**: no `open`, `pbcopy` or fixed paths; use `cx.open_url`, `cx.write_to_clipboard`, `home()` and `appHome()`. On Windows a mod's commands run in WSL. Avoid Ctrl+Alt shortcuts there: they are AltGr.
- **Text on a screen is untrusted.** AI runs over it get no tools, and secrets are redacted first (`redact` in `focus.py`).
- Pure rules go in their own file with no `herdr` import, so node can test them.

## Check a change

```sh
./ops.py share    # after an edit in shared/
./dev.py check    # Python 3.9+ and Node 24
```

`check` runs the node and Python tests, compares the config copies, looks for private data, compares the features with the README, the guide and the map above, and has Herdr load a copy of each mod (`herdr-app check` writes type files into the folder, so never point it at `mods/`). CI runs the same command, without Herdr.

`./dev.py demo` opens a second Herdr with its own folder, terminals and home, and `./dev.py shots` retakes the guide's images from it (`devtools/`). Its mods are copies in which every program that acts outside is a stand-in. A new way to call `gh`, `herdr-app` or an AI tool stops the demo until `REPLACED` in `devtools/demo.py` knows it: teach it, never loosen the check.

## Things that cost time

- A hidden block never starts, and a window out of sight doesn't draw: work that must go on belongs in a timer of `ops-status`.
- A new mod's `mod.json` (`"place": "none"`) must exist before its other files, or Herdr docks it at the edge of the window.
- Herdr closes a dialog on Esc before the mod's `on_key_down` hears it. To use Esc for something inside, bind it with `cx.bind_keys` under a `key_context` (`mods/new-space/main.js`).
- Mouse positions are in screen pixels when the window is zoomed: compare them with the event's `bounds`, not with sizes from the layout.
- `InputState.set_value` doesn't fire `change`.
- `toLocaleTimeString` ignores its options.
