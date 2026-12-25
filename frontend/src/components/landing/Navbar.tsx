'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Download, Menu, X } from 'lucide-react';
import { BorderBeam } from 'border-beam';
import { content } from '@/lib/landing/content';
import { siteConfig } from '@/lib/landing/siteConfig';
import { getLogoSrc } from '@/lib/landing/landingLogic';
import { useSite } from '@/components/landing/SiteProvider';
import { useHideOnScroll } from '@/hooks/useHideOnScroll';
import AnimatedThemeToggler from '@/components/landing/ui/AnimatedThemeToggler';
import { buildBrandBeamCss } from '@/components/landing/PlatformButtons';

const NAV_ITEMS = [
  { key: 'about', href: '/#about' },
  { key: 'how', href: '/#how' },
  { key: 'download', href: '/#download' },
  { key: 'faq', href: '/#faq' },
] as const;

export default function Navbar() {
  const { theme, setTheme, openInstallModal } = useSite();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const scrollOffset = useHideOnScroll();

  const beamCss = useMemo(() => buildBrandBeamCss(theme === 'dark'), [theme]);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const y = menuOpen ? 0 : scrollOffset;
  const opacity = Math.max(0, 1 - y / 90);
  const logoSrc = getLogoSrc(theme);
  const pageBg = theme === 'dark' ? '#0A0E1A' : '#F3F6FB';

  return (
    <>
      <header
        className="fixed top-0 left-0 z-50 w-full rounded-none"
        style={{
          paddingTop: 'env(safe-area-inset-top, 0px)',
          background: scrolled
            ? `color-mix(in srgb, ${pageBg} 80%, transparent)`
            : 'transparent',
          backdropFilter: scrolled ? 'blur(14px)' : 'none',
          WebkitBackdropFilter: scrolled ? 'blur(14px)' : 'none',
          border: 'none',
          boxShadow: 'none',
          transform: `translateY(-${y}px)`,
          opacity,
          transition:
            'transform 180ms linear, opacity 180ms linear, background 220ms ease, backdrop-filter 220ms ease',
          pointerEvents: opacity <= 0.01 ? 'none' : 'auto',
        }}
      >
        <nav
          aria-label="Primary"
          className="w-full h-[64px] pl-[max(16px,env(safe-area-inset-left,0px))] pr-[max(16px,env(safe-area-inset-right,0px))] sm:pl-[max(24px,env(safe-area-inset-left,0px))] sm:pr-[max(24px,env(safe-area-inset-right,0px))] lg:pl-[max(32px,env(safe-area-inset-left,0px))] lg:pr-[max(32px,env(safe-area-inset-right,0px))] flex items-center justify-between gap-3"
        >
          {/* Left: Focentia logo & clean text-only nav links */}
          <div className="flex items-center gap-4 lg:gap-7 min-w-0">
            <Link
              href="/"
              aria-label="Focentia"
              className="flex items-center justify-center gap-2 shrink-0 min-h-[44px] pr-1 whitespace-nowrap"
              onClick={() => setMenuOpen(false)}
            >
              <Image
                src={logoSrc}
                alt="Focentia"
                width={22}
                height={28}
                priority
                referrerPolicy="no-referrer"
                className="h-[24px] sm:h-[27px] w-auto object-contain"
              />
              <span className="font-heading text-[17px] sm:text-[18.5px] font-bold text-[var(--text)] leading-none">
                Focentia
              </span>
            </Link>

            <div className="hidden md:flex items-center gap-3.5 lg:gap-6">
              {NAV_ITEMS.map(({ key, href }) => {
                const label = content.nav[key][0];
                return (
                  <Link
                    key={key}
                    href={href}
                    className="nav-link-item inline-flex items-center min-h-[44px] text-[13.5px] lg:text-[14px] font-medium text-[var(--muted)] transition-colors whitespace-nowrap shrink-0"
                  >
                    {label}
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Right: Android (glassy asymmetric) + Windows (glass beam) + Theme + Mobile menu */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <a
              href={siteConfig.apkUrl}
              download={siteConfig.apkFileName}
              className="hidden md:inline-flex items-center justify-center gap-1 h-[40px] px-4 android-glass-cta nav-btn-android text-[13.5px] font-semibold active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
            >
              <span>Android</span>
              <ArrowUpRight
                size={15}
                strokeWidth={2.15}
                aria-hidden="true"
              />
            </a>

            <div className="hidden md:inline-flex shrink-0">
              <BorderBeam
                size="sm"
                colorVariant="ocean"
                theme={theme}
                strength={theme === 'dark' ? 0.8 : 1}
                duration={3.1}
                borderRadius={20}
                hueRange={theme === 'dark' ? 10 : 4}
                saturation={theme === 'dark' ? 0.95 : 1}
                brightness={theme === 'dark' ? 1.2 : 1}
                css={beamCss}
                className="rounded-full"
                style={{ '--beam-hue-base': theme === 'dark' ? '-8deg' : '0deg' } as CSSProperties}
              >
                <button
                  type="button"
                  onClick={openInstallModal}
                  className="inline-flex items-center justify-center h-[40px] px-4 rounded-full glass-surface text-[var(--text)] text-[13.5px] font-semibold active:scale-[0.97] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Windows</span>
                </button>
              </BorderBeam>
            </div>

            {/* Mobile single Android download button */}
            <a
              href={siteConfig.apkUrl}
              download={siteConfig.apkFileName}
              aria-label={content.buttons.android[0]}
              title={content.buttons.android[0]}
              className="md:hidden w-[44px] h-[44px] android-glass-cta nav-btn-android-icon inline-flex items-center justify-center active:scale-[0.95] transition-transform shrink-0"
            >
              <Download size={18} strokeWidth={1.9} aria-hidden="true" />
            </a>

            <div className="flex items-center justify-center shrink-0">
              <AnimatedThemeToggler
                theme={theme}
                onChange={setTheme}
                label="Change theme"
              />
            </div>

            <button
              type="button"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              aria-controls="mobile-side-drawer"
              onClick={() => setMenuOpen((v) => !v)}
              className="md:hidden w-[44px] h-[44px] rounded-full border border-[var(--border)] flex items-center justify-center text-[var(--text)] active:scale-[0.95] transition-transform cursor-pointer shrink-0"
            >
              {menuOpen ? <X size={19} strokeWidth={1.8} /> : <Menu size={19} strokeWidth={1.8} />}
            </button>
          </div>
        </nav>
      </header>

      {/* Mobile slide-in side drawer (text-only nav links, no icons, no extra download buttons) */}
      <AnimatePresence>
        {menuOpen && (
          <div className="md:hidden fixed inset-0 z-[60]">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onClick={() => setMenuOpen(false)}
              aria-hidden="true"
              className="absolute inset-0 bg-black/45 backdrop-blur-[3px]"
            />

            <motion.aside
              id="mobile-side-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Mobile navigation"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
              className="absolute top-0 right-0 bottom-0 w-[min(290px,80vw)] bg-[var(--bg)] border-l border-[var(--border)] shadow-[-16px_0_40px_-14px_rgba(0,0,0,0.4)] flex flex-col"
              style={{
                paddingTop: 'env(safe-area-inset-top, 0px)',
                paddingRight: 'env(safe-area-inset-right, 0px)',
              }}
            >
              <div className="h-[64px] px-5 flex items-center justify-between border-b border-[var(--border)]">
                <span className="font-heading text-[17px] font-bold text-[var(--text)]">
                  Focentia
                </span>
                <button
                  type="button"
                  aria-label="Close navigation menu"
                  onClick={() => setMenuOpen(false)}
                  className="w-[44px] h-[44px] -mr-2 rounded-full flex items-center justify-center text-[var(--text)] hover:bg-[var(--primary-soft)]/50 active:scale-[0.95] transition-all cursor-pointer"
                >
                  <X size={20} strokeWidth={1.8} />
                </button>
              </div>

              <nav aria-label="Mobile primary" className="px-4 py-5 flex flex-col gap-1.5">
                {NAV_ITEMS.map(({ key, href }) => (
                  <Link
                    key={key}
                    href={href}
                    onClick={() => setMenuOpen(false)}
                    className="min-h-[48px] px-3.5 rounded-[12px] flex items-center text-[16px] font-medium text-[var(--text)] hover:bg-[var(--primary-soft)]/45 active:bg-[var(--primary-soft)]/65 transition-colors whitespace-nowrap"
                  >
                    {content.nav[key][0]}
                  </Link>
                ))}
              </nav>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
