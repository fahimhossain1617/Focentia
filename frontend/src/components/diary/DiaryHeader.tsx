"use client";

import React from "react";
import { type GlassSearchSuggestion } from "../ui/GlassSearch";
import ActionSearchRow from "../ui/ActionSearchRow";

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
    <div className="w-full flex flex-col gap-3.5 mb-5">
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

      {/* Left-aligned + New Diary & right-opening single-box Search */}
      <ActionSearchRow
        actionLabel={lang === "bn" ? "নতুন ডায়েরি" : "New Diary"}
        onAction={onOpenCreateModal}
        searchValue={searchQuery}
        onSearchChange={onSearchChange}
        searchPlaceholder={lang === "bn" ? "ডায়েরি খুঁজুন..." : "Search your diaries..."}
        lang={lang}
        suggestions={suggestions}
        onSelectSuggestion={onSelectSuggestion}
      />
    </div>
  );
}
