/**
 * Centralized LIFO Back Navigation Layer Stack
 *
 * Keeps Android hardware back / edge-swipe gestures (Capacitor App backButton),
 * browser Back button (window popstate), and on-screen Back arrows 100% in sync.
 *
 * Guarantee:
 * If layers are opened in order A -> B -> C (e.g. Topic -> Note -> Fullscreen Reader / Sheet / Dialog),
 * pressing Back ALWAYS closes ONLY the top-most layer: C -> B -> A, never skipping layers.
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

const layerStack: InternalBackLayer[] = [];
let tokenSeq = 0;
let silentPopsPending = 0;
let listenerAttached = false;

function ensureGlobalPopListener() {
  if (typeof window === "undefined" || listenerAttached) return;
  listenerAttached = true;

  window.addEventListener("popstate", (event: PopStateEvent) => {
    if (silentPopsPending > 0) {
      silentPopsPending -= 1;
      return;
    }

    if (layerStack.length === 0) return;

    const top = layerStack[layerStack.length - 1];
    const currentToken = (event.state as { __ffLayerToken?: string } | null)?.__ffLayerToken;

    // If history is still pointing to the top layer, nothing was popped.
    if (currentToken === top.token) {
      return;
    }

    // Pop ONLY the top-most layer and close it. Lower layers remain active and untouched.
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
   * Register a newly opened layer on top of the stack and push a matching browser history entry.
   */
  push(reg: BackLayerRegistration): string {
    ensureGlobalPopListener();
    const token = `ff-layer-${++tokenSeq}`;
    layerStack.push({ ...reg, token });

    if (typeof window !== "undefined") {
      try {
        const currentState =
          typeof window.history.state === "object" && window.history.state
            ? window.history.state
            : {};
        const nextState = {
          ...currentState,
          page: reg.page || currentState.page,
          subView: reg.subViewName,
          __ffLayerToken: token,
          __ffLayerDepth: layerStack.length,
        };
        const nextUrl = reg.hash || window.location.href;
        window.history.pushState(nextState, "", nextUrl);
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
      const currentToken = (window.history.state as { __ffLayerToken?: string } | null)
        ?.__ffLayerToken;
      if (currentToken === token) {
        silentPopsPending += 1;
        // Safety guard in case popstate is somehow suppressed by the host
        setTimeout(() => {
          if (silentPopsPending > 0) silentPopsPending -= 1;
        }, 500);
        try {
          window.history.back();
        } catch {
          if (silentPopsPending > 0) silentPopsPending -= 1;
        }
      }
    }
  },

  /**
   * Handle a Back action (hardware back, edge gesture, or on-screen back arrow).
   * Always closes ONLY the top-most layer.
   * Returns true if a layer was handled, false if the stack is empty.
   */
  handleBack(expectedToken?: string): boolean {
    ensureGlobalPopListener();
    if (layerStack.length === 0) return false;

    const top = layerStack[layerStack.length - 1];

    // If a specific layer's on-screen back button was clicked while a child layer is somehow above it,
    // still respect LIFO and close the top-most layer first.
    const target = top;
    if (expectedToken && target.token !== expectedToken) {
      // Close the top-most layer first so we never skip layers.
    }

    if (typeof window !== "undefined") {
      const currentToken = (window.history.state as { __ffLayerToken?: string } | null)
        ?.__ffLayerToken;
      if (currentToken === target.token) {
        // Trigger browser popstate which pops ONLY `target` and calls `target.onBack()`
        window.history.back();
        return true;
      }
    }

    // History state doesn't match top token (e.g., non-history environment or out-of-sync state):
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
   * Number of active layers currently on the stack.
   */
  depth(): number {
    return layerStack.length;
  },

  /**
   * Peek the top-most layer name (for diagnostics/testing).
   */
  peekName(): string | null {
    return layerStack.length > 0 ? layerStack[layerStack.length - 1].subViewName : null;
  },
};
