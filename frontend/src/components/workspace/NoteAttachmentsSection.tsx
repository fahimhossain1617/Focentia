"use client";

import React, { useState } from "react";
import { 
  Paperclip, Image as ImageIcon, FileText, Link2, ExternalLink, 
  Trash2, Download, Eye, ChevronDown, ChevronUp, Plus 
} from "lucide-react";
import type { NoteBlock } from "../../types";
import ConfirmDeleteModal from "../ui/ConfirmDeleteModal";

interface NoteAttachmentsSectionProps {
  blocks: NoteBlock[];
  onRemoveBlock: (blockId: string) => void;
  onPreviewImage?: (url: string) => void;
  onTriggerFileUpload?: () => void;
  onTriggerImageUpload?: () => void;
  onTriggerLinkModal?: () => void;
}

export const formatBytes = (bytes?: number) => {
  if (!bytes || bytes === 0) return "Unknown size";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

export default function NoteAttachmentsSection({
  blocks,
  onRemoveBlock,
  onPreviewImage,
  onTriggerFileUpload,
  onTriggerImageUpload,
  onTriggerLinkModal,
}: NoteAttachmentsSectionProps) {
  const [deleteTargetBlock, setDeleteTargetBlock] = useState<NoteBlock | null>(null);
  const [isExpanded, setIsExpanded] = useState(true);

  // Filter media blocks
  const mediaBlocks = blocks.filter(
    (b) => b.type === "image" || b.type === "file" || b.type === "link"
  );

  if (mediaBlocks.length === 0) {
    return (
      <div 
        className="mt-12 pt-6 border-t border-dashed rounded-2xl p-6 transition-all"
        style={{
          borderColor: "var(--border)",
          background: "var(--surface)"
        }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-[var(--secondary-soft)] text-[var(--secondary-ink)] border border-[var(--border)] shrink-0">
              <Paperclip size={18} />
            </div>
            <div>
              <h4 className="text-sm font-bold text-foreground">Attachments & Resources</h4>
              <p className="text-xs text-muted-foreground">
                Attach PDFs, documents, images, or web links to this note
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {onTriggerFileUpload && (
              <button
                type="button"
                onClick={onTriggerFileUpload}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--text)] bg-[var(--surface-muted)] hover:bg-[var(--secondary-soft)] border border-[var(--border)] transition-colors cursor-pointer"
              >
                <FileText size={14} className="text-[var(--secondary-ink)]" />
                <span>Attach File</span>
              </button>
            )}
            {onTriggerImageUpload && (
              <button
                type="button"
                onClick={onTriggerImageUpload}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--text)] bg-[var(--surface-muted)] hover:bg-[var(--secondary-soft)] border border-[var(--border)] transition-colors cursor-pointer"
              >
                <ImageIcon size={14} className="text-[var(--secondary-ink)]" />
                <span>Add Image</span>
              </button>
            )}
            {onTriggerLinkModal && (
              <button
                type="button"
                onClick={onTriggerLinkModal}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--text)] bg-[var(--surface-muted)] hover:bg-[var(--secondary-soft)] border border-[var(--border)] transition-colors cursor-pointer"
              >
                <Link2 size={14} className="text-[var(--secondary-ink)]" />
                <span>Add Link</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div 
      className="mt-12 pt-6 border-t rounded-2xl p-5 backdrop-blur-sm transition-all"
      style={{
        borderColor: "var(--border)",
        background: "var(--surface)"
      }}
    >
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          className="flex items-center gap-2 text-sm font-bold text-foreground hover:text-[var(--secondary-ink)] transition-colors cursor-pointer"
        >
          <Paperclip size={18} className="text-[var(--secondary-ink)] shrink-0" />
          <span>Attachments & Resources</span>
          <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-[var(--surface-muted)] text-[var(--text-muted)]">
            {mediaBlocks.length}
          </span>
          {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        <div className="flex items-center gap-1.5">
          {onTriggerFileUpload && (
            <button
              type="button"
              onClick={onTriggerFileUpload}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--secondary-soft)] text-[var(--secondary-ink)] border border-[var(--border)] hover:bg-[var(--primary-soft)] transition-all cursor-pointer shadow-none"
              title="Attach File"
            >
              <Plus size={12} strokeWidth={2.5} />
              <span>File</span>
            </button>
          )}
          {onTriggerImageUpload && (
            <button
              type="button"
              onClick={onTriggerImageUpload}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--secondary-soft)] text-[var(--secondary-ink)] border border-[var(--border)] hover:bg-[var(--primary-soft)] transition-all cursor-pointer shadow-none"
              title="Add Image"
            >
              <Plus size={12} strokeWidth={2.5} />
              <span>Image</span>
            </button>
          )}
          {onTriggerLinkModal && (
            <button
              type="button"
              onClick={onTriggerLinkModal}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--secondary-soft)] text-[var(--secondary-ink)] border border-[var(--border)] hover:bg-[var(--primary-soft)] transition-all cursor-pointer shadow-none"
              title="Add Link"
            >
              <Plus size={12} strokeWidth={2.5} />
              <span>Link</span>
            </button>
          )}
        </div>
      </div>

      {isExpanded && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 animate-fade-in">
          {mediaBlocks.map((block) => {
            if (block.type === "image") {
              return (
                <div 
                  key={block.id}
                  className="flex items-center gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--secondary)] transition-all group"
                >
                  <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-[var(--surface)] border border-[var(--border)] relative">
                    {block.url ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img 
                        src={block.url} 
                        alt={block.caption || "Attachment"} 
                        className="w-full h-full object-cover cursor-pointer" 
                        onClick={() => onPreviewImage?.(block.url!)}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[var(--text-muted)]">
                        <ImageIcon size={18} />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-[var(--text)] truncate" title={block.caption || block.fileName || "Attached Image"}>
                      {block.caption || block.fileName || "Attached Image"}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">
                      {block.fileSize ? formatBytes(block.fileSize) : "Image file"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100">
                    {block.url && (
                      <button
                        type="button"
                        onClick={() => onPreviewImage?.(block.url!)}
                        className="p-1.5 rounded-lg hover:bg-[var(--secondary-soft)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
                        title="View image"
                      >
                        <Eye size={14} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleteTargetBlock(block)}
                      className="p-1.5 rounded-lg hover:bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--danger)] transition-colors cursor-pointer"
                      title="Remove"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            }

            if (block.type === "file") {
              const isPdf = (block.fileName || "").toLowerCase().endsWith(".pdf") || block.fileType?.includes("pdf");
              return (
                <div 
                  key={block.id}
                  className="flex items-center gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--secondary)] transition-all group"
                >
                  <div className={`p-2.5 rounded-xl shrink-0 border border-[var(--border)] bg-[var(--secondary-soft)] ${isPdf ? 'text-[var(--danger)]' : 'text-[var(--secondary-ink)]'}`}>
                    <FileText size={20} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-[var(--text)] truncate" title={block.fileName}>
                      {block.fileName || "Attached Document"}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">
                      {formatBytes(block.fileSize)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100">
                    {block.url && (
                      <a
                        href={block.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={block.fileName || "attachment"}
                        className="p-1.5 rounded-lg hover:bg-[var(--secondary-soft)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
                        title="Download / Open file"
                      >
                        <Download size={14} />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleteTargetBlock(block)}
                      className="p-1.5 rounded-lg hover:bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--danger)] transition-colors cursor-pointer"
                      title="Remove"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            }

            if (block.type === "link") {
              return (
                <div 
                  key={block.id}
                  className="flex items-center gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--secondary)] transition-all group"
                >
                  <div className="p-2.5 rounded-xl shrink-0 bg-[var(--secondary-soft)] text-[var(--secondary-ink)] border border-[var(--border)]">
                    <Link2 size={20} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-[var(--text)] truncate" title={block.linkTitle}>
                      {block.linkTitle || block.linkDomain || "External Link"}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)] truncate">
                      {block.linkDomain || block.url}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100">
                    {block.url && (
                      <a
                        href={block.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 rounded-lg hover:bg-[var(--secondary-soft)] text-[var(--text-muted)] hover:text-[var(--secondary-ink)] transition-colors cursor-pointer"
                        title="Open link"
                      >
                        <ExternalLink size={14} />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleteTargetBlock(block)}
                      className="p-1.5 rounded-lg hover:bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--danger)] transition-colors cursor-pointer"
                      title="Remove"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            }

            return null;
          })}
        </div>
      )}

      <ConfirmDeleteModal
        isOpen={Boolean(deleteTargetBlock)}
        onClose={() => setDeleteTargetBlock(null)}
        onConfirm={() => {
          if (deleteTargetBlock) {
            onRemoveBlock(deleteTargetBlock.id);
          }
          setDeleteTargetBlock(null);
        }}
        title="Remove Attachment?"
        message={`Are you sure you want to remove "${
          deleteTargetBlock?.fileName ||
          deleteTargetBlock?.linkTitle ||
          deleteTargetBlock?.linkDomain ||
          "this attachment"
        }"?`}
        confirmLabel="Remove"
        cancelLabel="Cancel"
      />
    </div>
  );
}
