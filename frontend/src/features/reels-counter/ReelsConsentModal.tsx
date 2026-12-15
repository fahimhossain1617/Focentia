"use client";

import React, { useEffect } from "react";
import { createPortal } from "react-dom";

export type ConsentTarget = "accessibility" | "usage_access";

interface ReelsConsentModalProps {
  open: boolean;
  target: ConsentTarget;
  lang: "en" | "bn";
  onAgree: () => void;
  onCancel: () => void;
  onOpenPrivacyPolicy?: () => void;
}

/**
 * Accessible modal sheet disclosure shown BEFORE opening Android Usage Access
 * or Accessibility Settings. Rendered via Portal above bottom navigation and notch.
 */
export default function ReelsConsentModal({
  open,
  target,
  lang,
  onAgree,
  onCancel,
  onOpenPrivacyPolicy,
}: ReelsConsentModalProps) {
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
  const isAccessibility = target === "accessibility";

  const eyebrow = isBn ? "প্রাইভেসি ও অনুমতি" : "Privacy & Consent";
  const title = isAccessibility
    ? isBn
      ? "Accessibility পারমিশন ব্যবহারের বিবরণ"
      : "Accessibility Permission Disclosure"
    : isBn
    ? "Usage Access পারমিশন ব্যবহারের বিবরণ"
    : "Usage Access Permission Disclosure";

  const section1Title = isBn
    ? "১. কেন এই পারমিশন দরকার"
    : "1. Why this permission is needed";
  const section1Body = isAccessibility
    ? isBn
      ? "Facebook, Instagram, YouTube আর TikTok-এ তুমি প্রতিদিন কয়টা Reels/Shorts দেখছো তা গোনার জন্য Focentia শুধু স্ক্রল/সোয়াইপ ইভেন্ট আর অ্যাপের নাম দেখে।"
      : "Focentia uses only scroll/swipe events and the app name to count how many Reels/Shorts you watch on Facebook, Instagram, YouTube, and TikTok."
    : isBn
    ? "সোশ্যাল মিডিয়া অ্যাপগুলোতে তুমি প্রতিদিন মোট কতক্ষণ কাটাচ্ছো তা দেখানোর জন্য Focentia শুধু অ্যাপ খোলা ও বন্ধ হওয়ার সময়ের হিসাব নেয়। এতে Distraction Blocker-এর কোনো সেটিং বদলায় না।"
    : "Focentia reads app foreground/background timestamps via Android Usage Access to calculate your daily total time in social media apps. Turning this on or off never affects the Distraction Blocker.";

  const section2Title = isBn
    ? "২. কী কখনোই অ্যাক্সেস করা হয় না"
    : "2. What is NOT accessed";
  const section2Body = isBn
    ? "স্ক্রিনের কোনো লেখা, ক্যাপশন, ইউজারনেম, মেসেজ, কমেন্ট, পাসওয়ার্ড বা স্ক্রিনশট কখনোই পড়া বা কোথাও পাঠানো হয় না। Focentia কোনো ক্লিক বা জেসচার করে না।"
    : "Screen text, captions, usernames, messages, comments, passwords, and screenshots are never read or sent anywhere. Focentia never performs clicks or gestures.";

  const section3Title = isBn
    ? "৩. তোমার ডেটা কোথায় থাকে"
    : "3. Where your data is stored";
  const section3Body = isBn
    ? "সব হিসাব তোমার ফোনেই সেভ থাকে। লগ-ইন করা থাকলে শুধু দৈনিক মোট হিসাব আমাদের আগের E2EE সিস্টেম দিয়ে সিঙ্ক হয়। Guest হিসেবে থাকলে সবকিছু পুরোপুরি তোমার ফোনেই থাকে। তুমি যেকোনো সময় এটা বন্ধ করতে পারবে।"
    : "Data is stored on your device first. Logged-in users sync only daily totals through the existing end-to-end encrypted (E2EE) pipeline. Guests stay fully local on the device. You can turn this off anytime.";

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
      aria-labelledby="reels-consent-title"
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
        {/* Fixed Header */}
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
            {eyebrow}
          </p>
          <h2
            id="reels-consent-title"
            className="mt-1 text-lg font-bold leading-snug"
            style={{ color: "var(--color-foreground)" }}
          >
            {title}
          </h2>
        </div>

        {/* Scrollable Body */}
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
                {section1Title}
              </p>
              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--color-muted-foreground)" }}
              >
                {section1Body}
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
                {section2Title}
              </p>
              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--color-muted-foreground)" }}
              >
                {section2Body}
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
                {section3Title}
              </p>
              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--color-muted-foreground)" }}
              >
                {section3Body}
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

        {/* Sticky Footer */}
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
