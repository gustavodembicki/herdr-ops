# What each feature looks like

Every image is the real app, at the default theme, with made-up projects and people. The answers of the AI features are examples too.

[Back to the README](../README.md) · [Watch the 45-second video](demo.mp4)

**Spaces:** [Workspaces](#workspaces) · [Priorities](#priorities) · [Tags](#tags) · [Needs you bar](#needs-you-bar) · [New space dialog](#new-space-dialog)<br>
**Focus:** [Focus](#focus) · [AI briefings](#ai-briefings) · [Context tab](#context-tab) · [AI session summaries](#ai-session-summaries)<br>
**Pull requests:** [Panel](#pull-request-panel) · [By space](#pull-requests-by-space) · [Close guard](#close-guard) · [Rebase agent](#rebase-agent) · [AI review agent](#ai-review-agent) · [Human review agent](#human-review-agent)<br>
**Connectors:** [Task tracker](#task-tracker)<br>
**Settings:** [Settings window](#settings-window) · [config.json](#configjson)

## Settings window

Every feature on this page has a switch in two places, and they always say the same:

- Herdr's own **Settings > Look**, on the card of the `ops` layout.
- The window below. Open it with **Operations settings** in the command palette, or Ctrl+Shift+S on Windows and Linux.

A change takes up to three seconds to reach the other one.

<img src="images/layout-card.png" width="689" alt="Settings, Look: the card of the ops layout, with its picture and a switch per feature">

<img src="images/settings.png" width="557" alt="The Settings window, with one switch per feature">

## Workspaces

`workspaces` · on by default

Named groups of spaces, such as work and side projects. The sidebar shows one group at a time, and the number tells you how many agents wait for you in it.

<img src="images/workspaces.png" width="413" alt="The workspace menu open over the sidebar, with Main and Side projects">

## Priorities

`statuses` · on by default

A colored label for each space: Critical, High, Medium or Low. The sidebar can group and sort by it, and **Edit statuses…** changes the names and colors.

<img src="images/priorities.png" width="269" alt="The sidebar grouped by priority, from Critical to Low"> <img src="images/space-menu.png" width="195" alt="The right-click menu of a space, with its tags and priorities">

Right-click a space to choose its priority and its tag.

Click a group's name to collapse it. It stays highlighted while you are in one of its spaces.

<img src="images/collapsed-groups.png" width="269" alt="The sidebar with its groups collapsed: the one that holds the space you are in is highlighted">

## Tags

`tags` · on by default

What kind of work a space is. The tags are yours: the first time you make a space, it asks which ones you use. Pick from the list or write your own.

<img src="images/tags-first-time.png" width="517" alt="The question Which tags do you use, with Card, Review, PoC and a tag called Chores picked">

Up to three tags get a button, and you decide which. The others are under **Choose…**, where you can also find or create one. A space can have no tag.

<img src="images/choose-tag.png" width="517" alt="The list under Choose in the New space dialog, with a search field, a tag, suggestions and Edit tags">

**Edit tags…**, at the end of that list, changes names and icons, removes tags, and sets their order: drag them, or use the arrows. **Button** gives a tag one of the three buttons. **History** makes its spaces keep [AI session summaries](#ai-session-summaries), when that feature is on; a space can still choose for itself.

<img src="images/edit-tags.png" width="617" alt="The Edit tags window, with columns for the tag, its spaces, its button and its history">

The sidebar can group by tag, in your order.

<img src="images/tags.png" width="269" alt="The sidebar grouped by tag: Card, Review, PoC and Chores">

If you use a [task tracker](#task-tracker), the tag that starts as Card takes its spaces' names from the tracker, even after you rename it.

## Needs you bar

`needsYouBar` · on by default

Every agent that waits for you, from any space, above the tabs. Red means it asked something, and a check means it finished. Click one to go there.

<img src="images/needs-you-bar.png" alt="The bar above the tabs, with one agent that asks a question and one that finished">

## New space dialog

`newSpaceDialog` · on by default

Asks for the name, tag, workspace and folder of a new space. With the feature off, the same button makes a plain space.

<img src="images/new-space-dialog.png" width="517" alt="The New space dialog, with name, tag, workspace and folder">

## Focus

`focus` · on by default

A column that brings you back to a space: why you left, what comes next, and the note an agent saved with `/park`. No AI is used for this.

<img src="images/focus.png" width="365" alt="The Focus column, with the last exit, the next action and the parked note">

## AI briefings

`briefings` · **off** by default · needs `focus`

A short summary for when you come back, with what to look at first. It is written when you leave a space where an agent worked.

> [!IMPORTANT]
> It sends terminal text to the AI you chose.

<img src="images/briefings.png" width="365" alt="A briefing in the Focus column, split into look first, later and can ignore">

## Context tab

`contextTab` · on by default

The first tab of each space, with the agent sessions that ran there. With session summaries off, as here, it lists the sessions and keeps showing the summaries it already had.

<img src="images/context-tab.png" alt="The Context tab, with the sessions of a space and a note that summaries are off">

## AI session summaries

`sessionSummaries` · **off** by default · needs `contextTab`

Adds to the Context tab how each session started, what was done, what you decided and how it ended.

> [!IMPORTANT]
> It sends conversations to the AI you chose.

<img src="images/session-summaries.png" alt="The Context tab with a session summary: started, developed and decisions">

## Pull request panel

`prPanel` · on by default

Your open pull requests in four groups: To do, Ready, In review and Drafts. The button on each one is its next step, and asks once more before it acts. Click a pull request to see its details and everything you can do with it.

<img src="images/pr-panel.png" width="376" alt="The panel, with pull requests grouped by what they need">
<img src="images/pr-details.png" width="376" alt="An open pull request, with its details and a button for every action">

## Pull requests by space

`prOwnership` · on by default · needs `prPanel`

Links each pull request to the space that has its branch. One with no space is unassigned: use **Add to space**, or **Move to space** in its **⋯** menu.

<img src="images/pr-by-space.png" width="376" alt="The menu of a pull request, with Move to space">

## Close guard

`spaceGuard` · on by default · needs `prOwnership`

Stops you from closing a space that still has open pull requests. You can move them to another space or go look at them.

<img src="images/close-guard.png" width="479" alt="The message 1 pull request is still open, with Move to and Show pull requests">

## Rebase agent

`prRebaseAgent` · **off** by default · needs `prPanel`

Adds **Fix conflicts** to pull requests with conflicts, and **Rebase** to the ones with more than one commit. After you confirm, an agent does the work in a new tab.

**Rebase** makes the pull request one commit. **Fix conflicts** keeps the commits as they are. To require one commit everywhere, set [`singleCommit`](#configjson): **Rebase** becomes the main button, and **Merge** waits until there is one commit.

> [!WARNING]
> It can force-push the branch.

<img src="images/rebase-agent.png" alt="The rebase agent at work in its own tab, beside the pull request panel">

## AI review agent

`prReviewAgent` · **off** by default · needs `prPanel`

**Answer AI** starts an agent that judges each comment left by a review bot, fixes the valid ones and answers the others. The fixes go in a new commit, or into the only one when [`singleCommit`](#configjson) is on.

> [!WARNING]
> It pushes and posts replies without asking you again. With `singleCommit` on, it force-pushes.

<img src="images/ai-review-agent.png" alt="The AI review agent fixing a comment in its own tab">

## Human review agent

`prValidateAgent` · **off** by default · needs `prPanel`

**Review comments** starts an agent that checks what people commented, tells you which comments are right, and waits for you to choose what to do.

> [!WARNING]
> It can push after you answer.

<img src="images/human-review-agent.png" alt="The human review agent asking whether to fix a comment and answer it">

## Task tracker

`tracker` · **off** by default

Paste the link of a card in the New space dialog and the space takes the card's name. Monday is the example; the [`tracker` settings](#tracker) adapt it to another tool.

<img src="images/task-tracker.png" width="517" alt="The New space dialog with a card link pasted and the name filled in">

## config.json

The switches above are saved under `features`. The other values are edited in the file itself, and the end of the Settings window shows the main ones:

<img src="images/config-values.png" width="553" alt="The end of the Settings window, with the values read from config.json">

| Setting | Default | What it changes |
|---|---|---|
| `features` | see above | One `true` or `false` per feature |
| `githubOrg` | empty | Only this organization's pull requests show in the [panel](#pull-request-panel). Empty shows all |
| `projectsDir` | `~/projects` | Where the pull request agents look for your clone of the repository |
| `ai.summaries` | `claude`, `haiku` | The tool and model that write [briefings](#ai-briefings) and [session summaries](#ai-session-summaries) |
| `ai.pullRequests` | `claude`, its default model | The tool and model of the three pull request agents |
| `ai.pullRequests.unattended` | `false` | `true` lets those agents act without asking permission |
| `ai.pullRequests.singleCommit` | `false` | `true` requires one commit per pull request. Needs the [rebase agent](#rebase-agent) |
| `reviewBots` | seven common bots | Whose comments count as AI reviews (🤖 in the panel) |

`agent` can be `claude`, `codex` or `devin`.

### tracker

These are used only with the [task tracker](#task-tracker) on.

| Setting | Default | What it is |
|---|---|---|
| `name` | `Monday` | The name shown in the app |
| `idPattern` | 8 digits or more | What a card id looks like, as a regular expression |
| `idPrefix` | `m-` | What comes before the id in a pull request title, as in `[m-10000003]` |
| `urlPattern` | a Monday link | How to find the id in a link, as a regular expression |
| `command` | `monday card show {id} …` | The command that prints the card as JSON. `{id}` is the card |
| `nameField` | `name` | The field of that JSON with the card's name |
