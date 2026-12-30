"use client";

import React, { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Mic, MicOff, X } from "lucide-react";
import GloryMarkdown from "@/components/ui/GloryMarkdown";
import MessageActionBar, { type MessageVote } from "@/components/ui/MessageActionBar";
import ThoughtLine from "@/components/ui/ThoughtLine";
import LatticeLoader from "@/components/ui/LatticeLoader";
import { PurpleSilkWaveCanvas } from "./PurpleSilkWaveCanvas";
import type { VoiceSessionState } from "./voice-kit/voice-session";

export interface NotchVoiceMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export interface NotchVoiceCardProps {
  isDark: boolean;
  isBn: boolean;
  sessionState: VoiceSessionState;
  rmsLevel: number;
  isTranscribing: boolean;
  isThinking: boolean;
  isTyping: boolean;
  gloryPhase?: string;
  toolSteps?: string[];
  streamingText?: string;
  liveTranscript?: string;
  errorMsg?: string | null;
  messages: NotchVoiceMessageItem[];
  limitLeftPercent?: number;
  showLimitLeft?: boolean;
  /** Android phone ONLY: shows Screen Share icon in top-right instead of X. */
  showScreenShareTopRight?: boolean;
  isScreenSharing?: boolean;
  onScreenShareClick?: () => void;
  onClose: () => void;
  onToggleMic: () => void;
  onCopyReply?: (text: string) => Promise<boolean> | boolean;
  onShareReply?: (text: string) => Promise<void> | void;
  onRegenerateReply?: (assistantIdx: number) => void;
  onVoteReply?: (messageId: string, vote: MessageVote) => void;
  className?: string;
}

/**
 * Standalone borderless glassmorphism Notch Voice Card (demo-card.html & ui.css).
 * Replaces the normal Notch panel when conversational Voice is activated.
 * Always starts with a new empty chat, uses real GloryMarkdown + MessageActionBar + ThoughtLine/LatticeLoader,
 * and embeds the 16:9 silk-wave.js canvas cleanly.
 */
