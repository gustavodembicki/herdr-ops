// The "Short name" dialog: what a space goes by in the sidebar and the Needs you
// bar (focus.spaces[id].alias). The space's own name never changes; blank goes
// back to it. Opened by the space menu with props { view: "alias", id }.

import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, theme, spaces } from "herdr";

const MAX = 32;

export class AliasDialog {
  constructor(cx, current, save) {
    this.save = save;
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Same as the space", value: current });
    if (current) this.input.set_selected_range({ start: 0, end: current.length });
    this.input.on("submit", () => this.submit());
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
  }

  submit() {
    this.save([...this.input.value().trim()].slice(0, MAX).join("").trim());
    closeOverlay(props().overlay);
  }

  render() {
    const t = theme();
    const name = spaces().find((s) => s.id === props()?.id)?.name ?? "";
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(action).child(text);
    return v_flex().id("alias").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(18).gap(10).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child("Short name"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().text_size(12).text_color(t.muted).child(name))
      .child(Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(t.input).bg(t.background).text_size(12.8).text_color(t.foreground))
      .child(div().text_size(11.5).text_color(t.dim).child(`Up to ${MAX} characters. Leave it blank to use the space's name.`))
      .child(h_flex().pt(6).gap(8).justify_end()
        .child(button("al-cancel", "Cancel", false, () => closeOverlay(props().overlay)))
        .child(button("al-save", "Save", true, () => this.submit())));
  }
}
