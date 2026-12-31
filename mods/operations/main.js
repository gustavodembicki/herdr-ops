// Operations: pinned spaces sit in their own section on top. Every space is one row carrying its agents' state. Only the shown
// space unfolds into its tabs, terminals and sub-agents, when it holds more than one. Narrow, it is a rail of
// avatars where only the spaces that have news light up. By default the sections are
// Pinned, Monitored and Unmonitored (or one per tag), each from the most to the least critical
// status (statuses are the person's: shared "ops.statuses"). The Groups button opens a bar
// to group by section or criticality and to sort; the Collapse button and every
// group label fold groups (shared "ops.ui"), and a folded group is highlighted while you are in it.
// The pure part is groups.js. The model
// is moved to follow the list (space.move); agent status never reorders it. Only the
// active workspace's spaces are listed; ops-status keeps the workspaces.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";
import { spaces, agents, terminals, panes, run, openOverlay, theme, shared, setShared, window, layout, checking, nextCommand, props } from "herdr";
import { StatusesDialog } from "./statuses.js";
import { AliasDialog } from "./alias.js";
import { TagsDialog } from "./tags-dialog.js";
import { tagList, tagOf, buttons, iconOf } from "./tags.js";
import { readConfig } from "./config.js";
import { statusList, colorOf, uiState, buildGroups, order, collapseAll, collapseKeepCritical, toggle, isFolded, withoutFocus } from "./groups.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// The states worth a second line; idle and agentless spaces stay quiet.
const WORD = { blocked: "Needs you", done: "Done", working: "Working" };
// The states that wait for you: the only ones that light an avatar in the rail.
const WAITS = { blocked: true, done: true };
const top = (statuses) => statuses.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);

// Same avatar colors as the spaces mod, read from the same shared key.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];

// A leading emoji, else the first letter or digit ("[WEB] Move" is W, not "[").
function avatar(name) {
  const first = [...name][0] ?? "";
  if (/\p{Extended_Pictographic}/u.test(first)) return first;
  return (/[\p{L}\p{N}]/u.exec(name)?.[0] ?? "?").toUpperCase();
}

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It is never done: it reports to its parent.
const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  const s = k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};

// What the focus mod remembers per space (shared "focus.spaces"): whether it is
// monitored, its priority (a status id), its tag, its short name (alias), its next
// action and its last exit.
const config = () => readConfig(shared("ops.config"));
const on = (id) => config().features[id];
const tagsNow = () => tagList(shared("ops.tags"));
const statuses = () => (on("statuses") ? statusList(shared("ops.statuses")) : []);
// Grouping by something that is turned off falls back to sections.
const ui = () => {
  const u = uiState(shared("ops.ui"));
  return (u.group === "tag" && !on("tags")) || (u.group === "criticality" && !on("statuses")) ? { ...u, group: "section" } : u;
};
const newSpace = () => (on("newSpaceDialog") ? run("mod.open", { name: "new-space" }) : run("space.new"));
const setUi = (patch) => setShared("ops.ui", { ...uiState(shared("ops.ui")), ...patch });
const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const records = () => object(shared("focus.spaces"));
const setFocus = (id, patch) => {
  const all = records();
  setShared("focus.spaces", { ...all, [id]: { monitored: false, prio: "", next: "", leave: null, ...all[id], ...patch } });
};
// The workspaces (shared "ops.workspaces", kept by ops-status, which has the rules):
// the list, the active one (null: all of them) and which spaces belong to it.
function workspace() {
  const v = object(shared("ops.workspaces"));
  const list = Array.isArray(v.list) && v.list.length ? v.list : [{ id: "main", name: "Main", color: "#22817a" }];
  const of = object(v.of), known = new Set(list.map((w) => w.id));
  const home = (id) => (known.has(of[id]) ? of[id] : list[0].id);
  const active = v.active === "all" || !on("workspaces") ? null : list.find((w) => w.id === v.active) ?? list[0];
  return { list, active, home, has: (id) => !active || home(id) === active.id };
}
// What a space goes by in the list: its short name, else its name.
const nameOf = (s, rec) => rec?.alias || s.name;
// The latest briefing per space (shared "focus.briefs"), unread while seen is false.
const briefs = () => object(shared("focus.briefs"));
// Where a space is: its first terminal's folder name and the branch there.
const folder = (cwd) => (cwd ? cwd.replace(/\/+$/, "").split("/").pop() || "/" : null);
export default class Operations extends View {
  init(_props, cx) {
    if (props()?.view === "statuses") { this.dialog = new StatusesDialog(cx); return; }
    if (props()?.view === "tags") { this.dialog = new TagsDialog(cx, on("sessionSummaries")); return; }
    if (props()?.view === "alias") {
      const id = props().id;
      this.dialog = new AliasDialog(cx, records()[id]?.alias ?? "", (alias) => setFocus(id, { alias }));
      return;
    }
    // Each agent's last state and when it changed (ms), kept across restarts.
    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    this.scroll = ScrollHandle.new();
    this.query = "";
    this.filter = InputState.new({ placeholder: "Filter spaces\u2026", value: "" });
    this.filter.on("change", (_e, cx) => { this.query = this.filter.value(); cx.notify(); });
    // The durations on the second lines.
    cx.timer.every(30000, (cx) => { if (window()?.visible) cx.notify(); });
    // Mod commands, also for keys.json: operations.collapse-all, .expand-all, .collapse-critical, .bar, .group-(tag|section|criticality|none), .sort-(desc|asc), .statuses, .tags.
    if (!checking()) cx.spawn(async (cx) => {
      for (;;) {
        this.command(await nextCommand());
        cx.notify();
      }
    });
  }

