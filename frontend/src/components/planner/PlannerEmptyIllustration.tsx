"use client";

import React from "react";

interface PlannerEmptyIllustrationProps {
  className?: string;
}

export default function PlannerEmptyIllustration({ className = "w-28 h-24 sm:w-32 sm:h-28" }: PlannerEmptyIllustrationProps) {
  return (
    <div className={`relative flex items-center justify-center select-none pointer-events-none ${className}`}>
      <svg
        viewBox="0 0 160 140"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full overflow-visible"
      >
        {/* Back Folder Base */}
        <path
          d="M32 38C32 31.3726 37.3726 26 44 26H68C72 26 75.5 28.5 77.5 32L81 38H116C122.627 38 128 43.3726 128 50V110C128 116.627 122.627 122 116 122H44C37.3726 122 32 116.627 32 110V38Z"
          fill="var(--primary-soft)"
          stroke="var(--border)"
          strokeWidth="1.2"
        />

        {/* Floating Document */}
        <path
          d="M44 40C44 34.4772 48.4772 30 54 30H104L116 42V104C116 109.523 111.523 114 106 114H54C48.4772 114 44 109.523 44 104V40Z"
          fill="var(--surface)"
          stroke="var(--border)"
          strokeWidth="1"
        />

        {/* Folded Corner */}
        <path
          d="M104 30V40C104 41.1046 104.895 42 106 42H116L104 30Z"
          fill="var(--secondary)"
        />

        {/* Empty Dashed Area */}
        <rect
          x="56"
          y="52"
          width="48"
          height="36"
          rx="6"
          fill="var(--secondary-soft)"
          stroke="var(--secondary)"
          strokeWidth="1"
          strokeDasharray="3 3"
          strokeOpacity="0.6"
        />

        {/* Plus Symbol */}
        <path
          d="M80 65V75M75 70H85"
          stroke="var(--secondary-ink)"
          strokeWidth="1.8"
          strokeLinecap="round"
        />

        {/* Front Folder Pocket */}
        <path
          d="M32 68C32 63.5817 35.5817 60 40 60H65C68.5 60 71.5 62 73.5 65L77.5 70H120C124.418 70 128 73.5817 128 78V110C128 116.627 122.627 122 116 122H44C37.3726 122 32 116.627 32 110V68Z"
          fill="var(--surface-muted)"
          stroke="var(--border)"
          strokeWidth="1"
        />

        {/* Solid Accent Shapes */}
        <circle cx="32" cy="92" r="10.5" fill="var(--secondary)" />
        <path
          d="M130 34L136 42L130 50L124 42Z"
          fill="var(--secondary-soft)"
          stroke="var(--secondary-ink)"
          strokeWidth="1"
        />
        <circle cx="130" cy="42" r="1.5" fill="var(--secondary-ink)" />
        <path
          d="M125 90H129M127 88V92"
          stroke="var(--secondary-ink)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="36" cy="38" r="1.4" fill="var(--secondary-ink)" />
      </svg>
    </div>
  );
}
