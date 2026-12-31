// Which spaces lack their Context tab, or have it out of place: the pure part (no
// imports from "herdr"; tests/context-tab.test.mjs).

export const isContext = (tab, panes) => panes.some((p) => p.tab === tab.id && p.mod === "context");

// The one thing to do for each space: { space, make } | { space, move: tab } |
// { space, close: tab } (a second one). spaces and panes are Herdr's lists.
export function repairs(spaces, panes) {
  return spaces.filter((s) => !s.machine && s.tabs.length).flatMap((s) => {
    const mine = s.tabs.filter((tab) => isContext(tab, panes));
    if (!mine.length) return [{ space: s.id, make: true }];
    if (mine.length > 1) return [{ space: s.id, close: mine[1].id }];
    return s.tabs[0].id === mine[0].id ? [] : [{ space: s.id, move: mine[0].id }];
  });
}

// The Context tabs to close when they are turned off. A space left with only its
// Context tab keeps it: closing a space's last tab closes the space.
export const removable = (spaces, panes) => spaces.filter((s) => s.tabs.length > 1).flatMap((s) => s.tabs.filter((tab) => isContext(tab, panes)).map((tab) => tab.id));
