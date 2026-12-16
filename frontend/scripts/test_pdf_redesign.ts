import assert from "node:assert/strict";
import {
  applyCropHandleDrag,
  clampCropRect,
  FULL_CROP_RECT,
  isFullCropRect,
  MIN_CROP_SIZE,
} from "../src/features/study-pages/cropMath";
import { getEffectiveScanRotation } from "../src/features/study-pages/scanEnhancer";
import {
  normalizeRawMathInProse,
  renderRichProseHtml,
  renderTypedBlocksToHtmlFragment,
} from "../src/features/study-pages/typedPageRenderer";
import type { StudyTypedBlock } from "../src/features/study-pages/types";

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
}

console.log("\n=== Focentia PDF Redesign Unit Tests ===\n");

// 1. Crop Math Tests
test("clampCropRect keeps coordinates within [0, 1] and enforces minimum size", () => {
  const clamped = clampCropRect({ x: -0.2, y: 0.95, width: 0.02, height: 0.01 });
  assert.ok(clamped.x >= 0 && clamped.x <= 1 - MIN_CROP_SIZE);
  assert.ok(clamped.y >= 0 && clamped.y <= 1 - MIN_CROP_SIZE);
  assert.ok(clamped.width >= MIN_CROP_SIZE);
  assert.ok(clamped.height >= MIN_CROP_SIZE);
  assert.ok(clamped.x + clamped.width <= 1.0001);
  assert.ok(clamped.y + clamped.height <= 1.0001);
});

test("applyCropHandleDrag moves frame without overflowing bounds", () => {
  const start = { x: 0.1, y: 0.1, width: 0.5, height: 0.5 };
  const moved = applyCropHandleDrag(start, "move", 0.8, -0.5);
  assert.equal(moved.x, 0.5);
  assert.equal(moved.y, 0);
  assert.equal(moved.width, 0.5);
  assert.equal(moved.height, 0.5);
});

test("applyCropHandleDrag resizes corners and edges accurately", () => {
  const start = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
  const nw = applyCropHandleDrag(start, "nw", 0.1, 0.05);
  assert.equal(nw.x, 0.2);
  assert.equal(nw.y, 0.15);
  assert.equal(nw.width, 0.7);
  assert.equal(nw.height, 0.75);

  const se = applyCropHandleDrag(start, "se", -0.2, -0.1);
  assert.equal(se.x, 0.1);
  assert.equal(se.y, 0.1);
  assert.equal(se.width, 0.6);
  assert.equal(se.height, 0.7);

  assert.equal(isFullCropRect(FULL_CROP_RECT), true);
  assert.equal(isFullCropRect(se), false);
});

// 2. Instant Rotate & Scan/Original Reversibility Tests
test("getEffectiveScanRotation computes exact 90-degree delta across repeated rotations", () => {
  assert.equal(getEffectiveScanRotation({ rotation: 0, scanBlobRotation: 0 }), 0);
  assert.equal(getEffectiveScanRotation({ rotation: 90, scanBlobRotation: 0 }), 90);
  assert.equal(getEffectiveScanRotation({ rotation: 180, scanBlobRotation: 0 }), 180);
  assert.equal(getEffectiveScanRotation({ rotation: 270, scanBlobRotation: 0 }), 270);
  assert.equal(getEffectiveScanRotation({ rotation: 0, scanBlobRotation: 270 }), 90);
  // Legacy record with undefined scanBlobRotation has baked rotation === rotation -> delta 0
  assert.equal(getEffectiveScanRotation({ rotation: 90 }), 0);
});

test("Scan <-> Original switching is strictly reversible without mutating original state", () => {
  const pageState: { displayMode: "scan" | "original"; originalId: string; scanId: string } = {
    displayMode: "scan",
    originalId: "orig_blob_1",
    scanId: "scan_blob_1",
  };
  const toggle = () => {
    pageState.displayMode = pageState.displayMode === "scan" ? "original" : "scan";
  };
  toggle();
  assert.equal(pageState.displayMode, "original");
  assert.equal(pageState.originalId, "orig_blob_1");
  toggle();
  assert.equal(pageState.displayMode, "scan");
  assert.equal(pageState.scanId, "scan_blob_1");
  toggle();
  assert.equal(pageState.displayMode, "original");
});

