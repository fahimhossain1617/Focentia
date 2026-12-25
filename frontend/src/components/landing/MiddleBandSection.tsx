'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import {
  BrainCircuit,
  CalendarCheck,
  ChartNoAxesColumn,
  GraduationCap,
  NotebookPen,
  PanelRight,
  ShieldCheck,
  Sparkles,
  Timer,
} from 'lucide-react';
import { content } from '@/lib/landing/content';
import { computeSegmentProgress, computeTimelineProgress } from '@/lib/landing/landingLogic';
import { useSite } from '@/components/landing/SiteProvider';

const DotGrid = dynamic(() => import('@/components/landing/reactbits/DotGrid'), {
  ssr: false,
});

const FEATURE_ICONS: Record<string, ComponentType<{ size?: number; strokeWidth?: number }>> = {
  CalendarCheck,
  Timer,
  NotebookPen,
  BrainCircuit,
  GraduationCap,
  Sparkles,
  ShieldCheck,
  ChartNoAxesColumn,
  PanelRight,
};

function getDesktopSpanClass(index: number): string {
  if (index === 0) return 'md:col-span-4 lg:col-span-4';
  if (index === 1) return 'md:col-span-2 lg:col-span-2';
  if (index === 5) return 'md:col-span-6 lg:col-span-6';
  return 'md:col-span-2 lg:col-span-2';
}

function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}

function getReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function subscribeSmallScreen(cb: () => void) {
  const mq = window.matchMedia('(max-width: 639px)');
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}

function getSmallScreen() {
  return window.matchMedia('(max-width: 639px)').matches;
}

