'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Check, Copy, X } from 'lucide-react';
import { getLogoSrc } from '@/lib/landing/landingLogic';
import { siteConfig } from '@/lib/landing/siteConfig';
import { useSite } from '@/components/landing/SiteProvider';
import RippleButton from '@/components/landing/ui/RippleButton';

type BrowserFamily = 'edge' | 'chrome' | 'firefox' | 'safari' | 'other';

function detectMobileOrTablet(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(ua)) return true;
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return true;
  if (/Windows/i.test(ua)) return false;
  return (
    navigator.maxTouchPoints > 0 &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 1024px) and (pointer: coarse)').matches
  );
}

function detectBrowserFamily(): BrowserFamily {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent || '';
  if (/Edg\//i.test(ua)) return 'edge';
  if (/Firefox\//i.test(ua)) return 'firefox';
  if (/Safari\//i.test(ua) && !/Chrome|Chromium|CriOS|Edg/i.test(ua)) return 'safari';
  if (/Chrome|Chromium/i.test(ua)) return 'chrome';
  return 'other';
}

function getManualInstallMessage(browser: BrowserFamily, promptDismissedOrConsumed: boolean): string {
  if (promptDismissedOrConsumed && (browser === 'edge' || browser === 'chrome')) {
    return browser === 'edge'
      ? 'You can install anytime from Edge’s address bar install icon or Settings and more (⋯) → Apps → Install Focentia, or open it in your browser below.'
      : 'You can install anytime from Chrome’s address bar install icon or the browser menu (⋮) → Cast, save, and share → Install Focentia, or open it in your browser below.';
  }
  switch (browser) {
    case 'firefox':
      return 'Firefox does not support direct desktop app installation. Open this page in Microsoft Edge or Google Chrome on Windows to install Focentia, or open it in your browser below.';
    case 'safari':
      return 'This browser does not support Windows app installation. Open this page in Microsoft Edge or Google Chrome on Windows to install Focentia, or continue in your browser below.';
    case 'edge':
      return 'Click the install icon in Edge’s address bar, or open the menu (⋯) → Apps → Install this site as an app.';
    case 'chrome':
      return 'Click the install icon in Chrome’s address bar, or open the menu (⋮) → Cast, save, and share → Install page as app.';
    default:
      return 'Open this page in Microsoft Edge or Google Chrome on Windows to install Focentia as a desktop app, or open it directly in your browser below.';
  }
}

export default function WindowsInstallModal() {
  const {
    theme,
    installModalOpen,
    closeInstallModal,
    deferredInstallPrompt,
    isPwaInstalled,
    justInstalled,
    promptConsumed,
    triggerNativeInstall,
  } = useSite();

  const [isMobileOrTablet, setIsMobileOrTablet] = useState(false);
  const [browser, setBrowser] = useState<BrowserFamily>('other');
  const [copiedLink, setCopiedLink] = useState(false);
  const [isPrompting, setIsPrompting] = useState(false);

  useEffect(() => {
    setIsMobileOrTablet(detectMobileOrTablet());
    setBrowser(detectBrowserFamily());
  }, []);

  useEffect(() => {
    if (!installModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeInstallModal();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [installModalOpen, closeInstallModal]);

  if (!installModalOpen) return null;

  const logoSrc = getLogoSrc(theme);
  const hasNativePrompt = Boolean(deferredInstallPrompt);

  const handleInstallClick = async () => {
    if (isPrompting) return;
    setIsPrompting(true);
    try {
      await triggerNativeInstall();
    } finally {
      setIsPrompting(false);
    }
  };

  const handleCopyLink = async () => {
    const shareUrl =
      typeof window !== 'undefined' ? window.location.origin : 'https://focentia.vercel.app';
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      // ignore clipboard errors
    }
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleOpenInstalled = () => {
    closeInstallModal();
    window.location.assign(siteConfig.webAppUrl);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/45 backdrop-blur-[3px]"
      onClick={closeInstallModal}
      data-testid="windows-install-backdrop"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="windows-install-title"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[420px] rounded-[24px] bg-[var(--surface)] border border-[var(--border)] p-6 shadow-[0_24px_60px_-16px_rgba(10,14,26,0.38)] text-left"
        data-testid="windows-install-dialog"
      >
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Image
              src={logoSrc}
              alt="Focentia"
              width={22}
              height={28}
              referrerPolicy="no-referrer"
              className="h-[26px] w-auto object-contain shrink-0"
            />
            <span
              id="windows-install-title"
              className="font-heading text-[20px] font-bold text-[var(--text)] leading-none"
            >
              Focentia
            </span>
          </div>

          <button
            type="button"
            onClick={closeInstallModal}
            aria-label="Close"
            className="w-[40px] h-[40px] -mr-1.5 rounded-full border border-[var(--border)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] cursor-pointer transition-colors"
          >
            <X size={18} strokeWidth={1.85} />
          </button>
        </div>

        {isMobileOrTablet ? (
          <>
            <p className="text-[15.5px] text-[var(--muted)] mt-0 mb-5 leading-relaxed">
              This desktop install is for Windows computers. Open this link on your Windows PC to
              install Focentia, or continue in your browser.
            </p>
            <div className="flex flex-col gap-3">
              <RippleButton
                type="button"
                rippleColor="#8AAEE0"
                onClick={handleCopyLink}
                className="platform-btn android-glass-cta w-full"
              >
                {copiedLink ? <Check size={17} strokeWidth={2.2} /> : <Copy size={17} strokeWidth={1.9} />}
                <span>{copiedLink ? 'Link copied' : 'Copy link'}</span>
              </RippleButton>

              <Link
                href={siteConfig.webAppUrl}
                onClick={closeInstallModal}
                className="platform-btn glass-surface platform-btn-web-glass w-full inline-flex items-center justify-center text-center no-underline"
              >
                Open in browser
              </Link>
            </div>
          </>
        ) : isPwaInstalled ? (
          <>
            <p className="text-[15.5px] text-[var(--muted)] mt-0 mb-5 leading-relaxed">
              {justInstalled
                ? 'Focentia has been installed on your computer. You can open it right away below.'
                : 'Focentia is already installed on this device.'}
            </p>
            <div className="flex flex-col gap-3">
              <RippleButton
                type="button"
                rippleColor="#8AAEE0"
                onClick={handleOpenInstalled}
                className="platform-btn android-glass-cta w-full"
              >
                <span>Open Focentia</span>
              </RippleButton>

              <Link
                href={siteConfig.webAppUrl}
                onClick={closeInstallModal}
                className="platform-btn glass-surface platform-btn-web-glass w-full inline-flex items-center justify-center text-center no-underline"
              >
                Open in browser
              </Link>
            </div>
          </>
        ) : hasNativePrompt ? (
          <>
            <p className="text-[15.5px] text-[var(--muted)] mt-0 mb-5 leading-relaxed">
              Install Focentia as a Windows app for a dedicated window and quick launch, or open it
              directly in your browser.
            </p>
            <div className="flex flex-col gap-3">
              <RippleButton
                type="button"
                rippleColor="#8AAEE0"
                onClick={handleInstallClick}
                disabled={isPrompting}
                className="platform-btn android-glass-cta w-full"
              >
                <span>Install Focentia</span>
              </RippleButton>

              <Link
                href={siteConfig.webAppUrl}
                onClick={closeInstallModal}
                className="platform-btn glass-surface platform-btn-web-glass w-full inline-flex items-center justify-center text-center no-underline"
              >
                Open in browser
              </Link>
            </div>
          </>
        ) : (
          <>
            <p className="text-[15.5px] text-[var(--muted)] mt-0 mb-5 leading-relaxed">
              {getManualInstallMessage(browser, promptConsumed)}
            </p>
            <div className="flex flex-col gap-3">
              <Link
                href={siteConfig.webAppUrl}
                onClick={closeInstallModal}
                className="platform-btn android-glass-cta w-full inline-flex items-center justify-center text-center no-underline"
              >
                Open in browser
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
