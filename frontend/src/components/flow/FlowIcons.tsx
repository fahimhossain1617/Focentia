"use client";

import React from "react";

export function FlowBackChevron() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

export function FlowMailIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <rect x="2" y="4" width="20" height="16" rx="3" />
      <path d="m22 7-10 6L2 7" />
    </svg>
  );
}

export function FlowLockIcon({ size = 16, showKeyhole = false }: { size?: number; showKeyhole?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <rect x="3" y="11" width="18" height="11" rx={showKeyhole ? "3" : "2.5"} />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
      {showKeyhole && <circle cx="12" cy="16.5" r="1.4" fill="currentColor" />}
    </svg>
  );
}

export function FlowGoogleMark() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
        fill="#EA4335"
      />
    </svg>
  );
}

export function FlowSplashArrow() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <line x1="7" y1="17" x2="17" y2="7" />
      <polyline points="8 7 17 7 17 16" />
    </svg>
  );
}

export function FlowHeadlineStroke() {
  return (
    <svg className="ff-headline-stroke" viewBox="0 0 184 12" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="ffSplashStrokeGrad" x1="0" y1="6" x2="184" y2="6" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#93C5FD" stopOpacity="0.35" />
          <stop offset="48%" stopColor="#4A6C9B" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#223A5E" stopOpacity="1" />
        </linearGradient>
      </defs>
      <path
        d="M2 7.8 C44 7.2, 118 4.4, 180 2.6 C182 2.55, 182.8 5.9, 179.5 6.3 C122 8.4, 48 9.2, 2 8.8 Z"
        fill="url(#ffSplashStrokeGrad)"
      />
    </svg>
  );
}
