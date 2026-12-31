"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import {
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  Copy,
  Download,
  Lock,
  Mic,
  Moon,
  NotebookPen,
  Smartphone,
  Sun,
  Timer,
} from "lucide-react";
import { FOCENTIA_LANDING_URL, isDesktopOrLaptopWeb } from "../../lib/platform";
import {
  formatReleaseDate,
  toBengaliDigits,
  type ReleaseConfig,
} from "../../config/release.config";
import CopyHashButton from "./CopyHashButton";
import { downloadDictionary, type DownloadLang } from "./i18n";

const LANG_STORAGE_KEY = "focentia_download_lang";
const THEME_STORAGE_KEY = "focusforge_theme";

interface DownloadLandingProps {
  config: ReleaseConfig;
}

function getFeatureIcon(id: string) {
  const iconProps = {
    size: 18,
    strokeWidth: 1.5,
    className: "dl-feature-icon",
    "aria-hidden": true as const,
  };
  switch (id) {
    case "planner":
      return <Calendar {...iconProps} />;
    case "timer":
      return <Timer {...iconProps} />;
    case "notes":
      return <NotebookPen {...iconProps} />;
    case "mind":
      return <BookOpen {...iconProps} />;
    case "ai":
      return <Mic {...iconProps} />;
    case "crypto":
    default:
      return <Lock {...iconProps} />;
  }
}

function applyThemeToDom(mode: "dark" | "light") {
  const root = document.documentElement;
  const isLight = mode === "light";
  root.dataset.theme = mode;
  root.classList.toggle("light", isLight);
  root.classList.toggle("dark", !isLight);
  root.style.colorScheme = mode;

  const themeHex = isLight ? "#F3F6FB" : "#0A0E1A";
  document.querySelectorAll('meta[name="theme-color"]').forEach((tag) => {
    tag.setAttribute("content", themeHex);
  });
  const ffTheme = document.getElementById("ff-theme-color");
  if (ffTheme) ffTheme.setAttribute("content", themeHex);
}

