// The Settings window: one switch per feature, saved in config.json (config.js has
// the list and the rules). The other values of the file (paths, AI, tracker) are
// shown, and edited in the file itself.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, theme, shared, setShared, readTextFile, writeTextFile, appHome, checking } from "herdr";
import { FEATURES, CONFIG_FILE, readConfig, loadConfig, saveFeature } from "./config.js";

const io = { readTextFile, writeTextFile, appHome, shared, setShared };

export default class Settings extends View {
  init(_props, cx) {
    this.problem = null;
    this.saving = false;
    this.handle = cx.focus_handle();
    this.handle.focus();
    if (checking()) return;
    cx.spawn(async (cx) => { this.problem = await loadConfig(io); cx.notify(); });
  }

  flip(id, on, cx) {
    if (this.saving) return;
    this.saving = true;
    cx.spawn(async (cx) => {
      this.problem = await saveFeature(io, id, on);
      this.saving = false;
      cx.notify();
    });
  }

  row(f, config, t) {
    const chosen = config.chosen[f.id], held = Boolean(f.needs) && !config.features[f.needs];
    const parent = held ? FEATURES.find((x) => x.id === f.needs).name : null;
    return h_flex().id(`set-${f.id}`).px(10).py(7).gap(12).flex_none().items_center().rounded(8).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.flip(f.id, !chosen, cx)).when(held, (el) => el.opacity(0.5))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(13).text_color(t.foreground).child(f.name))
        .child(div().text_size(11.5).text_color(t.muted).child(held ? `Needs ${parent}` : f.hint)))
      .child(h_flex().w(30).h(17).p(2).flex_none().rounded(9).bg(chosen ? t.done : t.raised).when(chosen, (el) => el.justify_end())
        .child(div().size(13).rounded(7).bg(chosen ? t.background : t.muted)));
  }

  render() {
    const t = theme(), config = readConfig(shared("ops.config"));
    const { summaries, pullRequests } = config.ai;
    const ai = (r) => [r.agent, r.model].filter(Boolean).join(" ");
    const value = (name, text) => h_flex().px(10).gap(12).text_size(12)
      .child(div().w(150).flex_none().text_color(t.dim).child(name)).child(div().flex_1().min_w(0).text_color(t.muted).child(text));
    const title = (text) => div().px(10).pt(12).pb(2).text_size(11.5).font_semibold().text_color(t.dim).child(text);
    const groups = [...new Set(FEATURES.map((f) => f.group))];
    return v_flex().id("ops-settings").track_focus(this.handle).size_full().min_h(0).p(16).gap(8).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props()?.overlay); cx.stop_propagation(); } })
      .child(h_flex().px(10).items_center().child(div().flex_1().text_size(15).font_semibold().child("Settings")).child(div().text_size(11).text_color(t.dim).child("Esc")))
      .when(Boolean(this.problem), (el) => el.child(div().mx(10).px(10).py(8).rounded(8).border(1).border_color(t.blocked).text_size(12).text_color(t.foreground).child(this.problem)))
      .child(v_flex().id("ops-settings-list").flex_1().min_h(0).overflow_y_scrollbar()
        .children(groups.flatMap((g) => [title(g), ...FEATURES.filter((f) => f.group === g).map((f) => this.row(f, config, t))]))
        .child(title(`In ${CONFIG_FILE}`))
        .children([
          value("AI for summaries", ai(summaries)),
          value("AI for pull requests", `${ai(pullRequests)}${pullRequests.unattended ? ", without asking permission" : ""}${pullRequests.singleCommit ? ", one commit each" : ""}`),
          value("GitHub organization", config.githubOrg || "All"),
          value("Folder of clones", config.projectsDir || "Not set"),
          value("Task tracker", config.tracker.name),
        ]));
  }
}
