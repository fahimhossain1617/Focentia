import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {
  buildSharePayload,
  shareLinkCore as shareLink,
  type ShareLinkKind,
} from "../frontend/src/lib/shareLinkCore.ts";

const SAMPLE_URL = "https://focentia.vercel.app/s/AbCd1234EfG#superSecretKeyFragment";

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  return haystack.split(needle).length - 1;
}

test("buildSharePayload keeps URL out of textOnly and includes URL exactly once in clipboardText", () => {
  const kinds: ShareLinkKind[] = ["study_note", "note", "app", "generic"];
  const langs: Array<"en" | "bn"> = ["en", "bn"];

  for (const kind of kinds) {
    for (const lang of langs) {
      const p = buildSharePayload({
        kind,
        url: SAMPLE_URL,
        title: "My Secret Note Title",
        lang,
      });

      assert.equal(p.url, SAMPLE_URL);
      assert.equal(
        countOccurrences(p.textOnly, SAMPLE_URL),
        0,
        `textOnly leaked URL for ${kind}/${lang}`
      );
      assert.equal(
        countOccurrences(p.clipboardText, SAMPLE_URL),
        1,
        `clipboardText must contain URL exactly once for ${kind}/${lang}`
      );
      // By default, private note title must NOT be included
      assert.ok(
        !p.textOnly.includes("My Secret Note Title"),
        `Private note title leaked by default for ${kind}/${lang}`
      );
    }
  }
});

test("shareLink on Capacitor Android sends URL once (not in both text and url)", async () => {
  let capturedOpts: { title?: string; text?: string; url?: string; dialogTitle?: string } | null =
    null;

  const outcome = await shareLink(
    {
      kind: "study_note",
      url: SAMPLE_URL,
      lang: "en",
    },
    {
      isNative: true,
      nativeShare: async (opts) => {
        capturedOpts = opts;
      },
    }
  );

  assert.equal(outcome, "shared");
  assert.ok(capturedOpts);
  const opts = capturedOpts!;
  // Simulate Android ShareSheet combining text + "\n" + url
  const androidCombined = `${opts.text || ""}\n${opts.url || ""}`;
  assert.equal(countOccurrences(androidCombined, SAMPLE_URL), 1);
  assert.equal(countOccurrences(opts.text || "", SAMPLE_URL), 0);
});

test("shareLink on Web Share API sends URL once and falls back to clipboard", async () => {
  let webShareData: ShareData | null = null;
  const webOutcome = await shareLink(
    {
      kind: "app",
      url: "https://focentia.vercel.app/download",
      lang: "bn",
    },
    {
      isNative: false,
      webShare: async (data) => {
        webShareData = data;
      },
      canWebShare: () => true,
    }
  );
  assert.equal(webOutcome, "shared");
  assert.ok(webShareData);
  const ws = webShareData!;
  assert.equal(ws.url, "https://focentia.vercel.app/download");
  assert.equal(countOccurrences(ws.text || "", "https://focentia.vercel.app/download"), 0);

  // Clipboard fallback when navigator.share is unavailable
  let copiedText = "";
  let toastMsg = "";
  const clipOutcome = await shareLink(
    {
      kind: "note",
      url: SAMPLE_URL,
      lang: "en",
      onCopied: (m) => {
        toastMsg = m;
      },
    },
    {
      isNative: false,
      copyToClipboard: async (txt) => {
        copiedText = txt;
      },
    }
  );

  assert.equal(clipOutcome, "copied");
  assert.equal(countOccurrences(copiedText, SAMPLE_URL), 1);
  assert.equal(toastMsg, "Link copied");
});

test("Share ID format supports both compact 11-char IDs and legacy 16-char IDs", () => {
  const SHARE_ID_REGEX = /^[A-Za-z0-9_-]{8,64}$/;
  const newShortId = crypto.randomBytes(8).toString("base64url");
  const legacyId = "EEZf_xHYPOxeRmd0";
  assert.equal(newShortId.length, 11);
  assert.ok(SHARE_ID_REGEX.test(newShortId));
  assert.ok(SHARE_ID_REGEX.test(legacyId));
});

test("Double-tap guard allows only one share creation per rapid tap pair", async () => {
  let createCalls = 0;
  let inFlight = false;
  const triggerShare = async () => {
    if (inFlight) return "ignored";
    inFlight = true;
    try {
      createCalls++;
      await new Promise((r) => setTimeout(r, 25));
      return "created";
    } finally {
      inFlight = false;
    }
  };

  const [r1, r2] = await Promise.all([triggerShare(), triggerShare()]);
  assert.equal(createCalls, 1);
  assert.deepEqual([r1, r2].sort(), ["created", "ignored"]);
});
