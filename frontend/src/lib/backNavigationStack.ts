/**
 * Centralized Navigation, "Last Tap Wins" Async Guard, and LIFO Back Stack Manager
 *
 * Keeps Android hardware back / edge-swipe gestures (Capacitor App backButton),
 * browser Back button (window popstate), and on-screen Back arrows 100% in sync.
 *
 * Guarantees:
 * 1. Preserves Next.js App Router `__NA: true` & `__PRIVATE_NEXTJS_INTERNALS_TREE` on every
 *    history mutation so `popstate` NEVER triggers `window.location.reload()`.
 * 2. If layers are opened in order A -> B -> C, pressing Back ALWAYS closes ONLY the
 *    top-most layer: C -> B -> A, never skipping layers.
 * 3. Switching pages while an overlay/menu is open replaces/clears the overlay cleanly
 *    without an async `window.history.back()` race.
 * 4. Provides monotonic navigation/load tokens so "last tap wins" and stale async
 *    loads never redirect or overwrite the current screen.
 */

export interface BackLayerRegistration {
  subViewName: string;
  onBack: () => void;
  page?: string;
  hash?: string;
}

interface InternalBackLayer extends BackLayerRegistration {
  token: string;
}

type NextHistoryState = Record<string, unknown> & {
  __NA?: boolean;
  __PRIVATE_NEXTJS_INTERNALS_TREE?: unknown;
  page?: string;
  subView?: string;
  __ffLayerToken?: string;
  __ffLayerDepth?: number;
};

const layerStack: InternalBackLayer[] = [];
let tokenSeq = 0;
let navSeq = 0;
let currentNavTarget = "";
let silentPopsPending = 0;
let popConsumedByLayer = false;
let listenerAttached = false;

function hasNextAppRouterState(state: unknown): state is NextHistoryState {
  return Boolean(
    state &&
      typeof state === "object" &&
      (state as { __NA?: boolean }).__NA === true
  );
}

function buildSafeHistoryState(
  patch: Record<string, unknown>
): NextHistoryState | null {
  if (typeof window === "undefined") return null;
  const currentState = window.history.state;
  if (!hasNextAppRouterState(currentState)) {
    return null;
  }
  const merged: NextHistoryState = {
    ...currentState,
    ...patch,
  };
  if (patch.subView === undefined) delete merged.subView;
  if (patch.__ffLayerToken === undefined) delete merged.__ffLayerToken;
  if (patch.__ffLayerDepth === undefined) delete merged.__ffLayerDepth;
  return merged;
}

function ensureGlobalPopListener() {
  if (typeof window === "undefined" || listenerAttached) return;
  listenerAttached = true;

  window.addEventListener("popstate", (event: PopStateEvent) => {
    popConsumedByLayer = false;

    if (silentPopsPending > 0) {
      silentPopsPending -= 1;
      popConsumedByLayer = true;
      return;
    }

    if (layerStack.length === 0) return;

    const top = layerStack[layerStack.length - 1];
    const currentToken = (event.state as { __ffLayerToken?: string } | null)
      ?.__ffLayerToken;

    // If history is still pointing to the top layer, nothing was popped.
    if (currentToken === top.token) {
      return;
    }

    // Pop ONLY the top-most layer and close it. Lower layers remain active and untouched.
    popConsumedByLayer = true;
    layerStack.pop();
    try {
      top.onBack();
    } catch (err) {
      console.warn("[backNavigationStack] Layer onBack threw:", err);
    }
  });
}

