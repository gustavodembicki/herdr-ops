// What the person sees of workspaces (rules in workspaces.js), all overlays of this mod:
//   { view: "workspaces" }                the menu under the sidebar's switcher
//   { view: "move", space }               the same list, to move a space to one
//   { view: "workspace", action, id }     the New / Rename / Delete dialog

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, theme, run, shared, setShared, props, openOverlay, closeOverlay } from "herdr";
import { ALL, read, homeOf, go, step, add, rename, remove, heir, assign, visible } from "./workspaces.js";
import { waiting } from "./bar.js";
import { readConfig } from "./config.js";

export const workspaces = () => read(shared("ops.workspaces"));
export const save = (next) => setShared("ops.workspaces", next);
const ids = () => spaces().map((s) => s.id);
const shown = () => spaces().find((s) => s.active)?.id;

export function goTo(id, st = workspaces()) {
  const { state, select } = go(st, id, ids());
  save(state);
  if (select && select !== shown()) run("space.select", { id: select });
}

// The keys: space-1..9, space-next, space-prev (what the sidebar shows), workspace-next, workspace-prev, workspace-all.
export function command(name) {
  const split = readConfig(shared("ops.config")).features.workspaces;
  const st = workspaces(), list = split ? visible(st, ids()) : ids();
  const nth = /^space-([1-9])$/.exec(name);
  const by = name.endsWith("-next") ? 1 : -1;
  if (!split && name.startsWith("workspace-")) return;
  if (name === "workspace-all") goTo(ALL);
  else if (name === "workspace-next" || name === "workspace-prev") goTo(step(st.list.map((w) => w.id), st.active, by));
  else if (nth || name === "space-next" || name === "space-prev") {
    const id = nth ? list[nth[1] - 1] : step(list, shown(), by);
    if (id) run("space.select", { id });
  }
}

const mark = (w, size = 18) => h_flex().size(size).flex_none().items_center().justify_center().rounded(5).bg(w.color).text_size(size * 0.58).font_bold().text_color("#ffffff").child(([...w.name][0] ?? "?").toUpperCase());

export class WorkspaceMenu {
  constructor(cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  render() {
    const t = theme(), st = workspaces(), p = props() ?? {};
    const move = p.view === "move";
    const wait = {};
    for (const w of waiting()) { const home = homeOf(st, w.agent.space); wait[home] = (wait[home] ?? 0) + 1; }
    const current = move ? homeOf(st, p.space) : st.active;
    const row = (id, lead, text, on, extra = null) => h_flex().id(`wm-${id}`).h(31).px(8).gap(9).flex_none().rounded(7).items_center().cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_click(() => { closeOverlay(p.overlay); on(); })
      .child(h_flex().size(18).flex_none().items_center().justify_center().child(lead))
      .child(div().flex_1().min_w(0).truncate().child(text)).when(Boolean(extra), (el) => el.child(extra))
      .when(current === id, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(12).flex_none().text_color(t.muted)));
    const icon = (name) => svg(`mods/workspace-chrome/${name}.svg`).size(14).text_color(t.muted);
    const badge = (n) => (n && !move ? h_flex().h(16).px(5).flex_none().items_center().rounded(8).bg(t.blocked).text_size(10.5).font_bold().text_color(t.background).child(String(n)) : null);
    const ask = (action, id) => openOverlay({ mod: "ops-status", kind: "dialog", width: 420, height: action === "delete" ? 146 : 164, props: { view: "workspace", action, id } });
    const pick = (id) => (move ? save(assign(workspaces(), p.space, id, shown())) : goTo(id));
    const now = st.list.find((w) => w.id === st.active);
    const line = () => div().mx(7).my(4).h(1).flex_none().bg(t.border);
    return v_flex().id("ws-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8).text_color(t.foreground)
      .on_key_down((e) => { if (e.key === "escape") closeOverlay(p.overlay); })
      .when(move, (el) => el.child(div().px(8).py(5).text_size(11.5).text_color(t.dim).child("Move to workspace")))
      .children(st.list.map((w) => row(w.id, mark(w), w.name, () => pick(w.id), badge(wait[w.id]))))
      .when(!move, (el) => el.child(row(ALL, icon("layers"), "All workspaces", () => goTo(ALL)))
        .child(line())
        .child(row("new", icon("plus"), "New workspace\u2026", () => ask("new")))
        .when(Boolean(now), (x) => x.child(row("rename", icon("square-pen"), `Rename \u201c${now?.name}\u201d\u2026`, () => ask("rename", now.id))))
        .when(Boolean(now) && st.list.length > 1, (x) => x.child(row("delete", icon("x"), `Delete \u201c${now?.name}\u201d\u2026`, () => ask("delete", now.id)))));
  }
}

export class WorkspaceDialog {
  constructor(cx) {
    const { action, id } = props();
    this.handle = cx.focus_handle();
    if (action === "delete") { this.handle.focus(); return; }
    const name = action === "rename" ? workspaces().list.find((w) => w.id === id)?.name ?? "" : "";
    this.input = InputState.new({ placeholder: "Name", value: name });
    if (name) this.input.set_selected_range({ start: 0, end: name.length });
    this.input.on("submit", () => this.submit());
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
  }

  submit() {
    const { action, id, overlay } = props(), st = workspaces();
    const next = action === "new" ? add(st, this.input.value()) : action === "rename" ? rename(st, id, this.input.value()) : remove(st, id);
    if (!next) return;
    closeOverlay(overlay);
    if (action === "delete" && next.active !== st.active) goTo(next.active, next);
    else save(next);
  }

  render() {
    const t = theme(), p = props() ?? {}, st = workspaces();
    const w = st.list.find((x) => x.id === p.id), to = heir(st, p.id);
    const count = spaces().filter((s) => homeOf(st, s.id) === p.id).length;
    const title = { new: "New workspace", rename: "Rename workspace", delete: `Delete \u201c${w?.name ?? ""}\u201d?` }[p.action] ?? "";
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(action).child(text);
    return v_flex().id("ws-dialog").track_focus(this.handle).w_full().min_h(0).p(18).gap(12).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); }
        else if (e.key === "enter" && p.action === "delete") this.submit();
      })
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child(title))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(p.action === "delete"
        ? div().text_size(12.5).text_color(t.muted).child(count ? `Its ${count} space${count === 1 ? "" : "s"} move${count === 1 ? "s" : ""} to \u201c${to?.name}\u201d. Nothing is closed.` : "It has no spaces.")
        : Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(t.input).bg(t.background).text_size(12.8).text_color(t.foreground))
      .child(h_flex().pt(8).gap(8).justify_end()
        .child(button("wd-cancel", "Cancel", false, () => closeOverlay(p.overlay)))
        .child(button("wd-ok", { new: "Create", rename: "Save", delete: "Delete" }[p.action] ?? "OK", true, () => this.submit())));
  }
}
