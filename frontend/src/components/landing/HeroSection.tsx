'use client';

import { content } from '@/lib/landing/content';
import { useSite } from '@/components/landing/SiteProvider';
import WaveField from '@/components/landing/ui/WaveField';
import PlatformButtons from '@/components/landing/PlatformButtons';

export default function HeroSection() {
  const { theme } = useSite();

  return (
    <section
      className="relative w-full overflow-hidden pt-[calc(64px_+_env(safe-area-inset-top,0px)_+_100px)] pb-[70px] md:pt-[130px] md:pb-[130px]"
      data-testid="hero-section"
    >
      <WaveField theme={theme} />

      <div className="container-main relative z-10">
        <div className="relative z-10 flex flex-col items-center text-center w-full">
          <h1 className="relative z-[1] hero-headline text-[var(--text)] max-w-[920px] mt-0 mb-5">
            {content.hero.title[0].split('\n').map((line, idx) => (
              <span
                key={line}
                className={`hero-enter ${idx === 0 ? 'hero-delay-0' : 'hero-delay-1'} block`}
              >
                {line}
              </span>
            ))}
          </h1>

          <p className="relative z-[1] hero-enter hero-delay-1 text-[15.5px] sm:text-[17px] text-[var(--muted)] max-w-[760px] mt-0 mb-8 px-1 leading-relaxed">
            {content.hero.sub[0]}
          </p>

          <div className="relative z-[1] hero-enter hero-delay-2 w-full sm:w-auto flex justify-center">
            <PlatformButtons />
          </div>
        </div>
      </div>
    </section>
  );
}
