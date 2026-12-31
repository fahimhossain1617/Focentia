"use client";

import React from "react";
import { OtpStage } from "../flow/OtpStage";

interface OtpSuccessTransitionProps {
  isSuccess: boolean;
  otp: string[];
  activeIdx: number;
  loading: boolean;
  inputRefs: React.RefObject<(HTMLInputElement | null)[]>;
  handleOtpChange: (index: number, val: string) => void;
  handleKeyDown: (index: number, e: React.KeyboardEvent<HTMLInputElement>) => void;
  handlePaste: (e: React.ClipboardEvent<HTMLInputElement>) => void;
  setActiveIdx: (index: number) => void;
}

export function OtpSuccessTransition({
  isSuccess,
  otp,
  activeIdx,
  loading,
  inputRefs,
  handleOtpChange,
  handleKeyDown,
  handlePaste,
  setActiveIdx,
}: OtpSuccessTransitionProps) {
  return (
    <OtpStage
      otp={otp}
      activeIdx={activeIdx}
      loading={loading}
      fxState={isSuccess ? "verified" : "idle"}
      inputRefs={inputRefs}
      onOtpChange={handleOtpChange}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      onFocusSlot={setActiveIdx}
    />
  );
}
