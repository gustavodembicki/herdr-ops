// Focus: remembers why a monitored space was left and what to do on the way back.
// One mod, two views (props.view):
//   status     the end of the status bar. It watches the shown space: leaving a
//              monitored one records the exit (its reason read from the space,
//              nothing asked) and, when an agent worked there, has focus.py
//              summarize write a briefing; coming back opens its context; an
//              agent changing state in a space left behind updates its briefing.
//              It shows the Context button while the column is hidden.
//   context    the column beside the tab: the briefing, last exit (reason
//              editable), next action, where an agent parked it, the agents'
//              last requests, today's log and the background summarizers.
// Switching tabs inside a space is the same context: nothing is asked.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, panes, agents, machines, layout, props, run, theme, home, keys, exec, shared, setShared, closeOverlay, nextCommand, checking, notify } from "herdr";
import { labelOf, REASONS, writer, on, color, records, record, isOpen, setOpen, requests, briefs, jobs, merged, update, logged, relabel, today, duration, clock, why } from "./state.js";

const CONTEXT = "focus-context", STATUS = "focus-status";
// The status block holds the Context button while the column is hidden, else nothing.
const CONTEXT_PX = 96, EMPTY_PX = 2;
const MIN = 60000;
// An agent changing state in a space left behind updates its briefing after this
// pause, so a burst of changes makes one run. A run still marked running after
// STALE was lost (the mod reloaded while it ran).
const DEBOUNCE = MIN, STALE = 6 * MIN;
const FOCUS_PY = () => `${home()}/.local/share/herdr-ops/focus`;
const STATE = () => `${home()}/.local/state/herdr-focus`;
// The JSON files focus.py wrote (null for one that is missing or broken). Read with a
// command, all at once: on Windows the scripts run inside WSL, where readTextFile,
// which reads Windows' own disk, finds nothing.
async function readFiles(paths) {
  if (!paths.length) return [];
  const r = await exec("sh", ["-c", 'for f; do cat "$f" 2>/dev/null; printf "\\036"; done', "sh", ...paths.map((p) => `${STATE()}/${p}`)], { timeout: 15000 }).catch(() => null);
  const texts = (r?.stdout ?? "").split("\x1e");
  return paths.map((_p, i) => { try { return JSON.parse(texts[i]); } catch { return null; } });
}
// The key of a command, for a tooltip: " (ctrl-shift-j)", or nothing when it has none.
const keyHint = (action) => { const k = keys().find((b) => b.action === action); return k ? ` (${k.keys})` : ""; };

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Drops a status glyph the program put before its title.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").trim();
// The name focus.py gives the file of a terminal or a space.
const fileName = (id) => id.replace(/[^A-Za-z0-9._-]/g, "__");