  command(name) {
    const sp = spaces();
    const f = this.facts(sp);
    const groups = this.layoutOf(sp, sp);
    if (name === "collapse-all") setUi({ collapsed: collapseAll(groups, true) });
    else if (name === "expand-all") setUi({ collapsed: collapseAll(groups, false) });
    else if (name === "collapse-critical") setUi({ collapsed: collapseKeepCritical(groups, f.st, f.prio) });
    else if (name === "bar") setUi({ bar: !ui().bar });
    else if (name.startsWith("group-")) setUi({ group: name.slice(6) });
    else if (name.startsWith("sort-")) setUi({ sort: name.slice(5) });
    else if (name === "statuses" && on("statuses")) openOverlay({ mod: "operations", kind: "dialog", width: 460, height: 560, props: { view: "statuses" } });
    else if (name === "tags" && on("tags")) openOverlay({ mod: "operations", kind: "dialog", width: 620, height: 560, props: { view: "tags" } });
  }

  // What grouping needs to know about the spaces: statuses, each one's status id, monitoring, pins.
  facts(sp) {
    const recs = records();
    const st = statuses();
    const prio = {};
    const monitored = {};
    const tags = {};
    for (const s of sp) {
      prio[s.id] = recs[s.id]?.prio ?? "";
      monitored[s.id] = on("focus") && Boolean(recs[s.id]?.monitored);
      tags[s.id] = recs[s.id]?.tag;
    }
    const stored = shared("space.pinned");
    const pinned = new Set(Array.isArray(stored) ? stored : []);
    return { st, prio, monitored, pinned, tags };
  }