export function NotchVoiceCard({
  isDark,
  isBn,
  sessionState,
  rmsLevel,
  isTranscribing,
  isThinking,
  isTyping,
  gloryPhase,
  toolSteps = [],
  streamingText = "",
  liveTranscript = "",
  errorMsg = null,
  messages,
  limitLeftPercent = 100,
  showLimitLeft = false,
  showScreenShareTopRight = false,
  isScreenSharing = false,
  onScreenShareClick,
  onClose,
  onToggleMic,
  onCopyReply,
  onShareReply,
  onRegenerateReply,
  onVoteReply,
  className = "",
}: NotchVoiceCardProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [votes, setVotes] = useState<Record<string, MessageVote>>({});
  const isNativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  void showScreenShareTopRight;

  const isOff = sessionState === "off";
  const isListening = sessionState === "listening" || sessionState === "starting";
  const showThinking = isThinking || sessionState === "thinking";
  const showStreaming = (isTyping || sessionState === "replying") && Boolean(streamingText);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, streamingText, liveTranscript, showThinking, showStreaming, errorMsg]);

  const thinkingLabel =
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

  const statusText = errorMsg
    ? errorMsg
    : isTranscribing
      ? isBn
        ? "তোমার কথা বুঝতেছি…"
        : "Processing speech…"
      : showThinking || showStreaming
        ? thinkingLabel
        : isOff
          ? isBn
            ? "মাইক বন্ধ। কথা বলতে মাইকে ট্যাপ করো।"
            : "Mic is off. Tap mic to continue."
          : sessionState === "starting"
            ? isBn
              ? "মাইক চালু হচ্ছে…"
              : "Starting mic…"
            : isBn
              ? "বলো, আমি শুনছি…"
              : "Listening…";

  const handleCopy = async (text: string) => {
    if (onCopyReply) return onCopyReply(text);
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  };

  const handleShare = async (text: string) => {
    if (onShareReply) {
      await onShareReply(text);
      return;
    }
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
    } catch {}
  };

  const hasContent =
    messages.length > 0 ||
    Boolean(liveTranscript) ||
    Boolean(streamingText) ||
    showThinking ||
    showStreaming;

  const panelGlassBg = isDark ? "rgba(17, 24, 39, 0.94)" : "rgba(255, 255, 255, 0.94)";
  const glassBorder = isDark ? "#1F2937" : "#DCE5F0";

  return (
    <div
      className={`select-none w-full flex flex-col items-stretch overflow-hidden ${isDark ? "gbar-scope-dark" : "gbar-scope-light"} ${className}`}
      style={{
        background: panelGlassBg,
        border: `1px solid ${glassBorder}`,
        backdropFilter: "blur(26px) saturate(165%)",
        WebkitBackdropFilter: "blur(26px) saturate(165%)",
        boxShadow: isDark
          ? "0 18px 42px rgba(0, 0, 0, 0.48)"
          : "0 16px 38px rgba(15, 23, 42, 0.16)",
        borderRadius: "24px",
        padding: "20px 16px 16px",
        minHeight: "204px",
      }}
    >
      {/* Status text centred cleanly at top */}
      <div
        className="text-center text-[14px] font-medium px-3 pt-0.5 pb-1"
        style={{
          color: errorMsg
            ? "var(--danger, #EF4444)"
            : isDark
              ? "#B4C0D3"
              : "#3F4F68",
        }}
      >
        {statusText}
      </div>

      {/* Recognised text (max 3 lines) & conversation replies above the wave */}
      {hasContent && (
        <div
          ref={scrollRef}
          className="px-2 max-h-[180px] overflow-y-auto flex flex-col gap-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {messages.map((msg, idx) => {
            const isUser = msg.role === "user";
            if (isUser) {
              return (
                <div
                  key={msg.id}
                  className="ml-auto self-end max-w-[82%] rounded-[16px] px-3 py-1.5 text-[13.5px] text-left break-words"
                  style={{
                    background: isDark ? "#3A67B0" : "#223A5E",
                    color: "#FFFFFF",
                  }}
                >
                  {msg.content}
                </div>
              );
            }
            return (
              <div key={msg.id} className="text-[13.5px] text-left self-start w-full">
                <GloryMarkdown content={msg.content} plainOverlay lang={isBn ? "bn" : "en"} />
                <div className="mt-1">
                  <MessageActionBar
                    vote={votes[msg.id] ?? null}
                    onVote={(next) => {
                      setVotes((prev) => ({ ...prev, [msg.id]: next }));
                      onVoteReply?.(msg.id, next);
                    }}
                    onCopy={() => handleCopy(msg.content)}
                    onShare={() => handleShare(msg.content)}
                    onRetry={() => onRegenerateReply?.(idx)}
                    limitLeftPercent={limitLeftPercent}
                    showLimitLeft={showLimitLeft}
                    lang={isBn ? "bn" : "en"}
                  />
                </div>
              </div>
            );
          })}

          {liveTranscript &&
            messages[messages.length - 1]?.content !== liveTranscript && (
              <div
                className="ml-auto self-end max-w-[82%] rounded-[16px] px-3 py-1.5 text-[13.5px] text-left line-clamp-3 break-words"
                style={{
                  background: isDark ? "#3A67B0" : "#223A5E",
                  color: "#FFFFFF",
                }}
              >
                {liveTranscript}
              </div>
            )}

          {showThinking && !streamingText && (
            <div className="py-1 flex justify-start self-start">
              {toolSteps.length === 1 ? (
                <LatticeLoader
                  label={toolSteps[0]}
                  doneLabel={isBn ? "সম্পন্ন" : "Done"}
                  errorLabel={isBn ? "ব্যর্থ" : "Failed"}
                  cellSize={4}
                  gap={1.5}
                  fontSize={12}
                  showTimer={false}
                />
              ) : (
                <ThoughtLine
                  label={thinkingLabel}
                  doneLabel={isBn ? "ভেবেছি" : "Thought"}
                  steps={toolSteps}
                  kind={gloryPhase === "reading" ? "reading" : "thinking"}
                  working={true}
                  showTimer={false}
                />
              )}
            </div>
          )}

          {showStreaming && (
            <div className="text-[13.5px] text-left self-start w-full">
              <GloryMarkdown
                content={streamingText}
                isStreaming
                animateReveal
                plainOverlay
                lang={isBn ? "bn" : "en"}
              />
            </div>
          )}
        </div>
      )}

      {/* 16:9 WebGL Silk Wave rendered directly on canvas (zero iframe); wrapper height 58px anchors visible wave cleanly */}
      <div
        className="w-full pointer-events-none flex items-center justify-center overflow-visible"
        style={{
          background: "transparent",
          height: "58px",
          marginTop: hasContent ? "8px" : "18px",
          marginBottom: "0px",
        }}
      >
        <PurpleSilkWaveCanvas
          externalLevel={rmsLevel}
          isDark={isDark}
          isActive={isListening || showThinking || showStreaming}
        />
      </div>

      {/* Bottom Controls: Android Screen Share (left of Mic, native Android only) | Mic (centered 56px) | Close X (right of Mic) */}
      <div className="relative z-10 grid grid-cols-[1fr_auto_1fr] items-center gap-5 pt-0 pb-0">
        <div className="flex justify-end">
          {isNativeAndroid && onScreenShareClick ? (
            <button
              type="button"
              onClick={onScreenShareClick}
              aria-label={isBn ? "স্ক্রিন শেয়ার" : "Screen share"}
              title={isBn ? "স্ক্রিন শেয়ার" : "Screen share"}
              className="gbar-btn relative w-[42px] h-[42px] rounded-full inline-flex items-center justify-center cursor-pointer border-0 outline-none"
              style={
                isScreenSharing
                  ? {
                      background: isDark ? "#3A67B0" : "#223A5E",
                      color: "#FFFFFF",
                    }
                  : {
                      background: isDark ? "rgba(255,255,255,0.10)" : "rgba(34,58,94,0.08)",
                      color: isDark ? "#F5F7FA" : "#111827",
                    }
              }
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M13 4H6a3 3 0 0 0-3 3v7a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-2" />
                <path d="M8.5 21h7M12 17v4" />
                <path d="M16 3.5h5v5M21 3.5l-6 6" />
              </svg>
              {isScreenSharing && (
                <span
                  className="absolute top-[2px] right-[2px] w-[8px] h-[8px] rounded-full"
                  style={{ background: "#EF4444", border: "1px solid #FFFFFF" }}
                />
              )}
            </button>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onToggleMic}
          aria-label={
            isOff
              ? isBn
                ? "কথা বলা শুরু করো"
                : "Resume microphone"
              : isBn
                ? "মাইক থামাও"
                : "Turn microphone off"
          }
          className="gbar-btn w-[56px] h-[56px] rounded-full inline-flex items-center justify-center cursor-pointer border-0 outline-none"
          style={{
            background: isOff
              ? isDark
                ? "rgba(255,255,255,0.12)"
                : "rgba(34,58,94,0.10)"
              : isDark
                ? "#3A67B0"
                : "#223A5E",
            color: isOff ? (isDark ? "#F5F7FA" : "#111827") : "#FFFFFF",
          }}
        >
          {isOff ? <MicOff size={22} /> : <Mic size={22} />}
        </button>

        <div className="flex justify-start">
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? "বন্ধ করো" : "Close voice"}
            title={isBn ? "বন্ধ করো" : "Close voice"}
            className="gbar-btn w-[42px] h-[42px] rounded-full inline-flex items-center justify-center cursor-pointer border-0 outline-none"
            style={{
              background: isDark ? "rgba(255,255,255,0.10)" : "rgba(34,58,94,0.08)",
              color: isDark ? "#F5F7FA" : "#111827",
            }}
          >
            <X size={19} strokeWidth={1.9} />
          </button>
        </div>
      </div>
    </div>
  );
}

export default NotchVoiceCard;
