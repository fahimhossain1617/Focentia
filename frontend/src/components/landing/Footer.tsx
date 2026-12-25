'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Check, Copy, X } from 'lucide-react';
import { content } from '@/lib/landing/content';
import { siteConfig } from '@/lib/landing/siteConfig';
import { getLogoSrc, shouldShowShaVerify } from '@/lib/landing/landingLogic';
import { useSite } from '@/components/landing/SiteProvider';
import FooterWordmark from '@/components/landing/ui/FooterWordmark';

function FooterShaVerify() {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!popoverOpen) return;
    const onOutside = (e: Event) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [popoverOpen]);

  const handleCopySha = async () => {
    try {
      await navigator.clipboard.writeText(siteConfig.apkSha256);
    } catch {
      // ignore clipboard errors
    }
    setCopied(true);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div ref={popoverRef} className="relative inline-flex items-center gap-1.5 -my-[10px]">
      <button
        type="button"
        onClick={() => setPopoverOpen((v) => !v)}
        aria-expanded={popoverOpen}
        className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] bg-transparent border-0 p-0 cursor-pointer text-left"
      >
        {content.buttons.verify[0]}
      </button>

      <button
        type="button"
        onClick={handleCopySha}
        aria-label="Copy SHA-256"
        title="Copy SHA-256"
        className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] active:text-[var(--text)] bg-transparent border-0 p-0 cursor-pointer shrink-0 transition-colors"
      >
        {copied ? <Check size={13} strokeWidth={2.2} /> : <Copy size={13} strokeWidth={1.8} />}
      </button>

      {popoverOpen && (
        <div
          role="dialog"
          aria-label={content.buttons.verify[0]}
          className="absolute bottom-full left-0 mb-2 w-[min(320px,calc(100vw-40px))] rounded-[16px] bg-[var(--surface)] border border-[var(--border)] p-3.5 shadow-[0_18px_40px_-14px_rgba(10,14,26,0.35)] z-30 text-left"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[12px] font-semibold text-[var(--text)]">SHA-256</span>
            <button
              type="button"
              onClick={() => setPopoverOpen(false)}
              aria-label="Close"
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            >
              <X size={14} strokeWidth={2} />
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-[10px] bg-[var(--bg)] border border-[var(--border)] px-3 py-2">
            <code className="text-[12px] text-[var(--text)] break-all font-mono">
              {siteConfig.apkSha256}
            </code>
            <button
              type="button"
              onClick={handleCopySha}
              aria-label="Copy SHA-256"
              className="w-[38px] h-[38px] rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              {copied ? <Check size={15} strokeWidth={2} /> : <Copy size={15} strokeWidth={1.8} />}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Footer() {
  const { theme } = useSite();
  const logoSrc = getLogoSrc(theme);
  const showVerify = shouldShowShaVerify(siteConfig.apkSha256);

  return (
    <footer className="bg-[var(--bg)] pt-[48px] md:pt-[72px] pb-0 overflow-x-clip">
      <div className="container-main">
        <div className="grid grid-cols-2 md:grid-cols-[1.6fr_1fr_1fr_1.1fr] gap-x-6 sm:gap-x-8 gap-y-8">
          {/* Column 1: Brand + tagline + subtitle + copyright */}
          <div className="flex flex-col gap-2.5">
            <Link href="/" className="inline-flex items-center gap-2.5 w-fit min-h-[44px] -mt-2">
              <Image
                src={logoSrc}
                alt="Focentia"
                width={22}
                height={28}
                referrerPolicy="no-referrer"
                className="h-[28px] w-auto object-contain"
              />
              <span className="font-heading text-[20px] font-bold text-[var(--text)] leading-none">
                Focentia
              </span>
            </Link>
            <p className="text-[14px] font-medium text-[var(--text)] m-0">
              {content.footer.tagline[0]}
            </p>
            <p className="text-[14px] text-[var(--muted)] m-0 max-w-[280px] leading-relaxed">
              {content.footer.subtitle[0]}
            </p>
            <p className="text-[13px] text-[var(--muted)] mt-3 mb-0">
              © 2026 Focentia
            </p>
          </div>

          {/* Column 2: Explore */}
          <div className="flex flex-col">
            <h2 className="text-[13px] font-semibold text-[var(--text)] mt-0 mb-[14px]">
              {content.footer.colApp[0]}
            </h2>
            <ul className="flex flex-col gap-[10px] m-0 p-0 list-none">
              <li>
                <Link
                  href="/#about"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.nav.about[0]}
                </Link>
              </li>
              <li>
                <Link
                  href="/#how"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.nav.how[0]}
                </Link>
              </li>
              <li>
                <Link
                  href="/#download"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.nav.download[0]}
                </Link>
              </li>
              <li>
                <Link
                  href="/#faq"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.nav.faq[0]}
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 3: Legal */}
          <div className="flex flex-col">
            <h2 className="text-[13px] font-semibold text-[var(--text)] mt-0 mb-[14px]">
              {content.footer.colLegal[0]}
            </h2>
            <ul className="flex flex-col gap-[10px] m-0 p-0 list-none">
              <li>
                <Link
                  href="/privacy"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.footer.privacy[0]}
                </Link>
              </li>
              <li>
                <Link
                  href="/terms"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.footer.terms[0]}
                </Link>
              </li>
              <li>
                <Link
                  href="/permissions"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.footer.permissions[0]}
                </Link>
              </li>
              {showVerify && (
                <li>
                  <FooterShaVerify />
                </li>
              )}
            </ul>
          </div>

          {/* Column 4: Contact */}
          <div className="flex flex-col min-w-0">
            <h2 className="text-[13px] font-semibold text-[var(--text)] mt-0 mb-[14px]">
              {content.footer.colContact[0]}
            </h2>
            <a
              href={`mailto:${siteConfig.contactEmail}`}
              className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px] break-all sm:break-normal"
            >
              {siteConfig.contactEmail}
            </a>
          </div>
        </div>
      </div>

      <div className="w-full mt-[24px]" data-testid="footer-wordmark">
        <FooterWordmark theme={theme} />
      </div>
    </footer>
  );
}
