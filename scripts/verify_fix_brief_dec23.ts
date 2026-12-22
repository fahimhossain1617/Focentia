/**
 * Comprehensive verification script for the Dec 23, 2026 Focentia Fix Brief:
 * - Task A: Single timer store & state machine (idle/running/paused, wall-clock 2m jump,
 *           reset clearing, 0s guard, freeze-for-save, duration formatting)
 * - Task C: Focus pause/stop EN & BN motivation lines (exact copy, zero language mixing)
 * - Task F: AI Typed A4 Page (fixed 794x1123 px, SSC 2027 Islam Shikkha Ch-01 11-column table +
 *           14 MCQs with marked answers & source tags, Bengali NFC vowel-sign normalization,
 *           double-numbering stripping, short 5-line page 14-15px, dense 32-MCQ pagination)
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  computeTimerElapsedMs,
  computeTimerElapsedSeconds,
  createIdleTimerState,
  formatHhMmSs,
  formatTimerDurationDisplay,
  getAllowedTimerActions,
  parsePersistedTimerState,
  transitionFreezeForSave,
  transitionPause,
  transitionPlay,
  transitionReset,
} from "../frontend/src/lib/timer/timerEngine";

import {
  FOCUS_PAUSE_MOTIVATIONS_BN,
  FOCUS_PAUSE_MOTIVATIONS_EN,
  getFocusPauseMotivation,
} from "../frontend/src/features/focus/focusPauseMotivation";

import {
  normalizeBengaliOcrText,
  normalizeStructuredPage,
} from "../frontend/src/lib/server/studyPagesOcrAdapter";

import {
  A4_HEIGHT_PX,
  A4_MIN_BODY_PX,
  A4_TEMPLATE_CSS,
  A4_WIDTH_PX,
  computeDeterministicA4Plan,
  isShortStructuredPage,
  renderStructuredA4InnerHtml,
} from "../frontend/src/features/study-pages/a4PageLayout";

import { buildPrintDocumentHtml } from "../frontend/src/features/study-pages/printDocumentBuilder";
import { structuredPageToPlainText, validateStructuredPage } from "../frontend/src/features/study-pages/latexValidation";
import type { StructuredPage, StudyPageRecord } from "../frontend/src/features/study-pages/types";

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(err);
    failed++;
  }
}

console.log("\n=== Task A: Timer Engine & State Machine ===");

test("idle state shows 00:00:00 and allows ONLY play", () => {
  const s = createIdleTimerState("Study");
  assert.equal(s.status, "idle");
  assert.equal(computeTimerElapsedMs(s, Date.now()), 0);
  assert.equal(formatHhMmSs(0), "00:00:00");
  assert.deepEqual(getAllowedTimerActions(s.status), ["play"]);
});

test("start -> pause -> reset produces 00:00:00 idle with cleared persisted fields", () => {
  const t0 = 1_700_000_000_000;
  const started = transitionPlay(createIdleTimerState("Deep Work", t0), t0);
  assert.equal(started.status, "running");
  assert.deepEqual(getAllowedTimerActions(started.status), ["reset", "pause", "save"]);

  const paused = transitionPause(started, t0 + 12_500);
  assert.equal(paused.status, "paused");
  assert.equal(paused.accumulatedMs, 12_500);
  assert.equal(paused.startedAtMs, null);
  assert.equal(computeTimerElapsedSeconds(paused, t0 + 90_000), 12);
  assert.deepEqual(getAllowedTimerActions(paused.status), ["reset", "play", "save"]);

  const reset = transitionReset(paused, t0 + 15_000);
  assert.equal(reset.status, "idle");
  assert.equal(reset.accumulatedMs, 0);
  assert.equal(reset.startedAtMs, null);
  assert.equal(reset.sessionId, null);
  assert.equal(formatHhMmSs(computeTimerElapsedSeconds(reset, t0 + 999_999)), "00:00:00");
});

test("wall-clock calculation stays exact after 2-minute phone lock", () => {
  const t0 = 1_700_000_000_000;
  const running = transitionPlay(createIdleTimerState(), t0);
  // 2 minutes (120s) later with zero ticks fired
  assert.equal(computeTimerElapsedSeconds(running, t0 + 120_000), 120);
  assert.equal(formatHhMmSs(computeTimerElapsedSeconds(running, t0 + 120_000)), "00:02:00");

  // Pause at 120s, wait 30s, resume, wait 15s -> 135s (00:02:15)
  const paused = transitionPause(running, t0 + 120_000);
  const resumed = transitionPlay(paused, t0 + 150_000);
  assert.equal(computeTimerElapsedSeconds(resumed, t0 + 165_000), 135);
  assert.equal(formatHhMmSs(computeTimerElapsedSeconds(resumed, t0 + 165_000)), "00:02:15");
});

test("freeze-for-save preserves exact elapsed time and blocks 0s saves cleanly", () => {
  const t0 = 1_700_000_000_000;
  const started = transitionPlay(createIdleTimerState(), t0);
  const tooEarly = transitionFreezeForSave(started, t0 + 400);
  assert.equal(tooEarly.elapsedSeconds, 0);

  const valid = transitionFreezeForSave(started, t0 + 10_200);
  assert.equal(valid.elapsedSeconds, 10);
  assert.equal(valid.frozenState.status, "paused");
  assert.equal(valid.frozenState.accumulatedMs, 10_200);
  assert.equal(formatTimerDurationDisplay(10, "en"), "10s");
  assert.equal(formatTimerDurationDisplay(3660, "en"), "1h 1m");
});

test("persisted state parser drops malformed/corrupt running state safely", () => {
  const idleParsed = parsePersistedTimerState(JSON.stringify({ status: "running", accumulatedMs: 5000, startedAtMs: null }));
  assert.equal(idleParsed?.status, "idle");
  assert.equal(idleParsed?.accumulatedMs, 0);
  assert.equal(parsePersistedTimerState("not-json"), null);
});

console.log("\n=== Task C: Focus Pause/Stop Motivation Lines ===");

test("EN motivation lines are exact and contain ZERO Bengali characters", () => {
  assert.equal(FOCUS_PAUSE_MOTIVATIONS_EN.length, 3);
  for (const line of FOCUS_PAUSE_MOTIVATIONS_EN) {
    assert.ok(!/[\u0980-\u09FF]/.test(line), `Unexpected Bengali in EN line: ${line}`);
  }
  assert.equal(
    getFocusPauseMotivation("en", 0),
    "Stay a little longer. This focus is building your future."
  );
  assert.equal(
    getFocusPauseMotivation("en", 1),
    "You are closer than you think. Finish this round."
  );
  assert.equal(
    getFocusPauseMotivation("en", 2),
    "Small focus today, big result later."
  );
});

test("BN motivation lines are exact and contain ZERO English words", () => {
  assert.equal(FOCUS_PAUSE_MOTIVATIONS_BN.length, 3);
  for (const line of FOCUS_PAUSE_MOTIVATIONS_BN) {
    assert.ok(!/[a-zA-Z]/.test(line), `Unexpected English in BN line: ${line}`);
  }
  assert.equal(
    getFocusPauseMotivation("bn", 0),
    "আর একটু থাকো। এই মনোযোগটাই তোমাকে সামনে নিয়ে যাচ্ছে।"
  );
  assert.equal(
    getFocusPauseMotivation("bn", 1),
    "তুমি যতটা ভাবছ তার চেয়ে কাছে আছ। এই রাউন্ডটা শেষ করো।"
  );
  assert.equal(
    getFocusPauseMotivation("bn", 2),
    "আজকের ছোট্ট মনোযোগই কাল বড় ফল দেবে।"
  );
});

console.log("\n=== Task F: Fixed A4 Typed Page & SSC 2027 Question Bank ===");

const rawSscQuestionBank = {
  pageLanguage: "bn",
  title: "এসএসসি প্রশ্নব্যাংক ২০২৭",
  subtitle: "ইসলাম শিক্ষা · অধ্যায় ০১: আাকাইদ ও নৈতিক জীবন",
  blocks: [
    {
      type: "paragraph",
      runs: [{ kind: "text", value: "বিগত ৭ বছরের (২০২০–২০২৬) প্রশ্নের অ্যানালাইসিস" }],
    },
    {
      type: "table",
      rows: [
        ["প্রশ্ন", "ঢা", "রা", "চ", "সি", "ব", "য", "কু", "দি", "ম", "মোট"].map((h) => [{ kind: "text", value: h }]),
        ["ক", "12", "12", "14", "13", "13", "13", "14", "12", "9", "112"].map((c) => [{ kind: "text", value: c }]),
        ["খ", "15", "15", "15", "15", "16", "13", "14", "13", "11", "127"].map((c) => [{ kind: "text", value: c }]),
        ["গ", "10", "12", "13", "12", "12", "13", "14", "13", "10", "109"].map((c) => [{ kind: "text", value: c }]),
        ["ঘ", "11", "11", "12", "11", "13", "12", "13", "12", "11", "106"].map((c) => [{ kind: "text", value: c }]),
        ["SAQ", "3", "3", "3", "5", "3", "2", "4", "4", "1", "28"].map((c) => [{ kind: "text", value: c }]),
        ["MCQ", "30", "39", "34", "36", "37", "42", "37", "31", "22", "308"].map((c) => [{ kind: "text", value: c }]),
      ],
    },
    {
      type: "heading",
      level: 2,
      runs: [{ kind: "text", value: "MCQ প্রশ্ন ও উত্তর" }],
    },
    // Intentionally include duplicate leading number ("০১. ") on Q1 to prove normalizer strips double numbering!
    ...[
      { num: "1", stem: "০১. মহানবি (স.)-কে কেন খাতামুন নাবিয়্যিন বলা হয়?", tag: "[ঢা.বো.'২৬]", opts: [["a", "তিনি নবিগণের শ্রেষ্ঠ"], ["b", "তিনি সর্বশ্রেষ্ঠ নবি"], ["c", "তাঁর মাধ্যমে নবুয়তের সূচনা হয়"], ["d", "তাঁর মাধ্যমে নবুয়তের পরিসমাপ্তি ঘটে"]], ans: "d" },
      { num: "2", stem: "‘শিরক’ কীসের বিপরীত?", tag: "[রা.বো.'২৫]", opts: [["a", "তাওহিদ"], ["b", "রিসালাত"], ["c", "নিফাক"], ["d", "কুফর"]], ans: "a" },
      { num: "3", stem: "কারা জাহান্নামের সর্বনিম্ন স্তরে থাকবে?", tag: "[চ.বো.'২৪]", opts: [["a", "মুশরিক"], ["b", "কাফির"], ["c", "মুনাফিক"], ["d", "ফাসিক"]], ans: "c" },
      { num: "4", stem: "ইমান শব্দের অর্থ কী?", tag: "[সি.বো.'২৫]", opts: [["a", "আনুগত্য করা"], ["b", "শান্তির পথে চলা"], ["c", "বিশ্বাস করা"], ["d", "প্রার্থনা করা"]], ans: "c" },
      { num: "5", stem: "আকাইদ শব্দের একবচন কী?", tag: "[ব.বো.'২৪]", opts: [["a", "আকিদা"], ["b", "আখলাক"], ["c", "ইবাদত"], ["d", "তাওহিদ"]], ans: "a" },
      { num: "6", stem: "ইসলামের মূল ভিত্তি কয়টি?", tag: "[য.বো.'২৬]", opts: [["a", "৩টি"], ["b", "৪টি"], ["c", "৫টি"], ["d", "৬টি"]], ans: "c" },
      { num: "7", stem: "কুরআনুল কারিমের অনুশীলনীর মূল উদ্দেশ্য কী?", tag: "[কু.বো.'২৫]", opts: [["a", "হেদায়াত লাভ"], ["b", "ইতিহাস জানা"], ["c", "গল্প পড়া"], ["d", "ভ্রমণ করা"]], ans: "a" },
      { num: "8", stem: "রিসালাত অর্থ কী?", tag: "[দি.বো.'২৪]", opts: [["a", "বার্তা বহন"], ["b", "সত্য বলা"], ["c", "ক্ষমা করা"], ["d", "ধৈর্য ধরা"]], ans: "a" },
      { num: "9", stem: "তাওহিদের মূল কথা কী?", tag: "[ম.বো.'২৫]", opts: [["a", "আল্লাহ এক ও অদ্বিতীয়"], ["b", "নবিগণের অনুসরণ"], ["c", "দান খয়রাত"], ["d", "সৎকর্ম করা"]], ans: "a" },
      { num: "10", stem: "আখিরাত অর্থ কী?", tag: "[ঢা.বো.'২৪]", opts: [["a", "পরকাল"], ["b", "ইহকাল"], ["c", "শান্তি"], ["d", "জ্ঞান"]], ans: "a" },
      { num: "11", stem: "মুনাফিকের আলামত কয়টি?", tag: "[রা.বো.'২৪]", opts: [["a", "২টি"], ["b", "৩টি"], ["c", "৪টি"], ["d", "৫টি"]], ans: "b" },
      { num: "12", stem: "আকাইদের সর্বপ্রথম বিষয় কোনটি?", tag: "[চ.বো.'২৫]", opts: [["a", "তাওহিদ"], ["b", "রিসালাত"], ["c", "আখিরাত"], ["d", "কিতাব"]], ans: "a" },
      { num: "13", stem: "সর্বশেষ আসমানি কিতাব কোনটি?", tag: "[সি.বো.'২৬]", opts: [["a", "তাওরাত"], ["b", "জাবুর"], ["c", "ইনজিল"], ["d", "আল-কুরআন"]], ans: "d" },
      { num: "14", stem: "রায়াত আল্লাহর কাছে জবাবদিহিতার ভয়ে সৎভাবে চলে। তার আচরণে কোন বিষয়ের প্রতিফলন ঘটেছে?", tag: "[ঢা.বো.'২৬]", opts: [["a", "আসমানি কিতাব"], ["b", "রিসালাত"], ["c", "তাওহিদ"], ["d", "আখিরাত"]], ans: "d" },
    ].map((q) => ({
      type: "question",
      number: q.num,
      sourceTag: q.tag,
      answer: q.ans,
      runs: [{ kind: "text", value: q.stem }],
      options: q.opts.map(([label, text]) => ({
        label,
        runs: [{ kind: "text", value: text }],
      })),
    })),
  ],
};

test("Bengali OCR normalizer fixes duplicate vowel sign 'আাকাইদ' -> 'আকাইদ' and preserves 'অনুশীলনীর'", () => {
  assert.equal(normalizeBengaliOcrText("আাকাইদ"), "আকাইদ");
  assert.equal(normalizeBengaliOcrText("অনুশীলনীর"), "অনুশীলনীর");
  assert.equal(normalizeBengaliOcrText("কাাা"), "কা");
});

let normalizedSscPage: StructuredPage | null = null;

test("SSC 2027 question bank normalizes cleanly with all 11 columns, 14 MCQs, no double numbering", () => {
  normalizedSscPage = normalizeStructuredPage(rawSscQuestionBank);
  assert.ok(normalizedSscPage, "normalizeStructuredPage returned null");
  assert.equal(normalizedSscPage.title, "এসএসসি প্রশ্নব্যাংক ২০২৭");
  assert.equal(normalizedSscPage.subtitle, "ইসলাম শিক্ষা · অধ্যায় ০১: আকাইদ ও নৈতিক জীবন");

  const tableBlock = normalizedSscPage.blocks.find((b) => b.type === "table");
  assert.ok(tableBlock && tableBlock.rows, "Missing table block");
  assert.equal(tableBlock.rows[0].length, 11, "Table must keep all 11 columns");
  assert.equal(tableBlock.rows.length, 7, "Table must keep all 7 rows");

  const questions = normalizedSscPage.blocks.filter((b) => b.type === "question");
  assert.equal(questions.length, 14, "Must keep all 14 MCQs");

  // Q1 must NOT contain double numbering "০১." inside its stem runs
  const q1Stem = (questions[0].runs || []).map((r) => r.value).join(" ");
  assert.ok(!q1Stem.startsWith("০১"), `Double numbering leaked in Q1 stem: ${q1Stem}`);
  assert.equal(questions[0].number, "1");
  assert.equal(questions[0].options?.find((o) => o.label === "d")?.isAnswer, true);

  const issues = validateStructuredPage(normalizedSscPage);
  assert.equal(issues.length, 0, `Unexpected validation issues: ${JSON.stringify(issues)}`);
  assert.ok(structuredPageToPlainText(normalizedSscPage).includes("অনুশীলনীর"));
});

test("SSC 2027 question bank fits on ONE fixed 794x1123 A4 page at >= 11px body", () => {
  assert.ok(normalizedSscPage);
  assert.equal(A4_WIDTH_PX, 794);
  assert.equal(A4_HEIGHT_PX, 1123);

  const plan = computeDeterministicA4Plan(normalizedSscPage);
  assert.equal(plan.pages.length, 1, `Expected 1 A4 page, got ${plan.pages.length}`);
  assert.ok(plan.fit.bodyPx >= A4_MIN_BODY_PX, `Body font below 11px floor: ${plan.fit.bodyPx}`);

  const rendered = renderStructuredA4InnerHtml({
    page: normalizedSscPage,
    blocksSlice: plan.pages[0].blocks,
    includeHeader: true,
    twoColumnShortItems: plan.fit.twoColumnShortItems,
  });
  assert.equal(rendered.questionCount, 14);
  assert.ok(rendered.html.includes("a4-table-wide"), "11-col table must use compact wide mode");
  assert.ok(rendered.html.includes("a4-q-columns"), "MCQs must render in 2-column layout");
  assert.ok(rendered.html.includes("a4-q-opt-answer"), "Marked answers must be highlighted");
  assert.ok(!rendered.html.includes("1.</span> <span class=\"a4-q-text\"><span lang=\"bn\" class=\"sp-bn\">০১."));

  // Verify Screen, Print & CSS share exact 794 x 1123 contract and !important anti-override
  assert.ok(A4_TEMPLATE_CSS.includes("width: 794px !important"));
  assert.ok(A4_TEMPLATE_CSS.includes("height: 1123px !important"));

  const fakeRecord: StudyPageRecord = {
    id: "p1",
    userId: "u1",
    folderId: "f1",
    noteId: "n1",
    pageOrder: 0,
    addedAt: new Date().toISOString(),
    source: "scan",
    rotation: 0,
    imageBlob: new Blob(),
    width: 794,
    height: 1123,
    sizeBytes: 100,
    structuredPage: normalizedSscPage,
    activeVersion: "typed",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const printDoc = buildPrintDocumentHtml({
    noteTitle: "SSC 2027 Islam Ch 01",
    items: [{ page: fakeRecord }],
    version: "typed",
    lang: "bn",
  });
  assert.ok(printDoc.html.includes("width: 794px !important"));
  assert.ok(printDoc.html.includes("a4-q-columns"));
  assert.ok(printDoc.html.includes("মোট"));

  // Write standalone preview HTML to scratch folder for optional browser pixel inspection
  const outDir = path.resolve("scratch");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "ssc_2027_a4_test.html"), printDoc.html, "utf8");
});

test("Short 5-line page renders at 14-15px on 1 A4 page (never giant)", () => {
  const shortPage: StructuredPage = {
    pageLanguage: "bn",
    title: "সংক্ষিপ্ত নোট",
    blocks: [
      { type: "paragraph", runs: [{ kind: "text", value: "১. তাওহিদ অর্থ একত্ববাদ।" }] },
      { type: "paragraph", runs: [{ kind: "text", value: "২. রিসালাত অর্থ বার্তা বহন করা।" }] },
      { type: "paragraph", runs: [{ kind: "text", value: "৩. আখিরাত অর্থ পরকাল।" }] },
      { type: "paragraph", runs: [{ kind: "text", value: "৪. ইমান অর্থ বিশ্বাস স্থাপন করা।" }] },
      { type: "paragraph", runs: [{ kind: "text", value: "৫. আকাইদ অর্থ বিশ্বাসমালা।" }] },
    ],
  };
  assert.equal(isShortStructuredPage(shortPage), true);
  const plan = computeDeterministicA4Plan(shortPage);
  assert.equal(plan.pages.length, 1);
  assert.ok(plan.fit.bodyPx >= 14 && plan.fit.bodyPx <= 15, `Expected 14-15px, got ${plan.fit.bodyPx}`);
});

test("Very dense 32-MCQ page shrinks to 11px floor and paginates to Page 2 with ZERO dropped questions", () => {
  const denseQuestions = Array.from({ length: 32 }, (_, i) => ({
    type: "question" as const,
    number: String(i + 1),
    sourceTag: "[ঢা.বো.'২৬]",
    answer: "b",
    runs: [
      {
        kind: "text" as const,
        value: `প্রশ্ন ${i + 1}: নিচের কোন বিষয়টি আকাইদ ও নৈতিক জীবনের মূল শিক্ষা হিসেবে বিবেচিত হয় এবং সমাজে শান্তি প্রতিষ্ঠায় সাহায্য করে?`,
      },
    ],
    options: [
      { label: "a", runs: [{ kind: "text" as const, value: "অসৎ কাজ থেকে দূরে থাকা ও মিথ্যা বলা" }] },
      { label: "b", runs: [{ kind: "text" as const, value: "সত্যবাদিতা ও পরকালে জবাবদিহিতার বিশ্বাস" }], isAnswer: true },
      { label: "c", runs: [{ kind: "text" as const, value: "অহংকার করা ও অন্যের হক নষ্ট করা" }] },
      { label: "d", runs: [{ kind: "text" as const, value: "সমাজে বিভেদ ও অশান্তি সৃষ্টি করা" }] },
    ],
  }));

  const densePage: StructuredPage = {
    pageLanguage: "bn",
    title: "এসএসসি প্রশ্নব্যাংক ২০২৭ — ঘন পৃষ্ঠা টেস্ট",
    blocks: [
      { type: "heading", level: 2, runs: [{ kind: "text", value: "MCQ প্রশ্ন ও উত্তর (৩২টি)" }] },
      ...denseQuestions,
    ],
  };

  const plan = computeDeterministicA4Plan(densePage);
  assert.equal(plan.fit.bodyPx, A4_MIN_BODY_PX, `Dense page should reach 11px floor, got ${plan.fit.bodyPx}`);
  assert.ok(plan.pages.length >= 2, `Expected >= 2 pages for dense 32 MCQs, got ${plan.pages.length}`);

  const totalQuestionsKept = plan.pages.reduce(
    (sum, p) => sum + p.blocks.filter((b) => b.type === "question").length,
    0
  );
  assert.equal(totalQuestionsKept, 32, "Must NEVER drop a single question when paginating!");
});

console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  process.exit(1);
}
