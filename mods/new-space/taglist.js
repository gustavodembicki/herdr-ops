// The list behind "Choose…": find a tag, pick it, or create one with the name typed. In the
// New space dialog it opens over the form; from a space's menu it is a popup of its own.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { theme, shared, setShared, openOverlay } from "herdr";
import { ICONS, NO_TAG, tagList, suggestions, iconOf, addTag } from "./tags.js";

const list = () => tagList(shared("ops.tags"));

export class TagList {
  // pick(id) gets the chosen tag, "" for none.
  constructor(cx, pick) {
    this.pick = pick;
    this.scroll = ScrollHandle.new();
    this.options = {};
    this.find = InputState.new({ placeholder: "Find or create a tag", value: "" });
    this.find.on("change", (_e, cx) => { this.at = 0; cx.notify(); });
    this.find.on("submit", (_e, cx) => { this.rows()[this.at]?.act(cx); cx.notify(); });
    this.reset();
  }

  reset() {
    this.at = 0;
    this.icon = "tag";
    this.find.set_value("");
  }

  add(name, icon, cx) {
    const { list: next, id } = addTag(list(), name, icon);
    if (!id) return;
    setShared("ops.tags", next);
    this.pick(id, cx);
  }

  // What the list offers now. Tags that already have a button are left out until a search.
  rows() {
    const { hidden = [], current = "" } = this.options, text = this.find.value().trim(), q = text.toLowerCase();
    const hit = (t) => t.name.toLowerCase().includes(q), tags = list(), more = suggestions(tags);
    const own = tags.filter((t) => hit(t) && (q || !hidden.includes(t.id)));
    return [
      ...own.map((t) => ({ id: `tl-tag-${t.id}`, icon: t, name: t.name, on: t.id === current, act: (cx) => this.pick(t.id, cx) })),
      ...(current && !q ? [{ id: "tl-none", icon: NO_TAG, name: NO_TAG.name, act: (cx) => this.pick("", cx) }] : []),
      ...more.filter(hit).map((t) => ({ id: `tl-new-${t.id}`, icon: t, name: t.name, add: true, act: (cx) => this.add(t.name, undefined, cx) })),
      ...(q && ![...tags, ...more].some((t) => t.name.toLowerCase() === q) ? [{ id: "tl-create", create: true, name: `Create \u201c${text}\u201d`, act: (cx) => this.add(text, this.icon, cx) }] : []),
    ];
  }

  // True when the key was for the list.
  key(e, cx) {
    const by = { down: 1, up: -1 }[e.key], n = this.rows().length;
    if (!by || !n) return false;
    this.at = (this.at + by + n) % n;
    cx.notify();
    return true;
  }

  // hidden: ids left out; current: the tag it has; edit: called before Edit tags opens.
  render(options) {
    this.options = options;
    const t = theme(), rows = this.rows(), offered = rows.filter((r) => !r.create), create = rows.find((r) => r.create);
    const line = (r) => h_flex().id(r.id).h(29).px(8).gap(8).flex_none().items_center().rounded(6).cursor_pointer().text_size(12.3).text_color(r.add ? t.muted : t.foreground)
      .when(rows.indexOf(r) === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click((_e, cx) => { r.act(cx); cx.notify(); })
      .child(svg(r.create ? "mods/workspace-chrome/plus.svg" : iconOf(r.icon)).size(13).flex_none().text_color(t.muted))
      .child(div().flex_1().min_w(0).truncate().child(r.name))
      .when(Boolean(r.on), (el) => el.child(svg("mods/workspace-chrome/check.svg").size(11).flex_none().text_color(t.muted)))
      .when(Boolean(r.add), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("Add")));
    const rule = () => div().mx(2).my(5).h(1).flex_none().bg(t.border), first = offered.findIndex((r) => r.add);
    return v_flex().w_full().p(6).bg(t.popover).text_color(t.foreground)
      .child(Input.new(this.find).h(30).mb(5).px(9).flex_none().rounded(7).border_1().border_color(t.accent).bg(t.background).text_size(12.5).text_color(t.foreground))
      .child(v_flex().id("tl-list").max_h(264).min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .children(offered.flatMap((r, i) => [...(i === first ? [div().px(8).pt(6).pb(3).flex_none().text_size(11).text_color(t.dim).child("Suggestions")] : []), line(r)])))
      .when(Boolean(create), (el) => el.when(offered.length > 0, (x) => x.child(rule()))
        .child(h_flex().flex_wrap().gap(2).px(4).pb(4).children(ICONS.map((icon) => h_flex().id(`tl-icon-${icon}`).size(24).flex_none().items_center().justify_center().rounded(6).border(1).cursor_pointer()
          .border_color(this.icon === icon ? t.accent : "#00000000").text_color(this.icon === icon ? t.foreground : t.muted).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { this.icon = icon; cx.notify(); }).child(svg(iconOf({ icon })).size(13)))))
        .child(line(create ?? {})))
      .child(rule())
      .child(h_flex().id("tl-edit").h(29).px(8).gap(8).flex_none().items_center().rounded(6).cursor_pointer().text_size(12.3).text_color(t.muted).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { options.edit?.(cx); openOverlay({ mod: "operations", kind: "dialog", width: 620, height: 560, props: { view: "tags" } }); cx.notify(); })
        .child(svg("mods/workspace-chrome/square-pen.svg").size(13).flex_none()).child("Edit tags\u2026"));
  }
}
