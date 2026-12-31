// The New space dialog (the sidebar's +): a space is born with its tag, short name,
// workspace and folder. With a task tracker set up, card work takes the card's name,
// read with the tracker's command line (read only) from a pasted link or id; for the
// other tags the name is free and the card optional. The rules are newspace.js.
// With props { link: <space id> } it is the dialog that links a card to a space that
// already exists, or changes or removes the one it has ("Link card" in ops-menu).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, focused, theme, exec, run, home, shared, setShared, props, closeOverlay, pickFolder, checking } from "herdr";
import { SHORT_MAX, cardId, shortName, spacesWith, failure, linked, unlinked, renames, showCard } from "./newspace.js";
import { readConfig } from "./config.js";

// Same list as operations/groups.js, whose icons these are.
const TAGS = [{ id: "card", name: "Card" }, { id: "review", name: "Review" }, { id: "env", name: "Local environment" }, { id: "poc", name: "PoC" }];
const config = () => readConfig(shared("ops.config"));
const on = (id) => config().features[id];
const tracker = () => config().tracker;
const PAUSE = 400, TIMEOUT = 15000;

const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
// The workspaces, as ops-status keeps them.
const workspaces = () => {
  const v = object(shared("ops.workspaces"));
  return { ...v, list: Array.isArray(v.list) ? v.list : [], of: object(v.of), last: object(v.last) };
};

export default class NewSpace extends View {
  init(_props, cx) {
    this.linking = props()?.link ?? null;
    // Turned off, the shortcut still makes a space: a plain one.
    if (!this.linking && !on("newSpaceDialog") && !checking()) { this.gone = true; closeOverlay(props()?.overlay); run("space.new"); return; }
    this.tag = !on("tags") ? "" : on("tracker") ? "card" : TAGS[0].id;
    this.card = null; // { id, name } once read
    this.reading = false;
    this.problem = null;
    this.busy = false;
    this.touched = false; // the short name was typed, not suggested
    this.turn = 0;
    this.focusedField = null;
    this.handle = cx.focus_handle();
    const now = spaces().find((s) => s.active);
    this.machine = now?.machine ?? null;
    this.folder = focused()?.cwd || now?.folder || "";
    const ws = workspaces();
    this.workspace = ws.list.find((w) => w.id === ws.active)?.id ?? ws.of[now?.id] ?? ws.list[0]?.id ?? null;
    const field = (key, placeholder, change) => {
      const input = InputState.new({ placeholder, value: "" });
      input.on("change", (_e, cx) => { if (!this.setting) change?.(cx); cx.notify(); });
      input.on("focus", (_e, cx) => { this.focusedField = key; cx.notify(); });
      input.on("blur", (_e, cx) => { if (this.focusedField === key) this.focusedField = null; cx.notify(); });
      input.on("submit", (_e, cx) => this.submit(cx));
      return input;
    };
    this.link = field("link", "Paste the card's link or ID", (cx) => this.typed(cx));
    this.name = field("name", "What this space is for");
    this.short = field("short", "Same as the name", () => { this.touched = true; });
    const first = this.linking || this.fromCard() ? this.link : this.name;
    first.focus();
    cx.timer.after(600, () => { if (!this.focusedField) first.focus(); });
    if (this.linking) {
      this.had = this.cardOf(this.linking);
      this.rename = false;
      if (this.had) { this.put(this.link, this.had); this.read(this.had, cx); }
    }
  }

  cardOf(id) { return object(shared("focus.spaces"))[id]?.card ?? object(shared("pr.own")?.cards)[id]?.slice(tracker().idPrefix.length) ?? null; }

  // Card work takes its name from the tracker; without one a card is a tag like the others.
  fromCard() { return on("tracker") && this.tag === "card"; }
  // Whose card also decides where pull requests go: card spaces, or any when there are no tags.
  owns(tag) { return tag === "card" || !on("tags"); }

