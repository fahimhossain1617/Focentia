'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowUpRight,
  BadgeCheck,
  Check,
  Copy,
  X,
} from 'lucide-react';
import { BorderBeam } from 'border-beam';
import { content } from '@/lib/content';
import { siteConfig } from '@/lib/siteConfig';
import { shouldShowShaVerify } from '@/lib/landingLogic';
import { useSite } from '@/components/SiteProvider';
import RippleButton from '@/components/ui/RippleButton';

function AndroidButtonWithMeta() {
  const [phase, setPhase] = useState<'idle' | 'drop' | 'check'>('idle');
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const timersRef = useRef<number[]>([]);
  const copyTimerRef = useRef<number | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const showVerify = shouldShowShaVerify(siteConfig.apkSha256);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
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

  const handleClick = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    setPhase('drop');

    const a = document.createElement('a');
    a.href = siteConfig.apkUrl;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();

    timersRef.current.push(
      window.setTimeout(() => {
        setPhase('check');
      }, 280),
    );
    timersRef.current.push(
      window.setTimeout(() => {
        setPhase('idle');
      }, 1800),
    );
  };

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
    <div className="relative flex flex-col items-center w-full max-w-[300px] sm:w-auto sm:max-w-none" ref={popoverRef}>
      <RippleButton
        type="button"
        rippleColor="#8AAEE0"
        onClick={handleClick}
        className="group platform-btn android-glass-cta platform-btn-android w-full sm:w-auto"
      >
        <span>{content.buttons.android[0]}</span>
        <span
          className="relative inline-flex items-center justify-center w-[19px] h-[19px] shrink-0"
          aria-hidden="true"
        >
          {phase === 'idle' && (
            <ArrowUpRight
              size={18}
              strokeWidth={2.15}
            />
          )}
          {phase === 'drop' && (
            <ArrowUpRight
              size={18}
              strokeWidth={2.15}
              className="anim-arrow-fly"
            />
          )}
          {phase === 'check' && (
            <Check
              size={17}
              strokeWidth={2.5}
              className="anim-check-pop"
            />
          )}
        </span>
      </RippleButton>

      {/* Positioned absolutely on sm+ so both buttons stay level */}
      <div className="mt-2.5 sm:mt-0 sm:absolute sm:top-full sm:left-1/2 sm:-translate-x-1/2 sm:pt-2.5 flex flex-col items-center gap-1 z-20">
        <p className="inline-flex items-center justify-center gap-1.5 text-[13px] text-[var(--muted)] m-0 whitespace-nowrap tabular-nums">
          <BadgeCheck size={15} strokeWidth={1.8} aria-hidden="true" className="shrink-0 text-[var(--secondary)]" />
          <span>
            {content.buttons.version[0]} {siteConfig.version} · {siteConfig.sizeLabel} · Android 7.0+
          </span>
        </p>

        {showVerify && (
          <div className="relative flex flex-col items-center">
            <button
              type="button"
              onClick={() => setPopoverOpen((v) => !v)}
              aria-expanded={popoverOpen}
              className="text-[12px] text-[var(--muted)] underline underline-offset-2 hover:text-[var(--text)] active:text-[var(--text)] cursor-pointer min-h-[36px] px-2 inline-flex items-center"
            >
              {content.buttons.verify[0]}
            </button>

            {popoverOpen && (
              <div
                role="dialog"
                aria-label={content.buttons.verify[0]}
                className="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 w-[min(320px,calc(100vw-40px))] rounded-[16px] bg-[var(--surface)] border border-[var(--border)] p-3.5 shadow-[0_18px_40px_-14px_rgba(10,14,26,0.35)] z-30 text-left"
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
        )}
      </div>
    </div>
  );
}

