"use client";

import React from "react";
import { FolderOpen } from "lucide-react";

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: {
    label: string;
    onClick: () => void;
  };
}

export default function EmptyState({
  icon = <FolderOpen className="w-7 h-7 text-[var(--secondary-ink)] dark:text-[var(--secondary-ink)]" />,
  title,
  description,
  action,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
      <div className="mb-4 flex items-center justify-center w-14 h-14 rounded-2xl bg-[var(--secondary-soft)] dark:bg-[var(--secondary-soft)]0/15 shadow-none text-[var(--secondary-ink)] dark:text-[var(--secondary-ink)]">
        {icon}
      </div>
      <h3
        className="text-base sm:text-lg font-semibold mb-1.5 text-[var(--text)] tracking-tight"
      >
        {title}
      </h3>
      {description && (
        <p className="text-xs sm:text-sm max-w-sm text-[var(--text-muted)] leading-relaxed">
          {description}
        </p>
      )}
      {action && (
        <button 
          onClick={action.onClick} 
          className="btn-primary mt-5 px-5 py-2.5 text-xs sm:text-sm font-semibold cursor-pointer shadow-none"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
