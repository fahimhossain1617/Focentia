"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  AlertCircle,
  ArrowUp,
  AudioLines,
  Camera,
  FileText,
  Image as ImageIcon,
  Link2,
  Mic,
  Plus,
  Square,
  X,
} from "lucide-react";
import GloryMarkdown from "@/components/ui/GloryMarkdown";
import MessageActionBar, { type MessageVote } from "@/components/ui/MessageActionBar";
import ThoughtLine from "@/components/ui/ThoughtLine";
import LatticeLoader from "@/components/ui/LatticeLoader";
import Spinner from "@/components/ui/Spinner";
import { useAppContext } from "@/context/AppContext";
import { useGloryRuntime } from "@/context/GloryRuntimeContext";
import { useGloryVoice } from "@/hooks/useGloryVoice";
import { prepareLectureAudioAttachment } from "@/lib/ai/gloryAudioAttachment";
import {
  fetchDriveLinkAttachment,
  preparePdfAttachment,
  resizeImageMax1600,
} from "@/lib/ai/gloryAttachments";
import { createDriveChip, createYouTubeChip } from "@/lib/ai/composerLinkUtils";
import { captureCameraPhotoNative } from "@/features/study-pages/studyPagesCapture";
import type { GloryComposerAttachment } from "@/types/glory";

export interface WebNotchGloryPanelProps {
  isDark: boolean;
  isBn: boolean;
  accentHex: string;
  onAccentHex: string;
  innerCardBg: string;
  glassBorder: string;
  textPrimary: string;
  textSecondary: string;
  onCollapseNotch: () => void;
  onOpenVoiceCard?: () => void;
  chatControlsSlot?: React.ReactNode;
}

