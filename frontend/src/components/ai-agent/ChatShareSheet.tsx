"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { Check, Copy, Globe, Lock, LogIn, Share2, X } from "lucide-react";
import Spinner from "@/components/ui/Spinner";
import { useSubViewBack } from "@/hooks/useSubViewBack";
import { supabase } from "@/lib/supabaseClient";
import {
  createChatShareLink,
  revokeChatShareLink,
  type SharedChatMessage,
} from "@/lib/ai/chatShare";
import { shareLink } from "@/lib/shareLink";

export interface ChatShareSheetProps {
  isOpen: boolean;
  onClose: () => void;
  isGuest: boolean;
  onRequestLogin: () => void;
  title: string;
  assistantName: string;
  messages: SharedChatMessage[];
  isBn?: boolean;
  onToast?: (msg: string, type?: "info" | "success" | "error") => void;
}

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export default function ChatShareSheet({
  isOpen,
  onClose,
  isGuest,
  onRequestLogin,
  title,
  assistantName,
  messages,
  isBn = false,
  onToast,
}: ChatShareSheetProps) {
  const prefersReducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [shareId, setShareId] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedAction, setLastFailedAction] = useState<"public" | "private" | null>(null);
  const [privateConfirmed, setPrivateConfirmed] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Register Android hardware Back button handler (no reload)
  useSubViewBack({
    subViewName: "chat-share-sheet",
    active: isOpen,
    onBack: onClose,
  });

  // Reset transient state when closed
  useEffect(() => {
    if (!isOpen) {
      setError(null);
      setLastFailedAction(null);
      setCopied(false);
    }
  }, [isOpen]);

  // Reset link snapshot when the target message slice or title changes
  useEffect(() => {
    setVisibility("private");
    setShareId(null);
    setShareUrl(null);
    setError(null);
    setLastFailedAction(null);
    setCopied(false);
    setPrivateConfirmed(false);
  }, [messages.length, title]);

  // Escape key closes popup on desktop/tablet
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!mounted) return null;

  const getAccessToken = async (): Promise<string | null> => {
    try {
      const { data } = await supabase.auth.getSession();
      return data?.session?.access_token || null;
    } catch {
      return null;
    }
  };

  const handleNativeShare = async (urlToShare: string) => {
    await shareLink({
      kind: "generic",
      title: title || `${assistantName} Chat`,
      url: urlToShare,
      lang: isBn ? "bn" : "en",
      includeTitle: false,
      onCopied: (msg) => onToast?.(msg, "success"),
    });
  };

  const handleSelectPublic = async () => {
    if (busy) return;
    if (isGuest) return;

    // If link already exists, reopen native share sheet immediately
    if (visibility === "public" && shareUrl) {
      await handleNativeShare(shareUrl);
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError(isBn ? "আপনি অফলাইনে আছেন। ইন্টারনেট সংযোগ দিয়ে আবার চেষ্টা করুন।" : "You are offline. Connect to the internet and retry.");
      setLastFailedAction("public");
      return;
    }

    setBusy(true);
    setError(null);
    setLastFailedAction(null);
    setPrivateConfirmed(false);
    try {
      const token = await getAccessToken();
      if (!token) {
        setError(isBn ? "লিঙ্ক তৈরি করতে সাইন ইন করুন।" : "Sign in to create a share link.");
        setLastFailedAction("public");
        return;
      }
      const created = await createChatShareLink(
        {
          v: 1,
          kind: "chat",
          title: title || `${assistantName} Chat`,
          assistantName,
          createdAt: new Date().toISOString(),
          messages,
        },
        token
      );
      setShareId(created.shareId);
      setShareUrl(created.url);
      setVisibility("public");
      // Automatically open native Android share sheet (Capacitor Share) once created
      await handleNativeShare(created.url);
    } catch (err: unknown) {
      setError(
        (err as Error)?.message ||
          (isBn ? "লিঙ্ক তৈরি করা যায়নি। আবার চেষ্টা করুন।" : "Could not create link. Please try again.")
      );
      setLastFailedAction("public");
    } finally {
      setBusy(false);
    }
  };

  const handleSelectPrivate = async () => {
    if (busy) return;
    if (visibility === "private" && !shareId) {
      setPrivateConfirmed(true);
      return;
    }
    setBusy(true);
    setError(null);
    setLastFailedAction(null);
    try {
      if (shareId) {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setError(isBn ? "লিঙ্ক বন্ধ করতে ইন্টারনেট সংযোগ প্রয়োজন।" : "Connect to the internet to disable the link.");
          setLastFailedAction("private");
          return;
        }
        const token = await getAccessToken();
        if (token) {
          await revokeChatShareLink(shareId, token);
        }
      }
      setShareId(null);
      setShareUrl(null);
      setVisibility("private");
      setPrivateConfirmed(true);
      onToast?.(isBn ? "লিঙ্ক বন্ধ করা হয়েছে। এখন শুধু আপনি দেখতে পারবেন।" : "Share link disabled. Chat is now private.", "info");
    } catch {
      setError(isBn ? "লিঙ্ক বন্ধ করা যায়নি। আবার চেষ্টা করুন।" : "Could not disable link. Please retry.");
      setLastFailedAction("private");
    } finally {
      setBusy(false);
    }
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onToast?.(isBn ? "লিঙ্ক কপি হয়েছে।" : "Link copied.", "success");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast?.(isBn ? "কপি করা যায়নি।" : "Could not copy link.", "error");
    }
  };

  const content = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="chat-share-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0.08 : 0.22, ease: EASE_OUT }}
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/55 p-4"
          style={{
            paddingTop: "max(16px, var(--safe-area-top, env(safe-area-inset-top, 0px)))",
            paddingBottom: "max(16px, var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))",
          }}
          role="dialog"
          aria-modal="true"
          aria-label={isBn ? "চ্যাট শেয়ার করুন" : "Share chat"}
          onClick={onClose}
        >
          <motion.div
            key="chat-share-panel"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 6 }}
            transition={{ duration: prefersReducedMotion ? 0.08 : 0.24, ease: EASE_OUT }}
            className="w-full max-w-md max-h-[85dvh] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[var(--text)]">
                  {isBn ? "চ্যাট শেয়ার করুন" : "Share chat"}
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {isBn
                    ? `শুরু থেকে এই উত্তর পর্যন্ত ${messages.length}টি মেসেজ শেয়ার হবে।`
                    : `Includes ${messages.length} message${messages.length === 1 ? "" : "s"} up to this reply.`}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="w-8 h-8 rounded-full inline-flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--surface-muted)] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isGuest ? (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-4 space-y-3 text-center">
                <p className="text-sm text-[var(--text)] font-medium">
                  {isBn ? "লিঙ্ক তৈরি করতে সাইন ইন করুন" : "Sign in to create a link"}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {isBn
                    ? "গেস্ট চ্যাট শুধুমাত্র এই ডিভাইসে থাকে। শেয়ার লিঙ্ক তৈরি করতে অ্যাকাউন্টে লগইন করুন।"
                    : "Guest chats stay on this device only. Sign in to create an encrypted share link."}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRequestLogin();
                  }}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{isBn ? "সাইন ইন করুন" : "Sign in"}</span>
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSelectPrivate()}
                    className={`w-full flex items-start gap-3 p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-65 ${
                      visibility === "private"
                        ? "border-[var(--primary)] bg-[var(--secondary-soft)]"
                        : "border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]"
                    }`}
                  >
                    <Lock className="w-4 h-4 mt-0.5 shrink-0 text-[var(--secondary-ink)]" />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-[var(--text)]">
                        {isBn ? "শুধুমাত্র আমি" : "Only me"}
                      </div>
                      <div className="text-xs text-[var(--text-muted)]">
                        {privateConfirmed
                          ? isBn
                            ? "প্রাইভেট। কোনো শেয়ার লিঙ্ক চালু নেই।"
                            : "Private confirmed. No active share link."
                          : isBn
                            ? "কোনো পাবলিক লিঙ্ক সক্রিয় নেই।"
                            : "Private. Disable any active share link."}
                      </div>
                    </div>
                    {visibility === "private" && (
                      <Check className="w-4 h-4 mt-0.5 shrink-0 text-[var(--secondary)]" />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSelectPublic()}
                    className={`w-full flex items-start gap-3 p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-65 ${
                      visibility === "public"
                        ? "border-[var(--primary)] bg-[var(--secondary-soft)]"
                        : "border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]"
                    }`}
                  >
                    <Globe className="w-4 h-4 mt-0.5 shrink-0 text-[var(--secondary-ink)]" />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-[var(--text)]">
                        {isBn ? "লিঙ্ক থাকা যে কেউ দেখতে পারবে" : "Anyone with the link can view"}
                      </div>
                      <div className="text-xs text-[var(--text-muted)]">
                        {busy
                          ? isBn
                            ? "লিঙ্ক তৈরি হচ্ছে…"
                            : "Creating link…"
                          : isBn
                            ? "এন্ড-টু-এন্ড এনক্রিপ্টেড স্ন্যাপশট। পরের মেসেজ যোগ হবে না।"
                            : "End-to-end encrypted snapshot. Later messages are not added."}
                      </div>
                    </div>
                    {busy ? (
                      <Spinner size={16} tone="theme" className="mt-0.5 shrink-0" />
                    ) : visibility === "public" ? (
                      <Check className="w-4 h-4 mt-0.5 shrink-0 text-[var(--secondary)]" />
                    ) : null}
                  </button>
                </div>

                {error && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-3 py-2">
                    <p role="alert" className="text-xs text-[var(--danger)]">
                      {error}
                    </p>
                    {lastFailedAction && (
                      <button
                        type="button"
                        onClick={() =>
                          void (lastFailedAction === "public"
                            ? handleSelectPublic()
                            : handleSelectPrivate())
                        }
                        className="text-xs font-semibold text-[var(--danger)] underline underline-offset-2 shrink-0 cursor-pointer"
                      >
                        {isBn ? "আবার চেষ্টা" : "Retry"}
                      </button>
                    )}
                  </div>
                )}

                {visibility === "public" && shareUrl && (
                  <div className="space-y-2.5 pt-1">
                    <div className="px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-xs text-[var(--text-muted)] truncate select-all">
                      {shareUrl}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyLink()}
                        className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-sm font-medium border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer"
                      >
                        {copied ? <Check className="w-4 h-4 text-[var(--success)]" /> : <Copy className="w-4 h-4" />}
                        <span>{copied ? (isBn ? "কপি হয়েছে" : "Copied") : isBn ? "লিঙ্ক কপি" : "Copy link"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleNativeShare(shareUrl)}
                        className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-sm font-medium bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] cursor-pointer"
                      >
                        <Share2 className="w-4 h-4" />
                        <span>{isBn ? "শেয়ার করুন" : "Share"}</span>
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return createPortal(content, document.body);
}