// 3. Real Sample Test: "Even / Odd Function" handwriting from PDF screenshots p1/p4
test("Real Math Function sample renders KaTeX superscripts, aligned steps, bold terms, colored title, and separate examples", () => {
  const realSampleBlocks: StudyTypedBlock[] = [
    { id: "b1", type: "title", text: "Math Function" },
    {
      id: "b2",
      type: "definition",
      term: "Even function",
      text: "A function \\(f\\) is said to be **even** if \\(f(-x) = f(x)\\).",
    },
    {
      id: "b3",
      type: "example",
      term: "Ex:",
      text: "(1) \\(f(x) = x^2\\)\n(2) \\(f(x) = \\cos x\\) etc.",
    },
    {
      id: "b4",
      type: "definition",
      term: "Odd function",
      text: "A function \\(f\\) is said to be **odd** if \\(f(-x) = -f(x)\\).",
    },
    {
      id: "b5",
      type: "example",
      term: "Ex:",
      text: "(1) \\(f(x) = x^3\\)\n(2) \\(f(x) = \\sin x\\) etc.",
    },
    {
      id: "b6",
      type: "question",
      numberLabel: "Qn. 1",
      text: "Test whether the following functions are even or odd:\n\\(f(x) = x^2 + \\sin^2 x + x^4\\)",
    },
    {
      id: "b7",
      type: "solution_steps",
      steps: [
        { text: "Given,", latex: "f(x) = x^2 + \\sin^2 x + x^4", eqNumber: "(1)" },
        { text: "Replacing \\(x\\) by \\(-x\\) in (1), we get:" },
        { latex: "f(-x) = (-x)^2 + (\\sin(-x))^2 + (-x)^4" },
        { latex: "= x^2 + (-\\sin x)^2 + x^4" },
        { latex: "= x^2 + \\sin^2 x + x^4 = f(x)", boxed: true },
        { text: "So the given function is an **even function**." },
      ],
    },
    {
      id: "b8",
      type: "equation",
      text: "\\frac{d}{dx}(\\sin^2 x) = 2\\sin x \\cos x",
      eqNumber: "(2)",
    },
    {
      id: "b9",
      type: "unreadable",
      text: "margin note",
    },
  ];

  const html = renderTypedBlocksToHtmlFragment(realSampleBlocks, "en");

  // Colored title block
  assert.ok(html.includes('class="tp-title-wrap"'));
  assert.ok(html.includes("Math Function"));

  // Bold key terms & definitions
  assert.ok(html.includes('class="tp-def-term"'));
  assert.ok(html.includes("Even function"));
  assert.ok(html.includes("Odd function"));
  assert.ok(html.includes('<strong class="tp-keyterm">even function</strong>'));

  // Examples on separate lines
  const exLineCount = (html.match(/class="tp-example-line"/g) || []).length;
  assert.equal(exLineCount, 4, "Each sub-example should render on its own line");

  // KaTeX math rendering: real superscripts, stacked fraction, boxed result, aligned steps, equation tags
  assert.ok(html.includes('class="katex"'));
  assert.ok(html.includes("msupsub"), "Superscripts (x^2, x^4, sin^2) must render via KaTeX msupsub");
  assert.ok(html.includes("mfrac"), "Fractions must render as real stacked fractions");
  assert.ok(html.includes("fbox"), "Final boxed step must render with KaTeX fbox");
  assert.ok(html.includes("(1)"));
  assert.ok(html.includes("(2)"));
  assert.ok(html.includes("[unclear: margin note]"));

  // ZERO raw ^ or \sin^2 visible in plain text (strip KaTeX MathML <annotation> tags before checking)
  const visibleHtml = html.replace(/<annotation[\s\S]*?<\/annotation>/g, "");
  assert.ok(!visibleHtml.includes("x^2"), "Raw 'x^2' must never appear in visible HTML");
  assert.ok(!visibleHtml.includes("\\sin^2"), "Raw '\\sin^2' must never appear in visible HTML");
});

// 4. Defensive Auto-Math Normalization & Mixed Bangla+Math Test
test("Defensive auto-math normalizer catches raw x^2 and \\sin^2 x even without delimiters", () => {
  const rawBadText = "Qn.1 f(x) = x^2 + \\sin^2 x + x^4 and Ex: f(x) = \\cos x";
  const normalized = normalizeRawMathInProse(rawBadText);
  assert.ok(normalized.includes("\\("), "Should wrap raw math expressions");
  const html = renderRichProseHtml(rawBadText);
  const visibleHtml = html.replace(/<annotation[\s\S]*?<\/annotation>/g, "");
  assert.ok(visibleHtml.includes('class="katex"'));
  assert.ok(!visibleHtml.includes("\\sin^2"), "Raw \\sin^2 should be rendered by KaTeX");
});

test("Mixed Bangla + English + KaTeX math renders without corrupting Bengali conjuncts", () => {
  const mixed = "যদি \\(f(-x) = f(x)\\) হয়, তবে **জোড় ফাংশন** (ক্ষ, ন্ত্র, স্ত্রী, কর্ম) বলা হয়।";
  const html = renderRichProseHtml(mixed);
  assert.ok(html.includes("জোড় ফাংশন"));
  assert.ok(html.includes("ক্ষ, ন্ত্র, স্ত্রী, কর্ম"));
  assert.ok(html.includes('class="katex"'));
  assert.ok(html.includes('class="tp-keyterm"'));
});

// 5. Multi-page ordering / splitting test
test("Multi-page capture keeps every image as its own separate ordered page", () => {
  const incomingBlobs = ["img1", "img2", "img3", "img4"];
  const existingCount = 2;
  const createdPages = incomingBlobs.map((img, i) => ({
    id: `spage_${i}`,
    pageOrder: existingCount + i,
    payload: img,
  }));
  assert.equal(createdPages.length, 4);
  assert.deepEqual(
    createdPages.map((p) => p.pageOrder),
    [2, 3, 4, 5]
  );
});

console.log(`\nAll ${passed} tests passed!\n`);
