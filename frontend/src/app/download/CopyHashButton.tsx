"use client";

import React, { useState } from "react";
import { Check, Copy } from "lucide-react";

interface CopyHashButtonProps {
  value: string;
  label: string;
  copiedLabel: string;
  contextLabel?: string;
}

export default function CopyHashButton({
  value,
  label,
  copiedLabel,
  contextLabel,
}: CopyHashButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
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
      className="dl-copy-btn"
      aria-label={contextLabel ? `${label} ${contextLabel}` : label}
    >
      {copied ? (
        <>
          <Check size={15} strokeWidth={1.6} aria-hidden="true" />
          <span>{copiedLabel}</span>
        </>
      ) : (
        <>
          <Copy size={15} strokeWidth={1.5} aria-hidden="true" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}
