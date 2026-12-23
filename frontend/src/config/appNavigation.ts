import type React from "react";
import {
  BookOpenText,
  CalendarDays,
  Clock,
  Files,
  LayoutDashboard,
  Target,
} from "lucide-react";
import { GloryOrbIcon } from "../components/icons/GloryOrbIcon";
import { MindSpaceIcon } from "../components/icons/MindSpaceIcon";
import { PdfNavIcon } from "../components/icons/PdfNavIcon";

export interface AppNavItem {
  id: string;
  label: string;
  tagline?: string;
  icon: React.ElementType;
}

/**
 * Single source of truth for primary app navigation items (used by Sidebar & Desktop Notch Quick Access).
 */
export const APP_NAV_ITEMS: AppNavItem[] = [
  { id: "today", label: "Dashboard", tagline: "Your day at a glance", icon: LayoutDashboard },
  { id: "ai-agent", label: "Glory AI", tagline: "Productivity AI copilot", icon: GloryOrbIcon },
  { id: "tasks", label: "Notes & files", tagline: "Your notes, docs, and attachments", icon: Files },
  { id: "planner", label: "Planner", tagline: "Plan your day and week", icon: CalendarDays },
  { id: "mind", label: "Mind Space", tagline: "Capture, solve, and reflect", icon: MindSpaceIcon },
  { id: "diary", label: "My Diary", tagline: "Your private journal", icon: BookOpenText },
  { id: "learning", label: "Time Log", tagline: "Track your study, teaching & practice hours", icon: Clock },
  { id: "pdf", label: "PDF", tagline: "Scan, read & convert study documents", icon: PdfNavIcon },
  { id: "focus", label: "Focus", tagline: "Start a focus session", icon: Target },
];

export const SIDEBAR_TRANSLATION_KEYS: Record<
  string,
  { label: string; tagline?: string }
> = {
  today: { label: "dashboard", tagline: "dashboardTagline" },
  mind: { label: "myMind", tagline: "myMindTagline" },
  diary: { label: "myDiary", tagline: "myDiaryTagline" },
  tasks: { label: "workspace", tagline: "workspaceTagline" },
  planner: { label: "planner", tagline: "plannerTagline" },
  focus: { label: "focus", tagline: "focusTagline" },
  learning: { label: "learningHub", tagline: "learningHubTagline" },
  "ai-agent": { label: "aiAgent", tagline: "aiAgentTagline" },
  profile: { label: "myProfile" },
  settings: { label: "settings" },
};
