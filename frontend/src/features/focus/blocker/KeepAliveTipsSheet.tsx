"use client";

import React from "react";
import { BatteryCharging, ExternalLink } from "lucide-react";
import { appBlocker } from "@/lib/native/appBlocker";
import { useTranslation } from "@/hooks/useTranslation";
import { BlockerSheet } from "./BlockerSheet";
import { getBlockerStrings } from "./blockerStrings";
import styles from "./blocker.module.css";

interface KeepAliveTipsSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

export function KeepAliveTipsSheet({ isOpen, onClose }: KeepAliveTipsSheetProps) {
  const { lang } = useTranslation();
  const S = getBlockerStrings(lang === "bn" ? "bn" : "en");
  return (
    <BlockerSheet
      isOpen={isOpen}
      onClose={onClose}
      title={S.keepAliveTitle}
      subtitle={S.keepAliveSubtitle}
      subViewName="blocker-keep-alive"
      footer={
        <button
          type="button"
          onClick={onClose}
          className={`${styles.focusRing} w-full min-h-[48px] rounded-xl font-semibold text-sm border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer`}
        >
          {S.keepAliveClose}
        </button>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-4 space-y-2.5">
          {S.keepAliveSteps.map((step) => (
            <p
              key={step}
              className={`text-sm text-[var(--text)] ${styles.banglaBody}`}
            >
              {step}
            </p>
          ))}
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => void appBlocker.requestIgnoreBatteryOptimizations()}
            className={`${styles.focusRing} btn-primary w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer`}
          >
            <BatteryCharging className="w-4 h-4 shrink-0" />
            <span>{S.keepAliveBatteryBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => void appBlocker.openOemBatterySettings()}
            className={`${styles.focusRing} w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--text)] flex items-center justify-center gap-2 transition-colors cursor-pointer`}
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span>{S.keepAliveOemBtn}</span>
          </button>
        </div>
      </div>
    </BlockerSheet>
  );
}
