// The "Edit tags" dialog: create, rename, reorder and remove the person's tags, choose
// their icons, which ones get a button and which keep session history. Opened as a dialog
// with props { view: "tags" }. The rules are tags.js.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { props, closeOverlay, theme, shared, setShared, spaces } from "herdr";
import { BUTTONS, ICONS, tagList, iconOf, addTag, changeTag, removeTag, moveTag, toggleButton, buttonFits, dropTag } from "./tags.js";

const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const list = () => tagList(shared("ops.tags"));
const save = (tags) => setShared("ops.tags", tags);
const records = () => object(shared("focus.spaces"));
const HEIGHT = 36, GAP = 6;
const COLUMNS = { spaces: 58, button: 58, history: 92, actions: 104 };

export class TagsDialog {
  constructor(cx, historyWorks) {
    this.historyWorks = historyWorks;
    this.icon = "tag";
    this.editing = null; // the id of the tag whose name and icon are open
    this.armed = null; // the id of a tag in use that was asked to go once
    this.held = null; // { id, to } while a row is dragged
    this.scroll = ScrollHandle.new();
    // Herdr closes the dialog on Esc before on_key_down hears it: an open tag takes it with its own binding.
    cx.bind_keys([{ keystroke: "escape", action: "ops_tag_escape", context: "OpsTagOpen" }]);
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "New tag, e.g. Incident", value: "" });
    this.input.on("submit", (_e, cx) => this.create(cx));
    this.name = InputState.new({ placeholder: "Name", value: "" });
    this.name.on("submit", (_e, cx) => this.done(cx));
    this.input.focus();
    cx.timer.after(600, () => { if (!this.editing) this.input.focus(); });
  }

  create(cx) {
    const { list: next, id } = addTag(list(), this.input.value(), this.icon === "tag" ? undefined : this.icon);
    if (!id) return;
    save(next);
    this.input.set_value("");
    this.icon = "tag";
    cx.notify();
  }

  edit(t, cx) {
    this.armed = null;
    this.editing = this.editing === t.id ? null : t.id;
    if (this.editing) { this.name.set_value(t.name); this.name.focus(); }
    cx.notify();
  }

  done(cx) {
    save(changeTag(list(), this.editing, { name: this.name.value() }));
    this.editing = null;
    cx.notify();
  }

  remove(t, used, cx) {
    if (used && this.armed !== t.id) this.armed = t.id;
    else {
      this.armed = null;
      if (this.editing === t.id) this.editing = null;
      save(removeTag(list(), t.id));
      setShared("focus.spaces", dropTag(records(), t.id));
    }
    cx.notify();
  }

  // Dragging: the list is shown in its new order at once, and saved when the button is let go.
  grab(id) {
    this.editing = this.armed = null;
    this.held = { id, to: list().findIndex((t) => t.id === id) };
  }

  shown() {
    const tags = list(), from = this.held ? tags.findIndex((t) => t.id === this.held.id) : -1;
    return from < 0 ? tags : moveTag(tags, from, this.held.to);
  }

  drag(e, cx) {
    if (!this.held) return;
    if (e.pressed_button !== "left") { this.drop(cx); return; }
    // As a share of the list's height: with the window zoomed, these are not the pixels of the layout.
    const n = list().length, to = Math.max(0, Math.min(n - 1, Math.floor((e.local_position.y / e.bounds.height) * n)));
    if (to === this.held.to) return;
    this.held.to = to;
    cx.notify();
  }

  drop(cx) {
    if (!this.held) return;
    save(this.shown());
    this.held = null;
    cx.notify();
  }

  key(e, cx) {
    if (e.key !== "escape") return;
    closeOverlay(props()?.overlay);
    cx.stop_propagation();
  }

  render() {
    const t = theme(), tags = this.shown(), recs = records(), open = spaces();
    const count = (id) => open.filter((s) => recs[s.id]?.tag === id).length;
    const column = (width, body) => h_flex().w(width).flex_none().justify_center().child(body);
    const head = (name, note, tip, width) => v_flex().id(`tg-head-${name}`).tooltip(tip).when(Boolean(width), (el) => el.w(width).flex_none().items_center()).when(!width, (el) => el.flex_1().min_w(0))
      .child(div().text_size(11.8).font_medium().text_color(t.foreground).child(name)).child(div().text_size(10.5).text_color(t.dim).child(note));
    const small = (id, body, tip, action, off) => h_flex().id(id).size(24).flex_none().items_center().justify_center().rounded(5).text_size(11).text_color(t.dim).tooltip(tip)
      .when(off, (el) => el.opacity(0.25)).when(!off, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => action(cx))).child(body);
    const toggle = (id, on, tip, action) => h_flex().id(id).w(28).h(16).p(2).flex_none().rounded(8).bg(on ? t.done : t.raised).tooltip(tip)
      .when(on, (el) => el.justify_end()).when(!action, (el) => el.opacity(0.35)).when(Boolean(action), (el) => el.cursor_pointer().on_click((_e, cx) => { action(); cx.notify(); }))
      .child(div().size(12).rounded(6).bg(on ? t.background : t.muted));
    const icons = (current, action) => h_flex().flex_wrap().gap(3).children(ICONS.map((icon) => h_flex().id(`${current.key}-icon-${icon}`).size(26).flex_none().items_center().justify_center().rounded(6).border(1)
      .border_color(current.icon === icon ? t.accent : "#00000000").text_color(current.icon === icon ? t.foreground : t.muted).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { action(icon); cx.notify(); }).child(svg(iconOf({ icon })).size(14))));
    const input = (state) => Input.new(state).flex_1().min_w(0).h(32).px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground);
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).flex_none().items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click((_e, cx) => action(cx)).child(text);

    const fits = buttonFits(tags);
    const row = (x, i) => {
      const used = count(x.id), held = this.held?.id === x.id, to = (at) => (cx) => { this.armed = null; save(moveTag(tags, i, at)); cx.notify(); };
      return v_flex().flex_none().rounded(8).border(1).border_color(held || this.editing === x.id ? t.accent : t.border).bg(held ? t.selected : t.chrome)
        .child(h_flex().h(HEIGHT - 2).pl(4).pr(6).gap(6).items_center()
          .child(h_flex().id(`tg-grip-${x.id}`).w(18).h(26).flex_none().items_center().justify_center().rounded(5).text_size(12).text_color(t.dim).cursor_grab().tooltip("Drag to reorder")
            .hover((s) => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => { this.grab(x.id); cx.stop_propagation(); cx.notify(); }).child("\u22ee\u22ee"))
          .child(h_flex().id(`tg-name-${x.id}`).flex_1().min_w(0).h(28).gap(8).items_center().cursor_pointer().tooltip("Change the name or icon").on_click((_e, cx) => this.edit(x, cx))
            .child(svg(iconOf(x)).size(14).flex_none().text_color(t.muted)).child(div().flex_1().min_w(0).truncate().text_size(12.8).child(x.name)))
          .child(column(COLUMNS.spaces, div().text_size(12).text_color(used ? t.muted : t.dim).child(String(used))))
          .child(column(COLUMNS.button, toggle(`tg-button-${x.id}`, x.button, x.button || fits ? "Give it a button" : `Only ${BUTTONS} fit: turn another one off first`, x.button || fits ? () => save(toggleButton(tags, x.id)) : null)))
          .child(column(COLUMNS.history, toggle(`tg-history-${x.id}`, x.history, this.historyWorks ? "Summarize the sessions of its spaces" : "AI session summaries are off in Settings", this.historyWorks ? () => save(changeTag(tags, x.id, { history: !x.history })) : null)))
          .child(h_flex().w(COLUMNS.actions).flex_none().gap(2).justify_end().children(this.armed === x.id
            ? [h_flex().id(`tg-remove-${x.id}`).h(24).px(7).items_center().rounded(5).bg(t.raised).text_size(11.5).text_color(t.blocked).cursor_pointer().tooltip(`${used} space${used === 1 ? "" : "s"} will have no tag`).on_click((_e, cx) => this.remove(x, used, cx)).child("Remove?")]
            : [small(`tg-edit-${x.id}`, svg("mods/workspace-chrome/square-pen.svg").size(12), "Change the name or icon", (cx) => this.edit(x, cx)),
              small(`tg-up-${x.id}`, "\u25b2", "Move up", to(i - 1), i === 0), small(`tg-down-${x.id}`, "\u25bc", "Move down", to(i + 1), i === tags.length - 1),
              small(`tg-remove-${x.id}`, "\u2715", used ? "Remove (its spaces will have no tag)" : "Remove", (cx) => this.remove(x, used, cx))])))
        .when(this.editing === x.id, (el) => el.child(v_flex().px(10).pb(10).pt(4).gap(8)
          .child(h_flex().gap(8).items_center().child(input(this.name)).child(button("tg-done", "Done", false, (cx) => this.done(cx))))
          .child(icons({ key: "tg", icon: x.icon }, (icon) => save(changeTag(tags, x.id, { icon }))))));
    };
    return v_flex().id("tags").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx)).on_window_mouse_up("left", (_e, cx) => this.drop(cx))
      .when(Boolean(this.editing), (el) => el.key_context("OpsTagOpen").on_action("ops_tag_escape", (_e, cx) => { this.editing = null; this.input.focus(); cx.stop_propagation(); cx.notify(); }))
      .w_full().h_full().min_h(0).p(18).gap(10).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child("Edit tags")).child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(h_flex().pl(29).pr(7).gap(6).items_start()
        .child(head("Tag", "drag to reorder", "The sidebar uses this order. Click a tag to change its name or icon"))
        .child(head("Spaces", "using it", "How many open spaces have this tag", COLUMNS.spaces))
        .child(head("Button", `up to ${BUTTONS}`, "Shown as a button in New space and in a space's menu. The others are under Choose\u2026", COLUMNS.button))
        .child(head("History", this.historyWorks ? "AI summaries" : "off in Settings", this.historyWorks ? "Its spaces keep a summary of each agent session, in the Context tab. A space can still choose for itself" : "Turn on AI session summaries in Settings to use this", COLUMNS.history))
        .child(div().w(COLUMNS.actions).flex_none()))
      .child(v_flex().id("tg-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .child(v_flex().flex_none().gap(GAP).on_window_mouse_move((e, cx) => this.drag(e, cx)).children(tags.map(row)))
        .when(!tags.length, (el) => el.child(div().py(8).text_size(12).text_color(t.dim).child("No tags yet. Create the first one below."))))
      .child(v_flex().gap(8).pt(10).border_t(1).border_color(t.border)
        .child(h_flex().gap(8).items_center().child(input(this.input)).child(button("tg-create", "Create tag", true, (cx) => this.create(cx))))
        .child(h_flex().items_center().child(h_flex().flex_1().min_w(0).child(icons({ key: "tg-new", icon: this.icon }, (icon) => { this.icon = icon; }))).child(button("tg-close", "Close", false, () => closeOverlay(props()?.overlay)))));
  }
}
