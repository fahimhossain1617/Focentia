"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Cancel01Icon,
  Copy01Icon,
  Download01Icon,
  File02Icon,
  HeadphonesIcon,
  Link01Icon,
  Pdf01Icon,
  Tick02Icon,
  YoutubeIcon,
} from "@hugeicons/core-free-icons";
import { backNavigationStack } from "@/lib/backNavigationStack";
import {
  formatRealFileSize,
  getComposerAttachmentLocal,
} from "@/lib/ai/attachmentStorage";
import type { GloryComposerAttachment } from "@/types/glory";

export interface AttachmentPreviewModalProps {
  attachment: GloryComposerAttachment | null;
  open: boolean;
  onClose: () => void;
  ownerId?: string | null;
  lang?: "en" | "bn";
}

function base64ToBlobUrl(dataOrBase64: string, mime: string): string | null {
  try {
    if (typeof window === "undefined" || !dataOrBase64) return null;
    let rawMime = mime || "application/pdf";
    let b64 = dataOrBase64;
    if (dataOrBase64.startsWith("data:")) {
      const commaIdx = dataOrBase64.indexOf(",");
      if (commaIdx === -1) return null;
      const header = dataOrBase64.slice(5, commaIdx);
      const semiIdx = header.indexOf(";");
      if (semiIdx > 0) rawMime = header.slice(0, semiIdx);
      b64 = dataOrBase64.slice(commaIdx + 1);
    }
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: rawMime });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export function AttachmentPreviewModal({
  attachment,
  open,
  onClose,
  ownerId,
  lang = "en",
}: AttachmentPreviewModalProps) {
  const reduce = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loadingStored, setLoadingStored] = useState(false);
  const [storedData, setStoredData] = useState<{
    dataUrl?: string;
    textContent?: string;
    url?: string;
  } | null>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfFallbackFailed, setPdfFallbackFailed] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Reset per-attachment transient state when modal closes or switches item
  useEffect(() => {
    if (!open) {
      setCopied(false);
      setPdfFallbackFailed(false);
      return;
    }
    setCopied(false);
    setPdfFallbackFailed(false);
  }, [open, attachment?.id]);

  // Register Android / browser Back button via centralized LIFO stack
  useEffect(() => {
    if (!open || !attachment) return;
    let closedByBack = false;
    const token = backNavigationStack.push({
      subViewName: "glory_attachment_preview",
      onBack: () => {
        closedByBack = true;
        onCloseRef.current();
      },
    });
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = prevOverflow;
      if (!closedByBack) {
        backNavigationStack.remove(token);
      }
    };
  }, [open, attachment]);

  // Lazily load persisted local attachment payload strictly for active owner if inline content is absent
  useEffect(() => {
    if (!open || !attachment) {
      setStoredData(null);
      return;
    }
    const needsLookup =
      Boolean(attachment.blobRef) &&
      ((attachment.kind === "text" && !attachment.textContent && !attachment.payload?.textContent) ||
        (attachment.kind === "image" && !attachment.thumbnail && !attachment.payload?.inlineBase64 && !attachment.url) ||
        ((attachment.kind === "pdf" || attachment.kind === "drive") &&
          !attachment.payload?.inlineBase64 &&
          !attachment.url));

    if (!needsLookup || !attachment.blobRef) {
      setStoredData(null);
      setLoadingStored(false);
      return;
    }

    let cancelled = false;
    setLoadingStored(true);
    getComposerAttachmentLocal(ownerId, attachment.blobRef)
      .then((rec) => {
        if (cancelled) return;
        if (rec) {
          setStoredData({
            dataUrl: rec.dataUrl,
            textContent: rec.textContent,
            url: rec.url,
          });
        } else {
          setStoredData(null);
        }
      })
      .catch(() => {
        if (!cancelled) setStoredData(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingStored(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, attachment, ownerId]);

  const resolvedText = useMemo(() => {
    if (!attachment) return "";
    return attachment.textContent ?? attachment.payload?.textContent ?? storedData?.textContent ?? "";
  }, [attachment, storedData]);

  const resolvedImageSrc = useMemo(() => {
    if (!attachment || attachment.kind !== "image") return "";
    if (attachment.thumbnail) return attachment.thumbnail;
    if (attachment.payload?.inlineBase64) {
      const b64 = attachment.payload.inlineBase64;
      if (b64.startsWith("data:")) return b64;
      const mime = attachment.payload.mimeType || attachment.mime || "image/jpeg";
      return `data:${mime};base64,${b64}`;
    }
    if (storedData?.dataUrl) return storedData.dataUrl;
    return attachment.url || storedData?.url || "";
  }, [attachment, storedData]);

  const resolvedLinkUrl = useMemo(() => {
    if (!attachment) return "";
    return attachment.url || attachment.payload?.youtubeUrl || storedData?.url || "";
  }, [attachment, storedData]);

  // Create and cleanly revoke blob URL for PDF / Drive PDF previews
  useEffect(() => {
    if (!open || !attachment || (attachment.kind !== "pdf" && attachment.kind !== "drive")) {
      setPdfBlobUrl(null);
      return;
    }
    const rawData = attachment.payload?.inlineBase64 || storedData?.dataUrl || "";
    const mime = attachment.payload?.mimeType || attachment.mime || "application/pdf";
    let created: string | null = null;
    if (rawData) {
      created = base64ToBlobUrl(rawData, mime);
    }
    setPdfBlobUrl(created);

    return () => {
      if (created) {
        URL.revokeObjectURL(created);
      }
    };
  }, [open, attachment, storedData]);

  const handleCopyText = useCallback(async () => {
    if (!resolvedText) return;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(resolvedText);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = resolvedText;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    }
  }, [resolvedText]);

  if (!mounted) return null;

  const isText = attachment?.kind === "text";
  const isImage = attachment?.kind === "image";
  const isPdf = attachment?.kind === "pdf" || attachment?.kind === "drive";

  const activePdfSrc = pdfBlobUrl || (resolvedLinkUrl && /^https?:\/\//i.test(resolvedLinkUrl) ? resolvedLinkUrl : "");
  const isPdfInlineSafe = Boolean(pdfBlobUrl) || (/^https?:\/\/.*\.pdf(\?|#|$)/i.test(activePdfSrc));

  const transitionEase: [number, number, number, number] = [0.22, 1, 0.36, 1];

  const modalWidthStyle: React.CSSProperties = isImage
    ? { maxWidth: "min(92vw, 960px)", width: "auto" }
    : isPdf
      ? { width: "min(94vw, 820px)", height: "min(86vh, 780px)" }
      : { width: "min(92vw, 560px)", maxHeight: "min(78vh, 620px)" };

  const kindLabel = (() => {
    if (!attachment) return "";
    if (attachment.kind === "text") return lang === "bn" ? "টেক্সট ফাইল" : "Text file";
    if (attachment.kind === "pdf") return "PDF";
    if (attachment.kind === "drive") return "Google Drive";
    if (attachment.kind === "image") return lang === "bn" ? "ছবি" : "Image";
    if (attachment.kind === "audio") return lang === "bn" ? "অডিও" : "Audio";
    if (attachment.kind === "youtube") return "YouTube";
    return lang === "bn" ? "ফাইল" : "File";
  })();

  const fontStack = "var(--font-geist-sans), var(--font-bengali), system-ui, sans-serif";

  return createPortal(
    <AnimatePresence>
      {open && attachment ? (
        <motion.div
          key="glory-att-preview-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={attachment.name}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={reduce ? { duration: 0 } : { duration: 0.2, ease: transitionEase }}
          onClick={onClose}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
            background: "var(--picker-overlay, rgba(10, 14, 26, 0.72))",
            backdropFilter: "blur(6px)",
            WebkitBackdropFilter: "blur(6px)",
            fontFamily: fontStack,
            letterSpacing: 0,
          }}
        >
          <motion.div
            key={`glory-att-preview-panel-${attachment.id}`}
            initial={reduce ? { opacity: 1 } : { opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={reduce ? { duration: 0 } : { duration: 0.22, ease: transitionEase }}
            onClick={(e) => e.stopPropagation()}
            style={{
              ...modalWidthStyle,
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              borderRadius: "18px",
              background: "var(--surface)",
              border: "1px solid var(--border)",
              color: "var(--text)",
              boxShadow: "0 20px 50px rgba(10, 14, 26, 0.28)",
              fontFamily: fontStack,
              letterSpacing: 0,
            }}
          >
            {/* Header */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                padding: "12px 14px",
                borderBottom: "1px solid var(--border)",
                background: "var(--surface-muted)",
                flexShrink: 0,
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  title={attachment.name}
                  style={{
                    fontSize: "14px",
                    fontWeight: 600,
                    color: "var(--text)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    letterSpacing: 0,
                  }}
                >
                  {attachment.name}
                </div>
                <div
                  style={{
                    marginTop: "2px",
                    fontSize: "12px",
                    color: "var(--text-muted)",
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    letterSpacing: 0,
                  }}
                >
                  <span>{kindLabel}</span>
                  {attachment.size > 0 ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{formatRealFileSize(attachment.size)}</span>
                    </>
                  ) : null}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                {isText ? (
                  <button
                    type="button"
                    onClick={handleCopyText}
                    disabled={!resolvedText}
                    aria-label={copied ? (lang === "bn" ? "কপি হয়েছে" : "Copied") : (lang === "bn" ? "কপি করো" : "Copy")}
                    title={copied ? (lang === "bn" ? "কপি হয়েছে" : "Copied") : (lang === "bn" ? "কপি করো" : "Copy")}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: "34px",
                      height: "34px",
                      borderRadius: "10px",
                      border: "1px solid var(--border)",
                      background: copied ? "var(--primary-soft)" : "var(--surface)",
                      color: copied ? "var(--primary)" : "var(--text)",
                      cursor: resolvedText ? "pointer" : "default",
                      opacity: resolvedText ? 1 : 0.5,
                      transition: "background-color 150ms ease, color 150ms ease, border-color 150ms ease",
                    }}
                  >
                    <HugeiconsIcon icon={copied ? Tick02Icon : Copy01Icon} size={17} strokeWidth={2} />
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={onClose}
                  aria-label={lang === "bn" ? "বন্ধ করো" : "Close"}
                  title={lang === "bn" ? "বন্ধ করো" : "Close"}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "34px",
                    height: "34px",
                    borderRadius: "10px",
                    border: "1px solid var(--border)",
                    background: "var(--surface)",
                    color: "var(--text)",
                    cursor: "pointer",
                  }}
                >
                  <HugeiconsIcon icon={Cancel01Icon} size={17} strokeWidth={2.2} />
                </button>
              </div>
            </div>

            {/* Body */}
            {isText ? (
              <div
                style={{
                  flex: 1,
                  minHeight: "120px",
                  overflow: "auto",
                  padding: "16px",
                  background: "var(--surface)",
                }}
              >
                {loadingStored ? (
                  <p style={{ margin: 0, fontSize: "13px", color: "var(--text-muted)" }}>
                    {lang === "bn" ? "লোড হচ্ছে…" : "Loading…"}
                  </p>
                ) : resolvedText ? (
                  <pre
                    style={{
                      margin: 0,
                      whiteSpace: "pre-wrap",
                      wordBreak: "break-word",
                      overflowWrap: "anywhere",
                      fontFamily: fontStack,
                      fontSize: "14px",
                      lineHeight: 1.6,
                      letterSpacing: 0,
                      color: "var(--text)",
                      userSelect: "text",
                      WebkitUserSelect: "text",
                    }}
                  >
                    {resolvedText}
                  </pre>
                ) : (
                  <p style={{ margin: 0, fontSize: "13px", color: "var(--text-muted)" }}>
                    {lang === "bn" ? "এই টেক্সট ফাইলের কন্টেন্ট পাওয়া যায়নি।" : "No text content available for this chip."}
                  </p>
                )}
              </div>
            ) : isImage ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "12px",
                  background: "var(--surface-muted)",
                  overflow: "auto",
                }}
              >
                {loadingStored ? (
                  <div style={{ padding: "36px 24px", fontSize: "13px", color: "var(--text-muted)" }}>
                    {lang === "bn" ? "ছবি লোড হচ্ছে…" : "Loading image…"}
                  </div>
                ) : resolvedImageSrc ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={resolvedImageSrc}
                    alt={attachment.name}
                    style={{
                      display: "block",
                      maxWidth: "min(88vw, 920px)",
                      maxHeight: "min(76vh, 760px)",
                      width: "auto",
                      height: "auto",
                      objectFit: "contain",
                      borderRadius: "10px",
                      border: "1px solid var(--border)",
                      background: "var(--surface)",
                    }}
                  />
                ) : (
                  <div style={{ padding: "36px 24px", fontSize: "13px", color: "var(--text-muted)" }}>
                    {lang === "bn" ? "ছবি প্রিভিউ পাওয়া যায়নি।" : "Image preview unavailable."}
                  </div>
                )}
              </div>
            ) : isPdf ? (
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: "flex",
                  flexDirection: "column",
                  background: "var(--surface-muted)",
                }}
              >
                {loadingStored ? (
                  <div
                    style={{
                      flex: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "13px",
                      color: "var(--text-muted)",
                    }}
                  >
                    {lang === "bn" ? "PDF লোড হচ্ছে…" : "Loading PDF…"}
                  </div>
                ) : activePdfSrc && isPdfInlineSafe && !pdfFallbackFailed ? (
                  <>
                    <object
                      data={activePdfSrc}
                      type="application/pdf"
                      aria-label={attachment.name}
                      style={{
                        flex: 1,
                        width: "100%",
                        minHeight: "360px",
                        border: 0,
                        background: "var(--surface)",
                      }}
                    >
                      <iframe
                        src={activePdfSrc}
                        title={attachment.name}
                        onError={() => setPdfFallbackFailed(true)}
                        style={{
                          width: "100%",
                          height: "100%",
                          minHeight: "360px",
                          border: 0,
                          background: "var(--surface)",
                        }}
                      />
                    </object>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "10px",
                        padding: "10px 14px",
                        borderTop: "1px solid var(--border)",
                        background: "var(--surface)",
                        flexShrink: 0,
                      }}
                    >
                      <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                        {attachment.payload?.pageCount
                          ? lang === "bn"
                            ? `${attachment.payload.pageCount} পৃষ্ঠা`
                            : `${attachment.payload.pageCount} pages`
                          : kindLabel}
                      </span>
                      <a
                        href={activePdfSrc}
                        download={pdfBlobUrl ? attachment.name : undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "6px",
                          padding: "7px 12px",
                          borderRadius: "10px",
                          background: "var(--primary)",
                          color: "var(--on-primary)",
                          fontSize: "13px",
                          fontWeight: 500,
                          textDecoration: "none",
                        }}
                      >
                        <HugeiconsIcon icon={Download01Icon} size={15} strokeWidth={2} />
                        <span>{pdfBlobUrl ? (lang === "bn" ? "ডাউনলোড / খুলুন" : "Download / Open") : (lang === "bn" ? "খুলুন" : "Open")}</span>
                      </a>
                    </div>
                  </>
                ) : (
                  <div
                    style={{
                      flex: 1,
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "12px",
                      padding: "32px 20px",
                      textAlign: "center",
                    }}
                  >
                    <div
                      style={{
                        width: "52px",
                        height: "52px",
                        borderRadius: "14px",
                        background: "var(--primary-soft)",
                        color: "var(--primary)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <HugeiconsIcon icon={Pdf01Icon} size={26} strokeWidth={1.8} />
                    </div>
                    <div>
                      <div style={{ fontSize: "15px", fontWeight: 600, color: "var(--text)" }}>
                        {attachment.name}
                      </div>
                      <div style={{ marginTop: "4px", fontSize: "13px", color: "var(--text-muted)" }}>
                        {attachment.size > 0 ? formatRealFileSize(attachment.size) : kindLabel}
                        {attachment.payload?.pageCount
                          ? ` · ${attachment.payload.pageCount} ${lang === "bn" ? "পৃষ্ঠা" : "pages"}`
                          : ""}
                      </div>
                    </div>
                    {activePdfSrc ? (
                      <a
                        href={activePdfSrc}
                        download={pdfBlobUrl ? attachment.name : undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "6px",
                          padding: "9px 16px",
                          borderRadius: "12px",
                          background: "var(--primary)",
                          color: "var(--on-primary)",
                          fontSize: "13px",
                          fontWeight: 500,
                          textDecoration: "none",
                        }}
                      >
                        <HugeiconsIcon icon={Download01Icon} size={16} strokeWidth={2} />
                        <span>{pdfBlobUrl ? (lang === "bn" ? "ডাউনলোড করো" : "Download PDF") : (lang === "bn" ? "লিংক খুলুন" : "Open Link")}</span>
                      </a>
                    ) : (
                      <p style={{ margin: 0, maxWidth: "320px", fontSize: "12.5px", color: "var(--text-muted)", lineHeight: 1.5 }}>
                        {lang === "bn"
                          ? "এই PDF-টি এই ডিভাইসে ইনলাইন প্রিভিউর জন্য সংরক্ষিত নেই, তবে চ্যাটে যুক্ত রয়েছে।"
                          : "Inline preview is unavailable on this device for this file, though it remains attached to your chat."}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "12px",
                  padding: "32px 20px",
                  textAlign: "center",
                  background: "var(--surface)",
                }}
              >
                <div
                  style={{
                    width: "48px",
                    height: "48px",
                    borderRadius: "14px",
                    background: "var(--secondary-soft)",
                    color: "var(--secondary)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <HugeiconsIcon
                    icon={
                      attachment.kind === "audio"
                        ? HeadphonesIcon
                        : attachment.kind === "youtube"
                          ? YoutubeIcon
                          : File02Icon
                    }
                    size={24}
                    strokeWidth={1.8}
                  />
                </div>
                <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--text)" }}>
                  {attachment.name}
                </div>
                {attachment.size > 0 ? (
                  <div style={{ fontSize: "12.5px", color: "var(--text-muted)" }}>
                    {formatRealFileSize(attachment.size)}
                  </div>
                ) : null}
                {resolvedLinkUrl ? (
                  <a
                    href={resolvedLinkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "8px 14px",
                      borderRadius: "10px",
                      background: "var(--primary)",
                      color: "var(--on-primary)",
                      fontSize: "13px",
                      fontWeight: 500,
                      textDecoration: "none",
                    }}
                  >
                    <HugeiconsIcon icon={Link01Icon} size={15} strokeWidth={2} />
                    <span>{lang === "bn" ? "খুলুন" : "Open"}</span>
                  </a>
                ) : null}
              </div>
            )}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}

export default AttachmentPreviewModal;
