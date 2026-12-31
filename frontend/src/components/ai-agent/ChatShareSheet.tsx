"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Globe, Loader2, Lock, LogIn, Share2, X } from "lucide-react";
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
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [shareId, setShareId] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset when closed or message slice changes
  useEffect(() => {
    if (!isOpen) {
      setError(null);
      setCopied(false);
    }
  }, [isOpen]);

  useEffect(() => {
    setVisibility("private");
    setShareId(null);
    setShareUrl(null);
    setError(null);
    setCopied(false);
  }, [messages.length, title]);

  if (!isOpen) return null;

  const getAccessToken = async (): Promise<string | null> => {
    try {
      const { data } = await supabase.auth.getSession();
      return data?.session?.access_token || null;
    } catch {
      return null;
    }
  };

  const handleSelectPublic = async () => {
    if (busy || visibility === "public") return;
    if (isGuest) return;
    setBusy(true);
    setError(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setError(isBn ? "লিঙ্ক তৈরি করতে সাইন ইন করুন।" : "Sign in to create a share link.");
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
    } catch (err: unknown) {
      setError((err as Error)?.message || "Could not create link. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleSelectPrivate = async () => {
    if (busy || visibility === "private") return;
    setBusy(true);
    setError(null);
    try {
      if (shareId) {
        const token = await getAccessToken();
        if (token) {
          await revokeChatShareLink(shareId, token);
        }
      }
      setShareId(null);
      setShareUrl(null);
      setVisibility("private");
      onToast?.(isBn ? "লিঙ্ক বন্ধ করা হয়েছে।" : "Share link disabled.", "info");
    } catch {
      setError(isBn ? "লিঙ্ক বন্ধ করা যায়নি।" : "Could not disable link.");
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

  const handleNativeShare = async () => {
    if (!shareUrl) return;
    await shareLink({
      kind: "generic",
      title: title || `${assistantName} Chat`,
      url: shareUrl,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? "চ্যাট শেয়ার করুন" : "Share chat"}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] p-5 space-y-4"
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
            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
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
                className={`w-full flex items-start gap-3 p-3 rounded-xl border text-left transition-colors cursor-pointer ${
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
                    {isBn ? "কোনো পাবলিক লিঙ্ক সক্রিয় নেই।" : "Private. No active share link."}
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
                className={`w-full flex items-start gap-3 p-3 rounded-xl border text-left transition-colors cursor-pointer ${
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
                    {isBn
                      ? "এন্ড-টু-এন্ড এনক্রিপ্টেড স্ন্যাপশট। পরের মেসেজ যোগ হবে না।"
                      : "End-to-end encrypted snapshot. Later messages are not added."}
                  </div>
                </div>
                {busy ? (
                  <Loader2 className="w-4 h-4 mt-0.5 shrink-0 animate-spin text-[var(--secondary)]" />
                ) : visibility === "public" ? (
                  <Check className="w-4 h-4 mt-0.5 shrink-0 text-[var(--secondary)]" />
                ) : null}
              </button>
            </div>

            {error && (
              <p role="alert" className="text-xs text-[var(--danger)]">
                {error}
              </p>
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
                    onClick={() => void handleNativeShare()}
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
      </div>
    </div>
  );
}