  // The groups of `shown` (all spaces, or the ones the filter keeps); `sp` is every space, in model order.
  layoutOf(sp, shown) {
    const f = this.facts(sp);
    const groups = buildGroups({ spaces: shown, prio: f.prio, monitored: f.monitored, pinned: f.pinned, statuses: f.st, tags: f.tags, tagList: tagsNow(), ui: ui() });
    return on("focus") ? groups : withoutFocus(groups);
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Live sub-agents of `addr`, depth first, each with how deep it is.
  tree(all, addr, depth = 1) {
    return all.filter((k) => k.parent === addr && k.state === "live")
      .flatMap((k) => [{ t: k, depth }, ...this.tree(all, k.address, depth + 1)]);
  }

  // What a space has to say: its most urgent state, the agent behind it, how many terminals it holds.
  info(s, list, all, listed, ps) {
    const mine = list.filter((a) => a.space === s.id);
    const of = (a) => top([a.status, ...this.tree(all, a.address).map((k) => kidStatus(k.t, listed))]);
    const status = top(mine.map(of)) ?? s.status ?? null;
    const lead = mine.filter((a) => of(a) === status)
      .sort((x, y) => (this.changed[y.address]?.at ?? 0) - (this.changed[x.address]?.at ?? 0))[0] ?? null;
    const tabs = new Set(s.tabs.map((c) => c.id));
    const own = ps.filter((p) => tabs.has(p.tab) && p.terminal);
    const agentPanes = own.filter((p) => p.status != null).length;
    return { mine, status, lead, agentPanes, plain: own.length - agentPanes };
  }

  dot(status, t) {
    const box = (el) => h_flex().size(12).flex_none().items_center().justify_center().child(el);
    if (status === "working") return box(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
    if (status === "blocked" || status === "done") return box(div().size(8).rounded(4).bg(t[status]));
    if (status === "idle") return box(div().size(8).rounded(4).border(1.5).border_color(t.idle ?? t.dim));
    return box(div().size(4).rounded(2).bg(t.dim));
  }

  menu(s) {
    // The items ops-menu leaves out when their feature is off.
    const tags = tagsNow(), its = tagOf(tags, records()[s.id]?.tag), short = buttons(tags);
    const rows = on("tags") ? short.length + 1 + (its.id && !short.includes(its) ? 1 : 0) : 0;
    const out = (on("workspaces") ? 0 : 1) + (on("tracker") ? 0 : 1) + (on("statuses") ? 0 : 2) + (on("sessionSummaries") ? 0 : 1) + (on("focus") ? 0 : 1);
    openOverlay({ mod: "ops-menu", kind: "popup", width: 200, height: 500 + 31 * (statuses().length + rows - out), props: { tab: "space", target: { id: s.id } } });
  }

  // "3 terminals · 2 agents": a zero part is left out, and null when both are.
  counts(info) {
    const part = (n, one) => (n ? `${n} ${one}${n === 1 ? "" : "s"}` : null);
    return [part(info.plain, "terminal"), part(info.agentPanes, "agent")].filter(Boolean).join(" \u00b7 ") || null;
  }

  // A tab someone named says its name; an automatic one says its place.
  tabLabel(tab, i) {
    return tab.named ? tab.name : String(i + 1);
  }

  // The shown space's inside: each tab's panes, and under an agent its sub-agents.
  inside(s, ps, all, listed, t) {
    const rows = [];
    // The Context tab is in every space: it says nothing here.
    ps = ps.filter((p) => p.mod !== "context");
    const own = s.tabs.filter((tab) => ps.some((p) => p.tab === tab.id));
    const many = own.length > 1;
    // Terminals with a pane here: a sub-agent among them has its own row, not a nested one too.
    const tabs = new Set(s.tabs.map((c) => c.id));
    const shown = new Set(ps.filter((p) => tabs.has(p.tab) && p.terminal).map((p) => p.terminal));
    own.forEach((tab) => {
      const i = s.tabs.indexOf(tab);
      ps.filter((p) => p.tab === tab.id).forEach((p, j) => {
        const pic = icon(p.program, 14, t.muted);
        const name = p.name || (p.terminal ? p.program?.name : p.title) || p.terminal || "Pane";
        rows.push(h_flex().id(`op-pane-${p.pane}`).h(26).px(7).gap(7).flex_none().rounded(6).items_center().text_size(12.5)
          .cursor_pointer().when(p.focused, (el) => el.bg(t.raised)).hover((st) => st.bg(t.hover))
          .on_click((_e, cx) => { cx.stop_propagation(); run("pane.focus", { pane: p.pane }); })
          .when(many || tab.named, (el) => el.child(div().flex_none().max_w(90).truncate().text_color(j === 0 ? t.dim : t.dim + "00").child(this.tabLabel(tab, i))))
          .when(Boolean(pic), (el) => el.child(pic))
          .child(div().flex_1().min_w(0).truncate().text_color(p.focused ? t.foreground : t.muted).child(name))
          .when(Boolean(p.status), (el) => el.child(this.dot(p.status, t))));
        if (!p.terminal) return;
        for (const k of this.tree(all, p.terminal)) {
          if (shown.has(k.t.address)) continue;
          const st = kidStatus(k.t, listed);
          rows.push(h_flex().id(`op-sub-${k.t.address}`).h(24).pr(7).pl(7 + 14 * k.depth).gap(7).flex_none().rounded(6).items_center().text_size(12)
            .cursor_pointer().hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); listed.has(k.t.address) ? run("pane.focus", { terminal: k.t.address }) : run("terminal.peek", { terminal: k.t.address }); })
            .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(k.t.name || k.t.template || k.t.program?.name || k.t.address))
            .child(this.dot(st, t)));
        }
      });
    });
    if (rows.length < 2) return null;
    return v_flex().ml(13).pl(6).mt(2).mb(4).border_l(1).border_color(t.border).children(rows);
  }

  // A status as a plain 8px dot: the card's first line.
  mark(status, t) {
    const dot = div().size(8).flex_none().rounded(4);
    if (status === "working" || status === "blocked" || status === "done") return dot.bg(t[status]);
    return dot.border(1).border_color(t.idle ?? t.dim);
  }

  where(s, ps) {
    const tabs = new Set(s.tabs.map((c) => c.id));
    const first = ps.find((p) => tabs.has(p.tab) && p.terminal && p.cwd);
    const at = first ? [folder(first.cwd), first.branch] : [folder(s.folder), s.branch];
    return at.filter(Boolean).join(" \u00b7 ") || null;
  }

  // One line: the priority's color on the edge, the state, the tag (unless its group says it) and the
  // short name. A second line only while its agents have something to say. The rest is in the tooltip
  // and the right-click menu.
  row(s, info, ctx, grouped) {
    const { t, now, ps, all, listed, recs, briefed } = ctx;
    const here = s.active;
    const word = WORD[info.status];
    const lead = info.lead;
    const tab = lead ? s.tabs.find((c) => c.id === lead.tab) : null;
    const when = lead ? this.changed[lead.address]?.at : null;
    const rec = recs[s.id];
    const label = ctx.st.find((x) => x.id === rec?.prio) ?? null;
    const tag = tagOf(ctx.tags, rec?.tag);
    const brief = briefed[s.id];
    const fresh = on("briefings") && Boolean(brief?.headline) && brief.seen === false;
    const sub = word && !here
      ? [word, tab?.named ? tab.name : lead?.program?.name, when ? duration(now - when) : null].filter(Boolean).join(" \u00b7 ")
      : null;
    const tip = [s.name, this.where(s, ps), label?.name, on("focus") && rec?.monitored ? "Monitored" : null, on("focus") && rec?.monitored && rec.next ? `\u2192 ${rec.next}` : null].filter(Boolean).join(" \u00b7 ");
    const head = v_flex().id(`op-${s.id}`).relative().pl(12).pr(9).flex_none().rounded(7).border(1).cursor_pointer()
      .border_color(here ? t.border : "#00000000").tooltip(tip)
      .when(here, (el) => el.bg(t.raised))
      .when(!here, (el) => el.hover((st) => st.bg(t.hover)))
      .on_click(() => run("space.select", { id: s.id }))
      .on_mouse_down("right", () => this.menu(s))
      .when(Boolean(label), (el) => el.child(div().absolute().left(2).top(7).w(3).h(14).rounded(2).bg(colorOf(t, label?.color ?? "muted"))))
      .child(h_flex().h(28).gap(8).items_center()
        .child(this.mark(info.status, t))
        .when(!grouped && on("tags") && tag.id !== "", (el) => el.child(svg(iconOf(tag)).size(13).flex_none().text_color(t.muted)))
        .child(div().flex_1().min_w(0).truncate().font_medium().text_color(t.foreground).child(nameOf(s, rec)))
        .when(fresh, (el) => el.child(div().id(`op-brief-${s.id}`).size(6).flex_none().rounded(3).bg(t.accent).tooltip(brief.kind === "update" ? "Brief updated" : "Brief ready")))
        .when(Boolean(s.machine), (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child(s.machine)))
        .when(!here && info.mine.length > 1, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(String(info.mine.length)))))
      .when(Boolean(sub), (el) => el.child(div().pl(16).pb(6).mt(-3).text_size(11.5).truncate().text_color(t[info.status]).child(sub)));
    const inside = here ? this.inside(s, ps, all, listed, t) : null;
    return v_flex().flex_none().child(head).when(Boolean(inside), (el) => el.child(inside));
  }

  // Moves one space at a time until the model is in the order shown, so
  // space.select:N counts the list as it reads. Spaces on other machines keep
  // their own blocks: only an all-local list is arranged.
  arrange(sp, order, cx) {
    if (checking() || sp.some((s) => s.machine)) return;
    const at = order.findIndex((s, i) => sp[i].id !== s.id);
    if (at < 0) { this.moved = null; return; }
    const key = `${order[at].id}:${at}`, now = Date.now();
    const tries = this.moved?.key === key ? this.moved.tries : 0;
    // A move the model didn't take is asked again a few times, never in a loop.
    if (tries >= 5 || (tries && now - this.moved.at < 500)) return;
    this.moved = { key, at: now, tries: tries + 1 };
    run("space.move", { id: order[at].id, index: at + 1 });
    cx.timer.after(700, (cx) => cx.notify());
  }

  tile(s, info, t) {
    const colors = shared("space.colors") ?? {};
    const color = colors[s.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
    const word = WORD[info.status];
    return h_flex().h(36).flex_none().justify_center().items_center().child(
      h_flex().id(`op-${s.id}`).relative().size(28).flex_none().rounded(7).items_center().justify_center()
        .bg(fill).text_size(12).font_bold().text_color("#ffffff").cursor_pointer()
        .opacity(s.active || WAITS[info.status] ? 1 : 0.35)
        .when(s.active, (el) => el.border(2).border_color(t.foreground))
        .tooltip([s.name, word, this.counts(info)].filter(Boolean).join(" \u00b7 "))
        .on_click(() => run("space.select", { id: s.id }))
        .on_mouse_down("right", () => this.menu(s))
        .child(avatar(s.name))
        .when(Boolean(word), (el) => el.child(div().absolute().top(-4).right(-4).size(10).rounded(5).border(2).border_color(t.chrome).bg(t[info.status]))));
  }

  // The switcher on top: the active workspace, and how many agents wait in the others.
  switcher(w, list, narrow, t) {
    const waits = object(shared("ops.attention"));
    const away = w.active ? list.filter((a) => !w.has(a.space) && waits[a.address]?.kind && !waits[a.address].held).length : 0;
    const face = w.active
      ? h_flex().size(20).flex_none().items_center().justify_center().rounded(5).bg(w.active.color).text_size(11.5).font_bold().text_color("#ffffff").child(avatar(w.active.name))
      : h_flex().size(20).flex_none().items_center().justify_center().child(svg("mods/workspace-chrome/layers.svg").size(14).text_color(t.muted));
    const badge = h_flex().h(16).px(5).flex_none().items_center().rounded(8).bg(t.blocked).text_size(10.5).font_bold().text_color(t.background).child(String(away));
    const rows = w.list.length + 2 + (w.active ? 1 + (w.list.length > 1 ? 1 : 0) : 0);
    return h_flex().id("op-workspace").h(34).mx(8).mb(4).px(narrow ? 0 : 8).gap(9).flex_none().items_center().rounded(8).border(1).border_color(t.border).bg(t.background)
      .cursor_pointer().hover((s) => s.border_color(t.muted)).tooltip(narrow ? w.active?.name ?? "All workspaces" : "Switch workspace")
      .on_click(() => openOverlay({ mod: "ops-status", kind: "popup", width: 250, height: 19 + 31 * rows, props: { view: "workspaces" } }))
      .when(narrow, (el) => el.justify_center().child(face))
      .when(!narrow, (el) => el.child(face)
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground).child(w.active?.name ?? "All workspaces"))
        .when(away > 0, (x) => x.child(badge))
        .child(svg("mods/workspace-chrome/chevron-down.svg").size(11).flex_none().text_color(t.dim)));
  }

  render(cx) {
    if (this.dialog) return this.dialog.render(cx);
    const t = theme();
    const collapsed = narrow();
    const sp = spaces();
    const list = agents();
    const all = terminals();
    const ps = panes();
    const listed = new Map(list.map((a) => [a.address, a.status]));
    const now = Date.now();
    this.track(list, now);

    // Avatar colors: kept for spaces that still exist, the least used one for a new space.
    const ids = new Set(sp.map((p) => p.id));
    const stored = shared("space.colors") ?? {};
    const kept = Object.fromEntries(Object.entries(stored).filter(([id]) => ids.has(id)));
    let dirty = Object.keys(kept).length !== Object.keys(stored).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = (c) => Object.values(kept).filter((v) => v === c).length;
      kept[p.id] = PALETTE.reduce((best, c) => (uses(c) < uses(best) ? c : best));
      dirty = true;
    }
    if (dirty) setShared("space.colors", kept);

    const recs = records();
    const st = statuses();
    const ctx = { t, now, ps, all, listed, recs, briefed: briefs(), st, tags: tagsNow() };
    const storedPins = shared("space.pinned");
    const pins = Array.isArray(storedPins) ? storedPins : [];
    const live = pins.filter((id) => ids.has(id));
    if (live.length !== pins.length) setShared("space.pinned", live);
    const u = ui();
    // The model follows the complete list; the filter only hides rows.
    const full = this.layoutOf(sp, sp);
    const byId = new Map(sp.map((s) => [s.id, s]));
    this.arrange(sp, order(full).map((id) => byId.get(id)), cx);
    const q = u.bar ? this.query.trim().toLowerCase() : "";
    const matches = (s) => [s.name, recs[s.id]?.alias, on("tags") ? tagOf(ctx.tags, recs[s.id]?.tag).name : null, this.where(s, ps)].filter(Boolean).join(" ").toLowerCase().includes(q);
    const w = workspace();
    const groups = this.layoutOf(sp, sp.filter((s) => w.has(s.id) && (collapsed || !q || matches(s))));
    const folded = (g) => isFolded(u.collapsed, g);
    const build = (s, g) => {
      const info = this.info(s, list, all, listed, ps);
      return collapsed ? this.tile(s, info, t) : this.row(s, info, ctx, g.tag !== undefined);
    };
    // A group's label: a chevron, its name and how many spaces it holds; folded, the status of each space as a dot.
    // Click folds it, Option-click folds or unfolds every group like it.
    const dot = (c) => div().size(5).flex_none().rounded(3).bg(c);
    const markOf = (s) => { const x = st.find((v) => v.id === recs[s.id]?.prio); return x ? colorOf(t, x.color) : (t.idle ?? t.dim); };
    // Folded with the space you are in: the row stands for it.
    const holds = (g) => folded(g) && g.spaces.some((s) => s.active);
    const label = (g) => h_flex().id(`op-g-${g.id}`).h(24).flex_none().px(8).gap(6).items_center().rounded(6).cursor_pointer()
      .text_size(12.5).font_semibold().text_color(t.foreground).when(holds(g), (el) => el.bg(t.raised)).hover((x) => x.bg(t.hover))
      .on_click((e) => setUi({ collapsed: e.modifiers?.alt ? collapseAll(full, !u.collapsed[g.id]) : toggle(u.collapsed, g.id) }))
      .child(svg(`mods/workspace-chrome/chevron-${folded(g) ? "right" : "down"}.svg`).size(10).flex_none())
      .when(g.tag !== undefined, (el) => el.child(svg(iconOf(g.tag)).size(12).flex_none()))
      .when(Boolean(g.color), (el) => el.child(dot(colorOf(t, g.color))))
      .child(div().flex_1().min_w(0).truncate().child(g.name))
      .when(folded(g), (el) => el.child(h_flex().gap(3).flex_none().children(g.spaces.slice(0, 6).map((s) => dot(markOf(s))))))
      .child(div().flex_none().text_size(10.5).font_normal().text_color(t.dim).child(String(g.spaces.length)));
    // A space under its group's row, moved right. Each one draws its piece of the line on the side; they touch
    // because the space between rows is inside them, not a gap of the list.
    const under = (row) => div().flex_none().ml(12).pl(8).pt(2).border_l(1).border_color(t.dim + "70").child(row);
    const alone = (row) => div().flex_none().pt(2).child(row);
    const rowOf = new Map();
    const put = (s, row) => { if (s) rowOf.set(s.id, row); return row; };
    // A line between groups; in the rail it is all that tells them apart.
    const rows = groups.flatMap((g, i) => {
      const line = i > 0 ? [div().mx(8).my(collapsed ? 4 : 5).h(1).flex_none().bg(t.border)] : [];
      if (collapsed) return [...line, ...g.spaces.map((s) => put(s, build(s, g)))];
      if (u.group === "none" || g.bare) return [...line, ...g.spaces.map((s) => put(s, alone(build(s, g))))];
      const head = label(g);
      if (folded(g)) return [...line, put(g.spaces.find((s) => s.active), head)];
      return [...line, head, ...g.spaces.map((s) => put(s, under(build(s, g))))];
    });
    const count = groups.reduce((n, g) => n + g.spaces.length, 0);
    if (!groups.length && q) rows.push(div().px(8).py(6).text_size(11.5).text_color(t.dim).child("No spaces match"));
    else if (!groups.length && !collapsed) rows.push(v_flex().px(8).py(6).gap(8).items_start().text_size(11.5).text_color(t.dim).child("No spaces in this workspace yet.")
      .child(h_flex().id("op-first").h(26).px(10).items_center().rounded(7).border(1).border_color(t.border).text_color(t.foreground).cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_click(newSpace).child("New space")));
    const tool = (id, icon, tip, action, active) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .cursor_pointer().when(active, (el) => el.bg(t.hover).text_color(t.foreground))
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click(action).child(svg(icon).size(14));
    const seg = (key, items) => h_flex().flex_1().min_w(0).p(2).gap(2).rounded(7).border(1).border_color(t.border).bg(t.background)
      .children(items.map(([value, text]) => h_flex().id(`op-${key}-${value}`).flex_1().h(20).px(4).items_center().justify_center().rounded(5)
        .text_size(11).cursor_pointer().text_color(u[key] === value ? t.foreground : t.dim).when(u[key] === value, (el) => el.bg(t.raised))
        .hover((s) => s.text_color(t.foreground)).on_click(() => setUi({ [key]: value })).child(text)));
    const line = (name, body) => h_flex().gap(6).items_center().child(div().w(42).flex_none().text_size(10).text_color(t.dim).child(name.toUpperCase())).child(body);
    const bar = () => v_flex().flex_none().px(8).pb(8).gap(6)
      .child(line("Group", seg("group", [["tag", "Tag"], ["section", "Section"], ["criticality", "Priority"], ["none", "Flat"]].filter(([id]) => (id !== "tag" || on("tags")) && (id !== "criticality" || on("statuses"))))))
      .when(on("statuses"), (el) => el.child(line("Sort", seg("sort", [["desc", "Critical \u2192 Low"], ["asc", "Low \u2192 Critical"]]))))
      .child(h_flex().gap(6).items_center()
        .child(Input.new(this.filter).flex_1().min_w(0).h(24).px(8).rounded(7).border_1().border_color(t.border).bg(t.background).text_size(11.5).text_color(t.foreground))
        .when(on("statuses"), (el) => el.child(tool("op-statuses", "mods/workspace-chrome/settings.svg", "Edit statuses",
          () => openOverlay({ mod: "operations", kind: "dialog", width: 460, height: 560, props: { view: "statuses" } })))))
      .when(u.group === "criticality" || u.group === "tag", (el) => el.child(h_flex().id("op-pintop").h(20).px(7).flex_none().self_start().items_center().rounded(10).border(1)
        .border_color(u.pinTop ? t.done : t.border).text_size(11).text_color(u.pinTop ? t.done : t.dim).cursor_pointer()
        .on_click(() => setUi({ pinTop: !u.pinTop })).child(u.pinTop ? "\u25cf pinned on top" : "\u25cb pinned on top")));
    // Bring the shown space, or the row of its folded group, into view when it changes; one already in view stays put.
    const active = sp.findIndex((p) => p.active);
    if (sp[active]?.id !== this.revealed) {
      this.revealed = sp[active]?.id;
      const at = rows.findIndex((r) => r === rowOf.get(sp[active]?.id));
      if (at >= 0) this.scroll.scroll_to_item(at);
    }

    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .when(on("workspaces"), (el) => el.child(this.switcher(w, list, collapsed, t)))
      .child(h_flex().h(31).flex_none().pl(8).pr(10).items_center().text_size(11.5).text_color(t.dim)
        .when(collapsed, (el) => el.pl(0).pr(0).justify_center())
        .when(!collapsed, (el) => el.child(div().flex_1().min_w(0).pl(8).truncate().child(`Spaces \u00b7 ${count}`)))
        .when(!collapsed, (el) => el.child(tool("op-collapse", "mods/operations/collapse.svg", "Collapse",
          () => openOverlay({ mod: "ops-menu", kind: "popup", width: 230, height: 112, props: { tab: "collapse" } }))))
        .when(!collapsed, (el) => el.child(tool("op-groups", "mods/operations/groups.svg", "Groups: group, sort and filter", () => setUi({ bar: !u.bar }), u.bar)))
        .child(div().id("op-new").size(26).flex_none().flex().items_center().justify_center().rounded(6)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("New space")
          .on_click(newSpace).child(svg("mods/workspace-chrome/plus.svg").size(14))))
      .when(!collapsed && u.bar, (el) => el.child(bar()))
      .child(v_flex().id("op-list").flex_1().min_h(0).px(collapsed ? 0 : 8).pb(10)
        .overflow_y_scrollbar().mode("always").track_scroll(this.scroll).children(rows))
      .when(collapsed, (el) => el.child(h_flex().h(28).flex_none().items_center().justify_center()
        .child(div().id("op-expand").text_size(13).text_color(t.dim).hover((s) => s.text_color(t.foreground))
          .tooltip("Show the operations list").on_click(toggleSidebar).child("\u00bb"))));
  }
}
