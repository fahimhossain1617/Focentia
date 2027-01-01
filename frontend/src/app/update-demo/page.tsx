"use client";

import React, { useEffect, useRef, useState } from "react";
import UpdatePopup from "../../components/update/UpdatePopup";
import UpdateNavButton from "../../components/update/UpdateNavButton";
import { useUpdate } from "../../hooks/useUpdate";
import { useAppContext } from "../../context/AppContext";
import styles from "./update-demo.module.css";

export default function UpdateDemoPage() {
  const { isPopupOpen, installedVersion, simulateDemoUpdate } = useUpdate();
  const { state, updateState } = useAppContext();
  const initializedRef = useRef(false);

  // Default strictly to Light Mode on initial load
  const [isDark, setIsDark] = useState(false);

  const applyTheme = (nextDark: boolean) => {
    setIsDark(nextDark);
    const root = document.documentElement;
    root.classList.remove("light", "dark");
    root.classList.add(nextDark ? "dark" : "light");
    root.setAttribute("data-theme", nextDark ? "dark" : "light");
    root.style.colorScheme = nextDark ? "dark" : "light";
    updateState({
      theme: {
        ...state.theme,
        mode: nextDark ? "dark" : "light",
      },
    });
  };

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    // Ensure Light Mode default on demo entry unless toggled
    const root = document.documentElement;
    root.classList.remove("dark");
    root.classList.add("light");
    root.setAttribute("data-theme", "light");
    root.style.colorScheme = "light";

    void simulateDemoUpdate();
  }, [simulateDemoUpdate]);

  const handleReset = () => {
    void simulateDemoUpdate();
  };

  return (
    <div className={styles.demoStage} data-demo-theme={isDark ? "dark" : "light"}>
      {/* Focentia Main Dashboard Backdrop */}
      <div className={`${styles.dashboardShell} ${isPopupOpen ? styles.blurred : ""}`}>
        <header className={styles.dashTopbar}>
          <div className={styles.dashBrand}>Focentia</div>
          <div className={styles.dashTopRight}>
            <UpdateNavButton />
            <div className={styles.dashVersionTag}>v{installedVersion}</div>
          </div>
        </header>

        <section className={styles.dashCard}>
          <div className={styles.dashCardHead}>
            <div className={styles.dashCardTitle}>Notes &amp; Files</div>
          </div>
          <div className={styles.dashCardSub}>Quick access to your selected folders</div>
          <div className={styles.dashRow}>
            <span>My tuition</span>
            <span className={styles.dashRowMuted}>12 files</span>
          </div>
        </section>

        <section className={styles.dashCard}>
          <div className={styles.dashCardHead}>
            <div className={styles.dashCardTitle}>Time Log</div>
          </div>
          <div className={styles.dashCardSub}>Track study &amp; practice hours</div>
          <div className={styles.dashRow}>
            <span>Today&apos;s focus</span>
            <span className={styles.dashRowMuted}>2h 15m</span>
          </div>
        </section>

        <section className={styles.dashCard}>
          <div className={styles.dashCardHead}>
            <span style={{ fontSize: "13px", color: "var(--dash-muted)", fontWeight: 500 }}>
              Phone time
            </span>
            <span style={{ fontSize: "22px", fontWeight: 700, letterSpacing: "-0.02em" }}>
              4h 40m
            </span>
          </div>
          <div className={styles.dashCircles}>
            <div className={styles.dashCircleCol}>
              <div className={styles.dashCircle}>57m</div>
              <span className={styles.dashCircleLabel}>Facebook</span>
            </div>
            <div className={styles.dashCircleCol}>
              <div className={styles.dashCircle}>57m</div>
              <span className={styles.dashCircleLabel}>Instagram</span>
            </div>
            <div className={styles.dashCircleCol}>
              <div className={styles.dashCircle}>28m</div>
              <span className={styles.dashCircleLabel}>YouTube</span>
            </div>
            <div className={styles.dashCircleCol}>
              <div className={styles.dashCircle}>19m</div>
              <span className={styles.dashCircleLabel}>Messenger</span>
            </div>
          </div>
        </section>

        <div className={styles.dashNavRow}>
          <div className={styles.dashNavPill}>
            <span className={styles.dashNavActive}>Home</span>
            <span>Planner</span>
            <span>Focus</span>
            <span>Glory AI</span>
          </div>
          <div className={styles.dashFab} aria-hidden="true">
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </div>
        </div>
      </div>

      {/* Actual Production UpdatePopup Component */}
      <UpdatePopup />

      {/* Preview-Only Floating Dock (Dark / Light / Reset) */}
      <nav className={styles.floatingDock} aria-label="Preview controls">
        <button
          type="button"
          className={`${styles.dockBtn} ${isDark ? styles.active : ""}`}
          onClick={() => applyTheme(true)}
        >
          Dark
        </button>
        <button
          type="button"
          className={`${styles.dockBtn} ${!isDark ? styles.active : ""}`}
          onClick={() => applyTheme(false)}
        >
          Light
        </button>
        <span className={styles.dockDivider} aria-hidden="true" />
        <button type="button" className={styles.dockBtn} onClick={handleReset}>
          Reset
        </button>
      </nav>
    </div>
  );
}
