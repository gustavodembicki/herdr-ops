// Asks before closing a space that still owns open pull requests (the PR panel
// links each PR to a space). Opened as a dialog with props { space }. It checks
// the owned PRs with GitHub first; with none open it hands over to Herdr's own
// space.close, which asks as usual. Otherwise the space stays open and the PRs
// can be moved to another space or reviewed.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Popup } from "gpui-base";
import { run, props, closeOverlay, theme, exec, shared, setShared, spaces } from "herdr";
import { readConfig, titleId } from "./config.js";

const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const short = (name) => ((name ?? "").length > 40 ? `${name.slice(0, 39)}…` : (name ?? ""));

const QUERY = (ids) => `query { ${ids.map((id, i) => `n${i}: node(id: ${JSON.stringify(id)}) { ... on PullRequest { id number title state repository { nameWithOwner } } }`).join(" ")} }`;

const config = () => readConfig(shared("ops.config"));
// A title without the card id in front of it.
const bare = (title) => (config().features.tracker && titleId(title, config().tracker) ? title.replace(/^\[[^\]]*\]\s*/, "") : title);

async function freshOpen(ids) {
  const result = await exec("gh", ["api", "graphql", "-f", `query=${QUERY(ids)}`], { timeout: 20000 });
  if (result.code !== 0) throw new Error((result.stderr || result.stdout || `gh exited ${result.code}`).trim());
  const body = JSON.parse(result.stdout);
  if (body.errors?.length) throw new Error(body.errors[0].message ?? "GitHub GraphQL request failed.");
  return Object.values(body.data ?? {}).filter((n) => n?.state === "OPEN")
    .map((n) => ({ id: n.id, n: n.number, r: n.repository.nameWithOwner.split("/").pop(), t: bare(n.title) }));
}

export default class SpaceGuard extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.stage = "checking";
    this.list = [];
    this.verified = true;
    this.moved = null;
    this.choosing = false;
    cx.spawn(async (cx) => {
      const id = props()?.space;
      const space = spaces().find((s) => s.id === id);
      if (!space) return this.leave();
      const owner = object(shared("pr.own")).owner ?? {};
      const owned = Object.keys(owner).filter((pr) => owner[pr] === id);
      if (!config().features.spaceGuard || !owned.length) return this.proceed();
      try {
        this.list = await freshOpen(owned);
      } catch {
        const snap = object(shared("pr.snap"));
        this.list = owned.filter((pr) => snap[pr]).map((pr) => ({ id: pr, ...snap[pr] }));
        this.verified = false;
      }
      if (!this.list.length) return this.proceed();
      this.stage = "blocked";
      cx.notify();
    });
  }

  leave() {
    closeOverlay(props()?.overlay);
  }

  proceed() {
    const id = props()?.space;
    this.leave();
    run("space.close", { id });
  }

  moveAll(to, cx) {
    const own = object(shared("pr.own"));
    const owner = { ...(own.owner ?? {}) };
    const notes = { ...(own.notes ?? {}) };
    for (const pr of this.list) { owner[pr.id] = to; delete notes[pr.id]; }
    setShared("pr.own", { ...own, owner, notes, had: { ...(own.had ?? {}), [to]: true } });
    this.moved = spaces().find((s) => s.id === to)?.name ?? "the other space";
    this.stage = "moved";
    cx.notify();
  }

  showPrs() {
    const id = props()?.space;
    this.leave();
    run("space.select", { id });
    run("layout.select", { stack: "panel-body", child: "pull-requests" });
    run("layout.show", { id: "panel" });
    run("pull-requests.scope-space");
  }

  render(cx) {
    const t = theme();
    const id = props()?.space;
    const space = spaces().find((s) => s.id === id);
    const button = (key, label, bg, fg, onClick) =>
      h_flex().id(key).h(30).px(12).items_center().flex_none().rounded(8).border_1().border_color(t.border).bg(bg).text_color(fg)
        .cursor_pointer().hover((s) => s.opacity(0.88)).on_click(onClick).child(label);
    const header = (title) => h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child(title))
      .child(div().text_size(11).text_color(t.dim).child("Esc"));
    const root = v_flex().id("space-guard").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key !== "escape") return; if (this.choosing) { this.choosing = false; cx.notify(); } else this.leave(); cx.stop_propagation(); })
      .size_full().min_h(0).p(18).gap(12).rounded(8).bg(t.popover).text_size(13);

    if (this.stage === "checking") {
      return root.child(header("Checking pull requests…"))
        .child(div().text_color(t.muted).child(`Looking at what “${short(space?.name)}” still has open on GitHub.`));
    }
    if (this.stage === "moved") {
      return root.child(header("Pull requests moved"))
        .child(div().flex_1().text_color(t.muted).child(`They now belong to “${short(this.moved)}”. “${short(space?.name)}” has no open pull requests left.`))
        .child(h_flex().justify_end().gap(8).text_size(12)
          .child(button("done", "Not now", t.raised, t.foreground, () => this.leave()))
          .child(button("close", "Close space", t.solid, t.solid_foreground, () => this.proceed())));
    }
    const others = spaces().filter((s) => s.id !== id);
    const one = this.list.length === 1;
    const list = v_flex().id("to-list").min_w(200).max_h(240).overflow_y_scroll().p(4).gap(2).rounded(8).border_1().border_color(t.input).bg(t.popover).text_size(12)
      .children(others.map((s) => h_flex().id(`to-${s.id}`).h(26).px(8).items_center().rounded(5).text_color(t.foreground).cursor_pointer()
        .hover((x) => x.bg(t.hover)).on_click((_e, cx) => this.moveAll(s.id, cx)).child(short(s.name))));
    const moveTo = Popup.new("move-popup", button("move-to", "Move to… ▾", t.raised, t.foreground, (_e, cx) => { this.choosing = !this.choosing; cx.notify(); }))
      .anchor("top_left").when(this.choosing, (el) => el.content(list));
    return root.child(header(`${this.list.length} pull request${one ? " is" : "s are"} still open`))
      .child(div().text_color(t.muted).child(
        `${one ? "Finish it, or move it" : "Finish them, or move them"} to another space.${this.verified ? "" : " GitHub did not answer, so this list may be out of date."}`))
      .child(v_flex().id("guard-list").flex_1().min_h(0).overflow_y_scrollbar().gap(6)
        .children(this.list.map((pr) => h_flex().gap(8).text_size(12)
          .child(div().flex_none().text_color(t.dim).child(`${pr.r} #${pr.n}`))
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(pr.t)))))
      .child(h_flex().gap(8).text_size(12).when(others.length > 0, (el) => el.child(moveTo)).child(div().flex_1())
        .child(button("cancel", "Cancel", t.raised, t.foreground, () => this.leave()))
        .child(button("show", "Show pull requests", t.solid, t.solid_foreground, () => this.showPrs())));
  }
}
