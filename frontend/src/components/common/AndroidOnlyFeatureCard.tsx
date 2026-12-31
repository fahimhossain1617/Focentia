"use client";

import React, { useState } from "react";
import { Check, Copy, ExternalLink, Smartphone } from "lucide-react";
import { FOCENTIA_LANDING_URL } from "@/lib/platform";

interface AndroidOnlyFeatureCardProps {
  className?: string;
}

export default function AndroidOnlyFeatureCard({ className = "" }: AndroidOnlyFeatureCardProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(FOCENTIA_LANDING_URL);
      } else {
        const ta = document.createElement("textarea");
        ta.value = FOCENTIA_LANDING_URL;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {}
  };

  return (
    <section
      data-testid="android-only-feature-card"
      className={`rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 max-w-xl ${className}`}
    >
      <div className="flex items-start gap-4">
        <div
          className="w-11 h-11 rounded-xl bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center shrink-0"
          aria-hidden="true"
        >
          <Smartphone size={21} strokeWidth={2} />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div
            style={{ fontSize: "17px", fontWeight: 600, lineHeight: 1.3 }}
            className="text-[var(--text)] tracking-tight"
          >
            Available on Android
          </div>
          <p className="text-[13.5px] leading-relaxed text-[var(--text-muted)]">
            This feature works across other apps, so it needs the Focentia Android app. Open this link on your Android phone to install it.
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <a
              href={FOCENTIA_LANDING_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[13px] font-semibold bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] transition-colors min-h-[42px]"
            >
              <span>Install Android app</span>
              <ExternalLink size={14} strokeWidth={2.2} aria-hidden="true" />
            </a>

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[13px] font-semibold bg-[var(--surface-muted)] text-[var(--text)] border border-[var(--border)] hover:opacity-90 transition-all cursor-pointer min-h-[42px]"
            >
              {copied ? (
                <>
                  <Check size={14} strokeWidth={2.4} aria-hidden="true" />
                  <span>Link copied</span>
                </>
              ) : (
                <>
                  <Copy size={14} strokeWidth={2} aria-hidden="true" />
                  <span>Copy link</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
