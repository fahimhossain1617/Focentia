import assert from "node:assert/strict";
import {
  normalizeSearchText,
  matchesSearchQuery,
  findMatchRange,
} from "../frontend/src/lib/search/searchMatch";

// 1. English case-insensitive matching
assert.equal(matchesSearchQuery("Johnathan Doe", "john"), true);
assert.equal(matchesSearchQuery("Johnathan Doe", "DOE"), true);
assert.equal(matchesSearchQuery("Johnathan Doe", "smith"), false);

// 2. Latin diacritic folding
assert.equal(normalizeSearchText("Café Résumé"), "cafe resume");
assert.equal(matchesSearchQuery("Café Résumé", "cafe"), true);
assert.equal(matchesSearchQuery("Café Résumé", "resume"), true);

const diacriticRange = findMatchRange("Café Résumé", "cafe");
assert.deepEqual(diacriticRange, { start: 0, end: 4 });

// 3. Bangla script matching preserves vowel signs
assert.equal(matchesSearchQuery("পড়ার পরিকল্পনা", "পড়ার"), true);
assert.equal(matchesSearchQuery("বাংলা নোট", "নোট"), true);
assert.equal(matchesSearchQuery("বাংলা নোট", "ইংরেজি"), false);

const bnRange = findMatchRange("বাংলা নোট", "নোট");
assert.ok(bnRange !== null, "Bangla match range should be found");
assert.equal("বাংলা নোট".slice(bnRange.start, bnRange.end), "নোট");

// 4. Match highlight range for prefix & middle
const prefixRange = findMatchRange("Johnathan Doe", "John");
assert.deepEqual(prefixRange, { start: 0, end: 4 });
assert.equal("Johnathan Doe".slice(prefixRange.start, prefixRange.end), "John");

// 5. Empty query & null safety
assert.equal(matchesSearchQuery("Anything", ""), true);
assert.equal(matchesSearchQuery(null, "test"), false);
assert.equal(findMatchRange("Anything", ""), null);
assert.equal(findMatchRange("Anything", "zzz"), null);

console.log("PASS: test_search_match.ts (all assertions passed)");
