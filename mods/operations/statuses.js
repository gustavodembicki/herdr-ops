// The "Space statuses" dialog: create, reorder and remove the statuses a space can
// be labelled with (shared "ops.statuses"). Opened by operations itself as a dialog
// with props { view: "statuses" }; a space whose status is removed goes back to no label.

import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { props, closeOverlay, theme, shared, setShared } from "herdr";
import { BUILTIN, SWATCHES, statusList, colorOf, addStatus, moveStatus, removeStatus, dropPrio } from "./groups.js";

const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const list = () => statusList(shared("ops.statuses"));
const records = () => object(shared("focus.spaces"));

// Spaces labelled with a status that is not in `keep` go back to no label.
const clearGone = (keep) => setShared("focus.spaces", dropPrio(records(), keep.map((s) => s.id)));

export class StatusesDialog {
  constructor(cx) {
    this.color = SWATCHES[6];
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "New status (e.g. Waiting review)", value: "" });
    this.armed = false;
    this.input.on("submit", (_e, hcx) => this.create(hcx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
  }

  // The cx a handler receives is valid while it runs; the one from init or render is not.
  create(hcx) {
    this.armed = false;
    const next = addStatus(list(), this.input.value(), this.color);
    if (!next) return;
    setShared("ops.statuses", next);
    this.input.set_value("");
    hcx.notify();
  }

  render(cx) {
    const t = theme();
    const items = list();
    const count = (id) => Object.values(records()).filter((r) => r?.prio === id).length;
    const key = (e, kcx) => { if (e.key === "escape") { closeOverlay(props().overlay); kcx.stop_propagation(); } };
    const small = (id, text, tip, on, off) => div().id(id).w(24).h(24).flex_none().flex().items_center().justify_center().rounded(5).text_size(11)
      .text_color(t.dim).tooltip(tip).when(off, (el) => el.opacity(0.25)).when(!off, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(on)).child(text);
    const row = (s, i) => h_flex().id(`st-${s.id}`).h(36).px(10).gap(8).flex_none().items_center().rounded(8).border(1).border_color(t.border).bg(t.chrome)
      .child(div().w(14).flex_none().text_size(11).text_color(t.dim).child(String(i + 1)))
      .child(div().size(10).flex_none().rounded(5).bg(colorOf(t, s.color)))
      .child(div().flex_1().min_w(0).truncate().child(s.name))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(`${count(s.id)} spaces`))
      .child(small(`st-up-${s.id}`, "\u25b2", "More critical", (_e, hcx) => { this.armed = false; setShared("ops.statuses", moveStatus(items, i, -1)); hcx.notify(); }, i === 0))
      .child(small(`st-down-${s.id}`, "\u25bc", "Less critical", (_e, hcx) => { this.armed = false; setShared("ops.statuses", moveStatus(items, i, 1)); hcx.notify(); }, i === items.length - 1))
      .child(small(`st-del-${s.id}`, "\u2715", "Remove (its spaces go back to no label)", (_e, hcx) => {
        this.armed = false;
        const next = removeStatus(items, s.id);
        setShared("ops.statuses", next);
        clearGone(next);
        hcx.notify();
      }));
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(action).child(text);
    const swatch = (c) => div().id(`st-sw-${c}`).size(18).flex_none().rounded(9).bg(c).cursor_pointer().border(2)
      .border_color(this.color === c ? t.foreground : "#00000000").on_click((_e, hcx) => { this.armed = false; this.color = c; hcx.notify(); });
    return v_flex().id("statuses").track_focus(this.handle).on_key_down(key)
      .w_full().h_full().min_h(0).p(18).gap(10).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child("Space statuses"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().text_size(11.5).text_color(t.dim).child("The order sets how critical a status is: the top is the most critical. \u201cNo label\u201d always comes last."))
      .child(v_flex().id("st-list").flex_1().min_h(0).gap(6).overflow_y_scrollbar().track_scroll(this.scroll)
        .children(items.map(row))
        .child(h_flex().h(36).px(10).gap(8).flex_none().items_center().rounded(8).border(1).border_color(t.border).opacity(0.55)
          .child(div().w(14).flex_none().text_size(11).text_color(t.dim).child("\u221e"))
          .child(div().size(10).flex_none().rounded(5).bg(t.muted))
          .child(div().flex_1().child("No label"))
          .child(div().flex_none().text_size(11).text_color(t.dim).child("always last"))))
      .child(v_flex().gap(8).pt(10).border_t(1).border_color(t.border)
        .child(Input.new(this.input).h(34).px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
        .child(h_flex().gap(6).items_center().children(SWATCHES.map(swatch))
          .child(div().flex_1())
          .child(button("st-create", "Create status", true, (_e, hcx) => this.create(hcx)))))
      .child(h_flex().gap(8).justify_between().pt(6)
        .child(button("st-reset", this.armed ? "Click again to reset" : "Reset to defaults", false, (_e, hcx) => {
          if (!this.armed) { this.armed = true; hcx.notify(); return; }
          this.armed = false;
          setShared("ops.statuses", BUILTIN.map((s) => ({ ...s })));
          clearGone(BUILTIN);
          hcx.notify();
        }))
        .child(button("st-close", "Close", false, () => closeOverlay(props().overlay))));
  }
}
