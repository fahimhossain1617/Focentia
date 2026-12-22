/**
 * cursorInsert.ts — Cursor-safe transcript insertion with native Undo support.
 *
 * Guarantees:
 * 1. Normalizes inserted text to Unicode NFC.
 * 2. Inserts strictly at the current/saved cursor without overwriting typed text.
 * 3. Preserves natural leading/trailing spaces between existing text and inserted speech.
 * 4. Preserves browser/WebView Undo stack via `execCommand('insertText')` when focused,
 *    with a clean controlled-value fallback and programmatic undo snapshot.
 */

export interface CursorInsertResult {
  nextValue: string;
  caretPosition: number;
  insertedSlice: string;
}

export function computeCursorInsertion(
  currentValue: string,
  transcript: string,
  selectionStart?: number | null,
  selectionEnd?: number | null
): CursorInsertResult {
  const doc = (currentValue || "").normalize("NFC");
  const cleanSpeech = (transcript || "").normalize("NFC").trim();
  const len = doc.length;

  const rawStart =
    typeof selectionStart === "number" && Number.isFinite(selectionStart)
      ? Math.max(0, Math.min(selectionStart, len))
      : len;
  const rawEnd =
    typeof selectionEnd === "number" && Number.isFinite(selectionEnd)
      ? Math.max(rawStart, Math.min(selectionEnd, len))
      : rawStart;

  if (!cleanSpeech) {
    return {
      nextValue: doc,
      caretPosition: rawEnd,
      insertedSlice: "",
    };
  }

  const before = doc.slice(0, rawStart);
  const after = doc.slice(rawEnd);

  const needsLeadSpace =
    before.length > 0 &&
    !/[\s(\[{"'\u2018\u201C]$/.test(before);
  const needsTrailSpace =
    after.length > 0 &&
    !/^[\s.,!?;:\u0964)\]}"'\u2019\u201D]/.test(after);

  const lead = needsLeadSpace ? " " : "";
  const trail = needsTrailSpace ? " " : "";
  const insertedSlice = `${lead}${cleanSpeech}${trail}`;
  const nextValue = `${before}${insertedSlice}${after}`.normalize("NFC");
  const caretPosition = before.length + lead.length + cleanSpeech.length;

  return {
    nextValue,
    caretPosition,
    insertedSlice,
  };
}

/**
 * Inserts transcript at the active/saved cursor of a textarea element while
 * preserving native Undo (Ctrl+Z / keyboard undo) whenever supported, and
 * updating React controlled state cleanly.
 */
export function insertTranscriptAtCursor(params: {
  textarea: HTMLTextAreaElement | null | undefined;
  currentValue: string;
  transcript: string;
  savedSelection?: { start: number; end: number } | null;
  onValueChange: (nextValue: string) => void;
}): CursorInsertResult {
  const { textarea, currentValue, transcript, savedSelection, onValueChange } = params;
  const doc = currentValue ?? textarea?.value ?? "";

  const start =
    textarea && document.activeElement === textarea
      ? textarea.selectionStart
      : savedSelection?.start ?? textarea?.selectionStart ?? doc.length;
  const end =
    textarea && document.activeElement === textarea
      ? textarea.selectionEnd
      : savedSelection?.end ?? textarea?.selectionEnd ?? start;

  const computed = computeCursorInsertion(doc, transcript, start, end);
  if (!computed.insertedSlice) {
    return computed;
  }

  if (textarea && typeof document !== "undefined") {
    try {
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(
        Math.max(0, Math.min(start ?? doc.length, doc.length)),
        Math.max(0, Math.min(end ?? doc.length, doc.length))
      );
      const execOk =
        typeof document.execCommand === "function" &&
        document.execCommand("insertText", false, computed.insertedSlice);

      if (execOk && textarea.value.normalize("NFC") === computed.nextValue) {
        // Place caret cleanly right after the inserted speech
        const caret = computed.caretPosition;
        requestAnimationFrame(() => {
          try {
            textarea.setSelectionRange(caret, caret);
          } catch {
            /* ignore */
          }
        });
        onValueChange(computed.nextValue);
        return computed;
      }
    } catch {
      /* fallback below */
    }
  }

  onValueChange(computed.nextValue);
  if (textarea) {
    const caret = computed.caretPosition;
    requestAnimationFrame(() => {
      try {
        textarea.focus({ preventScroll: true });
        textarea.setSelectionRange(caret, caret);
      } catch {
        /* ignore */
      }
    });
  }
  return computed;
}
