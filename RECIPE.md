# herdr-ops

A Herdr window for someone who runs many coding agents at once. Each task is a space with a priority and a tag, listed in one sidebar. A bar above the tabs names every agent that waits for you, in any space. A column tells you why you left a space and what to do next, and a panel holds your open pull requests with the next step of each one as a button. Every feature has a switch.

![herdr-ops](preview.png)

The main layout is `ops`. The same folder has `main-prs`, a simpler one: Herdr's own spaces and agents lists, plus the pull request panel.

## What you see

Colors are theme tokens, so it follows the theme; only workspace squares, rail avatars and the pull request panel's states have fixed colors. Sizes are in pixels at zoom 1. The window has no system title bar.

**Sidebar**, 268 wide on `chrome`, from top to bottom:

- **Brand row**, 46 high: Herdr's logo and name, search, and the button that narrows the sidebar.
- **Workspace switcher**, 34 high: a 20px colored square with the workspace's initial, its name, a red count of agents that wait in the other workspaces, and a chevron.
- **List header**, 31 high: the first group's name and count, then Collapse, Groups and New space.
- **Spaces**, one 28px row each: a 3px priority stripe on the left edge, an 8px state dot, a tag icon, and the name at 13px. A second line at 11.5px, such as `Done · search · 4m`, shows only while an agent there works, waits or has finished, and never on the space you are in. That space has a `raised` background and unfolds into its tabs, terminals and sub-agents when it has more than one.
- **Footer**, 69 high: Settings and Add machine.

By default the groups are Pinned, Monitored and Unmonitored, each from most to least critical. The Groups button opens a bar to group by tag, section, priority or not at all, to choose the sort order, and to filter by text. Priorities start as Critical (`ansi1`), High (`ansi3`), Medium (`ansi4`) and Low (`muted`). Tags are the person's own: the first New space asks for them, starting from Card, Review and PoC, and each has a name and one of 13 line icons.

Narrower than 160px, the sidebar is a rail of 28px avatars with initials. It folds to 44px, or 76px on macOS to fit the window buttons.

**Work area**, from top to bottom:

- **Needs you bar**, 36 high, hidden while nobody waits. One 25px chip per agent: a red dot or a check, the space's name, its workspace if there are several, how long it has waited, and an x. Chips that do not fit become `+N`, which opens the full list.
- **Tab bar**, 42 high: the space's name in semibold, the Context tab, the other tabs with their program's icon, then `+`, Files, Changes, PRs and the window buttons.
- **Body**, with 8px of padding and gaps: the terminals, each with a 10px radius, a 1px border and a 30px header. To their right are two columns that start hidden: Focus (360 wide) and the side panel (368 wide) with Files, Changes or Pull requests.
- **Status bar**, 28 high at 11.8px: the machine, the repository and branch with commits ahead and behind; on the right, how many other spaces need you or finished, the command palette hint, and a Context button while the Focus column is closed.

**Focus column**, titled Context: the last exit with four reasons to choose from (Waiting on agent, Interruption, Done for now, Just looking), an editable next action, the note an agent parked, each agent's last request, and today's log for the space.

**Context tab**, the first tab of every local space: its name, tag and workspace, a Monitor switch, where it stands, the decisions, and the agent sessions that ran there as cards that open.

**Pull request panel:** a 40px header with the count, This space / All / Unassigned, a search field, and sections. A row has a state dot, the number, the title, one button for the next step and a `⋯` menu. Under it are facts such as `Conflicts`, `Checks failed` or `Approved`. The sections are To do (`#e08b85`), Ready (`#8fbf9f`), In review (`#d3b27a`) and Drafts. Pull requests built on each other show as one stack.

## How it behaves

| Agent | Sidebar dot | Second line | Needs you bar | Tab |
|---|---|---|---|---|
| Working | filled, `working` | `Working` | no | spinner, one turn in 900 ms |
| Blocked | filled, `blocked` | `Needs you` | red dot, first in line | dot |
| Done | filled, `done` | `Done` | check, after the blocked ones | dot |
| Idle, or no agent | hollow ring | none | stays if it finished and you have not answered | none |

