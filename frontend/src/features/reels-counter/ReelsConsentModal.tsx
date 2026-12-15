"use client";

import React from "react";
import { ShieldCheck, EyeOff, HardDrive, Lock } from "lucide-react";

export type ConsentTarget = "accessibility" | "usage_access";

interface ReelsConsentModalProps {
  open: boolean;
  target: ConsentTarget;
  lang: "en" | "bn";
  onAgree: () => void;
  onCancel: () => void;
}

/**
 * Full-screen prominent disclosure shown BEFORE opening Android Accessibility
 * or Usage Access Settings (docs/reels-counter.md Section 5).
 */
export default function ReelsConsentModal({
  open,
  target,
  lang,
  onAgree,
  onCancel,
}: ReelsConsentModalProps) {
  if (!open) return null;

  const isBn = lang === "bn";
  const isAccessibility = target === "accessibility";

  const title = isAccessibility
    ? isBn
      ? "Accessibility পারমিশন ব্যবহারের বিবরণ"
      : "Accessibility Permission Disclosure"
    : isBn
    ? "Usage Access পারমিশন ব্যবহারের বিবরণ"
    : "Usage Access Permission Disclosure";

  const whyText = isAccessibility
    ? isBn
      ? "Facebook, Instagram, YouTube এবং TikTok-এ আপনি কতটি Reels/Shorts দেখছেন এবং আনুমানিক কত সময় ব্যয় করছেন তা হিসাব করার জন্য Focentia শুধুমাত্র স্ক্রল ও উইন্ডো পরিবর্তনের মেটাডাটা পর্যবেক্ষণ করে।"
      : "Focentia observes scroll and window metadata events only for Facebook, Instagram, YouTube, and TikTok so it can estimate how many Reels/Shorts you watch and for how long."
    : isBn
    ? "প্রতিদিন সোশ্যাল মিডিয়া অ্যাপগুলোতে আপনি মোট কত সময় ব্যয় করছেন তা দেখানোর জন্য Focentia শুধুমাত্র অ্যাপ ওপেন ও বন্ধ হওয়ার সময়ের হিসাব পড়ে। এটি Distraction Blocker-এর কোনো সেটিং পরিবর্তন করে না।"
    : "Focentia reads app foreground/background timestamps via Android Usage Access to calculate your daily total time in social media apps. Turning this on or off never affects the Distraction Blocker.";

  const notAccessedText = isBn
    ? "স্ক্রিনের কোনো লেখা, ভিডিওর ক্যাপশন, ইউজারনেম, মেসেজ, কমেন্ট, পাসওয়ার্ড বা স্ক্রিনশট কখনো পড়া, সংরক্ষণ বা কোথাও পাঠানো হয় না। সার্ভিসটি কোনো ক্লিক, জেসচার বা সেটিংস পরিবর্তন করে না।"
    : "Screen text, video captions, usernames, messages, comments, passwords, and screenshots are NEVER read, captured, or sent anywhere. Focentia never performs clicks, gestures, or settings changes.";

  const storageText = isBn
    ? "সব হিসাব প্রথমে আপনার ফোনেই সংরক্ষিত থাকে। আপনি Guest মোডে থাকলে ডেটা শুধু আপনার ফোনেই থাকে। লগ-ইন করা থাকলে শুধুমাত্র দৈনিক মোট হিসাব (কোনো স্ক্রল ইভেন্ট বা টাইমস্ট্যাম্প নয়) এনক্রিপ্টেড (E2EE) হয়ে সিঙ্ক হয়।"
    : "All counts and durations are stored on your device first. In Guest mode, everything stays on your phone. If you are logged in, only daily totals (never raw scroll events or swipe timestamps) sync end-to-end encrypted.";

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reels-consent-title"
    >
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-between px-5 py-8 sm:py-10">
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--color-accent)]/12 text-[var(--color-accent)]">
              <ShieldCheck size={24} />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
                {isBn ? "প্রাইভেসি ও অনুমতি" : "Privacy & Consent"}
              </p>
              <h2
                id="reels-consent-title"
                className="text-xl font-bold tracking-tight text-[var(--color-text-primary)]"
              >
                {title}
              </h2>
            </div>
          </div>

          <div className="space-y-3.5">
            <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4">
              <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-[var(--color-text-primary)]">
                <Lock size={16} className="text-[var(--color-accent)] shrink-0" />
                <span>
                  {isBn ? "১. কেন এই পারমিশন প্রয়োজন" : "1. Why this permission is needed"}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--color-text-secondary)]">
                {whyText}
              </p>
            </div>

            <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4">
              <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-[var(--color-text-primary)]">
                <EyeOff size={16} className="text-emerald-500 shrink-0" />
                <span>
                  {isBn ? "২. কী কখনোই অ্যাক্সেস করা হয় না" : "2. What is NOT accessed"}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--color-text-secondary)]">
                {notAccessedText}
              </p>
            </div>

            <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4">
              <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-[var(--color-text-primary)]">
                <HardDrive size={16} className="text-[var(--color-accent)] shrink-0" />
                <span>
                  {isBn ? "৩. ডেটা কোথায় সংরক্ষিত থাকে" : "3. Where your data is stored"}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--color-text-secondary)]">
                {storageText}
              </p>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-[var(--color-text-secondary)]">
            {isBn
              ? "আপনি যেকোনো সময় অ্যাপের ভেতর থেকে এই ফিচারটি বন্ধ করতে এবং সব ডেটা মুছে ফেলতে পারবেন। অ্যান্ড্রয়েড পারমিশন নিজে বন্ধ করতে ফোনের System Settings ব্যবহার করতে হবে।"
              : "You can turn this feature off and delete all its data anytime from Settings → Reels Counter. The Android system permission itself can be revoked anytime in Android System Settings."}
          </p>
        </div>

        <div className="mt-8 flex flex-col gap-2.5 sm:flex-row-reverse">
          <button
            type="button"
            onClick={onAgree}
            className="w-full rounded-xl bg-[var(--color-accent)] px-5 py-3 text-sm font-semibold text-white transition hover:opacity-95 active:scale-[0.99]"
          >
            {isBn ? "আমি সম্মত ও চালিয়ে যান" : "I Agree & Continue"}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-5 py-3 text-sm font-medium text-[var(--color-text-primary)] transition hover:bg-[var(--color-bg-tertiary)]"
          >
            {isBn ? "এখন নয়" : "Not now"}
          </button>
        </div>
      </div>
    </div>
  );
}
