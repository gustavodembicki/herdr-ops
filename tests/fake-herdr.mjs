// A stand-in for Herdr's modules, so node can start and draw the real mods. An element
// remembers its text, tooltips and click handlers; run(), exec() and overlays are recorded.
import { registerHooks } from "node:module";

export const world = {};
export function reset(over = {}) {
  Object.assign(world, { shared: {}, ran: [], execs: [], overlays: [], files: {}, timers: [], props: null, spaces: [], panes: [], agents: [], layout: null, options: {} }, over);
}
reset();
globalThis.fakeHerdr = world;
globalThis.localStorage = { data: {}, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = v; } };

const kit = `
  const make = () => {
    const seen = { text: [], kids: [], clicks: [], id: null };
    const el = new Proxy(function () {}, { get(_t, name) {
      if (name === "seen") return seen;
      if (name === Symbol.toPrimitive || name === "then") return undefined;
      return (...a) => {
        const add = (c) => { if (c?.seen) seen.kids.push(c); else if (typeof c === "string" || typeof c === "number") seen.text.push(String(c)); };
        if (name === "child") add(a[0]);
        else if (name === "children") a[0].forEach(add);
        else if (name === "when") { if (a[0]) a[1](el); }
        else if (name === "id") seen.id = a[0];
        else if (name === "tooltip") seen.text.push(String(a[0]));
        else if (name === "on_click") seen.clicks.push(a[0]);
        else if (name === "bg") seen.bg = a[0];
        else if (name === "content") add(a[0]);
        else if (name === "hover") a[0](make());
        return el;
      };
    } });
    return el;
  };
  const input = () => { let v = ""; return { on() {}, focus() {}, blur() {}, value: () => v, set_value(x) { v = x; }, set_selected_range() {} }; };
  export class View {}
  export const div = make, svg = make, image = make, h_flex = make, v_flex = make;
  export const Scrollbar = { vertical: make }, Popup = { new: (_id, trigger) => make().child(trigger) }, Input = { new: make }, TextView = { new: make };
  export const InputState = { new: input };
  export const ScrollHandle = { new: () => ({ scroll_to_item() {} }) };
`;
const herdr = `
  const w = globalThis.fakeHerdr;
  export const shared = (k) => w.shared[k], setShared = (k, v) => { w.shared[k] = v; };
  export const spaces = () => w.spaces, panes = () => w.panes, agents = () => w.agents, terminals = () => [], machines = () => [{ layout: "ready" }];
  export const props = () => w.props, layout = () => w.layout, layoutOptions = () => w.options, keys = () => [], settings = () => ({ zoom: 1 }), focused = () => null;
  export const theme = () => new Proxy({}, { get: (_t, k) => String(k) }), window = () => ({ visible: true, active: true });
  export const run = (name, args) => { w.ran.push([name, args]); };
  export const exec = async (cmd, args) => { w.execs.push([cmd, args]); return w.exec?.(cmd, args) ?? { code: 0, stdout: "{}", stderr: "" }; };
  export const openOverlay = (o) => { w.overlays.push(o); return "o1"; }, closeOverlay = () => { w.closed = true; };
  export const home = () => w.home ?? "/home/me", appHome = () => "/app", checking = () => false;
  export const readTextFile = async (p) => w.files[p] ?? null, writeTextFile = async (p, t, expected) => { if ((w.files[p] ?? null) !== expected) throw new Error("stale"); w.files[p] = t; };
  export const nextCommand = () => new Promise((r) => { w.command = r; });
  export const setBadge = () => {}, setAgentOrder = () => {}, notify = (n) => { (w.notes ??= []).push(n); }, pickFolder = async () => null;
`;
registerHooks({
  resolve(name, context, next) {
    if (name === "herdr") return { url: "fake:herdr", shortCircuit: true };
    if (name === "gpui-kit" || name === "gpui-base") return { url: "fake:kit", shortCircuit: true };
    return next(name, context);
  },
  load(url, context, next) {
    if (url.startsWith("fake:")) return { format: "module", source: url === "fake:herdr" ? herdr : kit, shortCircuit: true };
    return next(url, /\/mods\/.*\.js$/.test(url) ? { ...context, format: "module" } : context);
  },
});

export const cx = { notify() {}, spawn: (f) => f(cx), stop_propagation() {}, focus_handle: () => ({ focus() {} }), bind_keys: (list) => list.length, write_to_clipboard(t) { world.copied = t; }, open_url(u) { world.opened = u; },
  timer: { every: (ms, f) => { world.timers.push([ms, f]); return { cancel() {} }; }, after: () => ({ cancel() {} }) } };
export const settle = async () => { for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r)); };
export async function tick(ms) { for (const [every, f] of world.timers) if (every === ms) f(cx); await settle(); }

export async function open(mod, props = null) {
  world.props = props;
  const { default: Mod } = await import(new URL(`../mods/${mod}/main.js`, import.meta.url));
  const view = new Mod();
  view.init?.(props, cx);
  await settle();
  return view;
}
const walk = (el, visit) => { visit(el.seen); el.seen.kids.forEach((k) => walk(k, visit)); };
export function drawn(view) {
  const out = { text: [], ids: [], lit: [], clicks: {} };
  walk(view.render(cx), (s) => { out.text.push(...s.text); if (s.id) { out.ids.push(s.id); if (s.bg === "raised" && s.id.startsWith("op-")) out.lit.push(s.id); out.clicks[s.id] = s.clicks[0]; } });
  return { ...out, text: out.text.join("\n") };
}
