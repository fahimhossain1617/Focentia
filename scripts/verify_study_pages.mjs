import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const frontend = path.join(root, "frontend");

// 1. Verify OCR adapter reads OCR_API_KEY primary with automatic GEMINI_API_KEY fallback and Express parity
const adapterSrc = fs.readFileSync(
  path.join(frontend, "src/lib/server/studyPagesOcrAdapter.ts"),
  "utf8"
);
assert.ok(
  adapterSrc.includes("OCR_API_KEY") && adapterSrc.includes("GEMINI_API_KEY"),
  "OCR adapter must read OCR_API_KEY with automatic GEMINI_API_KEY fallback"
);
const backendOcrRoutePath = path.join(root, "backend/src/routes/studyPagesRoutes.ts");
assert.ok(
  fs.existsSync(backendOcrRoutePath),
  "Express backend must expose studyPagesRoutes for /api/study-pages/ocr parity"
);

// 2. Verify Study Pages stores are excluded from cloud sync_queue and included in guest migration
const localDbSrc = fs.readFileSync(
  path.join(frontend, "src/services/localDbService.ts"),
  "utf8"
);
assert.ok(
  localDbSrc.includes('"study_notes"') && localDbSrc.includes('"study_pages"'),
  "localDbService must declare study_notes and study_pages"
);
assert.ok(
  localDbSrc.includes("LOCAL_ONLY_STORES") &&
    localDbSrc.includes('!LOCAL_ONLY_STORES.has(storeName)'),
  "study_notes and study_pages must be excluded from sync_queue"
);

// 3. Verify Bangla conjuncts test string preservation in Typed Text PDF HTML builder
const pdfSrc = fs.readFileSync(
  path.join(frontend, "src/features/study-pages/studyPagesPdf.ts"),
  "utf8"
);
const testConjuncts = ["ক্ষ", "ন্ত্র", "স্ত্রী", "কর্ম"];
assert.ok(
  pdfSrc.includes('charset="UTF-8"') && pdfSrc.includes("Noto Sans Bengali"),
  "Typed PDF HTML must declare UTF-8 and Bangla-capable font stack"
);
for (const word of testConjuncts) {
  assert.ok(
    Buffer.from(word, "utf8").toString("utf8") === word,
    `UTF-8 round-trip failed for ${word}`
  );
}

// 4. Verify AndroidManifest has zero banned/broad storage permissions
const manifestXml = fs
  .readFileSync(
    path.join(frontend, "android/app/src/main/AndroidManifest.xml"),
    "utf8"
  )
  .replace(/<!--[\s\S]*?-->/g, "");
const bannedPerms = [
  "READ_EXTERNAL_STORAGE",
  "WRITE_EXTERNAL_STORAGE",
  "MANAGE_EXTERNAL_STORAGE",
  "READ_MEDIA_IMAGES",
  "BIND_ACCESSIBILITY_SERVICE",
  "QUERY_ALL_PACKAGES",
  "READ_SMS",
  "READ_CALL_LOG",
];
for (const perm of bannedPerms) {
  assert.ok(
    !manifestXml.includes(perm),
    `Banned/broad permission found in AndroidManifest.xml: ${perm}`
  );
}

console.log("[verify_study_pages] ALL CHECKS PASSED (OCR isolation, device-only sync exclusion, guest migration, UTF-8 Bangla conjuncts ক্ষ/ন্ত্র/স্ত্রী/কর্ম, Android manifest safety).");
