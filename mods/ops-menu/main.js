// Context menus (Herdr's items). Opened as a popup with
// props { tab: "pane" | "tab" | "space" | "global", target }.
// ↑/↓ move, Enter runs, Esc closes. An item is [label, command, args];
// a command "worktree" opens the worktree dialog instead.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, openOverlay, theme, keys, terminals, spaces, panes, exec, shared, setShared } from "herdr";
import { readConfig } from "./config.js";
import { tagList, tagOf, buttons, iconOf, historyOn } from "./tags.js";

const config = () => readConfig(shared("ops.config"));
const on = (id) => config().features[id];

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

// A space's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on });
  if (top.code !== 0 || common.code !== 0) return null;
  return common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked";
}

// The PR panel links open PRs to spaces (shared "pr.own"); a space that owns
// any asks space-guard before closing.
const ownsPullRequests = (id) => {
  const own = shared("pr.own");
  return Object.values(own && typeof own === "object" && own.owner ? own.owner : {}).includes(id);
};

const pinnedIds = () => (Array.isArray(shared("space.pinned")) ? shared("space.pinned") : []);

// What the focus mod remembers per space (shared "focus.spaces"): a priority is
// a label only, and monitoring is turned on or off on its own; neither clears
// the other.
// The statuses are the person's (shared "ops.statuses", most critical first; the
// four built-in ones until they edit them). Same reading as operations/groups.js.
const BUILTIN = [
  { id: "critical", name: "Critical", color: "ansi1" },
  { id: "high", name: "High", color: "ansi3" },
  { id: "medium", name: "Medium", color: "ansi4" },
  { id: "low", name: "Low", color: "muted" },
];
const statuses = () => {
  const raw = shared("ops.statuses");
  if (!Array.isArray(raw)) return BUILTIN;
  const seen = new Set();
  return raw.filter((s) => typeof s?.id === "string" && s.id && typeof s.name === "string" && s.name.trim() && !seen.has(s.id) && seen.add(s.id))
    .map((s) => ({ id: s.id, name: s.name.trim(), color: typeof s.color === "string" && s.color ? s.color : "muted" }));
};
const prioColor = (t, color) => (/^#[0-9a-f]{6}$/i.test(color) ? color : (t[color] ?? t.muted));
const focusRecords = () => {
  const v = shared("focus.spaces");
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
};
const setFocus = (id, patch) => {
  const all = focusRecords();
  setShared("focus.spaces", { ...all, [id]: { monitored: false, prio: "", next: "", leave: null, ...all[id], ...patch } });
};
function focusItems(id) {
  const rec = focusRecords()[id], watched = Boolean(rec?.monitored), tracker = config().tracker.name;
  const list = statuses();
  const current = list.some((s) => s.id === rec?.prio) ? rec.prio : "";
  // The tags with a button, the one it has, and the list for the rest.
  const tags = tagList(shared("ops.tags")), tag = tagOf(tags, rec?.tag), short = buttons(tags);
  const past = historyOn(tags, rec);
  return [
    ["Short name\u2026", "focus.alias", { id }],
    ...(on("workspaces") ? [["Move to workspace\u2026", "ops.move", { id }]] : []),
    ...(on("tracker") ? [[rec?.card || shared("pr.own")?.cards?.[id] ? `${tracker} card\u2026` : `Link ${tracker} card\u2026`, "ops.card", { id }]] : []),
    ...(on("tags") ? [...[...short, ...(tag.id && !short.includes(tag) ? [tag] : [])].map((x) => [`Tag: ${x.name}`, "focus.tag", { id, tag: x.id, icon: x.icon, on: tag === x }]), ["Choose tag\u2026", "ops.tag", { id }]] : []),
    ...(on("statuses") ? [
      ...[...list, { id: "", name: "No label", color: "muted" }].map((s) => [`Priority: ${s.name}`, "focus.prio", { id, prio: s.id, color: s.color, on: current === s.id }]),
      ["Edit statuses\u2026", "ops.statuses", {}],
    ] : []),
    ...(on("sessionSummaries") ? [[`History: ${past ? "on" : "off"}`, "focus.history", { id, on: !past }]] : []),
    ...(on("focus") ? [watched ? ["Stop monitoring", "focus.monitor", { id, on: false }] : ["Monitor", "focus.monitor", { id, on: true }]] : []),
  ];
}

function items(p, git) {
  p = p ?? {};
  const tg = p.target ?? {};
  switch (p.tab) {
    case "pane": {
      // A kept sub-agent can go back under its parent, still running.
      const all = terminals();
      const term = all.find((t) => t.address === tg.terminal);
      const parent = term?.parent && all.find((t) => t.address === term.parent);
      // Once they go to the program, Shift+right-click still opens this menu.
      const toProgram = term?.labels?.["herdr.right-click"] === "program";
      // A terminal shown outside a tab (a layout terminal block, a window) has
      // no pane to split, zoom or close: its pane is the block's id.
      const inTab = panes().some((pane) => pane.pane === tg.pane);
      return [
        ...(inTab
          ? [
              ["Rename", "pane.rename", { pane: tg.pane }],
              ["Split right", "pane.split", { direction: "right", pane: tg.pane }],
              ["Split down", "pane.split", { direction: "down", pane: tg.pane }],
              ["Zoom", "pane.zoom", { pane: tg.pane }],
            ]
          : []),
        ...(term
          ? [
              toProgram
                ? ["Use Herdr right-click menu", "terminal.right_click", { terminal: term.address, to: "menu" }]
                : ["Send right-clicks to pane", "terminal.right_click", { terminal: term.address, to: "program" }],
            ]
          : []),
        ...(parent ? [[`Send back to ${parent.name || parent.address}`, "terminal.park", { terminal: term.address }]] : []),
        ...(inTab ? [["Close pane", "pane.close", { pane: tg.pane }]] : []),
      ];
    }
    case "tab":
      return [
        ["Rename", "tab.rename", { id: tg.id }],
        ["New tab", "tab.new", { space: tg.space }],
        ["Close", "tab.close", { id: tg.id }],
      ];
    case "space":
      return [
        pinnedIds().includes(tg.id) ? ["Unpin", "ops.pin", { id: tg.id, pin: false }] : ["Pin", "ops.pin", { id: tg.id, pin: true }],
        ["Rename", "space.rename", { id: tg.id }],
        ...focusItems(tg.id),
        ...(git ? [["New worktree", "worktree", { space: tg.id, action: "new" }], ["Open worktree", "worktree", { space: tg.id, action: "open" }]] : []),
        ...(git === "linked" ? [["Remove worktree", "worktree", { space: tg.id, action: "remove" }]] : []),
        ["Close", "space.close", { id: tg.id }],
      ];
    case "collapse":
      return [
        ["Collapse all", "operations.collapse-all", {}],
        ["Expand all", "operations.expand-all", {}],
        ...(on("statuses") ? [["Collapse all but most critical", "operations.collapse-critical", {}]] : []),
      ];
    default:
      return [
        on("newSpaceDialog") ? ["New space\u2026", "mod.open", { name: "new-space" }] : ["New space", "space.new", {}],
        ["Settings\u2026", "ops.settings", {}],
        ["Keybinds", "app.help", {}],
        ["Theme: graphite", "app.theme", { name: "graphite" }],
        ["Theme: ink", "app.theme", { name: "ink" }],
        ["Theme: moss", "app.theme", { name: "moss" }],
        ["Theme: atom one dark", "app.theme", { name: "atom-one-dark" }],
      ];
  }
}

function menuIcon(command, args) {
  if (command === "focus.tag" || command === "ops.tag") return iconOf({ icon: args.icon ?? "tag" });
  const name = command === "focus.alias" ? "square-pen" : command === "focus.history" ? "file-text" : command === "ops.move" ? "layers" : command === "ops.card" ? "circle-check" : command === "mod.open" ? "plus" : command.endsWith(".close") ? "x" : command.endsWith(".rename") ? "square-pen" : command.endsWith(".new") ? "plus" : command === "ops.pin" ? (args?.pin === false ? "pin-off" : "pin") : command === "focus.monitor" ? "clock" : command === "ops.statuses" || command === "ops.settings" ? "settings" : command.startsWith("operations.") ? "chevron-down" : command === "worktree" ? "git-branch" : command === "app.help" ? "terminal" : command === "app.theme" ? "settings" : command === "pane.split" ? (args?.direction === "down" ? "panel-bottom" : "panel-right") : command === "pane.zoom" ? "square" : "terminal";
  return `mods/workspace-chrome/${name}.svg`;
}

// The key bound to a command, for the hint on the right.
function shortcut(name, args) {
  // `pane.split:right` binds pane.split with { direction: "right" }.
  const value = args && Object.values(args)[0];
  const k = keys().find((b) => b.section === "global" && (b.action === name || b.action === `${name}:${value}`));
  return k ? k.keys : "";
}

export default class Menu extends View {
  init(_props, cx) {
    this.at = 0;
    this.git = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props();
    const space = p?.tab === "space" && spaces().find((s) => s.id === p.target?.id);
    const folder = space && place(space);
    if (folder)
      cx.spawn(async (cx) => {
        this.git = await checkout(folder, space.machine).catch(() => null);
        cx.notify();
      });
  }

  choose(i, cx) {
    const it = items(props(), this.git)[i];
    if (!it) return;
    closeOverlay(props()?.overlay);
    if (it[1] === "worktree") openOverlay({ mod: "worktree", kind: "dialog", ...(it[2].action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }), props: it[2] });
    else if (it[1] === "space.close" && on("spaceGuard") && ownsPullRequests(it[2].id)) openOverlay({ mod: "space-guard", kind: "dialog", width: 480, height: 280, props: { space: it[2].id } });
    else if (it[1] === "ops.statuses") openOverlay({ mod: "operations", kind: "dialog", width: 460, height: 560, props: { view: "statuses" } });
    else if (it[1] === "ops.settings") openOverlay({ mod: "ops-settings", kind: "dialog", width: 560, height: 640 });
    else if (it[1] === "ops.card") openOverlay({ mod: "new-space", kind: "dialog", width: 520, props: { link: it[2].id } });
    else if (it[1] === "ops.tag") openOverlay({ mod: "new-space", kind: "popup", width: 250, height: 450, props: { tag: it[2].id } });
    else if (it[1] === "ops.move") {
      const list = shared("ops.workspaces")?.list;
      openOverlay({ mod: "ops-status", kind: "popup", width: 230, height: 37 + 31 * (Array.isArray(list) ? list.length : 1), props: { view: "move", space: it[2].id } });
    }
    else if (it[1] === "focus.alias") openOverlay({ mod: "operations", kind: "dialog", width: 420, height: 236, props: { view: "alias", id: it[2].id } });
    else if (it[1] === "focus.history") setFocus(it[2].id, { hist: it[2].on });
    else if (it[1] === "focus.tag") setFocus(it[2].id, { tag: it[2].tag });
    else if (it[1] === "focus.prio") setFocus(it[2].id, { prio: it[2].prio });
    else if (it[1] === "focus.monitor") setFocus(it[2].id, { monitored: it[2].on });
    else if (it[1] === "ops.pin") {
      const rest = pinnedIds().filter((id) => id !== it[2].id);
      setShared("space.pinned", it[2].pin ? [...rest, it[2].id] : rest);
    } else run(it[1], it[2]);
  }

  render(cx) {
    const t = theme();
    const list = items(props(), this.git);
    return v_flex()
      .id("menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") this.choose(this.at, cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.notify();
      })
      .children(
        list.map((it, i) =>
          v_flex()
            .when(i > 0 && (it[1].endsWith(".close") || it[1] === "app.help" || (it[1] === "app.theme" && list[i - 1][1] !== "app.theme") || (["focus.prio", "focus.tag"].includes(it[1]) && list[i - 1][1] !== it[1])), el => el.child(div().mx(7).my(4).h(1).bg(t.border)))
            .child(h_flex()
            .id(`mi-${i}`)
            .h(31)
            .px(8)
            .gap(9)
            .rounded(7)
            .items_center()
            .justify_between()
            .text_color(t.foreground)
            .when(i === this.at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.choose(i, cx))
            .child(it[1] === "focus.prio"
              ? h_flex().size(14).flex_none().items_center().justify_center().child(div().size(8).rounded(2).bg(prioColor(t, it[2].color)))
              : svg(menuIcon(it[1], it[2])).size(14).flex_none().text_color(t.muted))
            .child(div().flex_1().child(it[0]))
            .child(div().text_size(11).text_color(t.dim).child(it[1] === "focus.prio" || it[1] === "focus.tag" ? (it[2].on ? "\u2713" : "") : shortcut(it[1], it[2])))),
        ),
      );
  }
}