- A space takes the most urgent state of its agents and their sub-agents: blocked, done, working, idle. In the rail, only the active space and those blocked or done are at full strength; the rest are at 35%.
- An agent leaves the Needs you bar when it works again, when it ends, or when you press x. Looking at it is not enough. One that finishes in the space you are in waits only after you leave.
- Agent states never reorder the sidebar. Priority, pins and grouping do.
- Click a space to go to it, a chip to go to that terminal, a group's name to fold it. Alt-click folds or unfolds every group.
- Right-click a space for its menu: pin, rename, short name, workspace, tag, priority, monitoring, git worktrees and close.
- Drag a tab to move it, double-click to rename it, and scroll over the bar to change tabs. The Context tab stays first and has no close button.
- Files, Changes and PRs open the side panel, or close it when it already shows that view. Each space remembers its own choice.
- Leaving a monitored space records the time and a reason. Coming back opens the Focus column. New spaces start monitored.
- Every pull request action that changes something asks once more, in place of the button. The list refreshes every 5 minutes; the panel's menu offers Off, or 2 to 60 minutes.
- A pull request belongs to the one space that has its branch checked out. If none or several do, it is Unassigned until you choose.
- Closing a space with open pull requests from its menu asks first, and offers to move them or show them.
- What moves: the spinners, and the Needs you bar as it appears and goes.

Shortcuts work only in the `ops` layout. `keys.json` is for Windows and Linux; on macOS use `keys/macos.json`.

