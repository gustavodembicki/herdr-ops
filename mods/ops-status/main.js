// The shown space's status bar: where it is (machine, repo, branch, ahead/behind)
// on the left; on the right, the one thing the other spaces have to say: how many
// agents there need you or finished. Click it to go to the next one.
// It also keeps who waits for the person across all spaces (shared
// "ops.attention", rules in attention.js) and shows the layout's "needs-you" block
// while someone does. That block and its list are this mod too (props.view, bar.js):
// a hidden block doesn't start, so the keeper is this view, which always shows.
// It keeps the workspaces too (shared "ops.workspaces", rules in workspaces.js): new
// spaces get one, showing a space switches to its own, and the space keys walk the
// active one. Their menu and dialogs are spaces-ui.js.
// And every space's Context tab (mods/context, rules in context-tab.js): first, and
// back when closed. Once a minute it has focus.py write the session summaries that are due.
// It publishes config.json (shared "ops.config") and takes the feature commands:
// "ops-status.<feature>-on", "-off" and "-toggle", as in "ops-status.briefings-off".
// The same switches are on the layout's card in Settings > Look (card.js).

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, terminals, panes, theme, run, exec, window, keys, checking, setBadge, setAgentOrder, setShared, machines, layout, layoutOptions, props, nextCommand, shared, home, readTextFile, writeTextFile, appHome, notify } from "herdr";
import { readConfig, featureCommand, loadConfig, saveFeature } from "./config.js";
import { AttentionBar, attention, waiting } from "./bar.js";
import { syncCard } from "./card.js";
import { track } from "./attention.js";
import { sync } from "./workspaces.js";
import { repairs, removable } from "./context-tab.js";
import { WorkspaceMenu, WorkspaceDialog, workspaces, save, command } from "./spaces-ui.js";

const config = () => readConfig(shared("ops.config"));
const on = (id) => config().features[id];
const io = { readTextFile, writeTextFile, appHome, shared, setShared, layoutOptions };
const find = (node, id) => (node?.id === id ? node : (node?.children ?? []).reduce((hit, c) => hit ?? find(c, id), null));
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (a commit in another app) are looked for this often.
const FALLBACK = 60000;
const RANK = { blocked: 2, done: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It is never done: it reports to its parent.
const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  return k.status === "error" ? "blocked" : k.status === "done" ? "idle" : k.status;
};
// Live sub-agents of `addr`, at any depth.
const kids = (all, addr) => all.filter((k) => k.parent === addr && k.state === "live").flatMap((k) => [k, ...kids(all, k.address)]);

export default class OpsStatus extends View {
  init(_props, cx) {
    const view = props()?.view;
    if (view) { this.view = view === "workspace" ? new WorkspaceDialog(cx) : view === "workspaces" || view === "move" ? new WorkspaceMenu(cx) : new AttentionBar(cx); return; }
    this.git = {}; // [machine, folder] -> { name, branch, ahead, behind }, null: not a repo
    this.checked = {};
    this.badge = undefined; // not set yet: the first render sets it, clearing a stale one
    if (checking()) return;
    this.reload();
    cx.timer.every(3000, () => this.reload());
    cx.timer.every(1000, (cx) => { this.look(cx); this.settle(); this.attend(); this.keepContext(); });
    cx.timer.every(60000, () => this.summaries());
    this.look(cx);
    cx.spawn(async () => { for (;;) {
      const name = await nextCommand();
      const change = featureCommand(name, config());
      if (change) this.tell(await saveFeature(io, change.id, change.on));
      else command(name);
    } });
  }

  // config.json, edited by hand, by the Settings window or on the layout's card. A problem is said once.
  async reload() {
    if (this.reloading) return;
    this.reloading = true;
    try {
      let problem = await loadConfig(io);
      if (!problem) ({ last: this.card, problem } = await syncCard(io, this.card ?? null));
      this.tell(problem);
    } finally { this.reloading = false; }
  }
  tell(problem) {
    if (problem && problem !== this.told) notify({ title: "Settings", body: problem, level: "warning" });
    this.told = problem;
  }