  // Saves the card read (null: none) on the space; only a card space gives it to the PR panel.
  save(card) {
    const id = this.linking, all = object(shared("focus.spaces")), own = object(shared("pr.own"));
    setShared("focus.spaces", { ...all, [id]: { prio: "", next: "", leave: null, monitored: false, ...all[id], card: card?.id ?? null } });
    if (!card) setShared("pr.own", unlinked(own, id));
    else if (this.owns(all[id]?.tag)) setShared("pr.own", linked(own, id, card.id, tracker()));
    const now = spaces().find((s) => s.id === id);
    if (card && this.rename && renames(now?.name, card.name)) run("space.rename", { id, name: card.name });
    closeOverlay(props()?.overlay);
  }

  put(input, text) {
    this.setting = true;
    input.set_value(text);
    this.setting = false;
  }

  // Reads the card once the typing rests; a later edit makes an answer on its way stale.
  typed(cx) {
    this.card = null;
    this.problem = null;
    this.turn += 1;
    this.waiter?.cancel();
    const text = this.link.value().trim(), id = cardId(text, tracker());
    this.reading = Boolean(id);
    if (!this.touched) this.put(this.short, "");
    if (!text) return;
    this.waiter = cx.timer.after(PAUSE, (cx) => {
      if (id) this.read(id, cx);
      else { this.problem = "That is not a card link or ID."; cx.notify(); }
    });
  }

  read(id, cx) {
    if (checking()) return;
    const turn = (this.turn += 1);
    this.reading = true;
    this.problem = null;
    cx.spawn(async (cx) => {
      let card = null, problem = null;
      try {
        const r = await exec(...((c) => [c[0], c.slice(1)])(showCard(tracker(), id)), { timeout: TIMEOUT });
        if (r.code !== 0) problem = failure({ stderr: r.stderr || r.stdout }, tracker());
        else {
          const name = JSON.parse(r.stdout)?.[tracker().nameField];
          if (typeof name === "string" && name.trim()) card = { id, name: name.trim() };
          else problem = failure({}, tracker());
        }
      } catch (e) {
        problem = failure(e instanceof SyntaxError ? {} : { thrown: e?.message ?? e }, tracker());
      }
      if (turn !== this.turn) return;
      this.reading = false;
      this.card = card;
      this.problem = problem;
      if (card && !this.touched && this.fromCard()) this.put(this.short, shortName(card.name));
      cx.notify();
    });
  }

  pick(tag) {
    this.tag = tag;
    const from = this.fromCard();
    if (!this.touched) this.put(this.short, from && this.card ? shortName(this.card.name) : "");
    if (!from && !this.name.value().trim()) this.name.focus();
    else if (from && !this.card) this.link.focus();
  }

  title() { return this.fromCard() ? this.card?.name ?? "" : this.name.value().trim(); }
  // A card that was typed has to be read first, also where it is optional.
  ready() { return !this.busy && !this.reading && Boolean(this.title()) && (!this.link.value().trim() || Boolean(this.card)); }

  submit(cx) {
    if (this.linking && this.card && !this.reading) this.save(this.card);
    else if (!this.linking && this.ready()) this.create(cx);
    else if (!this.reading && !this.card && cardId(this.link.value(), tracker())) { this.waiter?.cancel(); this.read(cardId(this.link.value(), tracker()), cx); cx.notify(); }
  }

  create(cx) {
    this.busy = true;
    this.problem = null;
    const name = this.title(), tag = this.tag, card = this.card?.id ?? null, workspace = on("workspaces") ? this.workspace : null;
    const alias = [...this.short.value().trim()].slice(0, SHORT_MAX).join("").trim();
    cx.notify();
    cx.spawn(async (cx) => {
      let id = null, why = "";
      try {
        const r = await exec("herdr-app", ["do", "space.new", JSON.stringify({ name, machine: this.machine ?? "", ...(this.folder ? { folder: this.folder } : {}) })]);
        const made = JSON.parse(r.stdout || "{}");
        id = made.space ?? null;
        why = made.error ?? r.stderr.trim();
      } catch (e) { why = String(e?.message ?? e); }
      if (!id) {
        this.busy = false;
        this.problem = `The space was not created: ${why || "Herdr gave no answer"}.`;
        cx.notify();
        return;
      }
      // Monitored is what the focus mod gives a new space it has no record of.
      const all = object(shared("focus.spaces"));
      setShared("focus.spaces", { ...all, [id]: { prio: "", next: "", leave: null, monitored: true, ...all[id], tag, alias: alias === name ? "" : alias, ...(card ? { card } : {}) } });
      const ws = workspaces();
      if (workspace && ws.list.some((w) => w.id === workspace)) setShared("ops.workspaces", { ...ws, of: { ...ws.of, [id]: workspace }, last: { ...ws.last, [workspace]: id }, active: ws.active === "all" ? "all" : workspace });
      if (this.owns(tag) && card) setShared("pr.own", linked(object(shared("pr.own")), id, card, tracker()));
      closeOverlay(props()?.overlay);
    });
  }

