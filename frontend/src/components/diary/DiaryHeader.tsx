"use client";

import React from "react";
import { Plus } from "lucide-react";
import GlassSearch, { type GlassSearchSuggestion } from "../ui/GlassSearch";

interface DiaryHeaderProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenCreateModal: () => void;
  lang?: "en" | "bn";
  suggestions?: GlassSearchSuggestion<string>[];
  onSelectSuggestion?: (item: GlassSearchSuggestion<string>) => void;
}

export default function DiaryHeader({
  searchQuery,
  onSearchChange,
  onOpenCreateModal,
  lang = "en",
  suggestions,
  onSelectSuggestion,
}: DiaryHeaderProps) {
  return (
    <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
      {/* Title & Subtitle */}
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
          {lang === "bn" ? "মাই ডায়েরি" : "My Diary"}
        </h1>
        <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 font-normal">
          {lang === "bn"
            ? "আপনার চিন্তা, আপনার অনুভূতি, আপনার নিরাপদ আশ্রয়।"
            : "Your thoughts, your feelings, your safe space."}
        </p>
      </div>

      {/* Right: + New Diary button & GlassSearch */}
      <div className="flex items-center justify-end gap-2.5 shrink-0">
        {/* + New Diary Button */}
        <button
          type="button"
          onClick={onOpenCreateModal}
          className="inline-flex items-center justify-center gap-1.5 px-4 sm:px-4.5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-white bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 shadow-none transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4 shrink-0" strokeWidth={2.4} />
          <span>{lang === "bn" ? "নতুন ডায়েরি" : "New Diary"}</span>
        </button>

        <GlassSearch
          value={searchQuery}
          onChange={onSearchChange}
          placeholder={lang === "bn" ? "ডায়েরি খুঁজুন..." : "Search your diaries..."}
          lang={lang}
          suggestions={suggestions}
          onSelect={onSelectSuggestion}
        />
      </div>
    </div>
  );
}
