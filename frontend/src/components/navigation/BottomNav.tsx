"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { motion, AnimatePresence, LayoutGroup, useReducedMotion } from "framer-motion";
import {
  Home as HomeIcon,
  CalendarDays as PlannerIcon,
  Target as FocusIcon,
  Plus,
  Files,
  Clock,
  BookOpenText,
  Bell,
  User,
  Settings,
} from "lucide-react";
import { useAppContext } from "../../context/AppContext";
import { useTranslation } from "../../hooks/useTranslation";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { hapticImpact, hapticSelection } from "../../lib/native/haptics";
import { MindSpaceIcon } from "../icons/MindSpaceIcon";
import { GloryOrbIcon } from "../icons/GloryOrbIcon";
import styles from "./bottom-nav.module.css";

interface NavDestination {
  id: string;
  label: string;
  fullLabel?: string;
  renderIcon: (active: boolean) => React.ReactNode;
}

export default function BottomNav() {
  const { state, navigateTo } = useAppContext();
  const { lang } = useTranslation();
  const prefersReducedMotion = useReducedMotion();

  const [isExpanded, setIsExpanded] = useState(false);
  const [isWebKeyboardOpen, setIsWebKeyboardOpen] = useState(false);

  const dockRowRef = useRef<HTMLDivElement>(null);
  const plusBtnRef = useRef<HTMLButtonElement>(null);
  const firstTileRef = useRef<HTMLButtonElement>(null);
  const wasExpandedRef = useRef(false);

  const activePage = state.activePage || "today";
  const isBn = lang === "bn";

  const closeMenu = useCallback(() => {
    setIsExpanded(false);
  }, []);

  // Android hardware back / browser back closes the expanded box first
  useSubViewBack({
    active: isExpanded,
    subViewName: "bottom-nav-more-menu",
    page: activePage,
    onBack: closeMenu,
  });

  // Hide bottom nav on mobile web browsers when the virtual keyboard opens
  useEffect(() => {
    if (typeof window === "undefined" || !window.visualViewport) return;
    const vv = window.visualViewport;
    const checkKeyboard = () => {
      if (window.innerWidth >= 768) {
        setIsWebKeyboardOpen(false);
        return;
      }
      setIsWebKeyboardOpen(window.innerHeight - vv.height > 140);
    };
    checkKeyboard();
    vv.addEventListener("resize", checkKeyboard);
    return () => {
      vv.removeEventListener("resize", checkKeyboard);
    };
  }, []);

  // Focus management: move focus into box on open, return to (+) button on close
  useEffect(() => {
    if (isExpanded) {
      wasExpandedRef.current = true;
      const timer = setTimeout(() => {
        firstTileRef.current?.focus();
      }, 60);
      return () => clearTimeout(timer);
    } else if (wasExpandedRef.current) {
      wasExpandedRef.current = false;
      plusBtnRef.current?.focus();
    }
  }, [isExpanded]);

  // Close on outside click or Escape key
  useEffect(() => {
    if (!isExpanded) return;
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (dockRowRef.current && !dockRowRef.current.contains(target)) {
        setIsExpanded(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsExpanded(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isExpanded]);

  // Close box whenever active page changes
  useEffect(() => {
    setIsExpanded(false);
  }, [activePage]);

  const handleNav = (pageId: string) => {
    void hapticSelection();
    navigateTo(pageId);
    setIsExpanded(false);
  };

  const handleToggleExpand = () => {
    void hapticImpact("light");
    setIsExpanded((prev) => !prev);
  };

  // Primary 4 destinations inside the left floating pill
  const primaryTabs: NavDestination[] = [
    {
      id: "today",
      label: isBn ? "হোম" : "Home",
      renderIcon: (active) => (
        <HomeIcon className="w-[20px] h-[20px]" strokeWidth={active ? 2.25 : 1.9} />
      ),
    },
    {
      id: "planner",
      label: isBn ? "প্ল্যানার" : "Planner",
      renderIcon: (active) => (
        <PlannerIcon className="w-[20px] h-[20px]" strokeWidth={active ? 2.25 : 1.9} />
      ),
    },
    {
      id: "focus",
      label: isBn ? "ফোকাস" : "Focus",
      renderIcon: (active) => (
        <FocusIcon className="w-[20px] h-[20px]" strokeWidth={active ? 2.25 : 1.9} />
      ),
    },
    {
      id: "ai-agent",
      label: isBn ? "গ্লোরি" : "Glory AI",
      renderIcon: (active) => (
        <GloryOrbIcon className="w-[21px] h-[21px]" strokeWidth={active ? 2.2 : 1.9} />
      ),
    },
  ];

  // ALL remaining real Focentia destinations inside the morphing (+) box grid
  const boxDestinations: NavDestination[] = [
    {
      id: "tasks",
      label: isBn ? "নোটস" : "Notes",
      fullLabel: isBn ? "নোটস ও ফাইল" : "Notes & Files",
      renderIcon: () => <Files className="w-[21px] h-[21px]" strokeWidth={1.9} />,
    },
    {
      id: "mind",
      label: isBn ? "মাইন্ড" : "Mind",
      fullLabel: isBn ? "মাইন্ড স্পেস" : "Mind Space",
      renderIcon: () => <MindSpaceIcon className="w-[21px] h-[21px]" strokeWidth={1.9} />,
    },
    {
      id: "diary",
      label: isBn ? "ডায়েরি" : "Diary",
      fullLabel: isBn ? "মাই ডায়েরি" : "My Diary",
      renderIcon: () => <BookOpenText className="w-[21px] h-[21px]" strokeWidth={1.9} />,
    },
    {
      id: "learning",
      label: isBn ? "টাইম লগ" : "Time Log",
      fullLabel: isBn ? "টাইম লগ ও লার্নিং" : "Time Log & Learning",
      renderIcon: () => <Clock className="w-[21px] h-[21px]" strokeWidth={1.9} />,
    },
    {
      id: "notifications",
      label: isBn ? "অ্যালার্ট" : "Alerts",
      fullLabel: isBn ? "নোটিফিকেশন" : "Notifications",
      renderIcon: () => <Bell className="w-[21px] h-[21px]" strokeWidth={1.9} />,
    },
    {
      id: "profile",
      label: isBn ? "প্রোফাইল" : "Profile",
      fullLabel: isBn ? "প্রোফাইল" : "Profile",
      renderIcon: () => <User className="w-[21px] h-[21px]" strokeWidth={1.9} />,
    },
    {
      id: "settings",
      label: isBn ? "সেটিংস" : "Settings",
      fullLabel: isBn ? "সেটিংস" : "Settings",
      renderIcon: () => <Settings className="w-[21px] h-[21px]" strokeWidth={1.9} />,
    },
  ];

  if (isWebKeyboardOpen) {
    return null;
  }

  return (
    <div className={`${styles.dockRoot} cap-bottom-nav md:hidden`}>
      {/* Light dark scrim behind the morphing box (no heavy blur) */}
      <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.2 }}
            onClick={closeMenu}
            className={styles.backdrop}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* Floating Two-Piece Dock + Morphing Box anchored to the left pill footprint */}
      <div className={styles.dockContainer}>
        <div ref={dockRowRef} className={styles.dockRow}>
          <div className={styles.leftSlot}>
            {/* Main 4-Tab Pill (fades & blurs out cleanly when box unfolds) */}
            <nav
              role="navigation"
              aria-label={isBn ? "নিচের নেভিগেশন বার" : "Bottom Navigation"}
              aria-hidden={isExpanded}
              className={`${styles.pill} ${isExpanded ? styles.pillHidden : ""}`}
            >
              <LayoutGroup id="focentia-floating-bottom-nav">
                {primaryTabs.map((tab) => {
                  const isActive = activePage === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      tabIndex={isExpanded ? -1 : 0}
                      onClick={() => handleNav(tab.id)}
                      aria-current={isActive ? "page" : undefined}
                      aria-label={tab.label}
                      className={styles.tabButton}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="focentia-nav-active-capsule"
                          className={styles.activeCapsule}
                          transition={
                            prefersReducedMotion
                              ? { duration: 0.01 }
                              : {
                                  type: "spring",
                                  stiffness: 420,
                                  damping: 34,
                                  mass: 0.75,
                                }
                          }
                        />
                      )}
                      <span
                        className={`${styles.tabIcon} ${isActive ? styles.tabIconActive : ""}`}
                        aria-hidden="true"
                      >
                        {tab.renderIcon(isActive)}
                      </span>
                      <span
                        className={`${styles.tabLabel} ${isActive ? styles.tabLabelActive : ""}`}
                      >
                        {tab.label}
                      </span>
                    </button>
                  );
                })}
              </LayoutGroup>
            </nav>

            {/* Single Morphing Rounded Box Panel (unfolds from pill's exact bottom footprint) */}
            <AnimatePresence>
              {isExpanded && (
                <motion.div
                  id="focentia-bottom-nav-more-menu"
                  role="menu"
                  aria-label={isBn ? "সব ফিচার" : "All destinations"}
                  initial={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, scaleY: 0.34, scaleX: 0.94, y: 12 }
                  }
                  animate={
                    prefersReducedMotion
                      ? { opacity: 1 }
                      : { opacity: 1, scaleY: 1, scaleX: 1, y: 0 }
                  }
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, scaleY: 0.34, scaleX: 0.94, y: 12 }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0.08 }
                      : {
                          duration: 0.28,
                          ease: [0.22, 1, 0.36, 1],
                        }
                  }
                  className={styles.menuBox}
                >
                  <div className={styles.tileGrid}>
                    {boxDestinations.map((item, idx) => {
                      const isItemActive = activePage === item.id;
                      return (
                        <motion.button
                          key={item.id}
                          ref={idx === 0 ? firstTileRef : undefined}
                          type="button"
                          role="menuitem"
                          aria-label={item.fullLabel || item.label}
                          aria-current={isItemActive ? "page" : undefined}
                          onClick={() => handleNav(item.id)}
                          initial={
                            prefersReducedMotion
                              ? { opacity: 0 }
                              : { opacity: 0, scale: 0.92 }
                          }
                          animate={
                            prefersReducedMotion
                              ? { opacity: 1 }
                              : { opacity: 1, scale: 1 }
                          }
                          exit={{ opacity: 0 }}
                          transition={
                            prefersReducedMotion
                              ? { duration: 0.05 }
                              : {
                                  duration: 0.16,
                                  delay: 0.04 + idx * 0.02,
                                  ease: [0.22, 1, 0.36, 1],
                                }
                          }
                          className={styles.tileButton}
                        >
                          <span
                            className={`${styles.tileIconWell} ${
                              isItemActive ? styles.tileIconWellActive : ""
                            }`}
                            aria-hidden="true"
                          >
                            {item.renderIcon(isItemActive)}
                          </span>
                          <span
                            className={`${styles.tileLabel} ${
                              isItemActive ? styles.tileLabelActive : ""
                            }`}
                          >
                            {item.label}
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Right Standalone Circular (+) / (x) Button */}
          <button
            ref={plusBtnRef}
            type="button"
            onClick={handleToggleExpand}
            aria-label={
              isExpanded
                ? isBn
                  ? "মেনু বন্ধ করুন"
                  : "Close menu"
                : isBn
                ? "আরও ফিচার খুলুন"
                : "Open more features"
            }
            aria-expanded={isExpanded}
            aria-haspopup="menu"
            aria-controls="focentia-bottom-nav-more-menu"
            className={`${styles.plusButton} ${isExpanded ? styles.plusButtonOpen : ""}`}
          >
            <span
              className={`${styles.plusIconWrap} ${isExpanded ? styles.plusIconOpen : ""}`}
              aria-hidden="true"
            >
              <Plus className="w-[24px] h-[24px]" strokeWidth={2.4} />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