  // A space has to lack its tab on two looks in a row, so a list on its way is not
  // read as a closed tab; what was just asked for gets 5 seconds to show.
  keepContext() {
    if (machines().some((m) => m.layout === "loading")) return;
    const now = Date.now(), before = this.lacking ?? {};
    if (!on("contextTab")) {
      if (now - (this.removed ?? 0) < 5000) return;
      this.removed = now;
      for (const id of removable(spaces(), panes())) run("tab.close", { id, confirmed: true });
      return;
    }
    this.asked ??= {};
    this.lacking = {};
    for (const fix of repairs(spaces(), panes())) {
      this.lacking[fix.space] = true;
      if (!before[fix.space] || now - (this.asked[fix.space] ?? 0) < 5000) continue;
      this.asked[fix.space] = now;
      if (fix.make) run("tab.new", { name: "Context", space: fix.space, mod: "context", props: { space: fix.space }, focus: false });
      else if (fix.move) run("tab.move", { id: fix.move, index: 1 });
      else run("tab.close", { id: fix.close, confirmed: true });
    }
  }

  summaries() {
    if (this.writing || !on("sessionSummaries")) return;
    this.writing = true;
    exec(`${home()}/.local/share/herdr-ops/focus`, ["history", "tick"], { timeout: 600000 }).catch(() => null).then(() => { this.writing = false; });
  }

  // On every render, and once a second for a window out of sight, which doesn't render.
  settle() {
    const sp = spaces(), shown = sp.find((s) => s.active)?.id;
    if (!shown || checking() || !on("workspaces")) return;
    const before = workspaces(), after = sync(before, sp.map((s) => s.id), shown, this.shown ?? shown);
    this.shown = shown;
    if (after !== before) save(after);
  }

  // Once a second, also while the window is out of sight. A list still loading is not read as agents that ended.
  attend() {
    const sp = spaces(), bar = find(layout(), "needs-you");
    if (!on("needsYouBar")) {
      if (bar && !bar.hidden) run("layout.hide", { id: "needs-you" });
      if (Object.keys(attention()).length) setShared("ops.attention", {});
      return;
    }
    if (!sp.length || machines().some((m) => m.layout === "loading")) return;
    const list = agents(), all = terminals();
    const listed = new Map(list.map((a) => [a.address, a.status]));
    const now = list.map((a) => ({ address: a.address, space: a.space, status: kids(all, a.address).some((k) => kidStatus(k, listed) === "blocked") ? "blocked" : a.status }));
    const before = attention(), after = track(before, now, sp.find((s) => s.active)?.id, Date.now());
    if (after !== before) setShared("ops.attention", after);
    const want = waiting().length > 0;
    if (bar && want === Boolean(bar.hidden)) run(want ? "layout.show" : "layout.hide", { id: "needs-you" });
  }

  // Where the shown space is now: its first terminal's live folder, else where it was made.
  place() {
    const space = spaces().find((s) => s.active);
    if (!space) return null;
    const tabs = new Set(space.tabs.map((c) => c.id));
    const cwd = panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || space.folder;
    return cwd ? { key: JSON.stringify([space.machine ?? null, cwd]), on: space.machine ?? null, cwd, status: space.status } : null;
  }

  // Asks git when the place is new, when an agent's turn there just ended (a
  // commit, a checkout), or when the fallback is due while the window is in front.
  look(cx) {
    const at = this.place();
    if (!at || this.asking) return;
    const ended = this.was?.key === at.key && this.was.status === "working" && at.status !== "working";
    this.was = { key: at.key, status: at.status };
    const age = Date.now() - (this.checked[at.key] ?? 0);
    if (!(at.key in this.git) || ended || (window()?.active && age > FALLBACK)) this.ask(at, cx);
  }

