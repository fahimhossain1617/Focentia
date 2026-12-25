'use client';

import type { ComponentType } from 'react';
import {
  AlarmClock,
  BatteryCharging,
  Bell,
  ChartNoAxesColumn,
  Layers,
  Mic,
  RefreshCw,
  ShieldCheck,
  Vibrate,
  Wifi,
} from 'lucide-react';
import { content } from '@/lib/landing/content';

const PERMISSION_ICONS: Record<string, ComponentType<{ size?: number; strokeWidth?: number }>> = {
  Wifi,
  Mic,
  Bell,
  AlarmClock,
  Vibrate,
  ChartNoAxesColumn,
  Layers,
  ShieldCheck,
  BatteryCharging,
  RefreshCw,
};

export default function PermissionsList({
  singleColumn = false,
  asH1 = false,
}: {
  singleColumn?: boolean;
  asH1?: boolean;
}) {
  const Heading = asH1 ? 'h1' : 'h2';

  return (
    <section
      id={asH1 ? undefined : 'permissions'}
      className={
        asH1
          ? 'pt-[calc(110px+env(safe-area-inset-top,0px))] md:pt-[calc(140px+env(safe-area-inset-top,0px))] pb-[48px] md:pb-[72px]'
          : 'section-space-flush-top'
      }
    >
      <div className={singleColumn ? 'w-full max-w-[720px] mx-auto px-[20px]' : 'container-main'}>
        <div className="max-w-[680px] mb-[32px]">
          <Heading className="section-title text-[var(--text)] mt-0 mb-3">
            {content.permissions.title[0]}
          </Heading>
          <p className="text-[17px] text-[var(--muted)] m-0">
            {content.permissions.intro[0]}
          </p>
        </div>

        {/* Fix 10: No horizontal lines or borders; 28px row gap, 56px column gap */}
        <ul
          className={`grid grid-cols-1 ${
            singleColumn ? 'gap-y-[28px]' : 'md:grid-cols-2 gap-y-[28px] md:gap-x-[56px]'
          } m-0 p-0 list-none`}
        >
          {content.permissions.items.map((item) => {
            const Icon = PERMISSION_ICONS[item.icon] ?? ShieldCheck;
            return (
              <li
                key={item.t[0]}
                className="flex items-start gap-4"
              >
                <span
                  className="text-[var(--secondary)] mt-1 shrink-0"
                  aria-hidden="true"
                >
                  <Icon size={21} strokeWidth={1.6} />
                </span>
                <div className="flex flex-col gap-1">
                  <h3 className="font-heading text-[18px] font-semibold text-[var(--text)] m-0 leading-snug">
                    {item.t[0]}
                  </h3>
                  <p className="text-[15px] text-[var(--muted)] m-0">
                    {item.d[0]}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>

        <p className="mt-8 text-[16px] font-medium text-[var(--text)] mb-0">
          {content.permissions.none[0]}
        </p>
      </div>
    </section>
  );
}
