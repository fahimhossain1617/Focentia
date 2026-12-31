"use client";

import React, { useState } from "react";

const ANDROID_STAT_PATH =
  "M12,1 A11,11 0 1,1 12,23 A11,11 0 1,1 12,1 Z M5.9,11.92 V9.72 C5.9,6.89 7.99,4.95 10.87,4.95 H15.33 C16.9,4.95 17.95,4.53 18.47,4.06 C18.42,5.84 17.42,7.55 15.07,7.62 H11 C10.04,7.62 9.35,8.33 9.35,9.25 V11.92 Z M18.03,9.09 L18.1,11.08 C18.16,11.87 17.82,12.34 17.48,12.55 L8.78,19.6 C8.52,19.78 7.73,19.89 6.6,19.94 L8.7,17.95 C10.35,17.58 11.27,16.32 11.35,14.75 C11.35,14.1 11.19,13.7 11,13.49 C12.71,12.39 15.59,10.3 18.03,9.09 Z M8.07,12.06 A2.82,2.82 0 1,1 8.07,17.7 A2.82,2.82 0 1,1 8.07,12.06 Z M8.07,12.83 A2.05,2.05 0 1,1 8.07,16.93 A2.05,2.05 0 1,1 8.07,12.83 Z M8.07,13.7 A1.18,1.18 0 1,1 8.07,16.06 A1.18,1.18 0 1,1 8.07,13.7 Z";

function AndroidStatIcon({ size = 18, color = "#FFFFFF" }: { size?: number; color?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-label="Focentia Android status bar icon"
      className="shrink-0"
    >
      <path d={ANDROID_STAT_PATH} fill={color} fillRule="evenodd" clipRule="evenodd" />
    </svg>
  );
}

