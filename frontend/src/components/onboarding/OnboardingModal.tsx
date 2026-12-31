"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { onboardingStorage } from "@/services/onboardingStorage";
import { userService } from "@/services/userService";
import { SilkAuroraCanvas } from "@/components/flow/SilkAuroraCanvas";
import {
  FlowBackChevron,
  FlowHeadlineStroke,
  FlowSplashArrow,
} from "@/components/flow/FlowIcons";
import "@/components/flow/focentiaFlow.css";

interface OnboardingModalProps {
  isOpen: boolean;
  onEnterApp?: () => void;
}

type OnboardingStep = "splash" | "name" | "age";

const STEP_INDEX: Record<OnboardingStep, number> = {
  splash: 0,
  name: 1,
  age: 2,
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const WHEEL_ITEM_H = 40;

function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  onEnterApp,
}) => {
  const router = useRouter();
  const { user } = useAuth();

  const [step, setStep] = useState<OnboardingStep>("splash");
  const [navDir, setNavDir] = useState<"forward" | "backward">("forward");
  const [nameInput, setNameInput] = useState("");
  const [isCompleting, setIsCompleting] = useState(false);

  // Default selected DOB: 19 October 2005 (matches reference plate)
  const currentYear = new Date().getFullYear();
  const years = useMemo(() => {
    const maxY = Math.max(2015, currentYear - 5);
    const list: number[] = [];
    for (let y = 1950; y <= maxY; y++) list.push(y);
    return list;
  }, [currentYear]);

  const [selectedDay, setSelectedDay] = useState(19);
  const [selectedMonth, setSelectedMonth] = useState(9); // 0-indexed -> October
  const [selectedYear, setSelectedYear] = useState(2005);

  const daysInSelectedMonth = useMemo(
    () => getDaysInMonth(selectedYear, selectedMonth),
    [selectedYear, selectedMonth]
  );
  const days = useMemo(
    () => Array.from({ length: daysInSelectedMonth }, (_, i) => i + 1),
    [daysInSelectedMonth]
  );

  const dayColRef = useRef<HTMLDivElement | null>(null);
  const monthColRef = useRef<HTMLDivElement | null>(null);
  const yearColRef = useRef<HTMLDivElement | null>(null);
  const nameFieldRef = useRef<HTMLInputElement | null>(null);

  // Clamp day when month/year changes
  useEffect(() => {
    if (selectedDay > daysInSelectedMonth) {
      setSelectedDay(daysInSelectedMonth);
    }
  }, [selectedDay, daysInSelectedMonth]);

  // Lock document scrolling & prefetch /login while open
  useEffect(() => {
    if (!isOpen) return;
    router.prefetch("/login");
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, router]);

  // Align wheel columns smoothly when entering Age step
  const scrollColToIndex = useCallback(
    (col: HTMLDivElement | null, index: number, behavior: ScrollBehavior = "auto") => {
      if (!col) return;
      col.scrollTo({ top: index * WHEEL_ITEM_H, behavior });
    },
    []
  );

  useEffect(() => {
    if (!isOpen || step !== "age") return;
    const id = requestAnimationFrame(() => {
      scrollColToIndex(dayColRef.current, Math.max(0, selectedDay - 1), "auto");
      scrollColToIndex(monthColRef.current, selectedMonth, "auto");
      const yearIdx = Math.max(0, years.indexOf(selectedYear));
      scrollColToIndex(yearColRef.current, yearIdx, "auto");
    });
    return () => cancelAnimationFrame(id);
    // Intentionally sync scroll position on step entry
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, step]);

  useEffect(() => {
    if (!isOpen || step !== "name") return;
    const t = window.setTimeout(() => {
      nameFieldRef.current?.focus({ preventScroll: true });
    }, 280);
    return () => window.clearTimeout(t);
  }, [isOpen, step]);

  if (!isOpen) return null;

  const goToStep = (next: OnboardingStep) => {
    if (next === step) return;
    setNavDir(STEP_INDEX[next] >= STEP_INDEX[step] ? "forward" : "backward");
    setStep(next);
  };

  const handleWheelScroll = (
    col: HTMLDivElement | null,
    maxIdx: number,
    onSelectIndex: (idx: number) => void
  ) => {
    if (!col) return;
    const idx = Math.max(0, Math.min(maxIdx, Math.round(col.scrollTop / WHEEL_ITEM_H)));
    onSelectIndex(idx);
  };

  const handleCompleteOnboarding = () => {
    if (isCompleting) return;
    setIsCompleting(true);

    const cleanName = nameInput.trim();
    const dobIso = `${selectedYear}-${String(selectedMonth + 1).padStart(2, "0")}-${String(
      Math.min(selectedDay, daysInSelectedMonth)
    ).padStart(2, "0")}`;

    try {
      onboardingStorage.saveLocalState({
        onboardingCompleted: true,
        onboardingCompletedAt: new Date().toISOString(),
        productTourCompleted: true,
        preferredLanguage: "en",
        preferredTheme: "light",
        userName: cleanName || undefined,
        dob: dobIso,
      });

      if (typeof window !== "undefined") {
        const existingGuestRaw = localStorage.getItem("focusforge_guest_profile");
        const existingGuest = existingGuestRaw ? JSON.parse(existingGuestRaw) : {};
        const nextGuest = {
          ...existingGuest,
          ...(cleanName ? { fullName: cleanName, displayName: cleanName } : {}),
          dob: dobIso,
        };
        localStorage.setItem("focusforge_guest_profile", JSON.stringify(nextGuest));
        sessionStorage.setItem("focusforge_pending_name", cleanName);
      }

      if (user?.id) {
        void userService
          .saveOnboardingState(user.id, {
            onboardingCompleted: true,
            productTourCompleted: true,
          })
          .catch(() => {});
      }
    } catch (err) {
      console.warn("[OnboardingModal] Storage update error:", err);
    }

    onEnterApp?.();
    router.replace("/login");
  };

  const layerAnimClass =
    navDir === "forward" ? "ff-enter-forward" : "ff-enter-backward";

  return (
    <div
      className="ff-flow-root"
      data-flow-theme="light"
      style={{ position: "fixed", inset: 0, zIndex: 99999 }}
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to Focentia"
    >
      <div className="ff-flow-shell">
        {/* 1. SPLASH SCREEN (Always Light Mode) */}
        {step === "splash" && (
          <section
            key="onb-splash"
            className={`ff-flow-screen ${layerAnimClass}`}
            id="screen-splash"
          >
            <SilkAuroraCanvas />
            <div className="ff-splash-fade-mask" aria-hidden="true" />
            <div className="ff-splash-content">
              <div className="ff-splash-copy">
                <h1 className="ff-splash-title">
                  Plan, focus &amp; grow
                  <br />
                  <span className="ff-brand-word">with Focentia</span>
                </h1>
                <FlowHeadlineStroke />
                <p className="ff-splash-sub">
                  Structure your day, block distractions effortlessly, and keep every study note and
                  goal in one calm space.
                </p>
                <div className="ff-splash-cta-row">
                  <button
                    type="button"
                    className="ff-splash-cta-btn"
                    onClick={() => goToStep("name")}
                  >
                    <span>Get Started</span>
                    <span className="ff-arrow-box" aria-hidden="true">
                      <FlowSplashArrow />
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 2. NAME ONBOARDING (Always Light Mode) */}
        {step === "name" && (
          <section
            key="onb-name"
            className={`ff-flow-screen ${layerAnimClass}`}
            id="screen-name"
          >
            <div className="ff-top-aura" aria-hidden="true" />
            <div className="ff-screen-inner">
              <div className="ff-screen-top-row">
                <button
                  type="button"
                  className="ff-icon-btn"
                  onClick={() => goToStep("splash")}
                  aria-label="Back"
                >
                  <FlowBackChevron />
                </button>
                <div className="ff-fluid-dots" aria-hidden="true">
                  <span className="ff-fluid-dot active" />
                  <span className="ff-fluid-dot" />
                </div>
                <div style={{ width: 32 }} aria-hidden="true" />
              </div>

              <div className="ff-onb-header">
                <h2 className="ff-onb-title">Enter your name</h2>
                <p className="ff-onb-sub">This is how you&apos;ll appear in Focentia</p>
              </div>

              <input
                ref={nameFieldRef}
                id="onbNameInput"
                className="ff-fluid-name-input ff-flow-input"
                type="text"
                placeholder="Name"
                autoComplete="given-name"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && nameInput.trim().length > 0) {
                    e.preventDefault();
                    goToStep("age");
                  }
                }}
              />
              <div className="ff-fluid-name-underline" aria-hidden="true" />

              <div className="ff-onb-footer">
                <button
                  id="btnNameNext"
                  type="button"
                  className="ff-primary-btn"
                  disabled={nameInput.trim().length === 0}
                  onClick={() => goToStep("age")}
                >
                  Next
                </button>
              </div>
            </div>
          </section>
        )}

        {/* 3. AGE ONBOARDING (Always Light Mode, 3-Column Wheel, No 18+ Badge) */}
        {step === "age" && (
          <section
            key="onb-age"
            className={`ff-flow-screen ${layerAnimClass}`}
            id="screen-age"
          >
            <div className="ff-top-aura" aria-hidden="true" />
            <div className="ff-screen-inner">
              <div className="ff-screen-top-row">
                <button
                  type="button"
                  className="ff-icon-btn"
                  onClick={() => goToStep("name")}
                  aria-label="Back"
                >
                  <FlowBackChevron />
                </button>
                <div className="ff-fluid-dots" aria-hidden="true">
                  <span className="ff-fluid-dot done" />
                  <span className="ff-fluid-dot active" />
                </div>
                <div style={{ width: 32 }} aria-hidden="true" />
              </div>

              <div className="ff-onb-header">
                <h2 className="ff-onb-title">Enter your age</h2>
                <p className="ff-onb-sub">We&apos;ll use this to personalize your experience</p>
              </div>

              <div className="ff-wheel-picker-wrap" role="group" aria-label="Date of birth">
                <div className="ff-wheel-highlight-band" aria-hidden="true" />

                {/* Day Column */}
                <div
                  ref={dayColRef}
                  className="ff-wheel-col"
                  data-col="day"
                  onScroll={() =>
                    handleWheelScroll(dayColRef.current, days.length - 1, (idx) =>
                      setSelectedDay(days[idx] ?? 1)
                    )
                  }
                >
                  <div className="ff-wheel-spacer" />
                  {days.map((d, idx) => (
                    <div
                      key={d}
                      className={`ff-wheel-item${selectedDay === d ? " selected" : ""}`}
                      onClick={() => {
                        setSelectedDay(d);
                        scrollColToIndex(dayColRef.current, idx, "smooth");
                      }}
                    >
                      {d}.
                    </div>
                  ))}
                  <div className="ff-wheel-spacer" />
                </div>

                {/* Month Column */}
                <div
                  ref={monthColRef}
                  className="ff-wheel-col"
                  data-col="month"
                  onScroll={() =>
                    handleWheelScroll(monthColRef.current, MONTHS.length - 1, (idx) =>
                      setSelectedMonth(idx)
                    )
                  }
                >
                  <div className="ff-wheel-spacer" />
                  {MONTHS.map((m, idx) => (
                    <div
                      key={m}
                      className={`ff-wheel-item${selectedMonth === idx ? " selected" : ""}`}
                      onClick={() => {
                        setSelectedMonth(idx);
                        scrollColToIndex(monthColRef.current, idx, "smooth");
                      }}
                    >
                      {m}
                    </div>
                  ))}
                  <div className="ff-wheel-spacer" />
                </div>

                {/* Year Column */}
                <div
                  ref={yearColRef}
                  className="ff-wheel-col"
                  data-col="year"
                  onScroll={() =>
                    handleWheelScroll(yearColRef.current, years.length - 1, (idx) =>
                      setSelectedYear(years[idx] ?? 2005)
                    )
                  }
                >
                  <div className="ff-wheel-spacer" />
                  {years.map((y, idx) => (
                    <div
                      key={y}
                      className={`ff-wheel-item${selectedYear === y ? " selected" : ""}`}
                      onClick={() => {
                        setSelectedYear(y);
                        scrollColToIndex(yearColRef.current, idx, "smooth");
                      }}
                    >
                      {y}
                    </div>
                  ))}
                  <div className="ff-wheel-spacer" />
                </div>
              </div>

              <div className="ff-onb-footer">
                <button
                  type="button"
                  className="ff-primary-btn"
                  disabled={isCompleting}
                  onClick={handleCompleteOnboarding}
                >
                  {isCompleting ? "Continuing..." : "Next"}
                </button>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
