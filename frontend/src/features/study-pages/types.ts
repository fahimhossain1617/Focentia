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
  isDeleted?: boolean;
  deletedAt?: string | null;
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
  /** Compressed JPEG blob stored strictly in IndexedDB (never localStorage, never synced). */
  imageBlob: Blob;
  width: number;
  height: number;
  sizeBytes: number;
  /** Editable AI-extracted typed text saved alongside the original image. */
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
  text: string;
  diagrams?: StudyPagesOcrDiagramSuggestion[];
  provider?: string;
  model?: string;
}

export interface StudyPagesRedrawResponse {
  svg: string;
  provider?: string;
  model?: string;
}
