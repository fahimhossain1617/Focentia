import { isNativePlatform } from "./backendUrl";
import {
  buildSharePayload,
  shareLinkCore,
  type BuiltSharePayload,
  type ShareLinkDeps,
  type ShareLinkKind,
  type ShareLinkOptions,
} from "./shareLinkCore";

export type { BuiltSharePayload, ShareLinkDeps, ShareLinkKind, ShareLinkOptions };
export { buildSharePayload };

/**
 * Central share helper for ALL shareable Focentia URLs.
 * - Android/Capacitor: passes `text: payload.textOnly` and `url: payload.url` (URL appears ONCE).
 * - Web Share API: passes `text: payload.textOnly` and `url: payload.url` (URL appears ONCE).
 * - Fallback: copies `payload.clipboardText` to clipboard and triggers `onCopied`.
 */
export async function shareLink(
  options: ShareLinkOptions,
  deps?: ShareLinkDeps
): Promise<"shared" | "copied" | "cancelled"> {
  const native = deps?.isNative ?? isNativePlatform();
  return shareLinkCore(options, {
    ...deps,
    isNative: native,
    nativeShare:
      deps?.nativeShare ??
      (native
        ? async (opts) => {
            const { Share } = await import("@capacitor/share");
            return Share.share(opts);
          }
        : undefined),
  });
}
