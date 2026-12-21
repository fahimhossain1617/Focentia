/**
 * Shared local search matching utilities for GlassSearch.
 * Supports English and Bangla, case-insensitive matching, and safe
 * diacritic folding for Latin letters while preserving Bangla vowel signs.
 */

export interface MatchRange {
  start: number;
  end: number;
}

const LATIN_COMBINING_MARKS = /[\u0300-\u036f]/g;

/**
 * Normalizes text for case-insensitive matching without breaking Bangla script.
 * Only strips combining diacritics from Latin characters (NFD).
 */
export function normalizeSearchText(input: string): string {
  if (!input) return "";
  // Decompose only ASCII/Latin extended chars (avoid decomposing Bangla nukta/vowels)
  return input
    .toLowerCase()
    .replace(/[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]+/g, (word) =>
      word.normalize("NFD").replace(LATIN_COMBINING_MARKS, "")
    )
    .trim();
}

/**
 * Returns whether `text` matches `query` using normalized matching.
 */
export function matchesSearchQuery(text: string | null | undefined, query: string): boolean {
  const q = normalizeSearchText(query);
  if (!q) return true;
  if (!text) return false;
  return normalizeSearchText(text).includes(q);
}

/**
 * Finds the first character range in the original `text` that matches `query`,
 * so the UI can emphasize the matched prefix/substring cleanly.
 */
export function findMatchRange(text: string, query: string): MatchRange | null {
  if (!text || !query) return null;
  const q = normalizeSearchText(query);
  if (!q) return null;

  const lowerText = text.toLowerCase();
  const directIdx = lowerText.indexOf(query.trim().toLowerCase());
  if (directIdx !== -1) {
    return { start: directIdx, end: directIdx + query.trim().length };
  }

  // Fallback for Latin diacritics: map normalized chars back to original indices
  const chars = Array.from(text);
  let normalized = "";
  const indexMap: number[] = [];
  let origOffset = 0;

  for (const ch of chars) {
    const isLatin = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/.test(ch);
    const normCh = isLatin
      ? ch.toLowerCase().normalize("NFD").replace(LATIN_COMBINING_MARKS, "")
      : ch.toLowerCase();
    for (let i = 0; i < normCh.length; i++) {
      normalized += normCh[i];
      indexMap.push(origOffset);
    }
    origOffset += ch.length;
  }

  const foundIdx = normalized.indexOf(q);
  if (foundIdx === -1) return null;

  const start = indexMap[foundIdx] ?? 0;
  const lastNormIdx = Math.min(foundIdx + q.length - 1, indexMap.length - 1);
  const endCharStart = indexMap[lastNormIdx] ?? start;
  const endChar = text.slice(endCharStart).match(/^./u)?.[0] ?? "";
  return { start, end: endCharStart + endChar.length };
}