export function WebNotchGloryPanel({
  isDark,
  isBn,
  accentHex,
  onAccentHex,
  innerCardBg,
  glassBorder,
  textPrimary,
  textSecondary,
  onCollapseNotch,
  onOpenVoiceCard,
  chatControlsSlot,
}: WebNotchGloryPanelProps) {
  const { showToast } = useAppContext();
  const {
    ownerId,
    canUseCamera,
    agent,
    isLimitExhausted,
    isGuestLimit,
    resetCountdownText,
    greetingText,
    submitGloryMessage,
  } = useGloryRuntime();

  const {
    messages,
    isThinking,
    isTyping,
    streamingText,
    gloryPhase,
    toolSteps,
    tokenStatus,
    maxPdfPages,
    error,
    stopGeneration,
  } = agent;

  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<GloryComposerAttachment[]>([]);
  const [plusOpen, setPlusOpen] = useState(false);
  const [linkKind, setLinkKind] = useState<"drive" | "youtube" | null>(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const [votes, setVotes] = useState<Record<string, MessageVote>>({});

  const limitLeftPercent =
    tokenStatus && tokenStatus.total > 0
      ? Math.max(0, Math.min(100, Math.round((tokenStatus.remaining / tokenStatus.total) * 100)))
      : 100;

  const handleCopyReply = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        showToast(isBn ? "কপি করা যায়নি।" : "Could not copy.", "info");
        return false;
      }
    },
    [isBn, showToast]
  );

  const handleShareReply = useCallback(
    async (text: string) => {
      try {
        if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
          await navigator.share({ text });
          return;
        }
        await navigator.clipboard.writeText(text);
        showToast(isBn ? "শেয়ারের জন্য কপি হয়েছে।" : "Copied to share.", "info");
      } catch {
        // User cancelled share or clipboard blocked
      }
    },
    [isBn, showToast]
  );

  const handleRetryReply = useCallback(
    (assistantIdx: number) => {
      if (isThinking || isTyping || isLimitExhausted) return;
      for (let i = assistantIdx - 1; i >= 0; i -= 1) {
        const prev = messages[i];
        if (prev?.role === "user" && prev.content?.trim()) {
          void submitGloryMessage({
            text: prev.content.trim(),
            mode: "default",
            notchMode: true,
          });
          return;
        }
      }
    },
    [isThinking, isTyping, isLimitExhausted, messages, submitGloryMessage]
  );

  const cameraRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const plusAreaRef = useRef<HTMLDivElement>(null);

  const {
    voiceState,
    error: voiceError,
    start: startVoice,
    stop: stopVoice,
    cancel: cancelVoice,
    retry: retryVoice,
    dismissError: dismissVoiceError,
  } = useGloryVoice({
    lang: isBn ? "bn" : "en",
    onTranscript: (nfcText) => {
      if (!nfcText) return;
      setInput((prev) => {
        const trimmed = prev.trimEnd();
        return trimmed ? `${trimmed} ${nfcText}` : nfcText;
      });
    },
  });

  const isListening = voiceState === "listening" || voiceState === "starting";
  const isTranscribing = voiceState === "transcribing";

  useEffect(() => {
    return () => {
      cancelVoice();
    };
  }, [ownerId, cancelVoice]);

  useEffect(() => {
    if (!plusOpen) return;
    const onDown = (e: MouseEvent) => {
      if (plusAreaRef.current && !plusAreaRef.current.contains(e.target as Node)) {
        setPlusOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [plusOpen]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, streamingText, isThinking, isTyping]);

  const adjustInputHeight = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    if (!input) {
      el.style.height = "26px";
      return;
    }
    el.style.height = "26px";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 26), 66)}px`;
  }, [input]);

  useEffect(() => {
    adjustInputHeight();
  }, [input, adjustInputHeight]);

  const handleSubmit = useCallback(async () => {
    if (isListening) {
      await stopVoice();
    }
    const uploading = attachments.some((a) => a.loading);
    if (uploading) {
      showToast(
        isBn ? "ফাইল এখনো প্রস্তুত হচ্ছে, একটু অপেক্ষা করো।" : "Attachment is still preparing.",
        "info"
      );
      return;
    }
    if ((!input.trim() && attachments.length === 0) || isLimitExhausted || isThinking || isTyping) {
      return;
    }
    const draftText = input;
    const draftAtts = attachments;
    setInput("");
    setAttachments([]);
    setPlusOpen(false);
    setLinkKind(null);
    await submitGloryMessage({
      text: draftText,
      attachments: draftAtts,
      mode: "default",
      notchMode: true,
    });
  }, [
    isListening,
    stopVoice,
    attachments,
    showToast,
    isBn,
    input,
    isLimitExhausted,
    isThinking,
    isTyping,
    submitGloryMessage,
  ]);

  const handleImageFile = async (file: File, prefix: "cam" | "img") => {
    const chipId = `${prefix}_${Date.now()}`;
    setAttachments((prev) => [
      ...prev,
      {
        id: chipId,
        kind: "image",
        name: file.name || "image.jpg",
        size: file.size,
        mime: file.type || "image/jpeg",
        loading: true,
      },
    ]);
    try {
      const prepared = await resizeImageMax1600(file, isBn ? "bn" : "en");
      setAttachments((prev) =>
        prev.map((a) =>
          a.id === chipId
            ? {
                ...a,
                loading: false,
                thumbnail: prepared.inlineBase64
                  ? `data:${prepared.mimeType};base64,${prepared.inlineBase64}`
                  : undefined,
                payload: { ...prepared, id: chipId },
              }
            : a
        )
      );
    } catch (err: any) {
      setAttachments((prev) => prev.filter((a) => a.id !== chipId));
      showToast(err?.message || (isBn ? "ছবি প্রস্তুত করা যায়নি।" : "Could not prepare photo."), "info");
    }
  };

  const handleLinkAttach = async () => {
    const clean = linkUrl.trim();
    const lang: "bn" | "en" = isBn ? "bn" : "en";
    if (!clean || !linkKind || linkBusy) return;
    if (linkKind === "youtube") {
      const res = createYouTubeChip(clean, attachments, lang);
      if (!res.ok || !res.chip) {
        showToast(res.error || (isBn ? "সঠিক YouTube লিংক দাও।" : "Please enter a valid YouTube link."), "info");
        return;
      }
      setAttachments((prev) => [...prev, res.chip!]);
      setLinkUrl("");
      setLinkKind(null);
      return;
    }

    const res = createDriveChip(clean, attachments, lang);
    if (!res.ok || !res.chip) {
      showToast(res.error || (isBn ? "সঠিক Drive লিংক দাও।" : "Please enter a valid Google Drive link."), "info");
      return;
    }
    const pendingChip = res.chip;
    const chipId = pendingChip.id;
    setLinkBusy(true);
    setAttachments((prev) => [...prev, { ...pendingChip, loading: true }]);
    try {
      const fetched = await fetchDriveLinkAttachment(clean, { lang });
      setAttachments((prev) =>
        prev.map((a) =>
          a.id === chipId
            ? {
                ...a,
                loading: false,
                name: fetched.name || a.name,
                mime: fetched.mimeType,
                size: fetched.sizeBytes || a.size,
                payload: { ...fetched, id: chipId },
              }
            : a
        )
      );
      setLinkUrl("");
      setLinkKind(null);
    } catch (err: any) {
      setAttachments((prev) => prev.filter((a) => a.id !== chipId));
      showToast(
        err?.message || (isBn ? "Drive লিংক পড়া যায়নি।" : "Could not load Drive link."),
        "info"
      );
    } finally {
      setLinkBusy(false);
    }
  };

  const pillSurface = isDark ? "rgba(22, 34, 61, 0.78)" : "rgba(239, 244, 251, 0.92)";
  const pillBorder = isDark ? "rgba(138, 174, 224, 0.24)" : "rgba(34, 58, 94, 0.14)";
  const popoverSurface = isDark ? "#0F1729" : "#FFFFFF";
  const hasConversation = messages.length > 0 || isThinking || isTyping;
  const hasDraft = input.trim().length > 0 || attachments.length > 0;

  const statusLabel =
    toolSteps.length > 0
      ? toolSteps[toolSteps.length - 1]
      : gloryPhase === "reading"
        ? isBn
          ? "পড়ছি…"
          : "Reading…"
        : gloryPhase === "acting"
          ? isBn
            ? "কাজ করছি…"
            : "Working…"
          : isBn
            ? "ভাবছি…"
            : "Thinking…";

  return (
    <div className="flex flex-col gap-2 w-full min-h-[210px] max-h-[60vh] md:max-h-[50vh] transition-all duration-250 ease-out overflow-hidden">
      {/* Hidden File Inputs inside Notch container so file pickers stay local */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void handleImageFile(f, "cam");
        }}
      />
      <input
        ref={imageRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void handleImageFile(f, "img");
        }}
      />
      <input
        ref={pdfRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const chipId = `pdf_${Date.now()}`;
          setAttachments((prev) => [
            ...prev,
            { id: chipId, kind: "pdf", name: f.name, size: f.size, mime: f.type || "application/pdf", loading: true },
          ]);
          try {
            const prepared = await preparePdfAttachment(f, {
              lang: isBn ? "bn" : "en",
              maxPdfPages,
            });
            setAttachments((prev) =>
              prev.map((a) => (a.id === chipId ? { ...a, loading: false, payload: { ...prepared, id: chipId } } : a))
            );
          } catch (err: any) {
            setAttachments((prev) => prev.filter((a) => a.id !== chipId));
            showToast(err?.message || (isBn ? "PDF পড়া যায়নি।" : "Could not read PDF."), "info");
          }
        }}
      />
      <input
        ref={audioRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const chipId = `aud_${Date.now()}`;
          setAttachments((prev) => [
            ...prev,
            { id: chipId, kind: "audio", name: f.name, size: f.size, mime: f.type || "audio/mpeg", loading: true },
          ]);
          try {
            const prepared = await prepareLectureAudioAttachment(f, { lang: isBn ? "bn" : "en" });
            setAttachments((prev) =>
              prev.map((a) => (a.id === chipId ? { ...a, loading: false, payload: { ...prepared, id: chipId } } : a))
            );
          } catch (err: any) {
            setAttachments((prev) => prev.filter((a) => a.id !== chipId));
            showToast(err?.message || (isBn ? "অডিও পড়া যায়নি।" : "Could not load audio."), "info");
          }
        }}
      />

      {/* Body: 4.1 Empty State OR 4.3 Active Conversation (100% Main-App Parity: ThoughtLine/LatticeLoader + MessageActionBar) */}
      {!hasConversation ? (
        <div className="flex-1 min-h-[120px] flex flex-col items-center justify-center text-center px-3 py-4">
          <p
            className="text-[13.5px] font-medium leading-snug"
            style={{ color: textPrimary }}
          >
            {greetingText}
          </p>
        </div>
      ) : (
        <div
          className="flex-1 min-h-[110px] overflow-y-auto pr-1 space-y-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {messages.map((msg, idx) => {
            const isUser = msg.role === "user";
            const isStreamingThis = idx === messages.length - 1 && (isThinking || isTyping);
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
              >
                {isUser ? (
                  <div
                    className="max-w-[88%] rounded-2xl rounded-br-sm px-3 py-1.5 text-[12px] leading-relaxed break-words"
                    style={{
                      background: accentHex,
                      color: onAccentHex,
                    }}
                  >
                    {msg.content}
                  </div>
                ) : (
                  <div className="w-full max-w-[97%] text-left">
                    <div
                      className="text-[12px] leading-relaxed break-words"
                      style={{ color: textPrimary }}
                    >
                      <GloryMarkdown content={msg.content || ""} plainOverlay lang={isBn ? "bn" : "en"} />
                    </div>
                    {!isStreamingThis && Boolean(msg.content?.trim()) && (
                      <div className="mt-0.5 origin-left scale-[0.92]">
                        <MessageActionBar
                          vote={votes[msg.id] ?? null}
                          onVote={(next) =>
                            setVotes((prev) => ({ ...prev, [msg.id]: next }))
                          }
                          onCopy={() => handleCopyReply(msg.content || "")}
                          onShare={() => handleShareReply(msg.content || "")}
                          onRetry={() => handleRetryReply(idx)}
                          limitLeftPercent={limitLeftPercent}
                          showLimitLeft={isGuestLimit || Boolean(tokenStatus && tokenStatus.total > 0)}
                          lang={isBn ? "bn" : "en"}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {isThinking && !streamingText && (
            <div className="py-1">
              {toolSteps.length === 1 ? (
                <LatticeLoader
                  label={toolSteps[0]}
                  doneLabel={isBn ? "সম্পন্ন" : "Done in"}
                  errorLabel={isBn ? "ব্যর্থ" : "Failed after"}
                  doneColor="var(--primary)"
                  cellSize={4}
                  gap={1.5}
                  fontSize={12}
                />
              ) : (
                <ThoughtLine
                  label={statusLabel}
                  doneLabel={isBn ? "ভেবেছি" : "Thought for"}
                  steps={toolSteps}
                  kind={gloryPhase === "reading" ? "reading" : "thinking"}
                  working={true}
                />
              )}
            </div>
          )}

          {isTyping && streamingText && (
            <div className="w-full max-w-[97%] text-[12px] leading-relaxed text-left" style={{ color: textPrimary }}>
              <GloryMarkdown content={streamingText} isStreaming animateReveal plainOverlay lang={isBn ? "bn" : "en"} />
            </div>
          )}

          {error && !isThinking && !isTyping && (
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--danger)]">
              <AlertCircle size={12} />
              <span>{error}</span>
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>
      )}

      {/* Selected Attachment Chips */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-1">
          {attachments.map((att) => (
            <span
              key={att.id}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] max-w-[180px]"
              style={{
                background: innerCardBg,
                border: `1px solid ${glassBorder}`,
                color: textPrimary,
              }}
            >
              {att.loading && <Spinner size={12} />}
              <span className="truncate">{att.name}</span>
              <button
                type="button"
                aria-label="Remove attachment"
                onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                className="opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Inline Drive / YouTube Link Input */}
      {linkKind && (
        <div
          className="flex items-center gap-1.5 px-2 py-1 rounded-xl"
          style={{ background: innerCardBg, border: `1px solid ${glassBorder}` }}
        >
          <input
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleLinkAttach();
              } else if (e.key === "Escape") {
                setLinkKind(null);
              }
            }}
            placeholder={
              linkKind === "youtube"
                ? isBn
                  ? "YouTube লিংক পেস্ট করো"
                  : "Paste YouTube URL"
                : isBn
                  ? "Google Drive লিংক পেস্ট করো"
                  : "Paste Google Drive URL"
            }
            className="ff-bare-input flex-1 min-w-0 bg-transparent text-[11px] outline-none"
            style={{ color: textPrimary }}
            autoFocus
          />
          <button
            type="button"
            disabled={linkBusy || !linkUrl.trim()}
            onClick={() => void handleLinkAttach()}
            className="px-2 py-0.5 rounded-lg text-[10.5px] font-semibold cursor-pointer disabled:opacity-50"
            style={{ background: accentHex, color: onAccentHex }}
          >
            {isBn ? "যুক্ত" : "Add"}
          </button>
          <button
            type="button"
            onClick={() => setLinkKind(null)}
            className="p-0.5 cursor-pointer"
            style={{ color: textSecondary }}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {/* Voice Dictation Inline Error */}
      {voiceError && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl text-[11px] bg-[var(--surface)] border border-[var(--danger)] text-[var(--danger)]">
          <span className="truncate">{voiceError}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button type="button" onClick={() => void retryVoice()} className="underline cursor-pointer">
              {isBn ? "আবার" : "Retry"}
            </button>
            <button type="button" onClick={dismissVoiceError} className="cursor-pointer">
              <X size={11} />
            </button>
          </div>
        </div>
      )}

      {chatControlsSlot}

      {/* 4.2 Chat Bar: Compact Single Glassmorphism Pill (+, Ask Glory AI input, Mic, Voice/Send) + Separate Round X Button */}
      <div
        ref={plusAreaRef}
        className="relative flex items-end gap-1.5 pt-0.5"
        style={{ background: "transparent", border: "none", boxShadow: "none" }}
      >
        {plusOpen && (
          <div
            className="absolute bottom-[calc(100%+8px)] left-0 w-[205px] rounded-2xl p-1.5 shadow-lg z-30 flex flex-col gap-0.5"
            style={{
              background: popoverSurface,
              border: `1px solid ${glassBorder}`,
            }}
          >
            {canUseCamera && (
              <button
                type="button"
                onClick={async () => {
                  setPlusOpen(false);
                  if (Capacitor.isNativePlatform()) {
                    const res = await captureCameraPhotoNative();
                    if (res.status === "ok" && res.blobs?.[0]) {
                      const f = new File([res.blobs[0]], `camera_${Date.now()}.jpg`, {
                        type: res.blobs[0].type || "image/jpeg",
                      });
                      void handleImageFile(f, "cam");
                    }
                  } else {
                    cameraRef.current?.click();
                  }
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[11.5px] text-left cursor-pointer hover:opacity-85"
                style={{ color: textPrimary }}
              >
                <Camera size={14} style={{ color: accentHex }} />
                <span>{isBn ? "ক্যামেরা" : "Camera"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPlusOpen(false);
                imageRef.current?.click();
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[11.5px] text-left cursor-pointer hover:opacity-85"
              style={{ color: textPrimary }}
            >
              <ImageIcon size={14} style={{ color: accentHex }} />
              <span>{isBn ? "ছবি" : "Photos"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlusOpen(false);
                pdfRef.current?.click();
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[11.5px] text-left cursor-pointer hover:opacity-85"
              style={{ color: textPrimary }}
            >
              <FileText size={14} style={{ color: accentHex }} />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlusOpen(false);
                audioRef.current?.click();
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[11.5px] text-left cursor-pointer hover:opacity-85"
              style={{ color: textPrimary }}
            >
              <AudioLines size={14} style={{ color: accentHex }} />
              <span>{isBn ? "অডিও" : "Audio"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlusOpen(false);
                setLinkKind("drive");
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[11.5px] text-left cursor-pointer hover:opacity-85"
              style={{ color: textPrimary }}
            >
              <Link2 size={14} style={{ color: accentHex }} />
              <span>Google Drive</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlusOpen(false);
                setLinkKind("youtube");
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[11.5px] text-left cursor-pointer hover:opacity-85"
              style={{ color: textPrimary }}
            >
              <Link2 size={14} style={{ color: accentHex }} />
              <span>YouTube</span>
            </button>
          </div>
        )}

        {/* Section B1–B5 Glass Composer Bar: [ capsule: + "Ask AI" ... icons ] gap 8px [ circle button ] */}
        <div
          className={`flex items-center gap-2 w-full ${isDark ? "gbar-scope-dark" : "gbar-scope-light"}`}
          style={{ background: "transparent", border: "none", boxShadow: "none" }}
        >
          <div
            className="gbar flex-1 min-w-0 flex items-center"
            style={{
              height: "50px",
              paddingLeft: "14px",
              paddingRight: "8px",
            }}
          >
            <button
              type="button"
              aria-label={isBn ? "সংযুক্তি যোগ করো" : "Add attachment"}
              aria-expanded={plusOpen}
              onClick={() => setPlusOpen((v) => !v)}
              className="gbar-btn relative z-10 w-[30px] h-[36px] flex items-center justify-center shrink-0 cursor-pointer bg-transparent border-0 outline-none"
              style={{ color: "var(--gbar-text)", transition: "transform 120ms ease" }}
            >
              <Plus size={20} strokeWidth={1.9} />
            </button>

            <input
              ref={inputRef as unknown as React.RefObject<HTMLInputElement>}
              type="text"
              value={input}
              disabled={isLimitExhausted}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder={
                isLimitExhausted
                  ? isBn
                    ? `সীমা শেষ (${resetCountdownText || "অপেক্ষা করো"})`
                    : `Limit reached (${resetCountdownText || "wait"})`
                  : isTranscribing
                    ? isBn
                      ? "প্রসেস হচ্ছে…"
                      : "Processing…"
                    : "Ask AI"
              }
              className="ff-bare-input relative z-10 flex-1 min-w-0 bg-transparent border-0 outline-none ring-0 focus:outline-none focus:ring-0 font-normal"
              style={{
                color: "var(--gbar-text)",
                fontSize: "14.5px",
                lineHeight: "1.35",
                marginLeft: "8px",
                marginRight: "6px",
                boxShadow: "none",
              }}
            />

            <div className="relative z-10 flex items-center gap-1 shrink-0">
              {/* Dictation mic (both Phone & PC) */}
              <button
                type="button"
                aria-label={
                  isListening
                    ? isBn
                      ? "শোনা বন্ধ করো"
                      : "Stop dictation"
                    : isBn
                      ? "মাইক্রোফোন"
                      : "Voice typing"
                }
                onClick={() => {
                  if (isListening) void stopVoice();
                  else void startVoice();
                }}
                disabled={isTranscribing}
                className="gbar-btn w-[36px] h-[36px] rounded-full flex items-center justify-center shrink-0 cursor-pointer border-0 outline-none"
                style={{
                  background: isListening ? accentHex : "transparent",
                  color: isListening ? onAccentHex : "var(--gbar-text)",
                  transition: "transform 120ms ease",
                }}
              >
                {isTranscribing ? <Spinner size={18} /> : <Mic size={20} strokeWidth={1.8} />}
              </button>

              {/* PC ONLY: Waveform inside capsule when idle (768px+ matching md:) */}
              {!hasDraft && !(isThinking || isTyping) && (
                <button
                  type="button"
                  aria-label={isBn ? "ভয়েস মোড" : "Voice mode"}
                  onClick={() => {
                    if (isListening) cancelVoice();
                    onOpenVoiceCard?.();
                  }}
                  className="gbar-btn gbar-pc-only w-[36px] h-[36px] rounded-full items-center justify-center shrink-0 cursor-pointer bg-transparent border-0 outline-none"
                  style={{ color: "var(--gbar-text)", transition: "transform 120ms ease" }}
                >
                  <AudioLines size={20} strokeWidth={1.8} />
                </button>
              )}

              {/* While busy -> Stop; while input has text -> Send button inside capsule at right end */}
              {(isThinking || isTyping) ? (
                <button
                  type="button"
                  aria-label={isBn ? "থামাও" : "Stop"}
                  onClick={stopGeneration}
                  className="gbar-btn w-[36px] h-[36px] rounded-full flex items-center justify-center shrink-0 cursor-pointer border-0 outline-none"
                  style={{ background: accentHex, color: onAccentHex, transition: "transform 120ms ease" }}
                >
                  <Square size={15} fill="currentColor" />
                </button>
              ) : hasDraft ? (
                <button
                  type="button"
                  aria-label={isBn ? "পাঠাও" : "Send"}
                  onClick={() => void handleSubmit()}
                  className="gbar-btn w-[36px] h-[36px] rounded-full flex items-center justify-center shrink-0 cursor-pointer border-0 outline-none"
                  style={{ background: accentHex, color: onAccentHex, transition: "transform 120ms ease" }}
                >
                  <ArrowUp size={18} strokeWidth={2} />
                </button>
              ) : null}
            </div>
          </div>

          {/* Separate 40px circle button (42px touch area), vertically centred */}
          {/* PHONE: Voice mode (waveform); no X on phone */}
          <button
            type="button"
            aria-label={isBn ? "ভয়েস মোড" : "Voice mode"}
            onClick={() => {
              if (isListening) cancelVoice();
              onOpenVoiceCard?.();
            }}
            className="gbar-phone-only w-[42px] h-[42px] items-center justify-center shrink-0 cursor-pointer bg-transparent border-0 outline-none p-0"
          >
            <span
              className="gorb w-[40px] h-[40px] flex items-center justify-center"
              style={{ color: "var(--gbar-text)" }}
            >
              <AudioLines size={20} strokeWidth={1.8} />
            </span>
          </button>

          {/* LAPTOP / PC: X closes the bar; circle does NOT change when typing */}
          <button
            type="button"
            aria-label={isBn ? "বন্ধ করো" : "Close"}
            onClick={() => {
              if (isListening) cancelVoice();
              setPlusOpen(false);
              setLinkKind(null);
              onCollapseNotch();
            }}
            className="gbar-pc-only w-[42px] h-[42px] items-center justify-center shrink-0 cursor-pointer bg-transparent border-0 outline-none p-0"
          >
            <span
              className="gorb w-[40px] h-[40px] flex items-center justify-center"
              style={{ color: "var(--gbar-text)" }}
            >
              <X size={19} strokeWidth={1.9} />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default WebNotchGloryPanel;
