'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { Info } from 'lucide-react';
import { content } from '@/lib/landing/content';
import { useSite } from '@/components/landing/SiteProvider';
import PlatformButtons from '@/components/landing/PlatformButtons';

const SwarmCursor = dynamic(() => import('@/components/landing/reactbits/SwarmCursor'), {
  ssr: false,
});

function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}

function getReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function subscribeViewportTier(cb: () => void) {
  const mqSmall = window.matchMedia('(max-width: 639px)');
  const mqTablet = window.matchMedia('(max-width: 1023px)');
  mqSmall.addEventListener('change', cb);
  mqTablet.addEventListener('change', cb);
  return () => {
    mqSmall.removeEventListener('change', cb);
    mqTablet.removeEventListener('change', cb);
  };
}

function getViewportTier(): 'mobile' | 'tablet' | 'desktop' {
  if (window.matchMedia('(max-width: 639px)').matches) return 'mobile';
  if (window.matchMedia('(max-width: 1023px)').matches) return 'tablet';
  return 'desktop';
}

export default function DownloadSection() {
  const { theme } = useSite();
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => false);
  const viewportTier = useSyncExternalStore(subscribeViewportTier, getViewportTier, () => 'desktop');
  const disableSwarm = reducedMotion;
  const swarmCount = viewportTier === 'mobile' ? 96 : viewportTier === 'tablet' ? 128 : 160;
  const swarmSpread = viewportTier === 'mobile' ? 96 : viewportTier === 'tablet' ? 110 : 120;

  const [rowEl, setRowEl] = useState<HTMLDivElement | null>(null);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (reducedMotion || !rowEl) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setEntered(true);
          io.disconnect();
        }
      },
      { threshold: 0.05 },
    );
    io.observe(rowEl);
    return () => io.disconnect();
  }, [rowEl, reducedMotion]);

  const mascotsVisible = entered || reducedMotion;

  const swarmContent = (
    <div className="container-main pt-0 pb-2">
      {/* Centred title & sub */}
      <div className="text-center max-w-[640px] mx-auto mb-[32px] md:mb-[40px]">
        <h2 className="section-title text-[var(--text)] mt-0 mb-3">
          {content.download.title[0]}
        </h2>
        <p className="text-[17px] text-[var(--muted)] m-0">
          {content.download.sub[0]}
        </p>
      </div>

      {/* Mascot + Buttons row */}
      <div
        ref={setRowEl}
        className="flex flex-col lg:flex-row items-center justify-center gap-6 lg:gap-10 xl:gap-12"
      >
        {/* White orb mascot: left on desktop, centered above buttons on mobile */}
        <div
          className="mascot-slide flex flex-col items-center shrink-0 lg:-mt-7"
          style={{
            opacity: mascotsVisible ? 1 : 0,
            transform: mascotsVisible ? 'translateX(0px)' : 'translateX(-36px)',
          }}
        >
          <div className="relative flex flex-col items-center">
            <span
              aria-hidden="true"
              className="mascot-glow pointer-events-none absolute -inset-4 rounded-full opacity-85"
            />
            <div className="mascot-breathe relative z-10">
              <div className="relative w-[136px] sm:w-[152px] lg:w-[176px] xl:w-[192px] aspect-square overflow-hidden">
                <Image
                  src="/assets/aistudio/523032969_1798227993989785_fe17b65a.png"
                  alt="Glory"
                  fill
                  sizes="(max-width: 640px) 136px, (max-width: 1024px) 152px, (max-width: 1280px) 176px, 192px"
                  referrerPolicy="no-referrer"
                  className="object-cover object-center scale-[1.16]"
                />
              </div>
            </div>
            <span
              aria-hidden="true"
              className="mascot-shadow block w-[86px] lg:w-[116px] xl:w-[128px] h-[12px] lg:h-[15px] rounded-full -mt-1"
            />
          </div>
        </div>

        {/* Platform download buttons (same component as hero, including version line) */}
        <div className="self-center w-full lg:w-auto flex justify-center">
          <PlatformButtons />
        </div>
      </div>
    </div>
  );

  return (
    <section
      id="download"
      className="pt-0 pb-2 scroll-mt-[90px] relative"
      data-testid="download-section"
    >
      {/* SwarmCursor wraps ONLY the title, mascot and buttons */}
      {disableSwarm ? (
        <div data-testid="swarm-wrapper">{swarmContent}</div>
      ) : (
        <div data-testid="swarm-wrapper">
          <SwarmCursor
            count={swarmCount}
            size={viewportTier === 'mobile' ? 2.1 : 2.2}
            spread={swarmSpread}
            swirl={0.22}
            tail={0.22}
            trail={0.18}
            wander={0.15}
            speed={0.62}
            depth={0.1}
            idle="hide"
            intro={false}
            clickEffect="pulse"
            dpr={viewportTier === 'mobile' ? 1 : undefined}
            lightMode={theme === 'light'}
            color={theme === 'light' ? '#4A6C9B' : '#8AAEE0'}
            accentColor={theme === 'light' ? '#3A67B0' : '#D2E0F2'}
            style={{ height: 'auto' }}
          >
            {swarmContent}
          </SwarmCursor>
        </div>
      )}
    </section>
  );
}

export function InstallInstructions() {
  return (
    <div className="container-main pt-6 sm:pt-7 md:pt-8 pb-12 md:pb-[72px]" data-testid="install-instructions">
      <div className="max-w-[560px] mx-auto text-left">
        <h3 className="font-heading text-[18px] font-semibold text-[var(--text)] mt-0 mb-3">
          {content.download.stepsTitle[0]}
        </h3>
        <ul className="flex flex-col gap-[10px] m-0 p-0 list-none">
          {content.download.steps.map((step) => (
            <li
              key={step[0]}
              className="flex items-start gap-2.5 text-[15px] text-[var(--text)]"
            >
              <span aria-hidden="true" className="text-[var(--muted)] shrink-0">
                —
              </span>
              <span>{step[0]}</span>
            </li>
          ))}
        </ul>

        <div className="mt-[20px] flex items-start gap-2.5 text-[15px] text-[var(--muted)]">
          <Info
            size={18}
            strokeWidth={1.7}
            aria-hidden="true"
            className="text-[var(--secondary)] shrink-0 mt-0.5"
          />
          <p className="m-0">{content.download.protect[0]}</p>
        </div>
      </div>
    </div>
  );
}
