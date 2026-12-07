"use client";

import React from "react";
import { BatteryCharging, ExternalLink } from "lucide-react";
import { appBlocker } from "@/lib/native/appBlocker";
import { BlockerSheet } from "./BlockerSheet";
import { BLOCKER_STRINGS } from "./blockerStrings";
import styles from "./blocker.module.css";

interface KeepAliveTipsSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

export function KeepAliveTipsSheet({ isOpen, onClose }: KeepAliveTipsSheetProps) {
  return (
    <BlockerSheet
      isOpen={isOpen}
      onClose={onClose}
      title={BLOCKER_STRINGS.keepAliveTitle}
      subtitle={BLOCKER_STRINGS.keepAliveSubtitle}
      subViewName="blocker-keep-alive"
      footer={
        <button
          type="button"
          onClick={onClose}
          className={`${styles.focusRing} w-full min-h-[48px] rounded-xl font-semibold text-sm border border-[var(--color-border)] text-[var(--color-foreground)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer`}
        >
          {BLOCKER_STRINGS.keepAliveClose}
        </button>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-2.5">
          {BLOCKER_STRINGS.keepAliveSteps.map((step) => (
            <p
              key={step}
              className={`text-sm text-[var(--color-foreground)] ${styles.banglaBody}`}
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
            <span>{BLOCKER_STRINGS.keepAliveBatteryBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => void appBlocker.openOemBatterySettings()}
            className={`${styles.focusRing} w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-foreground)] flex items-center justify-center gap-2 transition-colors cursor-pointer`}
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span>{BLOCKER_STRINGS.keepAliveOemBtn}</span>
          </button>
        </div>
      </div>
    </BlockerSheet>
  );
}