  ask({ key, on, cwd }, cx) {
    this.asking = true;
    this.checked[key] = Date.now();
    cx.spawn(async (cx) => {
      try {
        // Ref-only reads: they don't scan the worktree.
        const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on });
        if (common.code !== 0) this.git[key] = null;
        else {
          const [branch, counts] = await Promise.all([
            exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
            exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
          ]);
          const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
          this.git[key] = {
            name: repoName(common.stdout.replace(/\n$/, "")),
            branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)",
            ahead, behind,
          };
        }
      } catch {
        // Couldn't ask (the machine is away): keep what it showed, look again later.
        this.git[key] ??= null;
      }
      this.asking = false;
      cx.notify();
    });
  }

  // The palette key as actually bound, not a hardcoded one; without a
  // binding the hint stays useful ("commands") instead of lying.
  hint() {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key}  commands` : "commands";
  }

  render() {
    if (this.view) return this.view.render();
    this.settle();
    const t = theme();
    const space = spaces().find((s) => s.active);
    const list = agents();
    const at = this.place();
    const g = at ? this.git[at.key] : null;

    // Agents by urgency, blocked before done, the rest in model order: what
    // agent.next / agent.prev walk, and the order the pill goes through.
    const ordered = [...list].sort((x, y) => (RANK[y.status] ?? 0) - (RANK[x.status] ?? 0));
    setAgentOrder(ordered.map((a) => a.address));
    // The other spaces that wait for you, counted as the operations list shows them: a
    // space needs you when one of its agents, or a sub-agent of one, does. Each goes
    // by its most urgent agent, which is where a click on the pill lands.
    const all = terminals();
    const listed = new Map(list.map((a) => [a.address, a.status]));
    const urgency = (a) => Math.max(RANK[a.status] ?? 0, ...kids(all, a.address).map((k) => RANK[kidStatus(k, listed)] ?? 0));
    const waiting = spaces().filter((s) => s.id !== space?.id)
      .map((s) => list.filter((a) => a.space === s.id).map((a) => ({ a, rank: urgency(a) })).sort((x, y) => y.rank - x.rank)[0])
      .filter((w) => w?.rank)
      .sort((x, y) => y.rank - x.rank);
    const needs = waiting.filter((w) => w.rank === RANK.blocked).length;
    const done = waiting.length - needs;

    // The Dock badge: every agent that needs you, the shown space's included.
    const badge = list.filter((a) => a.status === "blocked").length || null;
    if (badge !== this.badge && !checking()) {
      this.badge = badge;
      setBadge(badge ? String(badge) : null);
    }

    const label = (icon, text) => h_flex().gap(6).items_center().flex_none().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    const next = waiting[0]?.a;
    const pill = h_flex().id("attention").h(20).px(9).gap(9).flex_none().items_center().rounded(10)
      .bg(t.raised).border(1).border_color(t.border).cursor_pointer().hover((s) => s.border_color(t.accent))
      .tooltip(next ? `Go to ${next.space_name}` : "")
      .on_click(() => { if (next) run("pane.focus", { pane: next.pane }); })
      .when(needs > 0, (el) => el.child(h_flex().gap(5).items_center().text_color(t.blocked)
        .child(div().size(6).rounded(3).bg(t.blocked)).child(`${needs} ${needs === 1 ? "needs" : "need"} you`)))
      .when(needs > 0 && done > 0, (el) => el.child(div().text_color(t.dim).child("\u00b7")))
      .when(done > 0, (el) => el.child(h_flex().gap(5).items_center().text_color(t.done)
        .child(svg("mods/workspace-chrome/check.svg").size(11)).child(`${done} done`)));

    return h_flex().size_full().px(14).gap(16).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(g), (el) => el.child(h_flex().gap(6).items_center().min_w(0)
        .child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none())
        .child(div().min_w(0).truncate().child(`${g.name} \u00b7 ${g.branch}`))
        .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
        .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)))))
      .when(!g && Boolean(space?.branch), (el) => el.child(label("branch", space.branch)))
      .child(div().flex_1())
      .when(waiting.length > 0, (el) => el.child(pill))
      .child(div().id("palette").flex_none().text_color(t.dim).on_click(() => run("app.palette")).child(this.hint()));
  }
}
