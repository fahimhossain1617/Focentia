/**
 * Single authoritative default configuration & storage helpers for the Glory/Figi assistant.
 */

export type AssistantCharacter = "glory" | "figi";

export const DEFAULT_ASSISTANT_CHARACTER: AssistantCharacter = "figi";

export function getAssistantPrefKey(ownerId: string): string {
  return `focentia_ai_assistant_${ownerId}`;
}

export function getAssistantEnabledPrefKey(ownerId: string): string {
  return `focentia_ai_assistant_enabled_${ownerId}`;
}

export function resolveStoredAssistantCharacter(
  raw: string | null | undefined
): AssistantCharacter {
  if (raw === "glory") return "glory";
  if (raw === "figi") return "figi";
  return DEFAULT_ASSISTANT_CHARACTER;
}

export function resolveInitialAssistantCharacter(ownerId: string): AssistantCharacter {
  if (typeof window === "undefined") return DEFAULT_ASSISTANT_CHARACTER;
  try {
    return resolveStoredAssistantCharacter(localStorage.getItem(getAssistantPrefKey(ownerId)));
  } catch {
    return DEFAULT_ASSISTANT_CHARACTER;
  }
}

export function resolveInitialAssistantEnabled(ownerId: string): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(getAssistantEnabledPrefKey(ownerId)) === "false" ? false : true;
  } catch {
    return true;
  }
}
