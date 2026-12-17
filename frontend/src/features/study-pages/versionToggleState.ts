export type PageVersion = "original" | "typed";

export interface VersionToggleButtonState {
  /** Whether the version toggle button should be shown at all. */
  visible: boolean;
  /** Currently displayed version of this page. */
  activeVersion: PageVersion;
  /** Which version tapping the button will switch to. */
  nextVersion: PageVersion;
  /** Icon direction: "undo" goes back to original; "redo" returns to typed. */
  icon: "undo" | "redo";
  /** Accessible label & tooltip text. */
  label: string;
}

/**
 * Pure state resolver for the page-viewer Undo/Redo version switch button.
 * - Hidden when the page has no Typed version yet or is currently converting.
 * - When viewing Typed -> shows Undo icon (switches to Original).
 * - When viewing Original -> shows Redo icon (switches back to Typed).
 */
export function resolveVersionToggleState(params: {
  hasTyped: boolean;
  isConverting: boolean;
  persistedVersion?: PageVersion;
  overrideVersion?: PageVersion;
  lang: "en" | "bn";
}): VersionToggleButtonState {
  const { hasTyped, isConverting, persistedVersion, overrideVersion, lang } = params;
  const isBn = lang === "bn";

  if (!hasTyped || isConverting) {
    return {
      visible: false,
      activeVersion: "original",
      nextVersion: "original",
      icon: "undo",
      label: "",
    };
  }

  const activeVersion: PageVersion = overrideVersion ?? persistedVersion ?? "typed";
  const nextVersion: PageVersion = activeVersion === "typed" ? "original" : "typed";
  const icon: "undo" | "redo" = activeVersion === "typed" ? "undo" : "redo";
  const label =
    icon === "undo"
      ? isBn
        ? "আসল ছবিতে ফিরে যান"
        : "Switch to Original"
      : isBn
      ? "টাইপড ভার্সনে ফিরে যান"
      : "Switch back to Typed";

  return {
    visible: true,
    activeVersion,
    nextVersion,
    icon,
    label,
  };
}

/**
 * Clears a local override for a page when a new Typed version is generated or saved,
 * ensuring the viewer displays the newest Typed version and resets the button to Undo.
 */
export function clearVersionOverrideForPage(
  overrides: Record<string, PageVersion>,
  pageId: string
): Record<string, PageVersion> {
  if (!(pageId in overrides)) return overrides;
  const next = { ...overrides };
  delete next[pageId];
  return next;
}
