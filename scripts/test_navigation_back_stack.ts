import assert from "node:assert/strict";
import test from "node:test";
import { backNavigationStack } from "../frontend/src/lib/backNavigationStack.ts";

interface MockHistoryEntry {
  state: Record<string, unknown> | null;
  url: string;
}

function installMockBrowser(initialState: Record<string, unknown> | null) {
  const entries: MockHistoryEntry[] = [{ state: initialState, url: "#today" }];
  let index = 0;
  let reloadCalls = 0;
  const listeners = new Map<string, Set<(ev: any) => void>>();

  const mockWindow: any = {
    location: {
      href: "https://focentia.local/#today",
      hash: "#today",
      pathname: "/",
      reload: () => {
        reloadCalls += 1;
      },
    },
    history: {
      get length() {
        return entries.length;
      },
      get state() {
        return entries[index]?.state ?? null;
      },
      pushState(state: any, _title: string, url?: string) {
        entries.splice(index + 1);
        entries.push({ state, url: url || entries[index]?.url || "/" });
        index = entries.length - 1;
        if (url && url.startsWith("#")) {
          mockWindow.location.hash = url;
        }
      },
      replaceState(state: any, _title: string, url?: string) {
        entries[index] = { state, url: url || entries[index]?.url || "/" };
        if (url && url.startsWith("#")) {
          mockWindow.location.hash = url;
        }
      },
      back() {
        if (index > 0) {
          index -= 1;
          const entry = entries[index];
          if (entry.url.startsWith("#")) {
            mockWindow.location.hash = entry.url;
          }
          // Simulate Next.js App Router handlePopState behavior
          if (entry.state && !(entry.state as { __NA?: boolean }).__NA) {
            reloadCalls += 1;
          }
          const ev = { state: entry.state };
          for (const fn of listeners.get("popstate") || []) {
            fn(ev);
          }
        }
      },
    },
    addEventListener(type: string, fn: (ev: any) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (ev: any) => void) {
      listeners.get(type)?.delete(fn);
    },
  };

  (globalThis as any).window = mockWindow;

  return {
    get reloadCalls() {
      return reloadCalls;
    },
    get entries() {
      return entries;
    },
    get index() {
      return index;
    },
    get currentState() {
      return entries[index]?.state ?? null;
    },
    simulateHardwareBackOrPop() {
      mockWindow.history.back();
    },
  };
}

test("LIFO back stack closes overlays one by one and preserves Next.js __NA without reload", () => {
  const mock = installMockBrowser({
    __NA: true,
    __PRIVATE_NEXTJS_INTERNALS_TREE: ["root"],
  });
  backNavigationStack._resetForTests();

  const closed: string[] = [];
  backNavigationStack.syncPageState("today", "replace");
  assert.equal(mock.currentState?.__NA, true);
  assert.deepEqual(mock.currentState?.__PRIVATE_NEXTJS_INTERNALS_TREE, ["root"]);

  backNavigationStack.push({
    subViewName: "saved-accounts-sheet",
    onBack: () => closed.push("saved-accounts-sheet"),
  });
  backNavigationStack.push({
    subViewName: "nested-confirm",
    onBack: () => closed.push("nested-confirm"),
  });

  assert.equal(backNavigationStack.depth(), 2);
  assert.equal(backNavigationStack.peekName(), "nested-confirm");
  assert.equal(mock.currentState?.__NA, true);

  assert.equal(backNavigationStack.handleBack(), true);
  assert.deepEqual(closed, ["nested-confirm"]);
  assert.equal(backNavigationStack.depth(), 1);
  assert.equal(mock.reloadCalls, 0);

  assert.equal(backNavigationStack.handleBack(), true);
  assert.deepEqual(closed, ["nested-confirm", "saved-accounts-sheet"]);
  assert.equal(backNavigationStack.depth(), 0);
  assert.equal(mock.reloadCalls, 0);
  assert.equal(mock.currentState?.__NA, true);
  assert.equal(mock.currentState?.page, "today");
});

test("Opening + menu and tapping a destination replaces subview history cleanly with zero orphaned entries", () => {
  const mock = installMockBrowser({
    __NA: true,
    __PRIVATE_NEXTJS_INTERNALS_TREE: ["root"],
  });
  backNavigationStack._resetForTests();

  backNavigationStack.syncPageState("today", "replace");
  backNavigationStack.push({
    subViewName: "bottom-nav-more-menu",
    page: "today",
    onBack: () => {},
  });
  assert.equal(mock.entries.length, 2);

  // User taps Notes from + menu
  backNavigationStack.syncPageState("tasks", "push");
  assert.equal(backNavigationStack.depth(), 0);
  assert.equal(mock.entries.length, 2);
  assert.equal(mock.currentState?.page, "tasks");
  assert.equal(mock.currentState?.__NA, true);
  assert.equal(mock.currentState?.__ffLayerToken, undefined);
  assert.equal(mock.reloadCalls, 0);
});

test("When Next.js __NA is absent, back stack never pushes non-__NA state and still works in-memory", () => {
  const mock = installMockBrowser(null);
  backNavigationStack._resetForTests();

  let closed = false;
  const token = backNavigationStack.push({
    subViewName: "saved-accounts-sheet",
    onBack: () => {
      closed = true;
    },
  });

  // Must not push a non-__NA state object
  assert.equal(mock.entries.length, 1);
  assert.equal(mock.currentState, null);
  assert.equal(backNavigationStack.depth(), 1);

  assert.equal(backNavigationStack.handleBack(token), true);
  assert.equal(closed, true);
  assert.equal(backNavigationStack.depth(), 0);
  assert.equal(mock.reloadCalls, 0);
});

test("Last tap wins: older navigation/load tokens are invalidated by newer taps", async () => {
  backNavigationStack._resetForTests();

  const tokenA = backNavigationStack.beginNavigation("planner");
  assert.equal(backNavigationStack.isCurrentNavigation(tokenA, "planner"), true);

  // User taps Focus before Planner finishes loading
  const tokenB = backNavigationStack.beginNavigation("focus");

  assert.equal(backNavigationStack.isCurrentNavigation(tokenA, "planner"), false);
  assert.equal(backNavigationStack.isCurrentNavigation(tokenB, "focus"), true);
  assert.equal(backNavigationStack.getCurrentNavigationTarget(), "focus");
});
