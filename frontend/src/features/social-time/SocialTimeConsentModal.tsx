"use client";

import React, { useEffect } from "react";
import { createPortal } from "react-dom";

interface SocialTimeConsentModalProps {
  open: boolean;
  lang: "en" | "bn";
  onAgree: () => void;
  onCancel: () => void;
  onOpenPrivacyPolicy?: () => void;
}

/**
 * Plain-text Usage Access disclosure sheet shown BEFORE opening Android Usage Access settings.
 * Rendered via Portal above bottom navigation and notch with non-overlapping buttons.
 * Zero Accessibility disclosure — Social Time uses Usage Access only.
 */
export default function SocialTimeConsentModal({
  open,
  lang,
  onAgree,
  onCancel,
  onOpenPrivacyPolicy,
}: SocialTimeConsentModalProps) {
  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onCancel]);

  if (!open || typeof document === "undefined") return null;

  const isBn = lang === "bn";

  const handlePrivacyClick = () => {
    if (onOpenPrivacyPolicy) {
      onOpenPrivacyPolicy();
    } else if (typeof window !== "undefined") {
      window.open("/privacy", "_blank", "noopener,noreferrer");
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
      style={{
        paddingTop: "var(--safe-area-top, env(safe-area-inset-top, 0px))",
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="social-time-consent-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="relative flex w-full sm:max-w-lg max-h-[92dvh] sm:max-h-[86dvh] flex-col rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--color-bg-elevated)",
          borderColor: "var(--color-border)",
          color: "var(--color-foreground)",
        }}
      >
        <div
          className="shrink-0 px-5 pt-4 pb-3.5 border-b"
          style={{ borderColor: "var(--color-border)" }}
        >
          <div
            className="mx-auto mb-3 h-1 w-10 rounded-full sm:hidden"
            style={{ backgroundColor: "var(--color-border)" }}
          />
          <p
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: "var(--color-accent)" }}
          >
            {isBn ? "প্রাইভেসি ও অনুমতি" : "Privacy & Consent"}
          </p>
          <h2
            id="social-time-consent-title"
            className="mt-1 text-lg font-bold leading-snug"
            style={{ color: "var(--color-foreground)" }}
          >
            {isBn
              ? "Usage Access পারমিশন ব্যবহারের বিবরণ"
              : "Usage Access Permission Disclosure"}
          </h2>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          <div
            className="rounded-2xl border p-4 space-y-4"
            style={{
              backgroundColor: "var(--color-surface)",
              borderColor: "var(--color-border)",
            }}
          >
            <div className="space-y-1">
              <p
                className="text-sm font-semibold"
                style={{ color: "var(--color-foreground)" }}
              >
                {isBn ? "১. কেন এই পারমিশন দরকার" : "1. Why this permission is needed"}
              </p>
              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--color-muted-foreground)" }}
              >
                {isBn
                  ? "Facebook, Instagram, YouTube, TikTok এবং অন্যান্য সোশ্যাল অ্যাপে তুমি প্রতিদিন কতক্ষণ কাটাচ্ছো ও কতবার খুলছো তা হিসাব করতে Focentia শুধু Android Usage Access ব্যবহার করে। এতে Distraction Blocker-এর কোনো সেটিং বদলায় না।"
                  : "Focentia reads app foreground and background events via Android Usage Access to calculate your daily time and open count in Facebook, Instagram, YouTube, TikTok, and other social apps. Turning this on or off never affects the Distraction Blocker."}
              </p>
            </div>

            <div
              className="border-t pt-3.5 space-y-1"
              style={{ borderColor: "var(--color-border)" }}
            >
              <p
                className="text-sm font-semibold"
                style={{ color: "var(--color-foreground)" }}
              >
                {isBn ? "২. কী কখনোই অ্যাক্সেস করা হয় না" : "2. What is NOT accessed"}
              </p>
              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--color-muted-foreground)" }}
              >
                {isBn
                  ? "স্ক্রিনের কোনো লেখা, মেসেজ, ক্যাপশন, পাসওয়ার্ড বা স্ক্রিনশট কখনোই পড়া হয় না। Focentia কোনো Accessibility সার্ভিস ব্যবহার করে না।"
                  : "Screen text, messages, captions, passwords, and screenshots are never read or sent anywhere. Focentia does not use any Accessibility service."}
              </p>
            </div>

            <div
              className="border-t pt-3.5 space-y-1"
              style={{ borderColor: "var(--color-border)" }}
            >
              <p
                className="text-sm font-semibold"
                style={{ color: "var(--color-foreground)" }}
              >
                {isBn ? "৩. তোমার ডেটা কোথায় থাকে" : "3. Where your data is stored"}
              </p>
              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--color-muted-foreground)" }}
              >
                {isBn
                  ? "সব হিসাব তোমার ফোনেই থাকে। লগ-ইন করা থাকলে শুধু দৈনিক মোট সময় আর খোলার সংখ্যা আমাদের আগের E2EE সিস্টেম দিয়ে সিঙ্ক হয়। Guest হিসেবে থাকলে সবকিছু পুরোপুরি ফোনেই থাকে।"
                  : "All event processing stays on your device. For logged-in accounts, only daily totals per platform sync through the existing end-to-end encrypted (E2EE) pipeline. Guests stay strictly local on the device."}
              </p>
            </div>
          </div>

          <div className="px-1">
            <button
              type="button"
              onClick={handlePrivacyClick}
              className="text-xs font-medium underline underline-offset-2 cursor-pointer"
              style={{ color: "var(--color-accent)" }}
            >
              {isBn ? "প্রাইভেসি পলিসি পড়ো" : "Privacy Policy"}
            </button>
          </div>
        </div>

        <div
          className="shrink-0 border-t px-5 pt-3.5 flex flex-col gap-2.5"
          style={{
            borderColor: "var(--color-border)",
            backgroundColor: "var(--color-bg-elevated)",
            paddingBottom:
              "calc(1rem + var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))",
          }}
        >
          <button
            type="button"
            onClick={onAgree}
            className="w-full rounded-xl px-5 py-3 text-sm font-semibold text-white transition active:scale-[0.99] cursor-pointer"
            style={{ backgroundColor: "var(--color-accent)" }}
          >
            {isBn ? "আমি রাজি, এগিয়ে যাই" : "I Agree & Continue"}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="w-full rounded-xl border px-5 py-3 text-sm font-medium transition cursor-pointer"
            style={{
              backgroundColor: "var(--color-surface)",
              borderColor: "var(--color-border)",
              color: "var(--color-foreground)",
            }}
          >
            {isBn ? "এখন না" : "Not now"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
