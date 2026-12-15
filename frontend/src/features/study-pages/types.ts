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

export type StudyTypedBlockType =
  | "heading"
  | "paragraph"
  | "bullet"
  | "numbered"
  | "equation"
  | "figure"
  | "unreadable";

export interface StudyTypedBlock {
  id: string;
  type: StudyTypedBlockType;
  /** Main text (heading/paragraph/bullet/numbered), raw LaTeX (equation), or note (unreadable). */
  text?: string;
  /** Optional numbering prefix for "numbered" blocks (e.g., "1.", "Q.1", "(1)"). */
  numberLabel?: string;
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
  /** Which visual version of the photo is shown: "scan" (default for new captures) or "original". */
  displayMode?: "scan" | "original";
  /** Optional non-destructive crop rectangle (0..1 normalized in rotated coordinates). */
  cropRect?: StudyDiagramBox;
  width: number;
  height: number;
  sizeBytes: number;
  /** Structured ordered blocks for the AI typeset page version (Part 8). */
  typedBlocks?: StudyTypedBlock[];
  /** Which page version is active when typedBlocks exists: "original" or "typed". */
  activeVersion?: "original" | "typed";
  /** Editable AI-extracted plain/markdown text saved alongside the original image. */
  typedText?: string;
  typedUpdatedAt?: string;
  /** Cropped original figures (default) and optional user-approved AI redraws. */
  diagrams?: StudyDiagramItem[];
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
  blocks: StudyTypedBlock[];
  text: string;
  diagrams?: StudyPagesOcrDiagramSuggestion[];
  provider?: string;
  model?: string;
  pass2Added?: number;
}

export interface StudyPagesRedrawResponse {
  svg: string;
  provider?: string;
  model?: string;
}
