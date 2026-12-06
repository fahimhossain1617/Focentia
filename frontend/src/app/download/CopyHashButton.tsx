"use client";

import React, { useState } from "react";
import { Check, Copy } from "lucide-react";

interface CopyHashButtonProps {
  value: string;
  label?: string;
}

export default function CopyHashButton({ value, label = "কপি করুন" }: CopyHashButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for older mobile browsers
      try {
        const el = document.createElement("textarea");
        el.value = value;
        el.style.position = "fixed";
        el.style.opacity = "0";
        document.body.appendChild(el);
        el.select();
        document.execCommand("copy");
        document.body.removeChild(el);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {}
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 transition-colors cursor-pointer shrink-0"
      aria-label={`${label}: ${value}`}
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          <span className="text-emerald-300">কপি হয়েছে</span>
        </>
      ) : (
        <>
          <Copy className="w-3.5 h-3.5 text-blue-400" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}
