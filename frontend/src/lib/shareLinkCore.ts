export type ShareLinkKind = "study_note" | "note" | "app" | "generic";

export interface ShareLinkOptions {
  kind: ShareLinkKind;
  url: string;
  title?: string;
  lang?: "en" | "bn";
  /** Only include user-chosen title when explicitly requested (default false for privacy). */
  includeTitle?: boolean;
  /** Optional callbacks for UI feedback */
  onCopied?: (message: string) => void;
  onShared?: () => void;
}

export interface BuiltSharePayload {
  /** Short dialog / sheet title */
  dialogTitle: string;
  /** Friendly human-readable line WITHOUT any URL */
  textOnly: string;
  /** Clean URL */
  url: string;
  /** Combined single-link message for clipboard fallback */
  clipboardText: string;
}

/**
 * Builds a clean, trustworthy, single-URL share payload in English or natural Bangladeshi Bangla.
 * Guarantees the URL NEVER appears inside `textOnly`, preventing Android/iOS share sheets
 * from printing the URL twice when `text` and `url` are combined.
 */
export function buildSharePayload(params: {
  kind: ShareLinkKind;
  url: string;
  title?: string;
  lang?: "en" | "bn";
  includeTitle?: boolean;
}): BuiltSharePayload {
  const cleanUrl = (params.url || "").trim();
  const isBn = params.lang === "bn";
  const safeTitle =
    params.includeTitle && params.title?.trim() ? params.title.trim() : undefined;

  let friendlyLine: string;
  let dialogTitle: string;

  switch (params.kind) {
    case "study_note":
    case "note":
      dialogTitle = isBn ? "নোট শেয়ার করুন" : "Share note";
      friendlyLine = safeTitle
        ? isBn
          ? `আমি ফোসেন্টিয়ায় তোমার সাথে একটি নোট শেয়ার করেছি: ${safeTitle}`
          : `I shared a note with you on Focentia: ${safeTitle}`
        : isBn
        ? "আমি ফোসেন্টিয়ায় তোমার সাথে একটি নোট শেয়ার করেছি"
        : "I shared a note with you on Focentia";
      break;
    case "app":
      dialogTitle = isBn ? "ফোসেন্টিয়া শেয়ার করুন" : "Share Focentia";
      friendlyLine = isBn
        ? "ফোসেন্টিয়া ব্যবহার করে দেখো — পড়াশোনা ও কাজের দারুণ একটি অ্যাপ"
        : "Try Focentia – a smart study & productivity app";
      break;
    default:
      dialogTitle = isBn ? "লিংক শেয়ার করুন" : "Share link";
      friendlyLine = safeTitle
        ? isBn
          ? `ফোসেন্টিয়া থেকে শেয়ার করা হয়েছে: ${safeTitle}`
          : `Shared from Focentia: ${safeTitle}`
        : isBn
        ? "ফোসেন্টিয়া থেকে একটি লিংক শেয়ার করা হয়েছে"
        : "Shared with you from Focentia";
      break;
  }

  // Strip any accidental URLs from textOnly so the link can never be duplicated
  const textOnly = friendlyLine.replace(/https?:\/\/\S+/gi, "").trim();
  const clipboardText = textOnly ? `${textOnly}\n${cleanUrl}` : cleanUrl;

  return {
    dialogTitle,
    textOnly,
    url: cleanUrl,
    clipboardText,
  };
}

export interface ShareLinkDeps {
  isNative?: boolean;
  nativeShare?: (opts: {
    title?: string;
    text?: string;
    url?: string;
    dialogTitle?: string;
  }) => Promise<unknown>;
  webShare?: (data: ShareData) => Promise<void>;
  canWebShare?: (data: ShareData) => boolean;
  copyToClipboard?: (text: string) => Promise<void>;
}

export async function shareLinkCore(
  options: ShareLinkOptions,
  deps: ShareLinkDeps
): Promise<"shared" | "copied" | "cancelled"> {
  const payload = buildSharePayload(options);
  const isBn = options.lang === "bn";

  // 1. Native Capacitor Share Sheet (Android / iOS)
  if (deps.isNative && deps.nativeShare) {
    try {
      await deps.nativeShare({
        title: payload.dialogTitle,
        text: payload.textOnly,
        url: payload.url,
        dialogTitle: payload.dialogTitle,
      });
      options.onShared?.();
      return "shared";
    } catch (err: unknown) {
      const msg = String((err as { message?: string })?.message || "").toLowerCase();
      if (msg.includes("cancel") || msg.includes("abort") || msg.includes("dismiss")) {
        return "cancelled";
      }
    }
  }

  // 2. Web Share API
  const webShareFn =
    deps.webShare ??
    (typeof navigator !== "undefined" && typeof navigator.share === "function"
      ? (data: ShareData) => navigator.share(data)
      : undefined);

  if (webShareFn) {
    const webData: ShareData = {
      title: payload.dialogTitle,
      text: payload.textOnly,
      url: payload.url,
    };
    const canShare =
      deps.canWebShare ??
      (typeof navigator !== "undefined" && typeof navigator.canShare === "function"
        ? (d: ShareData) => navigator.canShare(d)
        : () => true);

    if (canShare(webData)) {
      try {
        await webShareFn(webData);
        options.onShared?.();
        return "shared";
      } catch (err: unknown) {
        const name = (err as { name?: string })?.name || "";
        const msg = String((err as { message?: string })?.message || "").toLowerCase();
        if (name === "AbortError" || msg.includes("abort") || msg.includes("cancel")) {
          return "cancelled";
        }
      }
    }
  }

  // 3. Clipboard Fallback
  const copyFn =
    deps.copyToClipboard ??
    (typeof navigator !== "undefined" && navigator.clipboard
      ? (text: string) => navigator.clipboard.writeText(text)
      : undefined);

  if (copyFn) {
    await copyFn(payload.clipboardText);
    const copiedMsg = isBn ? "লিংক কপি হয়েছে" : "Link copied";
    options.onCopied?.(copiedMsg);
    return "copied";
  }

  return "cancelled";
}
