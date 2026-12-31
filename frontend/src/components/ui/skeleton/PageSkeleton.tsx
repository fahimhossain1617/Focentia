import React from "react";
import DashboardSkeleton from "./pages/DashboardSkeleton";
import MyMindSkeleton from "./pages/MyMindSkeleton";
import DiarySkeleton from "./pages/DiarySkeleton";
import WorkspaceSkeleton from "./pages/WorkspaceSkeleton";
import FocusSkeleton from "./pages/FocusSkeleton";
import PlannerSkeleton from "./pages/PlannerSkeleton";
import ProfileSkeleton from "./pages/ProfileSkeleton";
import SettingsSkeleton from "./pages/SettingsSkeleton";
import LearningHubSkeleton from "./pages/LearningHubSkeleton";
import AIAgentSkeleton from "./pages/AIAgentSkeleton";
import PdfHubSkeleton from "./pages/PdfHubSkeleton";
import PermissionsSkeleton from "./pages/PermissionsSkeleton";
import TimerSkeleton from "./pages/TimerSkeleton";
import BlockerSkeleton from "./pages/BlockerSkeleton";
import SettingsDetailSkeleton from "./pages/SettingsDetailSkeleton";

export interface PageSkeletonProps {
  page?: string;
}

export default function PageSkeleton({ page = "today" }: PageSkeletonProps) {
  switch (page) {
    case "today":
    case "dashboard":
      return <DashboardSkeleton />;
    case "mind":
    case "capture":
      return <MyMindSkeleton />;
    case "diary":
      return <DiarySkeleton />;
    case "tasks":
    case "notes":
    case "workspace":
      return <WorkspaceSkeleton />;
    case "focus":
      return <FocusSkeleton />;
    case "timer":
      return <TimerSkeleton />;
    case "blocker":
      return <BlockerSkeleton />;
    case "planner":
      return <PlannerSkeleton />;
    case "pdf":
      return <PdfHubSkeleton />;
    case "permissions":
      return <PermissionsSkeleton />;
    case "profile":
      return <ProfileSkeleton />;
    case "settings":
      return <SettingsSkeleton />;
    case "settings-detail":
      return <SettingsDetailSkeleton />;
    case "learning":
      return <LearningHubSkeleton />;
    case "ai-agent":
      return <AIAgentSkeleton />;
    default:
      return <DashboardSkeleton />;
  }
}