export default function NotificationIconDemoPage() {
  const [liveStatus, setLiveStatus] = useState<string>("");

  const handleTestBrowserNotification = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setLiveStatus("এই ব্রাউজারে Notification API সাপোর্ট নেই।");
      return;
    }
    try {
      let perm = Notification.permission;
      if (perm === "default") {
        perm = await Notification.requestPermission();
      }
      if (perm !== "granted") {
        setLiveStatus("নোটিফিকেশন পারমিশন Allow করা হয়নি।");
        return;
      }
      new Notification("Your planned task", {
        body: 'Just a gentle reminder about "Web project code Review (at evening)". Take it at your own pace.',
        icon: "/icons/icon-192x192.png",
        badge: "/icons/badge-large.png?v=focentia-3",
        tag: "focentia-demo-preview",
      });
      setLiveStatus("লাইভ ব্রাউজার নোটিফিকেশন পাঠানো হয়েছে!");
    } catch {
      setLiveStatus("নোটিফিকেশন দেখানো যায়নি।");
    }
  };

  return (
    <div className="min-h-screen w-full overflow-y-auto bg-[#F3F6FB] text-[#0F1C2E] px-4 py-8">
      <div className="max-w-2xl mx-auto space-y-8">
        <div>
          <span className="inline-block text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#DCE5F0] text-[#223A5E]">
            Dummy Preview
          </span>
          <h1 className="text-2xl font-bold mt-2 tracking-tight">
            Focentia Notification Icon Preview
          </h1>
          <p className="text-sm text-[#52627A] mt-1">
            এটি একটি ডামি প্রিভিউ পেজ — Android স্ট্যাটাস বার এবং Edge ওয়েব নোটিফিকেশনে আইকনটি কেমন দেখাবে তা দেখার জন্য।
          </p>
        </div>

        {/* 1. Android Status Bar Preview */}
        <section className="rounded-2xl bg-white border border-[#DCE5F0] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0F1C2E]">
                ১) Android Status Bar Icon
              </h2>
              <p className="text-xs text-[#52627A] mt-0.5">
                আসল `ic_stat_focentia.xml` ভেক্টর (সলিড সাদা বৃত্ত + স্বচ্ছ Focentia লোগো কাট-আউট)
              </p>
            </div>
            <div className="flex items-center gap-3 bg-[#1E4759] px-3 py-2 rounded-xl" title="Zoomed 48px">
              <AndroidStatIcon size={40} color="#FFFFFF" />
            </div>
          </div>

          {/* Realistic Dark/Teal Status Bar (matching user screenshot) */}
          <div className="space-y-2">
            <div className="text-[11px] font-medium text-[#52627A]">Dark / Teal Wallpaper (আসল সাইজ 16px)</div>
            <div className="w-full rounded-xl bg-[#1E4759] text-white px-4 py-2.5 flex items-center justify-between text-[13px] font-medium">
              <div className="flex items-center gap-2">
                <span>7:28</span>
                <AndroidStatIcon size={16} color="#FFFFFF" />
              </div>
              <div className="flex items-center gap-2 text-xs opacity-90">
                <span>•••</span>
                <span className="px-1.5 py-0.5 rounded bg-white text-[#1E4759] font-bold text-[10px]">68</span>
              </div>
            </div>
          </div>

          {/* Realistic Light Status Bar */}
          <div className="space-y-2">
            <div className="text-[11px] font-medium text-[#52627A]">Light Wallpaper (Android auto-tints dark)</div>
            <div className="w-full rounded-xl bg-[#E8EEF7] text-[#111827] px-4 py-2.5 flex items-center justify-between text-[13px] font-medium border border-[#DCE5F0]">
              <div className="flex items-center gap-2">
                <span>7:28</span>
                <AndroidStatIcon size={16} color="#111827" />
              </div>
              <div className="flex items-center gap-2 text-xs opacity-80">
                <span>•••</span>
                <span className="px-1.5 py-0.5 rounded bg-[#111827] text-white font-bold text-[10px]">68</span>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Web / Microsoft Edge Notification Preview */}
        <section className="rounded-2xl bg-white border border-[#DCE5F0] p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-[#0F1C2E]">
              ২) Web / Microsoft Edge Notification
            </h2>
            <p className="text-xs text-[#52627A] mt-0.5">
              বর্তমান মূল Focentia আইকন (`/icons/icon-192x192.png`) + `Focentia` নাম (PWA ইনস্টল করার পর)
            </p>
          </div>

          {/* Edge Toast Mock */}
          <div className="max-w-[364px] rounded-xl bg-[#272D45] text-white p-4 border border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src="/icons/icon-192x192.png"
                  alt="Focentia icon"
                  className="w-5 h-5 rounded-[4px] bg-white object-contain shrink-0"
                />
                <span className="text-[12.5px] font-medium text-white/90 truncate">
                  Focentia
                </span>
              </div>
              <span className="text-white/60 text-xs">••• &nbsp; ✕</span>
            </div>

            <div className="flex items-start gap-3">
              <img
                src="/icons/icon-192x192.png"
                alt="Focentia app icon"
                className="w-11 h-11 rounded-lg bg-white p-1 object-contain shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-semibold leading-snug">
                  Your planned task
                </div>
                <p className="text-[12.5px] text-white/80 leading-snug mt-0.5">
                  Just a gentle reminder about &ldquo;Web project code Review ( at evening)&rdquo;. Take it at your own pace.
                </p>
                <div className="text-[11px] text-white/60 mt-1.5">
                  via Microsoft Edge
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="py-1.5 rounded-md bg-white/10 text-center text-[12px] font-medium">
                Open Task
              </div>
              <div className="py-1.5 rounded-md bg-white/10 text-center text-[12px] font-medium">
                Dismiss
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleTestBrowserNotification()}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#223A5E] text-white hover:bg-[#1C3151] transition-colors cursor-pointer"
            >
              Test Real Browser Notification
            </button>
            {liveStatus && (
              <span className="text-xs text-[#223A5E] font-medium">{liveStatus}</span>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