| Does | Windows, Linux | macOS |
|---|---|---|
| Focus column | Ctrl+Shift+J | Cmd+J |
| New space dialog, plain new space | Ctrl+Shift+N, Alt+Shift+N | Cmd+N, Cmd+Shift+N |
| Next, previous space | Ctrl+Shift+PageDown, PageUp | Cmd+Alt+], [ |
| Next, previous workspace | Alt+Shift+PageDown, PageUp | Cmd+Alt+Shift+], [ |
| Space 1 to 9 of the workspace | Alt+1 to 9 | Ctrl+1 to 9 |
| Operations settings | Ctrl+Shift+S | Cmd+Alt+, |

## Built from

**Node tree of `layouts/ops.json`:**

```
root (row)
├─ sidebar (column, 268)
│  ├─ brand            workspace-chrome
│  ├─ sidebar-lists    operations
│  └─ sidebar-footer   workspace-chrome { footer: true }
└─ work (column)
   ├─ needs-you        ops-status { view: "bar" }       hidden
   ├─ tabs             ops-tabs
   ├─ work-body (row)
   │  ├─ main          the active tab; pane header: pane
   │  ├─ focus-context focus { view: "context" }        hidden
   │  └─ panel         stack: files, changes, pull-requests   hidden
   └─ status-row (row)
      ├─ status        ops-status
      └─ focus-status  focus { view: "status" }
```

**Mods in this folder:**

| Mod | What it does |
|---|---|
| `ops-status` | Always running. Status bar; reads `config.json`; keeps who waits, the workspaces and the Context tabs. `view: "bar"` and `"list"` draw who waits; `"workspaces"`, `"move"` and `"workspace"` are the workspace menus and dialog |
| `operations` | The sidebar list. `view: "statuses"` edits priorities, `"tags"` the tags, `"alias"` the short name |
| `ops-menu` | Right-click menu of a space, and the Collapse menu |
| `new-space` | Dialog for a space's name, tag, workspace and folder. With `link`, ties a tracker card to a space; with `tag`, lists the tags for one |
| `ops-settings` | One switch per feature |
| `ops-tabs`, `tabs-prs` | Tab bars of `ops` and `main-prs` |
| `focus` | `"status"` watches the space you are in; `"context"` is the column |
| `context` | The Context tab, opened with `{ space }` |
| `pull-requests` | The panel |
| `space-guard` | The question before closing a space |

**Herdr's own mods it needs:** `workspace-chrome` (also for its icons), `pane`, `files`, `changes`, `menu`, `new-menu` and `worktree`. `main-prs` also uses `spaces`, `agents` and `workspace-status`.

**From `herdr`:** `spaces`, `agents`, `terminals`, `panes`, `machines`, `layout`, `layoutOptions`, `theme`, `window`, `keys`, `shared`, `setShared`, `exec`, `run`, `openOverlay`, `closeOverlay`, `nextCommand`, `readTextFile`, `writeTextFile`, `appHome`, `home`, `notify`, `setBadge`, `setAgentOrder`, `pickFolder`.

**Commands it calls:** `space.select`, `space.new`, `space.move`, `space.rename`, `space.close`, `tab.new`, `tab.select`, `tab.move`, `tab.rename`, `tab.close`, `pane.focus`, `terminal.peek`, `layout.show`, `layout.hide`, `layout.select`, `layout.resize`, `mod.open`, `app.palette`, `tab.next`, `tab.prev`, `window.minimize`, `window.maximize`, `window.close`.

**Commands it adds:** `ops-status.<feature>-on`, `-off` and `-toggle`; `ops-status.space-1` to `-9`, `space-next`, `space-prev`, `workspace-next`, `workspace-prev`, `workspace-all`; `operations.group-…`, `sort-…`, `collapse-all`, `expand-all`; `focus.context`; `pull-requests.scope-space`, `scope-all`, `scope-orphans`.

**State:** shared keys under `ops.*`, `focus.*` and `pr.*`, plus `space.pinned` and `space.colors`. Settings are in `config.json` in Herdr's folder; the switches are also under `layouts.ops` in its `settings.json`. Without `config.json`, the defaults apply.

**Programs it runs:**

| Program | For | Needed |
|---|---|---|
| `git` | Branch, commits ahead and behind, finding your clones | Yes |
| `gh` | Reads your pull requests from GitHub. After you confirm: merge, close, mark ready, rerun checks | For pull requests |
| `herdr-app` | Creates the space in the New space dialog | For that dialog |
| `sh`, `cat` | Reads the files under `~/.local/state/herdr-focus` | For Focus |
| `~/.local/share/herdr-ops/focus` | Session history, briefings and summaries | See Watch out |
| `claude`, `codex` or `devin` | The three pull request agents, off by default | Optional |
| The tracker's command, `monday` by default | Card names, off by default | Optional |

**Art:** small SVG icons inside each mod, and a picture of each layout in `layouts/`. No fonts, photos or sounds.

## Watch out

- **The layout and mods are not the whole project.** The Python side in `agent/` is installed by `./ops.py install`, from a clone of the repository, with Python 3.9+. Without it:
  - the Context tab says `The history could not be read`. Turn it off with `ops-status.context-tab-off`;
  - AI briefings and session summaries cannot run. Leave them off;
  - there is no `/park` or `/where-was-i`, so nothing fills the parked note, and an agent's last request shows its terminal's title instead.

  The sidebar, Needs you bar, tabs, pull requests, close guard, and the exits and next action of Focus do not use it. Agents' last requests and session history also need the hooks that `./ops.py hooks claude` prints.
- **Some features send text out or act on GitHub, and start off.** `briefings` and `sessionSummaries` send terminal text and conversations to the AI you chose. `prRebaseAgent` can force-push. `prReviewAgent` pushes and replies without asking again. `prValidateAgent` can push after you answer.
- **On Windows, programs run inside WSL**, while `readTextFile` reads the Windows disk. Read files made in WSL with a command. `herdr-app` also has to be on the WSL path, which `./ops.py install` takes care of.
- **A hidden block never starts.** The Needs you bar cannot show itself, so `ops-status` decides from the status bar, which is always visible.
- **A window out of sight does not draw.** Anything that must go on belongs in a timer, not in `render`.
- **Write `mod.json` with `"place": "none"` before a mod's other files**, or Herdr docks the new mod at the edge of the window.
- **Mods cannot import each other.** `config.js` is the same file in every mod that reads settings; change all copies together.
- **`InputState.set_value` does not fire `change`.** Update what depends on it yourself.
- **Lists load late.** Wait until machines are ready before treating a missing space or agent as closed.
- **Do not use Ctrl+Alt shortcuts on Windows.** They are AltGr on many keyboards.
- **Limits:** workspace and priority names have up to 24 characters, short names up to 32. Spaces on other machines get no Context tab, and with any of them in the list the sidebar does not reorder Herdr's own list. The close guard covers the sidebar menu; a space closed from the command palette sends its pull requests to Unassigned.
- **The switches are in two places.** They are on the layout's card in Settings > Look and in **Operations settings**, in the command palette. Herdr keeps the card's values in `settings.json`, so `ops-status` copies each change to `config.json` and back, within about three seconds. A switch flipped on the card just before Herdr closes can be lost.
- Tried in the live app on Windows with WSL. Linux and macOS are only covered by automated tests.

## Done when

- `herdr-app check` passes for each mod, and `layout.switch {"name": "ops"}` shows the sidebar, tab bar and status bar.
- An agent that asks something in another space brings up the Needs you bar within about two seconds. Clicking its chip goes to that terminal, and the chip stays until you answer or press x.
- With nobody waiting, the bar is gone and the tabs move up.
- Setting a space's priority to Critical in its right-click menu colors its stripe and moves it to the top of its group.
- A second workspace shows only its own spaces, and Alt+1 (Ctrl+1 on macOS) goes to the first one listed.
- Leaving a monitored space and coming back opens the Focus column with the last exit. A next action typed there is still there after a restart.
- With `gh` logged in, PRs lists your open pull requests, and Merge asks before it does anything.
- Closing a space that has an open pull request, from its right-click menu, shows the guard instead of closing it.
- Turning a feature off on the layout's card or in Operations settings removes it within a few seconds and is saved in `config.json`.
