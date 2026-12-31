// The Needs you bar above the tabs (layout block "needs-you", props { view: "bar" })
// and the full list its +N opens (a popup, props { view: "list" }). What waits is
// kept by the status view (main.js), which also shows and hides the block.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, agents, theme, run, shared, setShared, props, layout, window, settings, openOverlay, closeOverlay } from "herdr";
import { pending, dismiss } from "./attention.js";
import { read, homeOf } from "./workspaces.js";
import { readConfig } from "./config.js";

const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
export const attention = () => object(shared("ops.attention"));

const find = (node, id) => (node?.id === id ? node : (node?.children ?? []).reduce((hit, c) => hit ?? find(c, id), null));

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The waiting agents still here, each with the name its space goes by (its short
// name, else its name), its tab when several agents of that space wait, and its
// workspace when there is more than one.
export function waiting() {
  const live = new Map(agents().map((a) => [a.address, a]));
  const recs = object(shared("focus.spaces"));
  const names = new Map(spaces().map((s) => [s.id, s.name]));
  const ws = read(shared("ops.workspaces")), split = readConfig(shared("ops.config")).features.workspaces;
  const list = pending(attention()).filter((p) => live.has(p.address)).map((p) => ({ ...p, agent: live.get(p.address) }));
  return list.map((p) => {
    const full = names.get(p.agent.space) ?? p.agent.space_name;
    const twin = list.some((q) => q !== p && q.agent.space === p.agent.space);
    const home = split && ws.list.length > 1 ? ws.list.find((w) => w.id === homeOf(ws, p.agent.space)).name : null;
    return { ...p, full, home, name: (recs[p.agent.space]?.alias || full) + (twin ? ` \u00b7 ${p.agent.tab_name}` : "") };
  });
}

const CHIP = 280;
// About how wide a chip is: what surrounds the names, and the names.
const guess = (p) => Math.min(CHIP, 74 + 7.2 * p.name.length + (p.home ? 7 + 6.2 * Math.min(12, p.home.length) : 0));

export class AttentionBar {
  constructor(cx) {
    this.width = 0;
    cx.timer.every(30000, (cx) => { if (window()?.visible) cx.notify(); });
  }

  // Goes to its terminal, in whatever space and tab; it keeps waiting until it is answered.
  open(p) { run("pane.focus", { pane: p.agent.pane }); }
  drop(p) { setShared("ops.attention", dismiss(attention(), p.address)); }

  item(p, t, chip) {
    const stop = (_e, cx) => cx.stop_propagation();
    return h_flex().id(`need-${p.address}`).h(chip ? 25 : 30).px(9).gap(7).flex_none().items_center().rounded(7).cursor_pointer()
      .when(chip, (el) => el.max_w(CHIP).border(1).border_color(p.agent.focused ? t.accent : t.border).bg(t.background))
      .hover((s) => s.bg(t.hover)).tooltip(`${p.kind === "blocked" ? "Needs you" : "Finished"} \u00b7 ${p.full}`)
      .on_mouse_down("left", stop)
      .on_click(() => { if (!chip) closeOverlay(props().overlay); this.open(p); })
      .child(p.kind === "blocked" ? div().size(8).flex_none().rounded(4).bg(t.blocked) : svg("mods/workspace-chrome/check.svg").size(11).flex_none().text_color(t.done))
      .child(div().min_w(0).when(!chip, (el) => el.flex_1()).truncate().text_color(t.foreground).child(p.name))
      .when(Boolean(p.home), (el) => el.child(div().flex_none().max_w(76).truncate().text_size(11).text_color(t.muted).child(p.home)))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(duration(Date.now() - p.at)))
      .child(div().id(`need-x-${p.address}`).flex_none().p(2).rounded(4).text_color(t.dim).hover((s) => s.text_color(t.foreground).bg(t.raised)).tooltip("Dismiss")
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => { cx.stop_propagation(); this.drop(p); })
        .child(svg("mods/workspace-chrome/x.svg").size(11)));
  }

  render() {
    const t = theme();
    const list = waiting();
    if (props()?.view === "list") {
      return v_flex().id("need-list").w_full().h(Math.min(420, 12 + 30 * Math.max(1, list.length))).p(5).bg(t.popover).text_size(12.5).overflow_y_scrollbar()
        .when(!list.length, (el) => el.child(div().p(9).text_color(t.dim).child("Nobody needs you.")))
        .children(list.map((p) => this.item(p, t, false)));
    }
    // The window buttons sit on this row when the sidebar is hidden or narrow.
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    const lights = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(12, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 12;
    let room = (this.width || 900) - lights - 80 - 50, fits = 0;
    while (fits < list.length && (room -= guess(list[fits]) + 6) >= 0) fits += 1;
    fits = Math.max(1, fits);
    return h_flex().id("need-bar").size_full().min_w(0).pl(lights).pr(10).gap(6).items_center().overflow_hidden().bg(t.chrome).border_b(1).border_color(t.border).text_size(12.3)
      .on_size_change((size, cx) => { const width = size.width / settings().zoom; if (width !== this.width) { this.width = width; cx.notify(); } })
      .child(div().flex_none().w(68).text_size(11.5).font_semibold().text_color(t.muted).child("Needs you"))
      .children(list.slice(0, fits).map((p) => this.item(p, t, true)))
      .when(list.length > fits, (el) => el.child(div().id("need-more").flex_none().px(7).py(3).rounded(6).text_color(t.muted).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Show everyone who waits")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => openOverlay({ mod: "ops-status", kind: "popup", width: 340, height: Math.min(420, 12 + 30 * list.length), props: { view: "list" } }))
        .child(`+${list.length - fits}`)));
  }
}
