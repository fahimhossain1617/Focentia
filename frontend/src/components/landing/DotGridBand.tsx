'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { useSite } from '@/components/landing/SiteProvider';

const DotGrid = dynamic(() => import('@/components/landing/reactbits/DotGrid'), {
  ssr: false,
});

function subscribeSmallScreen(cb: () => void) {
  const mq = window.matchMedia('(max-width: 639px)');
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}

function getSmallScreen() {
  return window.matchMedia('(max-width: 639px)').matches;
}

export default function DotGridBand({
  children,
  fade = 0.4,
  testId = 'dot-grid-band',
}: {
  children: ReactNode;
  fade?: number;
  testId?: string;
}) {
  const { theme } = useSite();
  const isSmallScreen = useSyncExternalStore(
    subscribeSmallScreen,
    getSmallScreen,
    () => false,
  );

  return (
    <div className="relative overflow-x-clip">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        data-testid={testId}
      >
        <DotGrid
          dotSize={3}
          gap={isSmallScreen ? 32 : 26}
          proximity={120}
          opacity={0.55}
          fade={fade}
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
          ignoreClickSelector="#faq"
          dpr={isSmallScreen ? 1 : undefined}
          baseColor={theme === 'light' ? '#C4D2E6' : '#1F2937'}
          activeColor={theme === 'light' ? '#3A67B0' : '#8AAEE0'}
        />
      </div>
      <div className="relative z-10">{children}</div>
    </div>
  );
}
