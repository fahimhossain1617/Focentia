"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAppContext } from "../../context/AppContext";
import { FlowBackChevron } from "../flow/FlowIcons";
import "../flow/focentiaFlow.css";

interface AuthLayoutProps {
  children: React.ReactNode;
  screen: "login" | "signup" | "verify" | "reset";
  showBack?: boolean;
  onBack?: () => void;
  stepInfo?: string;
  direction?: "forward" | "backward";
}

export default function AuthLayout({
  children,
  screen,
  showBack = true,
  onBack,
  direction = "forward",
}: AuthLayoutProps) {
  const router = useRouter();
  const { state } = useAppContext();
  const [themeMode, setThemeMode] = useState<"dark" | "light">("light");

  useEffect(() => {
    const resolveTheme = () => {
      let isLight = true;
      const storedTheme =
        typeof window !== "undefined"
          ? localStorage.getItem("focusforge_theme") || localStorage.getItem("theme")
          : null;
      const effectiveMode = storedTheme || state?.theme?.mode;

      if (effectiveMode === "dark") {
        isLight = false;
      } else if (effectiveMode === "light") {
        isLight = true;
      } else if (effectiveMode === "system" && typeof window !== "undefined") {
        isLight = !window.matchMedia("(prefers-color-scheme: dark)").matches;
      } else if (typeof document !== "undefined" && document.documentElement.classList.contains("dark")) {
        isLight = false;
      }
      setThemeMode(isLight ? "light" : "dark");
    };

    resolveTheme();
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", resolveTheme);
    return () => mq.removeEventListener("change", resolveTheme);
  }, [state?.theme?.mode]);

  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.replace("/app");
    }
  };

  const animClass =
    direction === "backward" ? "ff-enter-backward" : "ff-enter-forward";

  return (
    <div className="ff-flow-root" data-flow-theme={themeMode} data-auth-screen={screen}>
      <div className="ff-flow-shell">
        <section className={`ff-flow-screen ${animClass}`}>
          <div className="ff-top-aura" aria-hidden="true" />
          <div className="ff-screen-inner">
            <div className="ff-screen-top-row">
              {showBack ? (
                <button
                  type="button"
                  className="ff-icon-btn"
                  onClick={handleBack}
                  aria-label="Back"
                >
                  <FlowBackChevron />
                </button>
              ) : (
                <div style={{ width: 32 }} aria-hidden="true" />
              )}
              <div style={{ width: 32 }} aria-hidden="true" />
            </div>

            <div className="ff-mid-stage">{children}</div>
          </div>
        </section>
      </div>
    </div>
  );
}