export default function DownloadLanding({ config }: DownloadLandingProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const [lang, setLang] = useState<DownloadLang>("en");
  const [isSwitchingLang, setIsSwitchingLang] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("light");
  const [themeFallbackFade, setThemeFallbackFade] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(true);
  const [isPc, setIsPc] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  useEffect(() => {
    setIsPc(isDesktopOrLaptopWeb());
  }, []);

  const handleCopyLandingLink = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(FOCENTIA_LANDING_URL);
      }
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2200);
    } catch {}
  };

  // Ensure boot splash layer releases immediately when landing page mounts on / or /download
  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as unknown as { __ffReady?: () => void }).__ffReady?.();
    }
  }, []);

  // Initialize language (saved preference -> English default)
  useEffect(() => {
    let initial: DownloadLang = "en";
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY) || localStorage.getItem("focusforge_lang");
      if (saved === "en" || saved === "bn") {
        initial = saved;
      }
    } catch {}
    setLang(initial);
    document.documentElement.lang = initial;
  }, []);

  // Initialize theme (saved preference -> Light default; never follows system by default)
  useEffect(() => {
    let resolved: "dark" | "light" = "light";
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark") {
        resolved = saved;
      }
    } catch {}
    setTheme(resolved);
    applyThemeToDom(resolved);
  }, []);

  // Track scroll on the dedicated scroll container for sticky nav blur
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      setIsScrolled(el.scrollTop > 12);
    };
    onScroll();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  // Single-fire section reveal using IntersectionObserver
  useEffect(() => {
    const rootEl = scrollRef.current;
    if (!rootEl) return;

    const targets = Array.from(rootEl.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (targets.length === 0) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion || typeof IntersectionObserver === "undefined") {
      targets.forEach((node) => node.setAttribute("data-visible", "true"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.setAttribute("data-visible", "true");
            observer.unobserve(entry.target);
          }
        });
      },
      {
        root: rootEl,
        threshold: 0.12,
        rootMargin: "0px 0px -32px 0px",
      }
    );

    targets.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);

  const handleLanguageChange = useCallback(
    (nextLang: DownloadLang) => {
      if (nextLang === lang) return;
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (reducedMotion) {
        setLang(nextLang);
        document.documentElement.lang = nextLang;
        try {
          localStorage.setItem(LANG_STORAGE_KEY, nextLang);
        } catch {}
        return;
      }

      setIsSwitchingLang(true);
      window.setTimeout(() => {
        setLang(nextLang);
        document.documentElement.lang = nextLang;
        try {
          localStorage.setItem(LANG_STORAGE_KEY, nextLang);
        } catch {}
        window.requestAnimationFrame(() => {
          setIsSwitchingLang(false);
        });
      }, 120);
    },
    [lang]
  );

  const handleThemeToggle = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const nextTheme: "dark" | "light" = theme === "dark" ? "light" : "dark";
      const persist = () => {
        setTheme(nextTheme);
        applyThemeToDom(nextTheme);
        try {
          localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
        } catch {}
      };

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const startViewTransition = (
        document as Document & {
          startViewTransition?: (cb: () => void) => { ready: Promise<void> };
        }
      ).startViewTransition;

      if (!startViewTransition || reducedMotion) {
        if (!reducedMotion) {
          setThemeFallbackFade(true);
          window.setTimeout(() => setThemeFallbackFade(false), 380);
        }
        persist();
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );

      try {
        const transition = startViewTransition.call(document, () => {
          flushSync(() => {
            persist();
          });
        });

        transition.ready
          .then(() => {
            document.documentElement.animate(
              {
                clipPath: [
                  `circle(0px at ${x}px ${y}px)`,
                  `circle(${endRadius}px at ${x}px ${y}px)`,
                ],
              },
              {
                duration: 640,
                easing: "cubic-bezier(0.22, 1, 0.36, 1)",
                pseudoElement: "::view-transition-new(root)",
              }
            );
          })
          .catch(() => {});
      } catch {
        setThemeFallbackFade(true);
        window.setTimeout(() => setThemeFallbackFade(false), 380);
        persist();
      }
    },
    [theme]
  );

  const copy = downloadDictionary[lang];
  const formattedDate = formatReleaseDate(config.releaseDate, lang);

  return (
    <div
      ref={scrollRef}
      className={`dl-scroll${themeFallbackFade ? " dl-theme-fade" : ""}`}
      data-lang={lang}
    >
      {/* 1. Sticky Navigation */}
      <header className="dl-nav" data-scrolled={isScrolled ? "true" : "false"}>
        <nav className="dl-nav-inner" aria-label="Download page navigation">
          <div className="dl-nav-left">
            <span className="dl-wordmark">{config.appName}</span>
          </div>

          <div className="dl-nav-right">
            <div className="dl-lang-switch" role="group" aria-label="Language">
              <button
                type="button"
                className="dl-lang-btn"
                aria-pressed={lang === "bn"}
                aria-label={copy.nav.switchToBnAria}
                onClick={() => handleLanguageChange("bn")}
              >
                BN
              </button>
              <span className="dl-lang-sep" aria-hidden="true">
                |
              </span>
              <button
                type="button"
                className="dl-lang-btn"
                aria-pressed={lang === "en"}
                aria-label={copy.nav.switchToEnAria}
                onClick={() => handleLanguageChange("en")}
              >
                EN
              </button>
            </div>

            <button
              type="button"
              className="dl-theme-btn"
              onClick={handleThemeToggle}
              aria-label={
                theme === "dark"
                  ? copy.nav.toggleThemeToLight
                  : copy.nav.toggleThemeToDark
              }
            >
              <span className="dl-theme-icon" data-mode={theme}>
                {theme === "dark" ? (
                  <Sun size={18} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Moon size={18} strokeWidth={1.5} aria-hidden="true" />
                )}
              </span>
            </button>
          </div>
        </nav>
      </header>

      <main
        className="dl-main dl-copy-fade"
        data-switching={isSwitchingLang ? "true" : "false"}
      >
        {/* 2. Hero */}
        <section className="dl-hero" aria-labelledby="dl-hero-title">
          <h1
            id="dl-hero-title"
            className="dl-hero-title dl-hero-stagger"
            data-step="1"
          >
            {copy.hero.title}
          </h1>

          <p className="dl-hero-tagline dl-hero-stagger" data-step="2">
            {copy.hero.tagline}
          </p>

          <p className="dl-hero-desc dl-hero-stagger" data-step="3">
            {copy.hero.description}
          </p>

          <div className="dl-hero-actions dl-hero-stagger" data-step="4">
            {isPc ? (
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleCopyLandingLink()}
                  className="dl-cta cursor-pointer"
                >
                  <Smartphone size={18} strokeWidth={1.8} aria-hidden="true" />
                  <span>Open on your Android phone</span>
                  {linkCopied ? (
                    <Check size={16} strokeWidth={2.4} aria-hidden="true" />
                  ) : (
                    <Copy size={15} strokeWidth={2} aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyLandingLink()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-sm font-medium border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] cursor-pointer"
                >
                  {linkCopied ? (
                    <>
                      <Check size={15} strokeWidth={2.4} aria-hidden="true" />
                      <span>Link copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={15} strokeWidth={2} aria-hidden="true" />
                      <span>Copy link</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <a
                href={config.apkUrl}
                download={config.apkFileName}
                className="dl-cta"
              >
                <Download size={18} strokeWidth={1.75} aria-hidden="true" />
                <span>{copy.hero.downloadLabel(config.sizeMB)}</span>
              </a>
            )}

            <p className="dl-meta-line">
              {copy.hero.metaLine(
                config.version,
                config.buildNumber,
                config.sizeMB,
                config.sizeBytes,
                config.minAndroid,
                formattedDate
              )}
            </p>
          </div>
        </section>

        {/* 3. What is Focentia */}
        <section
          className="dl-section dl-container-wide dl-reveal"
          data-reveal=""
          aria-labelledby="dl-features-heading"
        >
          <h2 id="dl-features-heading" className="dl-section-heading">
            {copy.features.heading}
          </h2>

          <div className="dl-features-grid">
            {copy.features.items.map((item) => (
              <div key={item.id} className="dl-feature-item">
                {getFeatureIcon(item.id)}
                <span>{item.text}</span>
              </div>
            ))}
          </div>
        </section>

        {/* 4. How it works */}
        <section
          className="dl-section dl-container-wide dl-reveal"
          data-reveal=""
          aria-labelledby="dl-how-heading"
        >
          <h2 id="dl-how-heading" className="dl-section-heading">
            {copy.howItWorks.heading}
          </h2>

          <div className="dl-steps-grid">
            {copy.howItWorks.steps.map((stepText, idx) => {
              const numLabel =
                lang === "bn"
                  ? `০${toBengaliDigits(idx + 1)}`
                  : `0${idx + 1}`;
              return (
                <div key={numLabel} className="dl-step-item">
                  <span className="dl-step-num">{numLabel}</span>
                  <p className="dl-step-text">{stepText}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 5. Permissions (driven strictly by release.config) */}
        <section
          className="dl-section dl-container-prose dl-reveal"
          data-reveal=""
          aria-labelledby="dl-perm-heading"
        >
          <h2 id="dl-perm-heading" className="dl-section-heading">
            {copy.permissions.heading}
          </h2>

          <ul className="dl-perm-list">
            {config.permissions.map((perm) => {
              const title = lang === "bn" ? perm.title_bn : perm.title_en;
              const reason = lang === "bn" ? perm.reason_bn : perm.reason_en;
              return (
                <li key={perm.id} className="dl-perm-item">
                  <span className="dl-perm-title">{title}</span>
                  <span className="dl-perm-reason"> — {reason}</span>
                </li>
              );
            })}
          </ul>

          <p className="dl-perm-closing">{copy.permissions.closingNote}</p>
        </section>

        {/* 6. Install */}
        <section
          className="dl-section dl-container-prose dl-reveal"
          data-reveal=""
          aria-labelledby="dl-install-heading"
        >
          <h2 id="dl-install-heading" className="dl-section-heading">
            {copy.install.heading}
          </h2>

          <ol className="dl-install-list">
            {copy.install.steps.map((stepText, idx) => {
              const numLabel =
                lang === "bn"
                  ? `০${toBengaliDigits(idx + 1)}`
                  : `0${idx + 1}`;
              return (
                <li key={numLabel} className="dl-install-item">
                  <span className="dl-install-num">{numLabel}</span>
                  <span>{stepText}</span>
                </li>
              );
            })}
          </ol>

          <div className="dl-install-notes">
            <p className="dl-quiet-note">
              {copy.install.playProtectPrefix}
              <strong>{copy.install.playProtectBold}</strong>
              {copy.install.playProtectSuffix}
            </p>
            <p className="dl-quiet-note">{copy.install.debugNote}</p>
          </div>
        </section>

        {/* 7. Verify file (collapsed by default) */}
        <section
          className="dl-verify-section dl-container-prose dl-reveal"
          data-reveal=""
          aria-label={copy.verify.toggleLabel}
        >
          <button
            type="button"
            className="dl-disclosure-btn"
            aria-expanded={verifyOpen}
            aria-controls="dl-verify-panel"
            onClick={() => setVerifyOpen((prev) => !prev)}
          >
            <span>{copy.verify.toggleLabel}</span>
            <ChevronDown
              size={16}
              strokeWidth={1.6}
              className="dl-disclosure-chevron"
              aria-hidden="true"
            />
          </button>

          {verifyOpen && (
            <div id="dl-verify-panel" className="dl-verify-panel">
              <div className="dl-hash-row">
                <div className="dl-hash-head">
                  <span className="dl-hash-label">{copy.verify.apkShaLabel}</span>
                  <CopyHashButton
                    value={config.sha256}
                    label={copy.verify.copyLabel}
                    copiedLabel={copy.verify.copiedLabel}
                    contextLabel={copy.verify.apkShaLabel}
                  />
                </div>
                <code className="dl-hash-code">{config.sha256}</code>
              </div>

              <div className="dl-hash-row">
                <div className="dl-hash-head">
                  <span className="dl-hash-label">{copy.verify.certShaLabel}</span>
                  <CopyHashButton
                    value={config.certFingerprint}
                    label={copy.verify.copyLabel}
                    copiedLabel={copy.verify.copiedLabel}
                    contextLabel={copy.verify.certShaLabel}
                  />
                </div>
                <code className="dl-hash-code">{config.certFingerprint}</code>
              </div>

              <p className="dl-quiet-note">
                {copy.verify.howToVerify(config.apkFileName)}
              </p>
            </div>
          )}
        </section>

        {/* 7B. Privacy Note */}
        <section
          className="dl-section dl-container-prose dl-reveal"
          data-reveal=""
          aria-labelledby="dl-privacy-heading"
        >
          <h2 id="dl-privacy-heading" className="dl-section-heading">
            {copy.privacyNote.heading}
          </h2>
          <p className="dl-quiet-note">{copy.privacyNote.body}</p>
        </section>

        {/* 8. Minimal Footer */}
        <footer className="dl-footer dl-container-wide">
          <div className="dl-footer-inner">
            <div className="dl-footer-links">
              <Link href="/privacy" className="dl-footer-link">
                {copy.footer.privacy}
              </Link>
              <Link href="/terms" className="dl-footer-link">
                {copy.footer.terms}
              </Link>
            </div>
            <span>{copy.footer.copyright}</span>
          </div>
        </footer>
      </main>
    </div>
  );
}