export const backNavigationStack = {
  /**
   * Register a newly opened layer on top of the stack and push a matching browser history entry
   * (only when Next.js App Router `__NA` state is active so popstate never triggers a reload).
   */
  push(reg: BackLayerRegistration): string {
    ensureGlobalPopListener();
    const token = `ff-layer-${++tokenSeq}`;
    layerStack.push({ ...reg, token });

    if (typeof window !== "undefined") {
      try {
        const nextState = buildSafeHistoryState({
          page:
            reg.page ||
            (window.history.state as NextHistoryState | null)?.page,
          subView: reg.subViewName,
          __ffLayerToken: token,
          __ffLayerDepth: layerStack.length,
        });
        if (nextState) {
          const nextUrl = reg.hash || window.location.href;
          window.history.pushState(nextState, "", nextUrl);
        }
      } catch {
        // Ignore SecurityError in restricted environments
      }
    }

    return token;
  },

  /**
   * Update the callback for an already-registered layer without altering stack order or history.
   */
  updateHandler(token: string, onBack: () => void): void {
    const entry = layerStack.find((l) => l.token === token);
    if (entry) {
      entry.onBack = onBack;
    }
  },

  /**
   * Remove a layer that was closed manually (e.g. X button, backdrop tap, tab unmount)
   * rather than via Back. Silently cleans up its top history entry if still current.
   */
  remove(token: string): void {
    const idx = layerStack.findIndex((l) => l.token === token);
    if (idx === -1) return;

    layerStack.splice(idx, 1);

    if (typeof window !== "undefined") {
      const currentToken = (
        window.history.state as { __ffLayerToken?: string } | null
      )?.__ffLayerToken;
      if (currentToken === token && hasNextAppRouterState(window.history.state)) {
        silentPopsPending += 1;
        setTimeout(() => {
          if (silentPopsPending > 0) silentPopsPending -= 1;
        }, 350);
        try {
          window.history.back();
        } catch {
          if (silentPopsPending > 0) silentPopsPending -= 1;
        }
      }
    }
  },

  /**
   * Clear all active overlay/subview layers when navigating to a new top-level page.
   * Returns true if the current history entry was a subview entry (so the caller can
   * replaceState instead of pushState, preventing orphaned subview entries and async back races).
   */
  clearForPageNavigation(): boolean {
    layerStack.length = 0;
    if (typeof window === "undefined") return false;
    return Boolean(
      (window.history.state as { __ffLayerToken?: string; subView?: string } | null)
        ?.__ffLayerToken ||
        (window.history.state as { subView?: string } | null)?.subView
    );
  },

  /**
   * Synchronize a top-level page navigation into browser history while preserving Next.js `__NA`.
   */
  syncPageState(page: string, mode: "push" | "replace"): void {
    if (typeof window === "undefined") return;
    ensureGlobalPopListener();
    try {
      const hadSubviewEntry =
        mode === "push" ? this.clearForPageNavigation() : false;
      const effectiveMode = hadSubviewEntry ? "replace" : mode;
      const nextState = buildSafeHistoryState({
        page,
        subView: undefined,
        __ffLayerToken: undefined,
        __ffLayerDepth: undefined,
      });
      if (!nextState) return;
      const targetUrl = `#${page}`;
      if (effectiveMode === "replace") {
        window.history.replaceState(nextState, "", targetUrl);
      } else {
        window.history.pushState(nextState, "", targetUrl);
      }
    } catch {
      // Ignore SecurityError in restricted environments
    }
  },

  /**
   * Returns true if the current popstate event was already handled by a layer close
   * or silent cleanup, so page-level popstate listeners should ignore it.
   */
  shouldIgnorePopState(): boolean {
    if (popConsumedByLayer) {
      popConsumedByLayer = false;
      return true;
    }
    return silentPopsPending > 0;
  },

  /**
   * Handle a Back action (hardware back, edge gesture, or on-screen back arrow).
   * Always closes ONLY the top-most layer.
   * Returns true if a layer was handled, false if the stack is empty.
   */
  handleBack(expectedToken?: string): boolean {
    ensureGlobalPopListener();
    if (layerStack.length === 0) return false;

    const target = layerStack[layerStack.length - 1];
    if (expectedToken && target.token !== expectedToken) {
      // Close the top-most layer first so we never skip layers.
    }

    if (typeof window !== "undefined") {
      const currentToken = (
        window.history.state as { __ffLayerToken?: string } | null
      )?.__ffLayerToken;
      if (
        currentToken === target.token &&
        hasNextAppRouterState(window.history.state)
      ) {
        // Trigger browser popstate which pops ONLY `target` and calls `target.onBack()`
        window.history.back();
        return true;
      }
    }

    // History state doesn't match top token (e.g., non-history environment or in-memory layer):
    // pop directly from stack and invoke onBack synchronously.
    layerStack.pop();
    try {
      target.onBack();
    } catch (err) {
      console.warn("[backNavigationStack] Direct handleBack onBack threw:", err);
    }
    return true;
  },

  /**
   * Begin a new navigation / feature load ("last tap wins").
   * Returns a monotonic token; pass it to `isCurrentNavigation` after awaits.
   */
  beginNavigation(targetId: string): number {
    navSeq += 1;
    currentNavTarget = targetId;
    return navSeq;
  },

  /**
   * Verify that the given token is still the latest navigation ("last tap wins").
   */
  isCurrentNavigation(token: number, targetId?: string): boolean {
    if (token !== navSeq) return false;
    if (targetId !== undefined && currentNavTarget !== targetId) return false;
    return true;
  },

  /**
   * Returns the latest navigation target id.
   */
  getCurrentNavigationTarget(): string {
    return currentNavTarget;
  },

  /**
   * Number of active layers currently on the stack.
   */
  depth(): number {
    return layerStack.length;
  },

  /**
   * Peek the top-most layer name (for diagnostics/testing).
   */
  peekName(): string | null {
    return layerStack.length > 0
      ? layerStack[layerStack.length - 1].subViewName
      : null;
  },

  /**
   * Reset internal state (for unit tests only).
   */
  _resetForTests(): void {
    layerStack.length = 0;
    tokenSeq = 0;
    navSeq = 0;
    currentNavTarget = "";
    silentPopsPending = 0;
    popConsumedByLayer = false;
  },
};
