// The Context tab: the first tab of every space (ops-status keeps it there), a mod
// pane with props { space }. What the space's sessions did, decided and how they
// ended, from "focus.py history view" (agent/focus_history.py has the rules), and
// the History and Monitor switches. The Focus column is the present; this is the past.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, theme, exec, home, run, props, shared, setShared, checking, window } from "herdr";
import { readConfig } from "./config.js";

const config = () => readConfig(shared("ops.config"));
const FOCUS_PY = () => `${home()}/.local/share/herdr-ops/focus`;
const APPS = { claude: "Claude", devin: "Devin" };
const TAGS = { card: "Card", review: "Review", env: "Local environment", poc: "PoC" };
const ON_BY_TAG = { card: true, poc: true };
const EVERY = 20000;

const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const historyOn = (rec) => (typeof rec.hist === "boolean" ? rec.hist : Boolean(ON_BY_TAG[rec.tag]));
const two = (n) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (s) => { const d = new Date(s * 1000); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const when = (s) => { const d = new Date(s * 1000); return `${day(s)}, ${two(d.getHours())}:${two(d.getMinutes())}`; };

export default class Context extends View {
  init(_props, cx) {
    this.space = props()?.space;
    this.data = null;
    this.problem = null;
    this.open = {};
    this.busy = {};
    this.seen = false;
    if (checking()) return;
    // Every space has a copy of this mod: only the one shown reads, and after its first
    // read it rests while the window is out of sight.
    cx.timer.every(1000, (cx) => {
      const seen = this.shown() && (!this.data || window()?.visible !== false);
      if (seen && (!this.seen || Date.now() - this.at > EVERY)) this.load(cx);
      this.seen = seen;
    });
  }

  me() { return spaces().find((s) => s.id === this.space); }
  shown() { return Boolean(this.me()?.active && this.me().tabs.some((tab) => tab.active && panes().some((p) => p.tab === tab.id && p.mod === "context"))); }

  load(cx) {
    if (this.loading) return;
    this.loading = true;
    this.at = Date.now();
    cx.spawn(async (cx) => {
      try {
        const r = await exec(FOCUS_PY(), ["history", "view", this.space]);
        if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || `exit ${r.code}`);
        // The summaries quote code with backticks, which plain text would show.
        this.data = JSON.parse(r.stdout.replaceAll("`", ""));
        this.problem = null;
      } catch (e) { this.problem = String(e?.message ?? e); }
      this.loading = false;
      cx.notify();
    });
  }

  summarize(s, cx) {
    if (this.busy[s.session]) return;
    this.busy[s.session] = true;
    cx.notify();
    cx.spawn(async (cx) => {
      await exec(FOCUS_PY(), ["history", "run", s.space, s.session], { timeout: 300000 }).catch(() => null);
      delete this.busy[s.session];
      this.load(cx);
    });
  }

  set(patch) {
    const all = object(shared("focus.spaces"));
    setShared("focus.spaces", { ...all, [this.space]: { monitored: false, prio: "", next: "", leave: null, ...all[this.space], ...patch } });
  }

  toggle(t, id, on, name, hint, action) {
    return h_flex().id(id).gap(9).items_center().cursor_pointer().on_click((_e, cx) => { action(); cx.notify(); })
      .child(h_flex().w(28).h(16).p(2).flex_none().rounded(8).bg(on ? t.done : t.raised).when(on, (el) => el.justify_end())
        .child(div().size(12).rounded(6).bg(on ? t.background : t.muted)))
      .child(div().text_size(12.8).text_color(t.foreground).child(name))
      .child(div().text_size(11.8).text_color(t.dim).child(hint));
  }

  session(s, first, t) {
    const sum = s.summary, open = this.open[s.session] ?? first, busy = this.busy[s.session];
    const part = (key, body) => h_flex().gap(12).items_start().text_size(12.8)
      .child(div().w(76).flex_none().text_color(t.dim).child(key)).child(v_flex().flex_1().min_w(0).gap(3).text_color(t.muted).children(body));
    const redo = h_flex().id(`cx-run-${s.session}`).gap(6).items_center().text_size(11.8).text_color(busy ? t.dim : t.accent)
      .when(!busy, (el) => el.cursor_pointer().on_click((_e, cx) => { cx.stop_propagation(); this.summarize(s, cx); }))
      .when(Boolean(busy), (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(11).spin(900)))
      .child(busy ? "Writing the summary" : sum ? "Update summary" : "Summarize now");
    const note = [s.running ? "running" : null, APPS[s.app] ?? s.app, s.other ? `from ${s.other}` : null, when(s.created), s.prompts != null ? `${s.prompts} request${s.prompts === 1 ? "" : "s"}` : null].filter(Boolean).join(" \u00b7 ");
    return v_flex().flex_none().rounded(9).border(1).border_color(t.border).bg(t.chrome)
      .child(h_flex().id(`cx-s-${s.session}`).px(13).py(10).gap(10).items_center().cursor_pointer().rounded(9).hover((x) => x.bg(t.hover))
        .on_click((_e, cx) => { this.open[s.session] = !open; cx.notify(); })
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none().text_color(t.dim))
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground).child(sum?.title || s.title || s.session))
        .child(div().flex_none().text_size(11.8).text_color(t.dim).child(note)))
      .when(open, (el) => el.child(v_flex().px(13).pb(12).pt(2).gap(9)
        .when(Boolean(sum), (x) => x.children([
          part("Started", [sum.started || "Not clear"]), part("Developed", [sum.developed || "Not clear"]),
          part("Decisions", sum.decisions?.length ? sum.decisions.map((d) => d.text) : ["None recorded"]), part("Finished", [sum.finished]),
        ]))
        .when(!sum && !s.error, (x) => x.child(div().text_size(12.5).text_color(t.dim).child("Not summarized yet.")))
        .when(Boolean(s.error), (x) => x.child(div().text_size(12.3).text_color(t.blocked).child(`The last summary failed: ${s.error}`)))
        .when(config().features.sessionSummaries, (y) => y.child(h_flex().gap(14).items_center().child(redo)
          .when(Boolean(sum && s.stale && !busy), (x) => x.child(div().text_size(11.8).text_color(t.dim).child(`There is more since ${when(sum.at)}`)))))));
  }

  render() {
    const has = config().features;
    const t = theme(), me = this.me(), rec = object(object(shared("focus.spaces"))[this.space]);
    if (!me) return div().size_full().bg(t.background);
    const v = object(shared("ops.workspaces")), list = Array.isArray(v.list) ? v.list : [];
    const ws = list.find((w) => w.id === object(v.of)[this.space]);
    const on = historyOn(rec), card = rec.card || this.data?.card;
    const sessions = this.data?.sessions ?? [];
    const last = sessions.find((s) => s.summary);
    const decisions = sessions.flatMap((s) => (s.summary?.decisions ?? []).map((d) => ({ ...d, at: s.last })))
      .filter((d, i, all) => !d.path || all.findIndex((x) => x.path === d.path) === i);
    const head = (text) => div().pt(8).text_size(12.8).font_semibold().text_color(t.foreground).child(text);
    const meta = [has.tags ? TAGS[rec.tag] ?? "No tag" : null, has.workspaces ? ws?.name : null, card && has.tracker ? `Card ${card}` : null].filter(Boolean).join("  \u00b7  ");
    const calm = (text) => div().px(13).py(11).rounded(8).border(1).border_color(t.border).bg(t.chrome).text_size(12.8).text_color(t.muted).child(text);
    const body = v_flex().w_full().max_w(920).px(24).py(20).gap(12)
      .child(div().text_size(17).font_semibold().text_color(t.foreground).child(me.name))
      .child(div().text_size(12.3).text_color(t.muted).child(meta))
      .child(h_flex().flex_wrap().gap(22).py(10).border_t(1).border_b(1).border_color(t.border)
        .when(has.sessionSummaries, (el) => el.child(this.toggle(t, "cx-history", on, "History", "summary when a session ends", () => this.set({ hist: !on }))))
        .when(has.focus, (el) => el.child(this.toggle(t, "cx-monitor", Boolean(rec.monitored), "Monitor", "briefing when you leave", () => this.set({ monitored: !rec.monitored })))));
    if (this.problem) body.child(div().text_size(12.3).text_color(t.blocked).child(`The history could not be read: ${this.problem}`));
    if (!has.sessionSummaries) body.child(calm("AI session summaries are off: sessions are listed, and nothing is sent anywhere. Turn them on in Settings."));
    else if (!on) body.child(calm(sessions.length ? "History is off: what was already summarized stays here, and new sessions are only listed." : "History is off for this space. Turn it on to have its sessions summarized."));
    if (last) body.child(head("Where it stands")).child(div().text_size(13).text_color(t.muted).child(last.summary.finished));
    if (decisions.length) body.child(head("Decisions")).child(v_flex().gap(7).children(decisions.slice(0, 20).map((d) => h_flex().gap(12).items_start().text_size(12.8)
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(d.text))
      .child(div().flex_none().text_size(11.8).text_color(t.dim).child(`${day(d.at)} \u00b7 ${d.src}`)))));
    if (sessions.length) body.child(head("Sessions")).child(v_flex().gap(8).children(sessions.map((s, i) => this.session(s, i === 0, t))));
    else if (this.data) body.child(calm("No sessions here yet. They appear with the first request you send to Claude Code or Devin in this space, once their hooks are set up."));
    if (!this.data && !this.problem) body.child(div().text_size(12.5).text_color(t.dim).child("Reading the history\u2026"));
    return v_flex().id("context-scroll").size_full().min_h(0).bg(t.background).overflow_y_scrollbar().child(body);
  }
}
