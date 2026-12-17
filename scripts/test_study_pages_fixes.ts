import assert from "node:assert/strict";
import test from "node:test";
import {
  computeBackoffDelayMs,
  isRetryableOcrStatus,
  resolveOcrCandidates,
} from "../frontend/src/lib/server/studyPagesOcrAdapter.ts";
import {
  buildFriendlyOcrError,
  computeClientRetryDelayMs,
  fetchJsonWithSilentRetry,
  isClientRetryableError,
} from "../frontend/src/features/study-pages/studyPagesOcrRetry.ts";
import {
  refineDiagramCropBox,
  type GrayscaleImage,
} from "../frontend/src/features/study-pages/diagramCropRefiner.ts";
import {
  computeAdaptiveFontScale,
  MAX_TYPED_FONT_SCALE,
  MIN_TYPED_FONT_SCALE,
} from "../frontend/src/features/study-pages/typedFontFit.ts";
import {
  clearVersionOverrideForPage,
  resolveVersionToggleState,
} from "../frontend/src/features/study-pages/versionToggleState.ts";

// ── Helpers to paint synthetic grayscale notebook pages ──────────────────────
function createBlankPage(width: number, height: number, bg = 248): GrayscaleImage {
  const luma = new Uint8Array(width * height);
  luma.fill(bg);
  return { width, height, luma };
}

function drawRect(
  img: GrayscaleImage,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  val = 30
) {
  for (let y = Math.max(0, y0); y <= Math.min(img.height - 1, y1); y++) {
    for (let x = Math.max(0, x0); x <= Math.min(img.width - 1, x1); x++) {
      img.luma[y * img.width + x] = val;
    }
  }
}

function drawLine(
  img: GrayscaleImage,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness = 1,
  val = 35
) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / steps);
    const y = Math.round(y0 + ((y1 - y0) * i) / steps);
    drawRect(img, x, y, x + thickness - 1, y + thickness - 1, val);
  }
}

function drawSpiralBindingLeft(img: GrayscaleImage, stripWidthPx: number) {
  // Periodic dark spiral holes + rings down the left edge
  for (let y = 20; y < img.height - 20; y += 22) {
    drawRect(img, 2, y, stripWidthPx - 2, y + 8, 25);
  }
}

function drawProseTextLine(img: GrayscaleImage, y: number, xStart: number, xEnd: number) {
  // Small disconnected word glyphs (height ~10px, width ~14px)
  for (let x = xStart; x < xEnd; x += 22) {
    drawRect(img, x, y, x + 12, y + 9, 40);
  }
}

// ── TASK 2: OCR provider resolution, fallback, retry & friendly error tests ──
test("Task 2: resolveOcrCandidates orders OCR_API_KEY primary + GEMINI_API_KEY fallback", () => {
  const both = resolveOcrCandidates({
    OCR_API_KEY: "AIzaPrimaryKey",
    OCR_MODEL: "gemini-2.5-flash",
    GEMINI_API_KEY: "AIzaFallbackKey",
    GEMINI_MODEL: "gemini-2.5-flash",
  });
  assert.equal(both.length, 2);
  assert.equal(both[0].source, "primary_ocr");
  assert.equal(both[0].apiKey, "AIzaPrimaryKey");
  assert.equal(both[1].source, "gemini_fallback");
  assert.equal(both[1].apiKey, "AIzaFallbackKey");

  // Missing OCR_API_KEY automatically falls back to GEMINI_API_KEY
  const fallbackOnly = resolveOcrCandidates({
    GEMINI_API_KEY: "AIzaOnlyGemini",
  });
  assert.equal(fallbackOnly.length, 1);
  assert.equal(fallbackOnly[0].source, "gemini_fallback");
  assert.equal(fallbackOnly[0].provider, "gemini");

  // Deduplicates when OCR_API_KEY and GEMINI_API_KEY are identical
  const dedup = resolveOcrCandidates({
    OCR_API_KEY: "AIzaSame",
    GEMINI_API_KEY: "AIzaSame",
  });
  assert.equal(dedup.length, 1);

  // Neither key present returns empty list
  assert.equal(resolveOcrCandidates({}).length, 0);
});

