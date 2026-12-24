// Centralized, cryptographically random Guest ID management.
// Ensures guest data is never stored under a fixed/shared identifier like "guest".

const GUEST_ID_STORAGE_KEY = "focusforge_guest_id";

function generateRandomGuestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `guest_${crypto.randomUUID()}`;
  }
  return `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function isGuestOwnerId(id: string | null | undefined): boolean {
  if (!id) return true;
  const trimmed = id.trim();
  return (
    trimmed.length === 0 ||
    trimmed === "guest" ||
    trimmed === "anonymous" ||
    trimmed === "guest_ssr_ephemeral" ||
    trimmed.startsWith("guest_")
  );
}

export function getOrCreateGuestId(): string {
  if (typeof window === "undefined") {
    return "guest_ssr_ephemeral";
  }
  try {
    const existing = window.localStorage.getItem(GUEST_ID_STORAGE_KEY);
    if (existing && existing.startsWith("guest_") && existing.length > 10) {
      return existing;
    }
    const created = generateRandomGuestId();
    window.localStorage.setItem(GUEST_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateRandomGuestId();
  }
}

export function rotateGuestId(): string {
  const next = generateRandomGuestId();
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(GUEST_ID_STORAGE_KEY, next);
    } catch {
      /* ignore storage errors */
    }
  }
  return next;
}

export function resolveOwnerId(userId: string | null | undefined): string {
  const trimmed = userId?.trim();
  if (trimmed && trimmed !== "guest" && trimmed !== "anonymous" && trimmed !== "guest_ssr_ephemeral") {
    return trimmed;
  }
  return getOrCreateGuestId();
}