export default class Focus extends View {
  init(_props, cx) {
    const p = props();
    this.view = p?.view ?? (p?.overlay ? "gone" : "status");
    // The leave and interrupt dialogs and the Today board are gone: one still
    // open from before closes itself.
    if (p?.overlay && this.view !== "context") { this.view = "gone"; closeOverlay(p.overlay); return; }
    if (this.view === "context") return this.initContext();
    this.current = undefined;
    this.sent = {};
    // Agents that worked during the visit, per space; agent states of the spaces
    // left behind as last seen; briefing updates waiting out their pause.
    this.activity = {};
    this.seen = {};
    this.pending = {};
    this.missing = {};
    if (checking()) return;
    // The window draws nothing while it is out of sight, so the shown space is
    // also watched on a timer: a switch made then is still noticed.
    cx.timer.every(1000, (cx) => { const list = spaces(); const moved = this.watch(list, cx); this.track(list); this.reclaimClosed(list); if (moved) cx.notify(); });
    cx.timer.every(30000, (cx) => { this.refresh(cx); cx.notify(); });
    this.refresh(cx);
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "context") setOpen(!isOpen());
        cx.notify();
      }
    });
  }

  render(cx) {
    const t = theme();
    if (this.view === "gone") return div().size_full();
    if (this.view === "context") return this.renderContext(t);
    return this.renderStatus(t, cx);
  }

  // ---- status: the watcher ----

  // The PR panel links open PRs to spaces (shared "pr.own"). A space closed by a
  // path the close guard does not cover (the command palette, the command line)
  // sends its PRs back to Unassigned with a note, so none is lost. A space has to
  // stay missing for 3 ticks, so a layout reload is not mistaken for a close.
  reclaimClosed(list) {
    if (!on("prOwnership") || !list.length || !machines().every((m) => m.layout === "ready")) return;
    const own = shared("pr.own");
    const owner = own && typeof own === "object" && own.owner ? own.owner : {};
    const alive = new Set(list.map((s) => s.id));
    const dead = new Set(Object.values(owner).filter((id) => !alive.has(id)));
    for (const id of Object.keys(this.missing)) if (!dead.has(id)) delete this.missing[id];
    const gone = [...dead].filter((id) => (this.missing[id] = (this.missing[id] ?? 0) + 1) >= 3);
    if (!gone.length) return;
    const snap = shared("pr.snap") && typeof shared("pr.snap") === "object" ? shared("pr.snap") : {};
    const next = { ...owner };
    const notes = { ...(own.notes ?? {}) };
    let open = 0, name = "";
    for (const [pr, id] of Object.entries(owner)) {
      if (!gone.includes(id)) continue;
      delete next[pr];
      name = own.names?.[id] ?? id;
      notes[pr] = { space: name, card: own.cards?.[id] ?? null, at: Date.now() };
      if (snap[pr]) open += 1;
    }
    for (const id of gone) delete this.missing[id];
    setShared("pr.own", { ...own, owner: next, notes });
    if (open) notify({ title: "Space closed with open pull requests", body: `${open} PR${open > 1 ? "s" : ""} from \u201c${name}\u201d ${open > 1 ? "are" : "is"} now unassigned.`, level: "warning" });
  }

  // The shown space changed: the one left gets an exit (its reason read from
  // the space) and a briefing
  // when an agent worked there; the one entered gets its return stamped, its
  // context opened and its briefing marked seen. Nothing is asked.
  watch(list, cx) {
    // Turned off, it forgets where it was: turning it on again starts afresh.
    if (!on("focus")) { this.current = undefined; this.activity = {}; this.seen = {}; this.pending = {}; return false; }
    const now = list.find((s) => s.active)?.id;
    if (!now || now === this.current) return false;
    if (this.current === undefined) { this.current = now; this.activity[now] = false; return false; }
    const from = this.current, at = Date.now();
    this.current = now;
    let all = records();
    const added = [];
    const left = Boolean(all[from]?.monitored) && list.some((s) => s.id === from);
    const busy = Boolean(list.find((s) => s.id === from)?.tabs.some((tab) => tab.working_since != null));
    if (left) {
      const leave = { reason: busy ? REASONS[0] : REASONS[3], note: "", at, returnedAt: null, auto: true };
      all = merged(all, from, { leave });
      added.push({ t: at, s: from, x: `left \u00b7 ${why(leave)}` });
    }
    const to = all[now];
    if (to?.monitored) {
      if (to.leave && !to.leave.returnedAt) {
        all = merged(all, now, { leave: { ...to.leave, returnedAt: at } });
        setOpen(true);
      }
      added.push({ t: at, s: now, x: "entered" });
    }
    if (added.length) {
      setShared("focus.spaces", all);
      setShared("focus.log", logged(added));
    }
    const brief = briefs()[now];
    if (brief && brief.seen === false) setShared("focus.briefs", { ...briefs(), [now]: { ...brief, seen: true } });
    if (left && (this.activity[from] || busy)) {
      this.seen[from] = this.statuses(from);
      this.summarize(from, "leave", []);
    }
    delete this.pending[now];
    delete this.seen[now];
    this.activity[now] = false;
    this.refresh(cx);
    return true;
  }

  // Agents that work during a visit make its exit worth a briefing. In a
  // monitored space left behind, an agent that stops working, finishes or asks
  // something updates its briefing once the changes settle for DEBOUNCE.
  track(list) {
    if (checking() || !on("focus")) return;
    const shown = list.find((s) => s.id === this.current);
    if (shown?.tabs.some((tab) => tab.working_since != null || tab.status === "working" || tab.status === "blocked")) this.activity[shown.id] = true;
    const now = Date.now(), all = records(), running = new Set(jobs().filter((j) => !j.done).map((j) => j.space));
    for (const s of list) {
      if (s.active || !all[s.id]?.monitored || !this.seen[s.id]) continue;
      const before = this.seen[s.id], after = this.statuses(s.id);
      for (const [address, st] of Object.entries(after)) {
        const was = before[address]?.status;
        if (!was || was === st.status || st.status === "working") continue;
        const wait = this.pending[s.id] ?? { changes: [] };
        wait.changes.push(`${st.tab}: ${was} \u2192 ${st.status}`);
        wait.due = now + DEBOUNCE;
        this.pending[s.id] = wait;
      }
      this.seen[s.id] = after;
      const wait = this.pending[s.id];
      if (wait && now >= wait.due && !running.has(s.id)) {
        delete this.pending[s.id];
        this.summarize(s.id, "update", wait.changes.slice(-6));
      }
    }
  }

  // The agents of a space: their state and the name of their tab, by address.
  statuses(space) {
    return Object.fromEntries(agents().filter((a) => a.space === space).map((a) => [a.address, { status: a.status, tab: a.tab_name }]));
  }

  // Runs focus.py summarize in the background, one run per space at a time.
  summarize(space, kind, changes) {
    if (checking() || !on("briefings") || jobs().some((j) => j.space === space && !j.done)) return;
    const job = { id: `${space}:${Date.now()}`, space, kind, model: writer(), at: Date.now(), done: false, ok: false, took: null, headline: null, error: null };
    setShared("focus.jobs", [job, ...jobs()].slice(0, 8));
    const args = ["summarize", space, "--kind", kind, ...changes.flatMap((c) => ["--change", c])];
    exec(FOCUS_PY(), args, { timeout: 300000 })
      .then((r) => this.finish(job.id, space, r.code === 0 ? null : (r.stdout || r.stderr || `exit ${r.code}`).trim()))
      .catch((e) => this.finish(job.id, space, String(e?.message ?? e)));
  }

  // A run ended: its briefing file is the result, unseen unless its space is shown.
  async finish(id, space, failure) {
    const brief = await this.readBrief(space);
    if (brief) {
      const shown = spaces().find((s) => s.active)?.id === space;
      setShared("focus.briefs", { ...briefs(), [space]: { ...brief, seen: shown } });
    }
    const ok = brief?.status === "ok" && !failure;
    setShared("focus.jobs", jobs().map((j) => (j.id === id ? { ...j, done: true, ok, took: brief?.took_ms ?? Date.now() - j.at, headline: brief?.headline ?? null, error: ok ? null : (brief?.error ?? failure ?? "no briefing") } : j)));
  }

  async readBrief(space) {
    return (await readFiles([`briefs/${fileName(space)}.json`]))[0];
  }

  // The exit's reason, changed from the context column.
  setLeave(space, patch) {
    const rec = record(space), l = rec?.leave;
    if (!l) return;
    const leave = { ...l, ...patch, auto: false };
    update(space, { leave });
    relabel(space, l.at, `left \u00b7 ${why(leave)}`);
  }

  // What the agents wrote under ~/.local/state/herdr-focus (focus.py): each
  // terminal's last request, and where a space was parked. Read on a timer and
  // when the shown space changes; shared state changes only when they did.
  refresh(cx) {
    if (this.reading || !on("focus")) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      try {
        const terms = [...new Set(panes().filter((p) => p.terminal && p.status != null).map((p) => p.terminal))], here = spaces().map((s) => s.id);
        const files = await readFiles([...terms.map((x) => `checkpoints/${fileName(x)}.json`), ...here.map((id) => `park/${fileName(id)}.json`), ...here.map((id) => `briefs/${fileName(id)}.json`)]);
        const seen = {};
        terms.forEach((x, i) => { if (typeof files[i]?.prompt === "string") seen[x] = { prompt: files[i].prompt, at: files[i].at }; });
        const parks = here.map((id, i) => [id, files[terms.length + i]]).filter(([, park]) => park?.at);
        const written = Object.fromEntries(here.map((id, i) => [id, files[terms.length + here.length + i]]));
        if (JSON.stringify(seen) !== JSON.stringify(requests())) setShared("focus.agents", seen);
        // Read again now: the files were awaited, and a dialog may have saved meanwhile.
        let all = records(), dirty = false;
        // A closed space takes its record with it, once every machine has said what it holds.
        const open = new Set(spaces().map((s) => s.id));
        if (open.size && machines().every((m) => m.layout === "ready") && Object.keys(all).some((id) => !open.has(id))) {
          all = Object.fromEntries(Object.entries(all).filter(([id]) => open.has(id)));
          dirty = true;
        }
        for (const [id, park] of parks) {
          if (park.at <= (all[id]?.park?.at ?? 0)) continue;
          const text = (v) => (typeof v === "string" ? v : "");
          all = merged(all, id, { park: { goal: text(park.goal), state: text(park.state), next: text(park.next), at: park.at }, ...(text(park.next) ? { next: text(park.next) } : {}) });
          dirty = true;
        }
        // Spaces that existed when automatic monitoring began keep their state;
        // a new one starts monitored, with no label.
        const known = shared("focus.known");
        if (open.size && machines().every((m) => m.layout === "ready")) {
          if (!Array.isArray(known)) setShared("focus.known", [...open]);
          else {
            const fresh = [...open].filter((id) => !known.includes(id));
            for (const id of fresh) if (!all[id]) { all = merged(all, id, { monitored: true }); dirty = true; }
            if (fresh.length || known.some((id) => !open.has(id))) setShared("focus.known", [...known.filter((id) => open.has(id)), ...fresh]);
          }
        }
        if (dirty) setShared("focus.spaces", all);
        // Briefings written outside this mod's runs (a reload while one ran, or by hand).
        let seenBriefs = briefs(), newer = false;
        for (const s of spaces()) {
          const b = written[s.id];
          if (b?.at && b.at > (seenBriefs[s.id]?.at ?? 0)) { seenBriefs = { ...seenBriefs, [s.id]: { ...b, seen: Boolean(s.active) } }; newer = true; }
        }
        if (newer) setShared("focus.briefs", seenBriefs);
        const lost = jobs().some((j) => !j.done && Date.now() - j.at > STALE);
        if (lost) setShared("focus.jobs", jobs().map((j) => (!j.done && Date.now() - j.at > STALE ? { ...j, done: true, ok: false, error: "interrupted (the mod reloaded while it ran)" } : j)));
        if (dirty || newer) cx.notify();
      } finally {
        this.reading = false;
      }
    });
  }

  // The same command at most once a second: one the layout refuses must not loop.
  once(name, args) {
    const key = name + JSON.stringify(args), now = Date.now();
    if (now - (this.sent[key] ?? 0) < 1000) return;
    this.sent[key] = now;
    run(name, args);
  }

  // The context column shows for monitored spaces while it is open; its width
  // is the person's (drag its edge). The status block is as wide as what it has
  // to say.
  fit(active, width) {
    const root = layout();
    const column = find(root, CONTEXT);
    if (column) {
      const want = Boolean(on("focus") && active && record(active.id)?.monitored && isOpen());
      if (!want && !column.hidden) this.once("layout.hide", { id: CONTEXT });
      else if (want && column.hidden) this.once("layout.show", { id: CONTEXT });
    }
    const block = find(root, STATUS);
    if (block && block.size?.px !== width) this.once("layout.resize", { id: STATUS, px: width });
  }

  renderStatus(t, cx) {
    const list = spaces();
    if (!checking()) this.watch(list, cx);
    const all = records();
    const active = list.find((s) => s.active);
    const closed = Boolean(on("focus") && active && all[active.id]?.monitored && !isOpen());
    const fresh = briefs()[active?.id];
    if (!checking()) this.fit(active, closed ? CONTEXT_PX : EMPTY_PX);
    return h_flex().size_full().pr(10).gap(8).items_center().justify_end().overflow_hidden()
      .bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8)
      .when(closed, (el) => el.child(h_flex().id("focus-open").h(20).px(9).gap(6).flex_none().items_center().rounded(10)
        .bg(t.raised).border(1).border_color(t.border).cursor_pointer().hover((s) => s.border_color(t.accent))
        .text_color(fresh?.status === "ok" ? t.accent : t.muted).tooltip(`Show this space's context${keyHint("focus.context")}`)
        .on_click(() => setOpen(true)).child("Context")));
  }

  // ---- context: the column beside the tab ----

  initContext() {
    this.input = InputState.new({ placeholder: "what to do first when you come back" });
    this.typed = null;
    // Typing saves after a pause, not on every key: saving redraws every mod.
    this.input.on("change", (_e, cx) => {
      if (this.setting || !this.space) return;
      this.typed = { space: this.space, text: this.input.value() };
      this.saver?.cancel();
      this.saver = cx.timer.after(600, () => this.flush());
    });
    this.input.on("blur", (_e, cx) => { this.editing = false; this.flush(); cx.notify(); });
    this.input.on("focus", (_e, cx) => { this.editing = true; cx.notify(); });
    this.input.on("submit", () => { this.flush(); this.input.blur(); });
  }

  flush() {
    const d = this.typed;
    this.typed = null;
    this.saver?.cancel();
    if (!d || (record(d.space)?.next ?? "") === d.text) return;
    this.shown = d.text;
    update(d.space, { next: d.text });
  }

  renderContext(t) {
    const s = spaces().find((x) => x.active), rec = s ? record(s.id) : null;
    if (!on("focus") || !s || !rec?.monitored) return div().size_full();
    if (this.space !== s.id) { this.flush(); this.space = s.id; this.shown = undefined; }
    // The field follows the space's next action unless it is being typed in.
    if (!this.typed && this.shown !== rec.next) {
      this.shown = rec.next;
      this.setting = true;
      this.input.set_value(rec.next ?? "");
      this.setting = false;
    }
    const l = rec.leave, now = Date.now(), c = color(t, rec.prio);
    const status = labelOf(rec.prio);
    const section = (label, children) => v_flex().gap(5).flex_none()
      .child(div().text_size(10.5).text_color(t.dim).child(label)).children(children);
    const line = (text, tone = t.muted) => div().text_size(12).text_color(tone).child(text);
    const small = (text, tone = t.dim) => div().text_size(11).text_color(tone).child(text);
    const pair = (key, value) => h_flex().gap(8).min_w(0).text_size(12)
      .child(div().flex_none().w(34).text_color(t.dim).child(key)).child(div().flex_1().min_w(0).text_color(t.muted).child(value || "-"));
    const head = h_flex().id("focus-context-head").h(38).px(12).gap(8).flex_none().items_center().border_b(1).border_color(t.border)
      .child(div().flex_1().font_semibold().child("Context"))
      .when(Boolean(status), (el) => el.child(div().flex_none().px(6).rounded(4).border(1).border_color(c).text_color(c).text_size(10).font_bold().child(status.name)))
      .child(div().id("focus-context-close").flex_none().px(4).text_color(t.dim).cursor_pointer().hover((st) => st.text_color(t.foreground))
        .tooltip(`Hide${keyHint("focus.context")}`).on_click(() => setOpen(false)).child("\u2715"));

    // The briefing: the latest good one, with the state of a run on top.
    const b = briefs()[s.id], ok = b?.status === "ok" ? b : b?.last ?? null;
    const run_ = jobs().find((j) => j.space === s.id && !j.done);
    const refresh = div().id("focus-brief-refresh").flex_none().px(4).text_size(11).text_color(run_ ? t.dim : t.accent).cursor_pointer()
      .tooltip("Write a new briefing now").on_click(() => { if (!run_) this.summarize(s.id, "update", []); }).child(run_ ? "running" : "refresh");
    const brief = [];
    if (l?.returnedAt && now - l.returnedAt < 10 * MIN) brief.push(div().px(9).py(6).rounded(7).bg(t.selected).text_size(12).text_color(t.foreground)
      .child(`Back after ${duration(l.returnedAt - l.at)}.`));
    if (run_) brief.push(h_flex().gap(6).items_center().child(div().size(7).rounded(4).bg(t.working)).child(small(`${run_.kind === "update" ? "Updating" : "Writing"} the briefing \u00b7 ${run_.model}`, t.muted)));
    if (b?.status === "error") brief.push(small(`The last briefing failed: ${b.error}`, t.blocked));
    if (ok) {
      brief.push(div().text_size(13.5).font_semibold().text_color(t.foreground).child(ok.headline));
      if (ok.kind === "update" && ok.changes?.length) brief.push(v_flex().gap(2).p(8).rounded(7).border(1).border_color(t.working)
        .child(small("CHANGED WHILE YOU WERE AWAY", t.working)).children(ok.changes.map((x) => small(x, t.muted))));
      for (const [key, title, tone] of [["first", "LOOK FIRST", t.blocked], ["later", "LATER", t.working], ["ignore", "CAN IGNORE", t.dim]]) {
        const items = (ok.items ?? []).filter((i) => i.rank === key);
        if (!items.length) continue;
        brief.push(v_flex().gap(5).child(small(title, tone)).children(items.map((item, n) => h_flex().id(`brief-${key}-${n}`).gap(8).p(8).items_start().rounded(8).bg(t.background).border(1).border_color(t.border)
          .child(v_flex().flex_1().min_w(0).gap(2)
            .child(div().text_size(12.3).font_medium().text_color(t.foreground).child(item.t))
            .when(Boolean(item.d), (el) => el.child(small(item.d, t.muted)))
            .child(small([...(item.src ?? []), item.go?.tab_name ? `tab ${item.go.tab_name}` : null].filter(Boolean).join(" \u00b7 "))))
          .when(Boolean(item.go), (el) => el.child(div().id(`brief-go-${key}-${n}`).flex_none().px(7).py(2).rounded(6).border(1).border_color(t.border).text_size(11.5).text_color(t.accent)
            .cursor_pointer().hover((st) => st.border_color(t.accent)).tooltip("Go to that terminal")
            .on_click(() => { run("tab.select", { id: item.go.tab }); run("pane.focus", { terminal: item.go.terminal }); }).child("go"))))));
      }
      brief.push(small(`${ok.model} \u00b7 ${clock(ok.at)} \u00b7 ${Math.round((ok.took_ms ?? 0) / 1000)}s \u00b7 ${(ok.sources ?? []).join(", ")}`));
    } else if (!run_ && b?.status !== "error") brief.push(line("No briefing yet. One is written when you leave this space after an agent worked in it."));

    // The exit, with its reason editable.
    const exit = [];
    if (l) {
      exit.push(line(`${clock(l.at)} \u00b7 ${why(l)}${l.auto ? " (auto)" : ""}`, t.foreground));
      exit.push(small(`away for ${duration((l.returnedAt ?? now) - l.at)}`));
      exit.push(h_flex().flex_wrap().gap(5).children(REASONS.map((r, i) => this.chip(t, `exit-reason-${i}`, r, l.reason === r, () => this.setLeave(s.id, { reason: r })))));
    } else exit.push(line("No exit recorded for this space."));

    const tabs = new Map(s.tabs.map((tab) => [tab.id, tab]));
    const mine = panes().filter((p) => tabs.has(p.tab) && p.status != null).slice(0, 4);
    const asked = requests();
    const happened = today(s.id).slice(-4);
    const park = rec.park;
    const runs = jobs().slice(0, 5);
    const names = new Map(spaces().map((x) => [x.id, x.name]));
    const body = v_flex().id("focus-context-body").flex_1().min_h(0).px(12).py(12).gap(16).overflow_y_scrollbar()
      .when(on("briefings"), (el) => el.child(section("BRIEFING", [h_flex().gap(6).items_center().child(div().flex_1()).child(refresh), ...brief])))
      .child(section("LAST EXIT", exit))
      .child(section("NEXT ACTION", [Input.new(this.input).h(32).px(10).rounded(8).border_1()
        .border_color(this.editing ? t.accent : t.input).bg(t.canvas).text_size(12.5).text_color(t.foreground)]))
      .child(section(park ? `WHERE I LEFT OFF (/park, ${clock(park.at)})` : "WHERE I LEFT OFF (/park)", park
        ? [pair("goal", park.goal), pair("state", park.state), pair("next", park.next)]
        : [line("Nothing parked. Type /park in an agent here to save a summary.")]))
      .child(section("LATEST AGENT REQUESTS", mine.length
        ? mine.map((p) => h_flex().gap(7).min_w(0).items_center().text_size(12)
            .child(div().size(7).rounded(4).flex_none().bg(t[p.status] ?? t.dim))
            .child(div().flex_none().max_w(90).truncate().text_color(t.foreground).child(tabs.get(p.tab).name))
            .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(asked[p.terminal]?.prompt ?? clean(p.title)))
            .when(Boolean(asked[p.terminal]?.at), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(`${duration(now - asked[p.terminal].at)} ago`))))
        : [line("No agents in this space.")]))
      .child(section("TODAY IN THIS SPACE", happened.length
        ? happened.map((e) => h_flex().gap(8).text_size(12).child(div().flex_none().w(38).text_color(t.dim).child(clock(e.t)))
            .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(e.x)))
        : [line("Nothing recorded today.")]))
      .when(on("briefings"), (el) => el.child(section("BACKGROUND SUMMARIZERS", runs.length
        ? runs.map((j) => v_flex().id(`focus-job-${j.id}`).gap(1).p(7).rounded(7).border(1).border_color(t.border).cursor_pointer().hover((st) => st.border_color(t.accent))
            .tooltip(j.space === s.id ? "This space" : "Go to that space").on_click(() => { if (j.space !== s.id) run("space.select", { id: j.space }); })
            .child(h_flex().gap(6).items_center().text_size(11.5)
              .child(div().size(7).rounded(4).flex_none().bg(!j.done ? t.working : j.ok ? t.done : t.blocked))
              .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(`${j.kind === "update" ? "Update" : "Briefing"} \u00b7 ${names.get(j.space) ?? "closed space"}`))
              .child(div().flex_none().text_color(t.dim).child(!j.done ? "running" : `${Math.round((j.took ?? 0) / 1000)}s`)))
            .when(Boolean(j.headline || j.error), (el) => el.child(div().text_size(11.5).text_color(j.ok ? t.muted : t.blocked).child(j.ok ? j.headline : j.error))))
        : [line("None yet.")])));
    return div().size_full().pl(8).pt(8).pb(8).child(
      v_flex().size_full().overflow_hidden().bg(t.background).border(1).border_color(t.border).rounded(10).text_size(13).text_color(t.foreground)
        .child(head).child(body));
  }

  // ---- parts ----

  chip(t, id, text, on, action, hint) {
    return h_flex().id(id).h(28).px(10).gap(6).flex_none().items_center().rounded(7)
      .border(1).border_color(on ? t.accent : t.input).bg(on ? t.selected : t.raised).text_size(12.3).text_color(t.foreground)
      .cursor_pointer().hover((st) => st.border_color(t.accent))
      .on_click((_e, cx) => { action(); cx.notify(); })
      .when(Boolean(hint), (el) => el.child(div().text_size(10).text_color(t.dim).child(hint))).child(text);
  }
}