test("Task 2: retry classification & exponential backoff with jitter", () => {
  assert.equal(isRetryableOcrStatus(429), true);
  assert.equal(isRetryableOcrStatus(500), true);
  assert.equal(isRetryableOcrStatus(502), true);
  assert.equal(isRetryableOcrStatus(503), true);
  assert.equal(isRetryableOcrStatus(504), true);
  assert.equal(isRetryableOcrStatus(0), true);

  assert.equal(isRetryableOcrStatus(400), false);
  assert.equal(isRetryableOcrStatus(401), false);
  assert.equal(isRetryableOcrStatus(403), false);
  assert.equal(isRetryableOcrStatus(413), false);

  const d1 = computeBackoffDelayMs(1, 600, 4000, () => 0.5);
  const d2 = computeBackoffDelayMs(2, 600, 4000, () => 0.5);
  const d3 = computeBackoffDelayMs(3, 600, 4000, () => 0.5);
  assert.equal(d1, 600);
  assert.equal(d2, 1200);
  assert.equal(d3, 2400);

  assert.equal(isClientRetryableError(503, "HIGH_DEMAND"), true);
  assert.equal(isClientRetryableError(429, "RATE_LIMITED"), true);
  assert.equal(isClientRetryableError(400, "INVALID_IMAGE"), false);
  assert.equal(isClientRetryableError(413, "IMAGE_TOO_LARGE"), false);
  assert.equal(isClientRetryableError(503, "OCR_NOT_CONFIGURED"), false);
  assert.ok(computeClientRetryDelayMs(1, () => 0.5) >= 600);
});

