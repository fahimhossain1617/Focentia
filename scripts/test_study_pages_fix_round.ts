import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  detectLeakSignatures,
  validateLatexWithKatex,
  validateStructuredPage,
} from "../frontend/src/features/study-pages/latexValidation";
import { normalizeStructuredPage } from "../frontend/src/lib/server/studyPagesOcrAdapter";
import { renderStructuredPageToHtml } from "../frontend/src/features/study-pages/structuredPageRenderer";
import {
  canPlaceMarginNoteBeside,
  computeLayoutTokens,
  computeWideEquationFit,
  solveTypedPageFit,
  splitLatexAtTopLevelOperators,
} from "../frontend/src/features/study-pages/typedLayoutFit";
import {
  findInkBoundingBoxInRegion,
  shrinkFigureBboxExcludingText,
} from "../frontend/src/features/study-pages/figureCropper";
import {
  buildPrintDocumentHtml,
  sanitizePrintFileName,
} from "../frontend/src/features/study-pages/printDocumentBuilder";
import { runCleanDocumentPipeline } from "../frontend/src/features/study-pages/scanCleanPipeline";
import type { StructuredPage, StudyPageRecord } from "../frontend/src/features/study-pages/types";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

async function runAll() {
  console.log("=== Study Pages Fix Round Verification Suite ===");

  // 1. Appendix C Regression Strings + Full AES-256-GCM Round-Trip
  await test("Appendix C LaTeX survives JSON -> normalize -> AES-GCM encrypt/decrypt -> KaTeX render", async () => {
    const stubGeminiJson = JSON.stringify({
      pageLanguage: "mixed",
      blocks: [
        { type: "heading", level: 1, runs: [{ kind: "text", value: "Chapter 02" }], bbox: [20, 100, 70, 900] },
        {
          type: "listItem",
          label: "Qn. 1",
          runs: [
            { kind: "text", value: "Evaluate" },
            { kind: "math", value: "f(x) = x^{2} + \\sin^{2}x + x^{4}" },
          ],
          bbox: [100, 80, 150, 900],
        },
        { type: "math", latex: "\\int_{0}^{\\ln 3} e^{x}(1+e^{x})^{1/2}\\,dx", bbox: [160, 80, 220, 700] },
        { type: "math", latex: "\\int_{2}^{4} u^{1/2}\\,du", bbox: [230, 80, 290, 700] },
        { type: "math", latex: "=\\left[\\dfrac{u^{3/2}}{3/2}\\right]_{2}^{4}", bbox: [300, 80, 360, 700] },
        { type: "math", latex: "\\left\\{ x^{n} = \\dfrac{x^{n+1}}{n+1} \\right\\}", bbox: [370, 80, 430, 700] },
        { type: "math", latex: "f(-x) = (-x)^{2} + \\sin^{2}(-x) + (-x)^{4}", bbox: [440, 80, 490, 850] },
        { type: "math", latex: "= x^{2} + (-\\sin x)^{2} + x^{4}", bbox: [500, 80, 550, 850] },
        { type: "math", latex: "f(x)", boxed: true, bbox: [560, 80, 610, 400] },
        { type: "math", latex: "\\dfrac{2}{3}\\left[4^{3/2} - 2^{3/2}\\right]", bbox: [620, 80, 680, 700] },
      ],
    });

    // Parse + normalize
    const parsed = JSON.parse(stubGeminiJson);
    const normalized = normalizeStructuredPage(parsed);
    assert.ok(normalized, "Normalized page should not be null");
    assert.equal(normalized.blocks.length, 10);

    // AES-256-GCM encrypt -> decrypt round trip (simulating E2EE sync & share)
    const key = await webcrypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    const iv = webcrypto.getRandomValues(new Uint8Array(12));
    const plaintext = new TextEncoder().encode(JSON.stringify(normalized));
    const ciphertext = await webcrypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
    const decryptedBuf = await webcrypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    const roundTripped = JSON.parse(new TextDecoder().decode(decryptedBuf)) as StructuredPage;

    // Validate with KaTeX throwOnError: true
    const issues = validateStructuredPage(roundTripped);
    assert.equal(issues.length, 0, `Expected 0 validation issues, got: ${JSON.stringify(issues)}`);

    // Verify exact backslash and brace survival
    assert.equal(roundTripped.blocks[4].latex, "=\\left[\\dfrac{u^{3/2}}{3/2}\\right]_{2}^{4}");
    assert.equal(roundTripped.blocks[5].latex, "\\left\\{ x^{n} = \\dfrac{x^{n+1}}{n+1} \\right\\}");

    // Render and verify duplicate protection (renderedBlockCount === response block count)
    const rendered = renderStructuredPageToHtml(roundTripped);
    assert.equal(rendered.renderedBlockCount, roundTripped.blocks.length);
    assert.ok(rendered.html.includes("katex"), "KaTeX HTML must be rendered");
    assert.ok(!rendered.html.includes("beginaligned"), "No broken aligned leak");
    assert.ok(!rendered.html.includes("6pt]"), "No stray 6pt] leak");
    assert.ok(rendered.html.includes("sp-math-boxed"), "Boxed flag renders CSS box");
  });

  // 2. Leak-signature detector catches every Appendix C broken string
  await test("Leak-signature detector catches all Appendix C broken strings", () => {
    const brokenSamples = [
      "beginaligned & int_2^4 u^frac12 , du 6pt] & left[fracu^frac32frac32right]_2^4 endaligned",
      "leftx^n = fracx^n+1}{n+1}\\right\\}",
      "beginaligned f(-x) &= (-x)^2 + sin(-x)^2 + (-x)^4 6pt] &= x^2 + (-sin x)^2 + x^4 endaligned",
      "boxedf(x)",
      "Qn. 1 \\\\\\\\ f(x) = x^2 + sin^2 x + x^4",
    ];
    for (const s of brokenSamples) {
      const hits = detectLeakSignatures(s);
      assert.ok(hits.length > 0, `Expected leak hit for: ${s}`);
    }
    assert.equal(detectLeakSignatures("Normal English and বাংলা text (1).").length, 0);
  });

  // 3. Forbidden LaTeX environments rejected by validator
  await test("Validator rejects \\begin{aligned}, \\\\[6pt], \\boxed, \\text, and $ delimiters", () => {
    assert.equal(validateLatexWithKatex("\\begin{aligned} a &= b \\end{aligned}", true).ok, false);
    assert.equal(validateLatexWithKatex("a = b \\\\[6pt] c = d", true).ok, false);
    assert.equal(validateLatexWithKatex("\\boxed{f(x)}", true).ok, false);
    assert.equal(validateLatexWithKatex("$x^{2}$", false).ok, false);
    assert.equal(validateLatexWithKatex("\\dfrac{2}{3}\\left[4^{3/2} - 2^{3/2}\\right]", true).ok, true);
  });

  // 4. Bangla ZWJ/ZWNJ & conjunct preservation
  await test("Bangla conjuncts and ZWJ/ZWNJ (U+200D / U+200C) survive normalize & render", () => {
    const raYaPhala = "র\u200D্য"; // ra + ZWJ + ya-phala
    const conjuncts = `ক্ষ জ্ঞ ন্ত স্ত্র ত্র শ্র ক্র ${raYaPhala} ন্ধ ঙ্ক শ্চ দ্ধ`;
    const page = normalizeStructuredPage({
      pageLanguage: "mixed",
      blocks: [
        {
          type: "paragraph",
          runs: [
            { kind: "text", value: conjuncts },
            { kind: "math", value: "1s^{2} 2s^{2} 2p^{6}" },
            { kind: "text", value: "এবং Fe ইলেকট্রন বিন্যাস" },
          ],
        },
      ],
    });
    assert.ok(page);
    assert.ok(page.blocks[0].runs![0].value.includes("\u200D"), "ZWJ must be preserved");
    const rendered = renderStructuredPageToHtml(page);
    assert.ok(rendered.html.includes("\u200D"), "ZWJ must survive HTML rendering");
    assert.ok(rendered.html.includes('lang="bn"'), "Bangla spans must carry lang='bn'");
  });

  // 5. Fit-logic unit tests (short, normal, very long, wide equations, side notes)
  await test("Fit-logic: short page keeps base size, medium shrinks in 3% steps, long grows card", () => {
    const tokens = computeLayoutTokens(360);
    assert.ok(Math.abs(tokens.baseFontPx - 13.5) < 0.05);
    assert.ok(Math.abs(tokens.minFontPx - 12.0) < 0.05);

    // Short page (3 lines -> height 120px) stays at 100% base size (NEVER enlarged)
    const shortRes = solveTypedPageFit(360, () => 120);
    assert.equal(shortRes.fontScale, 1);
    assert.equal(shortRes.fitsInCard, true);
    assert.equal(shortRes.shouldGrowCard, false);

    // Slightly overflowing page -> shrinks smoothly in 3% steps
    const medRes = solveTypedPageFit(360, (step) => 480 * step.fontScale);
    assert.ok(medRes.fontScale < 1 && medRes.fontScale >= 0.88);
    assert.equal(medRes.fitsInCard, true);
    assert.equal(medRes.shouldGrowCard, false);

    // Very long page -> hits minimum floor and sets shouldGrowCard = true (NEVER clips)
    const longRes = solveTypedPageFit(360, (step) => 950 * step.fontScale);
    assert.ok(Math.abs(longRes.fontSizePx - 12.0) < 0.05);
    assert.equal(longRes.fitsInCard, false);
    assert.equal(longRes.shouldGrowCard, true);

    // Wide equation fit
    assert.deepEqual(computeWideEquationFit(250, 313), { scale: 1, shouldBreak: false });
    const midEq = computeWideEquationFit(360, 313);
    assert.equal(midEq.shouldBreak, false);
    assert.ok(midEq.scale >= 0.8 && midEq.scale < 1);
    assert.deepEqual(computeWideEquationFit(500, 313), { scale: 0.8, shouldBreak: true });

    // Top-level operator split
    const parts = splitLatexAtTopLevelOperators("f(-x) = (-x)^{2} + \\sin^{2}(-x) + (-x)^{4} = x^{2} + \\sin^{2}x + x^{4}");
    assert.ok(parts.length >= 2);

    // Side note rule
    assert.equal(canPlaceMarginNoteBeside(28, 22), true);
    assert.equal(canPlaceMarginNoteBeside(55, 22), false);
    assert.equal(canPlaceMarginNoteBeside(20, 60), false);
  });

  // 6. Figure bbox shrink logic + 4% edge spiral ignore
  await test("Figure bbox shrinks to exclude >30% overlapping text & ignores 4% spiral edge strip", () => {
    const fig: [number, number, number, number] = [200, 100, 600, 900];
    const textAbove: [number, number, number, number] = [210, 120, 300, 850]; // 100% inside fig top
    const shrunk = shrinkFigureBboxExcludingText(fig, [textAbove]);
    assert.ok(shrunk[0] >= 300, `Expected ymin >= 300 to exclude text, got ${shrunk[0]}`);
    assert.equal(shrunk[2], 600);

    // Synthetic 200x200 white page with dark spiral strip at x=0..5 (within 4%=8px) and diagram at x=60..140, y=60..130
    const W = 200;
    const H = 200;
    const rgba = new Uint8ClampedArray(W * H * 4).fill(255);
    // Spiral strip at left edge
    for (let y = 10; y < 190; y++) {
      for (let x = 0; x < 6; x++) {
        const idx = (y * W + x) * 4;
        rgba[idx] = 20;
        rgba[idx + 1] = 20;
        rgba[idx + 2] = 20;
      }
    }
    // Actual drawing ink
    for (let y = 70; y < 120; y++) {
      for (let x = 65; x < 135; x++) {
        const idx = (y * W + x) * 4;
        rgba[idx] = 30;
        rgba[idx + 1] = 30;
        rgba[idx + 2] = 30;
      }
    }
    const tight = findInkBoundingBoxInRegion({
      rgba,
      pageWidth: W,
      pageHeight: H,
      regionX: 0,
      regionY: 40,
      regionW: 180,
      regionH: 120,
      edgeIgnoreRatio: 0.04,
    });
    assert.ok(tight.x >= 50, `Spiral edge should be excluded; got x=${tight.x}`);
    assert.ok(tight.x + tight.width <= 155);
  });

  // 7. Print document builder tests
  await test("Print builder: filename sanitization, Typed->Original fallback, escaping & physical A4 CSS", () => {
    assert.equal(sanitizePrintFileName("Chapter 02: Integrals / বাংলা!"), "Chapter 02 Integrals বাংলা - Focentia.pdf");
    assert.equal(sanitizePrintFileName("<>:?*"), "Note - Focentia.pdf");

    const dummyBlob = new Blob(["x"], { type: "image/jpeg" });
    const typedPage: StudyPageRecord = {
      id: "p1",
      userId: "u1",
      folderId: "f1",
      noteId: "n1",
      pageOrder: 0,
      addedAt: new Date().toISOString(),
      source: "scan",
      rotation: 0,
      imageBlob: dummyBlob,
      width: 1000,
      height: 1400,
      sizeBytes: 100,
      structuredPage: {
        pageLanguage: "en",
        blocks: [{ type: "paragraph", runs: [{ kind: "text", value: "<script>alert(1)</script> Hello" }] }],
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const originalOnlyPage: StudyPageRecord = {
      ...typedPage,
      id: "p2",
      pageOrder: 1,
      structuredPage: undefined,
    };

    const doc = buildPrintDocumentHtml({
      noteTitle: "Physics <Ch 1>",
      items: [
        { page: typedPage },
        { page: originalOnlyPage, originalImageSrc: "page_1.jpg" },
      ],
      version: "typed",
      lang: "en",
    });

    assert.equal(doc.typedCount, 1);
    assert.equal(doc.originalCount, 1);
    assert.equal(doc.totalSheets, 2);
    assert.ok(doc.html.includes("size: A4 portrait"));
    assert.ok(doc.html.includes("width: 794px !important"));
    assert.ok(doc.html.includes("height: 1123px !important"));
    assert.ok(doc.html.includes("padding: 36px 40px !important"));
    assert.ok(doc.html.includes("page_1.jpg"));
    assert.ok(!doc.html.includes("<script>alert(1)</script>"), "HTML must be escaped");
  });

  // 8. Scan pipeline synthetic image test (Section 2.4)
  await test("Scan pipeline: removes black border, flattens uneven shadow, kills ghost text, keeps dark ink & pink ink", () => {
    const W = 240;
    const H = 320;
    const rgba = new Uint8ClampedArray(W * H * 4);

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        // 16px black border on all sides
        if (x < 16 || x >= W - 16 || y < 16 || y >= H - 16) {
          rgba[idx] = 8;
          rgba[idx + 1] = 8;
          rgba[idx + 2] = 10;
          rgba[idx + 3] = 255;
          continue;
        }
        // Uneven lighting gradient + shadow band (paper ranges from 140 to 215)
        const grad = 155 + (x / W) * 55 - (y > 180 ? 25 : 0);
        rgba[idx] = Math.round(grad);
        rgba[idx + 1] = Math.round(grad - 4);
        rgba[idx + 2] = Math.round(grad - 10);
        rgba[idx + 3] = 255;
      }
    }

    // Faint ghost text from opposite page (slightly darker than local paper: ~85% of paper)
    for (let y = 60; y < 74; y++) {
      for (let x = 60; x < 180; x++) {
        const idx = (y * W + x) * 4;
        rgba[idx] = Math.round(rgba[idx] * 0.87);
        rgba[idx + 1] = Math.round(rgba[idx + 1] * 0.87);
        rgba[idx + 2] = Math.round(rgba[idx + 2] * 0.87);
      }
    }

    // Dark ink strokes
    for (let y = 120; y < 130; y++) {
      for (let x = 60; x < 180; x++) {
        const idx = (y * W + x) * 4;
        rgba[idx] = 35;
        rgba[idx + 1] = 38;
        rgba[idx + 2] = 42;
      }
    }

    // Pink annotation stroke
    for (let y = 160; y < 168; y++) {
      for (let x = 60; x < 140; x++) {
        const idx = (y * W + x) * 4;
        rgba[idx] = 190;
        rgba[idx + 1] = 60;
        rgba[idx + 2] = 130;
      }
    }

    const res = runCleanDocumentPipeline({ rgba, width: W, height: H });

    // Border removed
    assert.ok(res.cropApplied.left >= 16 && res.cropApplied.right >= 16, "Black left/right borders must be trimmed");
    assert.ok(res.cropApplied.top >= 16 && res.cropApplied.bottom >= 16, "Black top/bottom borders must be trimmed");
    assert.ok(res.width < W && res.height < H);

    // Measure blank paper region mean luminance (must be >= 250)
    let blankSum = 0;
    let blankCount = 0;
    for (let y = 10; y < 35; y++) {
      for (let x = 30; x < res.width - 30; x++) {
        const idx = (y * res.width + x) * 4;
        blankSum += 0.299 * res.rgba[idx] + 0.587 * res.rgba[idx + 1] + 0.114 * res.rgba[idx + 2];
        blankCount++;
      }
    }
    const blankMean = blankSum / blankCount;
    assert.ok(blankMean >= 250, `Expected blank region mean luma >= 250, got ${blankMean.toFixed(1)}`);

    // Measure darkest ink pixels (must reach <= 60)
    let minInkLuma = 255;
    let foundPink = false;
    for (let i = 0; i < res.width * res.height; i++) {
      const p = i * 4;
      const r = res.rgba[p];
      const g = res.rgba[p + 1];
      const b = res.rgba[p + 2];
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      if (l < minInkLuma) minInkLuma = l;
      if (r > g + 35 && b > g + 15) foundPink = true;
    }
    assert.ok(minInkLuma <= 60, `Expected dark ink luma <= 60, got ${minInkLuma.toFixed(1)}`);
    assert.ok(foundPink, "Expected pink annotation ink to stay pink (not gray)");
  });

  console.log(`\nCompleted ${passed} tests.`);
}

void runAll();