  key(e, cx) {
    if (e.key === "escape") { if (!this.busy) closeOverlay(props()?.overlay); cx.stop_propagation(); }
    else if (e.key === "tab") {
      const order = this.linking ? ["link"] : this.fromCard() ? ["link", "short"] : on("tracker") ? ["name", "link", "short"] : ["name", "short"];
      const at = order.indexOf(this.focusedField), by = e.modifiers?.shift ? -1 : 1;
      this[order[(at + by + order.length) % order.length]].focus();
      cx.stop_propagation();
    }
  }

  render() {
    if (this.gone) return div().size_full();
    const t = theme(), ws = workspaces();
    const label = (text) => div().pb(5).text_size(11.5).text_color(t.dim).child(text);
    const input = (key) => Input.new(this[key]).h(34).px(10).rounded(8).border_1().border_color(this.focusedField === key ? t.accent : t.input).bg(t.background).text_size(12.8).text_color(t.foreground);
    const block = (text, body) => v_flex().flex_none().child(label(text)).child(body);
    const chip = (id, on, action, body) => h_flex().id(id).h(28).px(9).gap(7).flex_none().items_center().rounded(8).border(1).cursor_pointer().text_size(12.3)
      .border_color(on ? t.accent : t.border).bg(on ? t.selected : t.background).text_color(on ? t.foreground : t.muted).hover((s) => s.border_color(on ? t.accent : t.muted))
      .on_click((_e, cx) => { action(cx); cx.notify(); }).children(body);
    const button = (id, text, primary, on, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
      .when(on, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => action(cx))).when(!on, (el) => el.opacity(0.4)).child(text);
    const text = this.link.value().trim(), isCard = this.fromCard(), named = `${tracker().name} card`;
    const twins = spacesWith(this.card?.id, spaces(), object(shared("focus.spaces")), object(shared("pr.own")?.cards), tracker()).filter((s) => s.id !== this.linking);
    const note = this.reading ? h_flex().gap(7).items_center().text_color(t.muted).child(svg("mods/workspace-chrome/spinner.svg").size(12).spin(900)).child("Reading the card\u2026")
      : this.problem ? h_flex().gap(8).items_start().child(div().flex_1().min_w(0).text_color(t.blocked).child(this.problem))
        .when(!this.card && Boolean(cardId(text, tracker())), (el) => el.child(div().id("ns-retry").flex_none().text_color(t.accent).cursor_pointer().on_click((_e, cx) => { this.read(cardId(this.link.value(), tracker()), cx); cx.notify(); }).child("Try again")))
      : this.card && !isCard ? div().text_color(t.muted).truncate().child(this.card.name) : null;
    const where = this.folder ? this.folder.replace(home(), "~") : "Home folder";
    const linkBlock = block(isCard || this.linking ? named : "Related card (optional)", v_flex().gap(6).child(input("link")).when(Boolean(note), (el) => el.child(div().text_size(11.8).child(note))));
    const nameBlock = isCard || this.linking
      ? block("Name, exactly as the card", div().min_h(34).px(10).py(8).rounded(8).border(1).border_color(t.border).text_size(12.8).text_color(this.card ? t.foreground : t.dim).child(this.card?.name ?? "Comes from the card"))
      : block("Name", input("name"));
    const twinNote = h_flex().px(10).py(8).gap(10).items_center().rounded(8).border(1).border_color(t.working).text_size(12)
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(twins.length === 1 ? `This card already has ${this.linking ? "another" : "a"} space.` : `This card already has ${twins.length} ${this.linking ? "other " : ""}spaces.`))
      .child(div().id("ns-go").flex_none().text_color(t.accent).cursor_pointer().on_click(() => { closeOverlay(props()?.overlay); run("space.select", { id: twins[0].id }); }).child("Go to it"));
    if (this.linking) {
      const now = spaces().find((s) => s.id === this.linking);
      return v_flex().id("link-card").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
        .w_full().min_h(0).p(18).gap(14).bg(t.popover).text_color(t.foreground)
        .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child(`${named} of this space`)).child(div().text_size(11).text_color(t.dim).child("Esc")))
        .child(block("Space", div().text_size(12.8).text_color(t.muted).child(now?.name ?? "")))
        .child(linkBlock).child(nameBlock)
        .when(twins.length > 0, (el) => el.child(twinNote))
        .when(renames(now?.name, this.card?.name), (el) => el.child(h_flex().id("ns-rename").gap(9).items_center().text_size(12.5).cursor_pointer().on_click((_e, cx) => { this.rename = !this.rename; cx.notify(); })
          .child(h_flex().size(16).flex_none().items_center().justify_center().rounded(4).border(1).border_color(this.rename ? t.accent : t.input).bg(this.rename ? t.accent : t.background)
            .when(this.rename, (x) => x.child(svg("mods/workspace-chrome/check.svg").size(11).text_color(t.accent_foreground))))
          .child("Rename the space to the card's exact name")))
        .child(h_flex().pt(4).gap(8).items_center()
          .when(Boolean(this.had), (el) => el.child(button("ns-unlink", "Remove card", false, true, () => this.save(null))))
          .child(div().flex_1())
          .child(button("ns-cancel", "Cancel", false, true, () => closeOverlay(props()?.overlay)))
          .child(button("ns-link", "Save", true, Boolean(this.card) && !this.reading, () => this.save(this.card))));
    }
    return v_flex().id("new-space").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().min_h(0).p(18).gap(14).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child("New space")).child(div().text_size(11).text_color(t.dim).child("Esc")))
      .when(on("tags"), (el) => el.child(h_flex().gap(6).children(TAGS.map((x) => chip(`ns-tag-${x.id}`, this.tag === x.id, () => this.pick(x.id), [svg(`mods/operations/tag-${x.id}.svg`).size(13).flex_none(), x.name])))))
      .children(isCard ? [linkBlock, nameBlock] : on("tracker") ? [nameBlock, linkBlock] : [nameBlock])
      .when(twins.length > 0, (el) => el.child(twinNote))
      .child(block(`Short name in the sidebar (up to ${SHORT_MAX})`, input("short")))
      .when(on("workspaces") && ws.list.length > 1, (el) => el.child(block("Workspace", h_flex().flex_wrap().gap(6).children(ws.list.map((w) => chip(`ns-ws-${w.id}`, this.workspace === w.id, () => { this.workspace = w.id; },
        [div().size(9).flex_none().rounded(3).bg(w.color), w.name]))))))
      .child(block("Starts in", h_flex().gap(10).items_center().text_size(12.3)
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(this.machine ? `${this.machine}: ${where}` : where))
        .when(!this.machine, (el) => el.child(div().id("ns-folder").flex_none().text_color(t.accent).cursor_pointer()
          .on_click((_e, cx) => cx.spawn(async (cx) => { const picked = await pickFolder({ prompt: "Use this folder" }).catch(() => null); if (picked) { this.folder = picked; cx.notify(); } })).child("Change\u2026")))))
      .child(h_flex().pt(4).gap(8).justify_end()
        .child(button("ns-cancel", "Cancel", false, !this.busy, () => closeOverlay(props()?.overlay)))
        .child(button("ns-create", this.busy ? "Creating\u2026" : "Create space", true, this.ready(), (cx) => this.create(cx))));
  }
}
