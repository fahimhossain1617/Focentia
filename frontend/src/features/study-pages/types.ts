export type StudyPageSource = "scan" | "camera" | "gallery";

export interface StudyDiagramBox {
  x: number; // 0..1 normalized left
  y: number; // 0..1 normalized top
  width: number; // 0..1 normalized width
  height: number; // 0..1 normalized height
}

export interface StudyDiagramItem {
  id: string;
  label?: string;
  box: StudyDiagramBox;
  /** Compressed cropped image of the original figure (default representation). */
  croppedDataUrl: string;
  /** Optional AI-redrawn clean SVG (shown side-by-side; requires explicit user approval). */
  aiRedrawSvg?: string;
  /** True ONLY after the user inspects side-by-side and taps Approve. */
  aiRedrawApproved?: boolean;
}

export interface StudyNoteRecord {
  id: string;
  userId: string;
  folderId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** Active E2EE read-only share link metadata (key lives ONLY in shareUrl fragment). */
  shareId?: string | null;
  shareUrl?: string | null;
  shareExpiresAt?: string | null;
  isDeleted?: boolean;
  deletedAt?: string | null;
}

export type StructuredBlockType =
  | "title"
  | "subtitle"
  | "heading"
  | "subheading"
  | "paragraph"
  | "listItem"
  | "numbered"
  | "bullet"
  | "question"
  | "definition"
  | "keyPoint"
  | "math"
  | "equation"
  | "answerLine"
  | "label"
  | "caption"
  | "note"
  | "callout"
  | "table"
  | "figure"
  | "diagram"
  | "crop";

export interface StructuredQuestionOption {
  /** Option label such as "a", "b", "c", "d" or "ক", "খ", "গ", "ঘ". */
  label: string;
  /** Inline runs for the option body (supports Bangla + inline math). */
  runs?: StructuredRun[];
  /** Optional plain text fallback when runs are absent. */
  text?: string;
  /** True ONLY when the source explicitly marks/ticks/bolds/highlights this option as the answer. */
  isAnswer?: boolean;
}

export type StructuredAlignment = "left" | "center" | "right";
export type StructuredSpacing = "small" | "medium" | "large";

export interface StructuredEmphasis {
  bold?: boolean;
  underline?: boolean;
}

export type BlockHighlightColor =
  | "none"
  | "yellow"
  | "pink"
  | "blue"
  | "green"
  | "orange"
  | "purple";

export type InlineHighlightColor = "none" | "blue" | "amber";

export interface StructuredRun {
  kind: "text" | "math";
  /** For kind="math": bare LaTeX with NO delimiters. Never run regex over this field except trim(). */
  value: string;
  /** Optional inline bold emphasis for key terms, names, and dates. */
  bold?: boolean;
  /** Optional inline highlight marker ("blue" = #D2E0F2, "amber" = #FCEBB6 for top point). */
  highlight?: InlineHighlightColor;
}

export interface StructuredBlock {
  id?: string;
  type: StructuredBlockType;
  /** Heading level 1..3 (heading only). */
  level?: 1 | 2 | 3;
  /** Optional term or box title for definition / keyPoint boxes. */
  term?: string;
  /** Horizontal alignment decided by Gemini from original ink position on the page. */
  alignment?: StructuredAlignment;
  /** Nesting / indent level (0 = margin, 1..4 = nested steps). */
  indentLevel?: number;
  /** Exact marker string for list items (e.g. "1.", "2.", "a)", "•"). */
  listMarker?: string;
  /** Numeric index for numbered list items when applicable. */
  listNumber?: number;
  /** Optional text emphasis decided by Gemini. */
  emphasis?: StructuredEmphasis;
  /** Vertical spacing before this block. */
  spacingBefore?: StructuredSpacing;
  /** Vertical spacing after this block. */
  spacingAfter?: StructuredSpacing;
  /** Exact label as written: "Q1)", "(a)", "1.", circled number, etc. */
  label?: string;
  /** Question number printed ONCE (question block only, e.g. "1" or "৩১"). */
  number?: string;
  /** Source / board tag shown quietly after question stem (e.g. "[ঢা.বো.'২৬]"). */
  sourceTag?: string;
  /** Structured MCQ options (question block only, rendered in 2x2 grid or 1-col if long). */
  options?: StructuredQuestionOption[];
  /** Answer label ONLY if explicitly printed/marked on source (e.g. "a" or "d"). Never invented. */
  answer?: string;
  /** Inline runs in reading order (heading, paragraph, listItem, question, note, callout). */
  runs?: StructuredRun[];
  /** Bare LaTeX without delimiters (math block only). */
  latex?: string;
  /** True if student drew a box/border around this block (math, callout). */
  boxed?: boolean;
  /** Visual highlight / colored ink / tinted region. */
  highlight?: BlockHighlightColor;
  /** Table: rows -> cells -> runs. */
  rows?: StructuredRun[][][];
  /** Normalized [ymin, xmin, ymax, xmax] in 0..1000 (Gemini native convention). */
  bbox?: [number, number, number, number];
  /** Optional caption ONLY if the student actually wrote one on the page. */
  caption?: string;
  /** Client-cropped image data URL for figure/crop blocks (and fallback crops). */
  croppedDataUrl?: string;
  /** Natural pixel dimensions of the cropped image (for exact non-upscaled layout). */
  cropNaturalWidth?: number;
  cropNaturalHeight?: number;
  /** Optional user-approved AI SVG redraw (legacy compatibility). */
  aiRedrawSvg?: string;
  aiRedrawApproved?: boolean;
}

