'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Shield, Search, Check, Lock } from 'lucide-react';
import { useBlocker } from '@/features/focus/blocker/useBlocker';
import type { InstalledAppInfo } from '@/features/focus/blocker/types';
import { appBlocker } from '@/lib/native/appBlocker';
import { SetupSheet } from '@/features/focus/blocker/SetupSheet';

type PickerMode = 'always' | 'schedule' | 'focus';

export default function InChatBlockerPicker({
  suggestedApps = [],
  defaultMode = 'always',
  isBn = false,
  onApplied,
}: {
  suggestedApps?: string[];
  defaultMode?: PickerMode;
  isBn?: boolean;
  onApplied?: (count: number, mode: PickerMode) => void;
}) {
  const {
    isAndroidSupported,
    config,
    permissions,
    refreshPermissions,
    setEnabled,
    setAlwaysApps,
    setFocusApps,
    setFocusModeEnabled,
    upsertSchedule,
  } = useBlocker();

  const [installedApps, setInstalledApps] = useState<InstalledAppInfo[]>([]);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<PickerMode>(defaultMode);
  const [setupOpen, setSetupOpen] = useState(false);
  const [applied, setApplied] = useState(false);

  useEffect(() => {
    if (!isAndroidSupported) return;
    let active = true;
    appBlocker
      .getInstalledApps()
      .then((res) => {
        if (active && Array.isArray(res)) {
          setInstalledApps(res);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAndroidSupported]);

  const initialSelected = useMemo(() => {
    const set = new Set<string>([...(config.alwaysApps || []), ...(config.focusApps || [])]);
    if (Array.isArray(suggestedApps) && suggestedApps.length > 0) {
      const lowerSuggestions = suggestedApps.map((s) => s.toLowerCase());
      for (const app of installedApps) {
        if (
          lowerSuggestions.some(
            (s) => app.label.toLowerCase().includes(s) || app.packageName.toLowerCase().includes(s)
          )
        ) {
          set.add(app.packageName);
        }
      }
    }
    return Array.from(set);
  }, [config.alwaysApps, config.focusApps, installedApps, suggestedApps]);

  const [selected, setSelected] = useState<string[]>(initialSelected);

  useEffect(() => {
    if (initialSelected.length > 0 && selected.length === 0) {
      setSelected(initialSelected);
    }
  }, [initialSelected, selected.length]);

  if (!isAndroidSupported) {
    return (
      <div className="mt-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 text-xs text-[var(--text-muted)] flex items-center gap-2.5">
        <Shield size={16} className="text-[var(--secondary-ink)] shrink-0" />
        <span>
          {isBn
            ? 'অ্যাপ ব্লকার শুধু Android অ্যাপে কাজ করে।'
            : 'Blocking works in the Android app.'}
        </span>
      </div>
    );
  }

  const missingRequired = !permissions.usageAccess || !permissions.overlay;

  const filteredApps = installedApps.filter((a) =>
    !query.trim()
      ? true
      : a.label.toLowerCase().includes(query.toLowerCase()) ||
        a.packageName.toLowerCase().includes(query.toLowerCase())
  );

  const toggleApp = (pkg: string) => {
    setApplied(false);
    setSelected((prev) => (prev.includes(pkg) ? prev.filter((p) => p !== pkg) : [...prev, pkg]));
  };

  const handleApply = async () => {
    if (missingRequired) {
      setSetupOpen(true);
      return;
    }
    await setEnabled(true);
    if (mode === 'always') {
      await setAlwaysApps(selected);
    } else if (mode === 'focus') {
      await setFocusModeEnabled(true);
      await setFocusApps(selected);
    } else {
      await upsertSchedule({
        id: `glory_sched_${Date.now()}`,
        name: isBn ? 'গ্লোরি ব্লক শিডিউল' : 'Glory Block Schedule',
        enabled: true,
        days: [1, 2, 3, 4, 5, 6, 7],
        startMin: 9 * 60,
        endMin: 18 * 60,
        apps: selected,
        useFocusApps: false,
      });
    }
    setApplied(true);
    onApplied?.(selected.length, mode);
  };

  return (
    <div className="mt-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 w-full max-w-[360px]">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
          <Shield size={15} className="text-[var(--primary)]" />
          <span>{isBn ? 'ব্লক করার অ্যাপ বেছে নাও' : 'Pick apps to block'}</span>
        </div>
        {missingRequired && (
          <button
            type="button"
            onClick={() => setSetupOpen(true)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--secondary-ink)]"
          >
            <Lock size={12} />
            <span>{isBn ? 'অনুমতি দিন' : 'Permissions'}</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] mb-2.5">
        <Search size={13} className="text-[var(--text-muted)] shrink-0" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={isBn ? 'অ্যাপ খুঁজুন...' : 'Search apps...'}
          className="w-full bg-transparent text-xs text-[var(--text)] placeholder:text-[var(--text-muted)]"
        />
      </div>

      <div className="max-h-40 overflow-y-auto flex flex-col gap-1 mb-3 pr-1">
        {filteredApps.slice(0, 40).map((app) => {
          const isChecked = selected.includes(app.packageName);
          const iconSrc = app.iconBase64 ? `data:image/png;base64,${app.iconBase64}` : '';
          return (
            <button
              key={app.packageName}
              type="button"
              onClick={() => toggleApp(app.packageName)}
              className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-[var(--surface-muted)]"
            >
              <div className="flex items-center gap-2 min-w-0">
                {iconSrc ? (
                  <img src={iconSrc} alt="" className="w-5 h-5 rounded object-contain shrink-0" />
                ) : (
                  <span className="w-5 h-5 rounded bg-[var(--secondary-soft)] shrink-0" />
                )}
                <span className="text-xs text-[var(--text)] truncate">{app.label}</span>
              </div>
              <span
                className={`w-4 h-4 rounded flex items-center justify-center border ${
                  isChecked
                    ? 'bg-[var(--primary)] border-[var(--primary)] text-[var(--on-primary)]'
                    : 'border-[var(--border)]'
                }`}
              >
                {isChecked && <Check size={11} />}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-1.5 mb-3">
        {(
          [
            { id: 'always', en: 'Always block', bn: 'সবসময় ব্লক' },
            { id: 'schedule', en: 'On a schedule', bn: 'শিডিউল অনুযায়ী' },
            { id: 'focus', en: 'During focus', bn: 'ফোকাস চলাকালে' },
          ] as const
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMode(m.id)}
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium border ${
              mode === m.id
                ? 'bg-[var(--primary)] border-[var(--primary)] text-[var(--on-primary)]'
                : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text)]'
            }`}
          >
            {isBn ? m.bn : m.en}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={() => void handleApply()}
        className="w-full py-2 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold"
      >
        {applied
          ? isBn
            ? `ব্লকার আপডেট হয়েছে (${selected.length})`
            : `Blocker updated (${selected.length})`
          : isBn
          ? `নিশ্চিত করুন (${selected.length})`
          : `Confirm block (${selected.length})`}
      </button>

      {setupOpen && (
        <SetupSheet
          isOpen={setupOpen}
          onClose={() => setSetupOpen(false)}
          permissions={permissions}
          onRefreshPermissions={refreshPermissions}
        />
      )}
    </div>
  );
}
