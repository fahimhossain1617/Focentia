const DEFAULT_ANIMATION_POOL = ['sparkle', 'orbit', 'ripple', 'spiral', 'snake', 'arrow'] as const;

interface BagState {
  bag: string[];
  lastPicked: string | null;
}

const bagsByNamespace = new Map<string, BagState>();

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Draws the next animation key from a Fisher-Yates shuffled bag.
 * Guarantees the same animation never appears twice in a row, even across reshuffles.
 */
export function drawFromAnimationBag(
  namespace: string = 'glory-thinking',
  pool: readonly string[] = DEFAULT_ANIMATION_POOL
): string {
  if (pool.length === 0) return 'sparkle';
  if (pool.length === 1) return pool[0];

  let state = bagsByNamespace.get(namespace);
  if (!state) {
    state = { bag: [], lastPicked: null };
    bagsByNamespace.set(namespace, state);
  }

  if (state.bag.length === 0) {
    const fresh = shuffleArray([...pool]);
    // Ensure the first item popped (last element of fresh) is never equal to lastPicked
    if (state.lastPicked && fresh[fresh.length - 1] === state.lastPicked) {
      const swapIdx = fresh.findIndex((item) => item !== state!.lastPicked);
      if (swapIdx >= 0) {
        const lastIdx = fresh.length - 1;
        [fresh[swapIdx], fresh[lastIdx]] = [fresh[lastIdx], fresh[swapIdx]];
      }
    }
    state.bag = fresh;
  }

  const next = state.bag.pop()!;
  state.lastPicked = next;
  return next;
}

export function resetAnimationBagForTest(namespace?: string): void {
  if (namespace) {
    bagsByNamespace.delete(namespace);
  } else {
    bagsByNamespace.clear();
  }
}