export interface StructuredPage {
  pageLanguage: "bn" | "en" | "mixed";
  /** Optional top-level page title laid out by the fixed A4 template. */
  title?: string;
  /** Optional top-level page subtitle laid out by the fixed A4 template. */
  subtitle?: string;
  blocks: StructuredBlock[];
}

export type StudyTypedBlockType =
  | "title"
  | "heading"
  | "subheading"
  | "paragraph"
  | "definition"
  | "example"
  | "bullet"
  | "numbered"
  | "question"
  | "solution_steps"
  | "equation"
  | "table"
  | "note"
  | "figure"
  | "unreadable";

export interface StudySolutionStep {
  /** Optional prose explanation for this step (supports inline math and **bold**). */
  text?: string;
  /** Pure LaTeX equation line (no outer $ or $$). Aligned on '=' when multiple steps exist. */
  latex?: string;
  /** Optional equation tag such as "(1)" or "(2)". */
  eqNumber?: string;
  /** True when this step is a boxed final result. */
  boxed?: boolean;
}

export interface StudyTypedBlock {
  id: string;
  type: StudyTypedBlockType;
  /** Main text (title/heading/subheading/paragraph/definition/example/bullet/numbered/question/note), raw LaTeX (equation), or note (unreadable). */
  text?: string;
  /** Optional key term for "definition" or "example" blocks (rendered bold & accent-tinted). */
  term?: string;
  /** Optional numbering prefix for "numbered" or "question" blocks (e.g., "1.", "Qn.1", "(1)"). */
  numberLabel?: string;
  /** Optional equation tag for "equation" blocks (e.g., "(1)"). */
  eqNumber?: string;
  /** Whether a standalone equation is boxed as a final result. */
  boxed?: boolean;
  /** Ordered step-by-step derivation lines for "solution_steps" blocks. */
  steps?: StudySolutionStep[];
  /** Table column headers for "table" blocks. */
  headers?: string[];
  /** Table body rows for "table" blocks. */
  rows?: string[][];
  /** Optional caption/label for "figure" blocks. */
  label?: string;
  /** Normalized bounding box (0..1) for "figure" blocks. */
  box?: StudyDiagramBox;
  /** Cropped original figure image data URL (default figure representation). */
  croppedDataUrl?: string;
  /** Optional AI-redrawn SVG (only used if aiRedrawApproved === true). */
  aiRedrawSvg?: string;
  aiRedrawApproved?: boolean;
}

export type PageAnnotationTool = "highlighter" | "pen" | "underline" | "text";

export interface PageAnnotationPoint {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
}

export interface PageAnnotation {
  id: string;
  tool: PageAnnotationTool;
  color: string;
  /** Normalized stroke width relative to page width (e.g., 0.004 for pen, 0.022 for highlighter). */
  width: number;
  /** Opacity 0..1 (e.g., 0.34 for highlighter, 1 for pen/underline/text). */
  opacity: number;
  /** Normalized polyline points for highlighter, pen, and underline/line. */
  points?: PageAnnotationPoint[];
  /** Normalized position & content for text notes. */
  x?: number;
  y?: number;
  text?: string;
  createdAt: string;
}

export interface StudyPageRecord {
  id: string;
  userId: string;
  folderId: string;
  noteId: string;
  pageOrder: number;
  addedAt: string;
  source: StudyPageSource;
  rotation: 0 | 90 | 180 | 270;
  /** Compressed JPEG blob of the untouched original photo (never destroyed, never synced). */
  imageBlob: Blob;
  /** Derived on-device enhanced document scan blob (regeneratable from imageBlob). */
  scanBlob?: Blob;
  /** The rotation (0|90|180|270) baked into scanBlob; defaults to `rotation` for legacy records. */
  scanBlobRotation?: 0 | 90 | 180 | 270;
  /** Which visual version of the photo is shown: "scan" (default for new captures) or "original". */
  displayMode?: "scan" | "original";
  /** Optional non-destructive crop rectangle (0..1 normalized in rotated coordinates). */
  cropRect?: StudyDiagramBox;
  width: number;
  height: number;
  sizeBytes: number;
  /** Structured Appendix B page returned by the v3 AI conversion pipeline (stored verbatim). */
  structuredPage?: StructuredPage;
  /** Legacy structured ordered blocks for older converted pages (kept for backward compatibility). */
  typedBlocks?: StudyTypedBlock[];
  /** Which page version is active when typed content exists: "original" or "typed". */
  activeVersion?: "original" | "typed";
  /** Editable AI-extracted plain/markdown text saved alongside the original image. */
  typedText?: string;
  typedUpdatedAt?: string;
  /** Cropped original figures (default) and optional user-approved AI redraws. */
  diagrams?: StudyDiagramItem[];
  /** Per-page Read-mode annotations (highlighter, pen, underline, text notes) in 0..1 coordinates. */
  annotations?: PageAnnotation[];
  createdAt: string;
  updatedAt: string;
  isDeleted?: boolean;
  deletedAt?: string | null;
}

export interface StudyPagesOcrDiagramSuggestion {
  label?: string;
  box: StudyDiagramBox;
}

export interface StudyPagesOcrResponse {
  /** New v3 structured page matching Appendix B schema. */
  page?: StructuredPage;
  /** Legacy blocks array (kept optional for backward compatibility). */
  blocks?: StudyTypedBlock[];
  text: string;
  diagrams?: StudyPagesOcrDiagramSuggestion[];
  provider?: string;
  model?: string;
  promptVersion?: string;
  repairedCount?: number;
  fallbackCropCount?: number;
  pass2Added?: number;
}

export interface StudyPagesRedrawResponse {
  svg: string;
  provider?: string;
  model?: string;
}