test("Task 2: client silent retry recovers from transient 503/429 and never leaks env var names", async () => {
  let calls = 0;
  const mockFetch = (async () => {
    calls++;
    if (calls < 3) {
      return new Response(JSON.stringify({ code: "HIGH_DEMAND", error: "Busy" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ blocks: [{ id: "1", type: "paragraph", text: "OK" }], text: "OK" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as unknown as typeof fetch;

  const res = await fetchJsonWithSilentRetry<{ text: string }>(
    "/api/study-pages/ocr",
    { mode: "ocr" },
    "en",
    {
      fetchImpl: mockFetch,
      sleepImpl: async () => {},
    }
  );
  assert.equal(calls, 3);
  assert.equal(res.text, "OK");

  // Non-retryable 400 fails immediately without retrying
  let badCalls = 0;
  const badFetch = (async () => {
    badCalls++;
    return new Response(JSON.stringify({ code: "INVALID_IMAGE" }), { status: 400 });
  }) as unknown as typeof fetch;

  await assert.rejects(
    () =>
      fetchJsonWithSilentRetry("/api/study-pages/ocr", {}, "en", {
        fetchImpl: badFetch,
        sleepImpl: async () => {},
      }),
    (err: unknown) => {
      const e = err as { status: number; message: string };
      assert.equal(e.status, 400);
      assert.ok(!e.message.includes("OCR_API_KEY"));
      return true;
    }
  );
  assert.equal(badCalls, 1);

  // Friendly error strings must NEVER contain env var names in English or Bangla
  for (const lang of ["en", "bn"] as const) {
    for (const [status, code] of [
      [503, "OCR_NOT_CONFIGURED"],
      [503, "HIGH_DEMAND"],
      [429, "RATE_LIMITED"],
      [500, "OCR_ERROR"],
      [504, "OCR_TIMEOUT"],
      [0, "NETWORK_ERROR"],
    ] as const) {
      const msg = buildFriendlyOcrError(status, code, lang);
      assert.ok(!msg.includes("OCR_API_KEY"), `Leaked OCR_API_KEY in ${lang}/${code}: ${msg}`);
      assert.ok(!msg.includes("GEMINI_API_KEY"), `Leaked GEMINI_API_KEY in ${lang}/${code}: ${msg}`);
    }
  }
});

// ── TASK 3: Diagram crop refiner tests with synthetic pages ──────────────────
test("Task 3: Division of straight line AB (100 mm) figure — keeps full figure, drops spiral holes & top prose text", () => {
  const W = 400;
  const H = 560;
  const img = createBlankPage(W, H);

  // Left spiral-binding strip (x = 0..24)
  drawSpiralBindingLeft(img, 24);

  // Neighbouring handwritten prose lines above diagram (y = 140..178)
  drawProseTextLine(img, 140, 60, 320);
  drawProseTextLine(img, 165, 60, 310);

  // Clear horizontal whitespace gap (y = 175..229), then the geometric figure (y = 230..340, x = 110..330)
  // Horizontal line AB + slanted ray AX at 30 deg + parallel division lines + labels A, B, P1..P4, A1..A5
  drawLine(img, 120, 240, 320, 240, 2); // AB
  drawLine(img, 120, 240, 240, 330, 2); // AX
  for (let i = 1; i <= 5; i++) {
    const px = Math.round(120 + (200 * i) / 5);
    const ax = Math.round(120 + (120 * i) / 5);
    const ay = Math.round(240 + (90 * i) / 5);
    drawLine(img, ax, ay, px, 240, 2);
  }
  // Endpoint labels "A" at x=106..114 and "B" at x=326..334
  drawRect(img, 106, 236, 114, 246, 30);
  drawRect(img, 326, 236, 334, 246, 30);

  // Simulate a bad AI box that includes spiral holes & top prose text AND clips right side & bottom of figure
  const badAiBox = {
    x: 0.01,
    y: 0.24,
    width: 0.72, // ends at x=292, clipping B at x=334!
    height: 0.30, // ends at y=302, clipping A5 at y=330!
  };

  const refined = refineDiagramCropBox(img, badAiBox);
  const rx0 = refined.x * W;
  const ry0 = refined.y * H;
  const rx1 = (refined.x + refined.width) * W;
  const ry1 = (refined.y + refined.height) * H;

  // Must exclude left spiral binding strip (x <= 24)
  assert.ok(rx0 > 24, `Expected spiral strip excluded (rx0=${rx0.toFixed(1)} > 24)`);
  // Must exclude top prose text lines (y <= 174)
  assert.ok(ry0 > 180, `Expected top prose text excluded (ry0=${ry0.toFixed(1)} > 180)`);
  // Must contain 100% of the figure including A (x=106), B (x=334), top (y=236), and bottom A5 (y=330)
  assert.ok(rx0 <= 106, `Clipped left label A (rx0=${rx0.toFixed(1)} <= 106)`);
  assert.ok(rx1 >= 334, `Clipped right label B (rx1=${rx1.toFixed(1)} >= 334)`);
  assert.ok(ry0 <= 236, `Clipped top of figure (ry0=${ry0.toFixed(1)} <= 236)`);
  assert.ok(ry1 >= 330, `Clipped bottom of figure (ry1=${ry1.toFixed(1)} >= 330)`);
});

test("Task 3: Thin-line figure near right page edge expands to include all ink", () => {
  const W = 400;
  const H = 560;
  const img = createBlankPage(W, H);

  // Thin 1px box/triangle near right edge (x = 260..388, y = 200..300)
  drawLine(img, 260, 200, 388, 200, 1, 60);
  drawLine(img, 388, 200, 388, 300, 1, 60);
  drawLine(img, 388, 300, 260, 200, 1, 60);

  // AI box slightly clips right edge
  const refined = refineDiagramCropBox(img, {
    x: 0.64,
    y: 0.35,
    width: 0.28, // ends at 368, clipping x=388
    height: 0.19,
  });

  const rx0 = refined.x * W;
  const rx1 = (refined.x + refined.width) * W;
  const ry0 = refined.y * H;
  const ry1 = (refined.y + refined.height) * H;

  assert.ok(rx0 <= 260, `Left edge clipped: ${rx0}`);
  assert.ok(rx1 >= 388, `Right edge clipped: ${rx1}`);
  assert.ok(ry0 <= 200, `Top edge clipped: ${ry0}`);
  assert.ok(ry1 >= 300, `Bottom edge clipped: ${ry1}`);
});

test("Task 3: Figure close to prose text below trims stray bottom text line", () => {
  const W = 400;
  const H = 560;
  const img = createBlankPage(W, H);

  // Diagram at y = 120..220, x = 80..320
  drawLine(img, 80, 120, 320, 120, 2);
  drawLine(img, 80, 220, 320, 220, 2);
  drawLine(img, 80, 120, 80, 220, 2);
  drawLine(img, 320, 120, 320, 220, 2);
  drawLine(img, 80, 120, 320, 220, 2);

  // Prose text line below after whitespace gap (y = 265..274)
  drawProseTextLine(img, 265, 50, 340);

  const refined = refineDiagramCropBox(img, {
    x: 0.18,
    y: 0.21,
    width: 0.65,
    height: 0.30, // extends down to y=285, overlapping text line
  });

  const ry1 = (refined.y + refined.height) * H;
  assert.ok(ry1 >= 220, `Clipped bottom of figure: ${ry1}`);
  assert.ok(ry1 < 265, `Included stray bottom prose text: ${ry1}`);
});

// ── TASK 4: Adaptive font-size binary-search fitting tests ───────────────────
test("Task 4: Adaptive font-size fitter handles short, medium, and very long pages", () => {
  const targetHeight = 1035;

  // Short page: height grows ~quadratically with scale, still fits at MAX_TYPED_FONT_SCALE
  const shortFit = computeAdaptiveFontScale({
    targetHeight,
    measureHeight: (s) => Math.round(350 * s * s),
  });
  assert.equal(shortFit.fontScale, MAX_TYPED_FONT_SCALE);
  assert.equal(shortFit.overflowsAtMin, false);

  // Medium page: overflows at maxScale (1.38 -> 1428), fits at minScale (0.85 -> 542)
  const mediumFit = computeAdaptiveFontScale({
    targetHeight,
    measureHeight: (s) => Math.round(750 * s * s),
  });
  assert.equal(mediumFit.overflowsAtMin, false);
  assert.ok(mediumFit.fontScale > MIN_TYPED_FONT_SCALE && mediumFit.fontScale < MAX_TYPED_FONT_SCALE);
  assert.ok(mediumFit.measuredHeight <= targetHeight);

  // Very long page: overflows even at minScale -> clamps at MIN_TYPED_FONT_SCALE and sets overflowsAtMin = true
  const longFit = computeAdaptiveFontScale({
    targetHeight,
    measureHeight: (s) => Math.round(2200 * s * s),
  });
  assert.equal(longFit.fontScale, MIN_TYPED_FONT_SCALE);
  assert.equal(longFit.overflowsAtMin, true);
});

// ── TASK 6: Undo/Redo version toggle state tests ─────────────────────────────
test("Task 6: Undo/Redo version toggle state transitions cleanly", () => {
  // Hidden when no typed version exists
  const noTyped = resolveVersionToggleState({
    hasTyped: false,
    isConverting: false,
    lang: "en",
  });
  assert.equal(noTyped.visible, false);

  // Hidden while converting
  const converting = resolveVersionToggleState({
    hasTyped: true,
    isConverting: true,
    persistedVersion: "typed",
    lang: "en",
  });
  assert.equal(converting.visible, false);

  // Default typed -> shows Undo icon, nextVersion = original
  const typedState = resolveVersionToggleState({
    hasTyped: true,
    isConverting: false,
    persistedVersion: "typed",
    lang: "en",
  });
  assert.equal(typedState.visible, true);
  assert.equal(typedState.activeVersion, "typed");
  assert.equal(typedState.icon, "undo");
  assert.equal(typedState.nextVersion, "original");

  // After tapping Undo -> shows Redo icon, nextVersion = typed
  const originalState = resolveVersionToggleState({
    hasTyped: true,
    isConverting: false,
    persistedVersion: "typed",
    overrideVersion: "original",
    lang: "bn",
  });
  assert.equal(originalState.visible, true);
  assert.equal(originalState.activeVersion, "original");
  assert.equal(originalState.icon, "redo");
  assert.equal(originalState.nextVersion, "typed");
  assert.ok(originalState.label.length > 0);

  // Persisted original choice remembered when returning to page
  const rememberedOriginal = resolveVersionToggleState({
    hasTyped: true,
    isConverting: false,
    persistedVersion: "original",
    lang: "en",
  });
  assert.equal(rememberedOriginal.activeVersion, "original");
  assert.equal(rememberedOriginal.icon, "redo");

  // Clearing override on new Typed generation / edit save resets to newest Typed version
  const cleared = clearVersionOverrideForPage({ page_1: "original", page_2: "original" }, "page_1");
  assert.equal(cleared.page_1, undefined);
  assert.equal(cleared.page_2, "original");
});
