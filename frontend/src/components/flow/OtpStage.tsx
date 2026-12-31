"use client";

import React from "react";

interface OtpStageProps {
  otp: string[];
  activeIdx: number;
  loading: boolean;
  fxState: "idle" | "ripple" | "verified";
  inputRefs: React.RefObject<(HTMLInputElement | null)[]>;
  onOtpChange: (index: number, val: string) => void;
  onKeyDown: (index: number, e: React.KeyboardEvent<HTMLInputElement>) => void;
  onPaste: (e: React.ClipboardEvent<HTMLInputElement>) => void;
  onFocusSlot: (index: number) => void;
}

export function OtpStage({
  otp,
  activeIdx,
  loading,
  fxState,
  inputRefs,
  onOtpChange,
  onKeyDown,
  onPaste,
  onFocusSlot,
}: OtpStageProps) {
  const stageClass =
    fxState === "verified"
      ? "ff-otp-stage fx-ripple fx-verified"
      : fxState === "ripple"
      ? "ff-otp-stage fx-ripple"
      : "ff-otp-stage";

  return (
    <div className={stageClass}>
      <div className="ff-otp-grid">
        {otp.map((digit, i) => {
          const isBeamActive = fxState === "idle" && activeIdx === i;
          return (
            <div
              key={`otp-slot-${i}`}
              className={`ff-otp-slot${isBeamActive ? " beam-active" : ""}`}
              onClick={() => inputRefs.current[i]?.focus({ preventScroll: true })}
            >
              <input
                ref={(el) => {
                  inputRefs.current[i] = el;
                }}
                className="ff-otp-cell ff-flow-input"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={2}
                value={digit}
                onChange={(e) => onOtpChange(i, e.target.value)}
                onKeyDown={(e) => onKeyDown(i, e)}
                onFocus={() => onFocusSlot(i)}
                onPaste={onPaste}
                aria-label={`Digit ${i + 1}`}
                autoComplete="one-time-code"
                disabled={loading || fxState !== "idle"}
              />
            </div>
          );
        })}
      </div>

      <div className="ff-otp-verified-badge" aria-live="polite">
        ✓ Code Verified
      </div>
    </div>
  );
}