export function buildBrandBeamCss(isDark: boolean): string {
  if (isDark) {
    const strokeColors = [
      'radial-gradient(ellipse 80px 44px at 30% -6%, rgb(138, 174, 224), transparent)',
      'radial-gradient(ellipse 68px 38px at 12% 0%, rgb(58, 103, 176), transparent)',
      'radial-gradient(ellipse 56px 66px at 4% 68%, rgb(96, 165, 250), transparent)',
      'radial-gradient(ellipse 170px 36px at 72% 100%, rgb(58, 103, 176), transparent)',
      'radial-gradient(ellipse 90px 28px at 52% 100%, rgb(210, 224, 242), transparent)',
      'radial-gradient(ellipse 76px 34px at 94% 4%, rgb(138, 174, 224), transparent)',
      'radial-gradient(ellipse 54px 48px at 98% 34%, rgb(74, 108, 155), transparent)',
    ].join(', ');

    const innerColors = [
      'radial-gradient(ellipse 72px 36px at 30% -6%, rgba(138, 174, 224, 0.42), transparent)',
      'radial-gradient(ellipse 60px 34px at 12% 0%, rgba(58, 103, 176, 0.38), transparent)',
      'radial-gradient(ellipse 140px 30px at 72% 100%, rgba(58, 103, 176, 0.4), transparent)',
      'radial-gradient(ellipse 80px 26px at 52% 100%, rgba(210, 224, 242, 0.34), transparent)',
      'radial-gradient(ellipse 68px 32px at 94% 4%, rgba(138, 174, 224, 0.38), transparent)',
    ].join(', ');

    const highlightConic = `conic-gradient(from var(--beam-angle-{id}), transparent 0%, transparent 54%, rgba(210, 224, 242, 0.16) 58%, rgba(210, 224, 242, 0.55) 64%, rgba(245, 247, 250, 0.82) 66%, rgba(210, 224, 242, 0.55) 69%, rgba(138, 174, 224, 0.18) 74%, transparent 78%, transparent 100%)`;

    return `
[data-beam="{id}"][data-active]::after,
[data-beam="{id}"][data-fading]::after {
  padding: 1.5px;
  background: ${highlightConic}, ${strokeColors};
}
[data-beam="{id}"][data-active]::before,
[data-beam="{id}"][data-fading]::before {
  background: ${innerColors};
}
@media (prefers-reduced-motion: reduce) {
  [data-beam="{id}"],
  [data-beam="{id}"]::after,
  [data-beam="{id}"]::before,
  [data-beam="{id}"] [data-beam-bloom] {
    animation: none !important;
  }
}
`;
  }

  // Light mode: continuous full-perimeter smoky slate-blue beam with calibrated
  // arc feathering and matching smoky bloom so both curved pill ends stay even.
  const lightHighlightConic = `conic-gradient(from var(--beam-angle-{id}), transparent 0%, transparent 34%, rgba(108, 134, 170, 0.24) 42%, rgba(74, 108, 155, 0.62) 52%, rgba(44, 72, 114, 0.92) 62%, rgba(34, 58, 94, 0.98) 66%, rgba(58, 92, 142, 0.88) 71%, rgba(86, 118, 162, 0.54) 80%, rgba(124, 148, 182, 0.20) 88%, transparent 94%, transparent 100%)`;

  const lightPerimeterBase = `linear-gradient(135deg, rgba(84, 114, 156, 0.52) 0%, rgba(114, 140, 178, 0.42) 50%, rgba(62, 92, 136, 0.54) 100%)`;

  const lightMaskConic = `conic-gradient(from var(--beam-angle-{id}), transparent 0%, transparent 24%, rgba(255, 255, 255, 0.18) 32%, rgba(255, 255, 255, 0.55) 40%, white 48%, white 84%, rgba(255, 255, 255, 0.5) 90%, rgba(255, 255, 255, 0.14) 95%, transparent 98%, transparent 100%)`;

  const lightBloomConic = `conic-gradient(from var(--beam-angle-{id}), transparent 0%, transparent 46%, rgba(104, 134, 176, 0.14) 54%, rgba(74, 108, 155, 0.36) 62%, rgba(46, 76, 120, 0.58) 67%, rgba(74, 108, 155, 0.34) 73%, rgba(104, 134, 176, 0.12) 80%, transparent 86%, transparent 100%)`;

  const lightInnerBase = `linear-gradient(135deg, rgba(84, 114, 156, 0.26) 0%, rgba(138, 174, 224, 0.22) 50%, rgba(58, 92, 142, 0.26) 100%)`;

  return `
[data-beam="{id}"][data-active]::after,
[data-beam="{id}"][data-fading]::after {
  border-radius: inherit;
  padding: 1.75px;
  background: ${lightHighlightConic}, ${lightPerimeterBase};
  -webkit-mask: ${lightMaskConic}, linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  -webkit-mask-composite: source-in, xor;
  mask: ${lightMaskConic}, linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  mask-composite: intersect, exclude;
  opacity: 0.92 !important;
  filter: saturate(1.04) brightness(1.0) !important;
}
[data-beam="{id}"][data-active]::before,
[data-beam="{id}"][data-fading]::before {
  border-radius: inherit;
  background: ${lightInnerBase};
  box-shadow: inset 0 0 6px 1px rgba(74, 108, 155, 0.14);
  opacity: 0.22 !important;
  filter: none !important;
}
[data-beam="{id}"] [data-beam-bloom] {
  border-radius: inherit;
  background: ${lightBloomConic};
  padding: 2px;
  filter: blur(6px) brightness(1.02) saturate(1.06) !important;
}
[data-beam="{id}"][data-active] [data-beam-bloom],
[data-beam="{id}"][data-fading] [data-beam-bloom] {
  opacity: 0.44 !important;
}
@media (prefers-reduced-motion: reduce) {
  [data-beam="{id}"],
  [data-beam="{id}"]::after,
  [data-beam="{id}"]::before,
  [data-beam="{id}"] [data-beam-bloom] {
    animation: none !important;
  }
}
`;
}

function WindowsButton() {
  const { theme } = useSite();
  const beamCss = useMemo(() => buildBrandBeamCss(theme === 'dark'), [theme]);

  return (
    <BorderBeam
      size="md"
      colorVariant="ocean"
      theme={theme}
      strength={theme === 'dark' ? 0.85 : 1}
      duration={3.1}
      borderRadius={29}
      hueRange={theme === 'dark' ? 10 : 4}
      saturation={theme === 'dark' ? 0.95 : 1}
      brightness={theme === 'dark' ? 1.2 : 1}
      css={beamCss}
      className="w-full max-w-[300px] sm:w-auto sm:max-w-none rounded-full"
      style={{ '--beam-hue-base': theme === 'dark' ? '-8deg' : '0deg' } as CSSProperties}
    >
      <RippleButton
        type="button"
        rippleColor="#D2E0F2"
        className="platform-btn glass-surface platform-btn-web-glass w-full sm:w-auto"
      >
        <span>{content.buttons.web[0]}</span>
      </RippleButton>
    </BorderBeam>
  );
}

export default function PlatformButtons({ className = '' }: { className?: string }) {
  const showVerify = shouldShowShaVerify(siteConfig.apkSha256);

  return (
    <div
      className={`flex flex-col sm:flex-row items-center justify-center gap-[14px] w-full sm:w-auto ${
        showVerify ? 'sm:pb-[64px]' : 'sm:pb-[34px]'
      } ${className}`.trim()}
    >
      <AndroidButtonWithMeta />
      <WindowsButton />
    </div>
  );
}