export default function MiddleBandSection() {
  const { theme } = useSite();
  const timelineRef = useRef<HTMLOListElement>(null);
  const [scrollProgress, setScrollProgress] = useState(0);

  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => false);
  const isSmallScreen = useSyncExternalStore(subscribeSmallScreen, getSmallScreen, () => false);

  useEffect(() => {
    if (reducedMotion) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = timelineRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setScrollProgress(computeTimelineProgress(rect.top, rect.height, window.innerHeight));
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [reducedMotion]);

  const fillProgress = reducedMotion ? 1 : scrollProgress;

  return (
    <div className="relative overflow-x-clip">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        data-testid="dot-grid-bg"
      >
        <DotGrid
          dotSize={3}
          gap={isSmallScreen ? 32 : 26}
          proximity={120}
          opacity={0.55}
          fade={0.6}
          strength={0.75}
          bounce={0.15}
          tension={0.18}
          returnDuration={1.15}
          shockRadius={220}
          shockStrength={0.65}
          shockSpeed={240}
          swell={0.35}
          stretch={0.2}
          glow={0.25}
          dpr={isSmallScreen ? 1 : undefined}
          baseColor={theme === 'light' ? '#C4D2E6' : '#1F2937'}
          activeColor={theme === 'light' ? '#3A67B0' : '#8AAEE0'}
        />
      </div>

      {/* Section 3: What is Focentia + feature grid (Fix 5 & Fix 6) */}
      <section id="about" className="pt-7 pb-12 md:pt-10 md:pb-[72px] scroll-mt-[90px] relative z-10">
        <div className="container-main">
          <div className="max-w-[680px] text-left mb-[32px]">
            <h2 className="section-title text-[var(--text)] mt-0 mb-3">
              {content.about.title[0]}
            </h2>
            <p className="text-[17px] text-[var(--muted)] m-0">
              {content.about.body[0]}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-6 gap-5">
            {content.features.map((feature, idx) => {
              const Icon = FEATURE_ICONS[feature.icon] ?? Sparkles;
              const isAiRow = idx === 5;
              const spanClass = getDesktopSpanClass(idx);

              if (isAiRow) {
                return (
                  <article
                    key={feature.icon}
                    className={`feature-panel ${spanClass} flex flex-col sm:flex-row items-center gap-5 sm:gap-7 md:gap-9`}
                  >
                    {/* Left: Blue waving mascot */}
                    <div className="relative flex items-center justify-center shrink-0">
                      <span
                        aria-hidden="true"
                        className="mascot-glow pointer-events-none absolute -inset-3 rounded-full opacity-75"
                      />
                      <div className="relative z-10 w-[132px] sm:w-[144px] md:w-[172px] aspect-[128/156] overflow-hidden">
                        <Image
                          src="/assets/aistudio/1003597341_1798227289184713_bd2f9917.png"
                          alt="Glory and Figi AI Tutor"
                          fill
                          sizes="(max-width: 640px) 132px, (max-width: 768px) 144px, 172px"
                          referrerPolicy="no-referrer"
                          className="object-cover object-[50%_62%]"
                        />
                      </div>
                    </div>

                    {/* Right: Title & description */}
                    <div className="flex flex-col items-center sm:items-start text-center sm:text-left gap-2.5 max-w-[600px]">
                      <h3 className="font-heading text-[21px] sm:text-[22px] font-semibold text-[var(--text)] m-0">
                        {feature.t[0]}
                      </h3>
                      <p className="text-[15.5px] sm:text-[16px] text-[var(--muted)] m-0 leading-relaxed">
                        {feature.d[0]}
                      </p>
                    </div>
                  </article>
                );
              }

              return (
                <article
                  key={feature.icon}
                  className={`feature-panel ${spanClass} flex flex-col justify-start gap-2.5`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="inline-flex items-center justify-center text-[var(--primary)] dark:text-[var(--secondary)] shrink-0"
                        aria-hidden="true"
                      >
                        <Icon size={21} strokeWidth={1.75} />
                      </span>
                      <h3 className="font-heading text-[19px] sm:text-[20px] font-semibold text-[var(--text)] m-0 leading-snug">
                        {feature.t[0]}
                      </h3>
                    </div>

                    {feature.android && (
                      <span className="text-[12px] font-medium text-[var(--secondary)] whitespace-nowrap shrink-0">
                        Android
                      </span>
                    )}
                  </div>

                  <p className="text-[15.5px] sm:text-[16px] text-[var(--muted)] m-0 leading-relaxed">
                    {feature.d[0]}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 4: How it works — one centered column, title on top, steps below (Fix 4) */}
      <section id="how" className="section-space-flush-top relative z-10">
        <div className="container-main flex flex-col items-center gap-[40px]">
          <h2 className="section-title text-[var(--text)] text-center m-0">
            {content.how.title[0]}
          </h2>

          <ol
            ref={timelineRef}
            className="w-full max-w-[560px] mx-auto m-0 p-0 list-none text-left"
            data-testid="how-timeline"
          >
            {content.how.steps.map((step, index) => {
              const isLast = index === content.how.steps.length - 1;
              const segmentFill = computeSegmentProgress(
                fillProgress,
                index,
                content.how.steps.length - 1,
              );

              return (
                <li
                  key={step.t[0]}
                  className={`relative flex items-start gap-5 ${isLast ? 'pb-0' : 'pb-[36px]'}`}
                >
                  {!isLast && (
                    <div
                      aria-hidden="true"
                      data-testid={`timeline-segment-${index}`}
                      className="pointer-events-none absolute left-[16px] top-[17px] bottom-[-17px] w-[2px] bg-[var(--border)] overflow-hidden z-0"
                    >
                      <div
                        className="w-full h-full bg-[var(--secondary)] origin-top"
                        style={{ transform: `scaleY(${segmentFill})` }}
                      />
                    </div>
                  )}

                  <span
                    data-testid={`timeline-circle-${index}`}
                    className="relative z-10 w-[34px] h-[34px] rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--primary)] font-heading font-bold text-[15px] flex items-center justify-center shrink-0 tabular-nums"
                  >
                    {index + 1}
                  </span>

                  <div className="pt-0.5">
                    <h3 className="font-heading text-[21px] font-semibold text-[var(--text)] mt-0 mb-1.5">
                      {step.t[0]}
                    </h3>
                    <p className="text-[16px] text-[var(--muted)] m-0">
                      {step.d[0]}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </section>
    </div>
  );
}
