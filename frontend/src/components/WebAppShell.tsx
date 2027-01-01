"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useAppContext } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import Sidebar from "./Sidebar";
import QuickCapture from "./QuickCapture";
import Toast from "./ui/Toast";
import NotificationBanner from "./navigation/NotificationBanner";
import AuthModal from "./auth/AuthModal";
import AuthGuardModal from "./auth/AuthGuardModal";
import OnboardingFlow from "./auth-flow/OnboardingFlow";
import { ReviewModal } from "./review";
import { onboardingStorage } from "../services/onboardingStorage";
import { userService } from "../services/userService";
import { isNativeAndroidApp } from "../lib/platform";

import {
  AppShellSkeleton,
  PageSkeleton,
  DashboardSkeleton,
  MyMindSkeleton,
  WorkspaceSkeleton,
  PlannerSkeleton,
  FocusSkeleton,
  LearningHubSkeleton,
  ProfileSkeleton,
  SettingsSkeleton,
  AIAgentSkeleton,
} from "./ui/skeleton";
import { useDailyPlan } from "../hooks/useDailyPlan";
import { useReviewPrompt } from "../hooks/useReviewPrompt";
import { useNotificationPermissionPrompt } from "../hooks/useNotificationPermissionPrompt";
import NotificationPermissionPrompt from "./notifications/NotificationPermissionPrompt";

import DashboardPage from "./pages/DashboardPage";
import MyMindPage from "./pages/MyMindPage";
import WorkspacePage from "./pages/WorkspacePage";
import PlannerPage from "./pages/PlannerPage";
import FocusPage from "./pages/FocusPage";
import LearningHubPage from "./pages/LearningHubPage";
import PdfHubPage from "./pages/PdfHubPage";
import ProfilePage from "./pages/ProfilePage";
import SettingsPage from "./pages/SettingsPage";
import PermissionsPage from "./pages/PermissionsPage";
import AIAgentPage from "./ai-agent/AIAgentPage";
import NotificationsPage from "./pages/NotificationsPage";
import BottomNav from "./navigation/BottomNav";
import MobileHeader from "./navigation/MobileHeader";
import DiaryHome from "./diary/DiaryHome";
import PageErrorBoundary from "./ui/PageErrorBoundary";
import SharedNoteStandaloneView from "./workspace/SharedNoteStandaloneView";
import UpdatePopup from "./update/UpdatePopup";
import { BlockerWatchdogBanner } from "../features/focus/blocker/BlockerWatchdogBanner";
import { NotchSyncController } from "../features/notch/NotchSyncController";
import { WebNotchOverlay } from "../features/notch/WebNotchOverlay";
import { GloryRuntimeProvider } from "../context/GloryRuntimeContext";
import { studyPagesService } from "../features/study-pages/studyPagesService";

const pageComponents: Record<string, React.ComponentType<{ onOpenSidebar?: () => void }>> = {
  today: DashboardPage,
  mind: MyMindPage,
  diary: DiaryHome,
  tasks: WorkspacePage,
  planner: PlannerPage,
  focus: FocusPage,
  learning: LearningHubPage,
  pdf: PdfHubPage,
  profile: ProfilePage,
  settings: SettingsPage,
  permissions: PermissionsPage,
  "ai-agent": AIAgentPage,
  notifications: NotificationsPage,
};

const KEEP_ALIVE_PAGES = new Set(["today", "planner", "focus", "ai-agent"]);

export default function WebAppShell() {
  const { state, isLoaded, isPageLoading, navigateTo, isSubViewActive } = useAppContext();
  const { user, isGuest, isLoading: isAuthLoading, authTransitionPending } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [visitedKeepAlivePages, setVisitedKeepAlivePages] = useState<string[]>([]);
  const [sessionReadyPages, setSessionReadyPages] = useState<Set<string>>(() => new Set());
  const pageLoadSeqRef = useRef(0);
  const scrollContainerRef = useRef<HTMLElement | null>(null);
  const scrollPositionsRef = useRef<Record<string, number>>({});
  const prevActivePageRef = useRef<string>(state.activePage || "today");

  useEffect(() => {
    setMounted(true);
  }, []);

  // Preload PDF documents & page thumbnails into memory once mounted so PDF list opens with zero spinner
  useEffect(() => {
    if (!mounted || !isLoaded) return;
    void studyPagesService.preloadForUser(user?.id ?? null);
  }, [mounted, isLoaded, user?.id]);

  // Track visited main tabs so they stay mounted once ready (no remount, no flicker, no reload)
  useEffect(() => {
    const active = state.activePage || "today";
    if (KEEP_ALIVE_PAGES.has(active) && sessionReadyPages.has(active)) {
      setVisitedKeepAlivePages((prev) => (prev.includes(active) ? prev : [...prev, active]));
    }
  }, [state.activePage, sessionReadyPages]);

  // Save & restore scroll position per tab
  useEffect(() => {
    const el = scrollContainerRef.current;
    const nextPage = state.activePage || "today";
    const prevPage = prevActivePageRef.current;
    if (el && prevPage !== nextPage) {
      scrollPositionsRef.current[prevPage] = el.scrollTop;
      const savedScroll = scrollPositionsRef.current[nextPage] ?? 0;
      requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = savedScroll;
        }
      });
      prevActivePageRef.current = nextPage;
    }
  }, [state.activePage]);
  // These values depend on browser-only APIs. Start with the same values the
  // server has, then resolve them after hydration to keep the initial tree equal.
  const [sharedNoteId, setSharedNoteId] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [flowCompletedNow, setFlowCompletedNow] = useState(false);

  // First-open session skeleton + last-tap-wins gate (zero reload, zero double-load, instant once in memory)
  const isActivePageReady = sessionReadyPages.has(state.activePage || "today");
  const isInAppShell = mounted && !isAuthLoading && (Boolean(user) || isGuest || flowCompletedNow) && !sharedNoteId;

  useEffect(() => {
    if (!isInAppShell) return;
    const active = state.activePage || "today";
    if (sessionReadyPages.has(active)) return;
    if (!isLoaded) return;

    // Home ("today") skips the artificial 180ms skeleton delay when local data is already ready
    // so OTP/Login transitions and cold launches land directly on Home with zero skeleton flash.
    if (active === "today") {
      setSessionReadyPages((prev) => {
        if (prev.has("today")) return prev;
        const next = new Set(prev);
        next.add("today");
        return next;
      });
      return;
    }

    const seq = ++pageLoadSeqRef.current;
    const timer = window.setTimeout(() => {
      if (pageLoadSeqRef.current !== seq) return;
      setSessionReadyPages((prev) => {
        if (prev.has(active)) return prev;
        const next = new Set(prev);
        next.add(active);
        return next;
      });
    }, 180);

    return () => window.clearTimeout(timer);
  }, [isInAppShell, isLoaded, state.activePage, sessionReadyPages]);

  // Reset flowCompletedNow if user/guest later logs out while WebAppShell stays mounted
  useEffect(() => {
    if (!isAuthLoading && !user && !isGuest) {
      setFlowCompletedNow(false);
    }
  }, [isAuthLoading, user, isGuest]);
  const [launchDone, setLaunchDone] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    if (!document.documentElement.classList.contains("ff-launch")) return true;
    return Boolean((window as any).__ffLaunchDone);
  });

  useEffect(() => {
    const frameId = requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search);
      setSharedNoteId(params.get("shared_note"));
    });
    return () => cancelAnimationFrame(frameId);
  }, []);

  // If page was loaded with a password recovery hash/query, redirect immediately to reset password
  useEffect(() => {
    if (typeof window !== "undefined") {
      const hash = window.location.hash || "";
      const search = window.location.search || "";
      if (hash.includes("type=recovery") || search.includes("type=recovery")) {
        window.location.replace(`/reset-password${search}${hash}`);
      }
    }
  }, [navigateTo]);

  // Set tab document title strictly to Focentia
  useEffect(() => {
    if (typeof document !== "undefined") {
      document.title = "Focentia";
    }
  }, []);

  // Signal app readiness & hide native SplashScreen only AFTER the first real screen paints
  const isFirstRealScreenReady = mounted && !isAuthLoading && (Boolean(user) || onboardingChecked);
  useEffect(() => {
    if (!isFirstRealScreenReady) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (typeof window !== "undefined") {
          (window as unknown as { __ffFirstScreenPainted?: boolean }).__ffFirstScreenPainted = true;
          window.dispatchEvent(new Event("focentia:first-screen-painted"));
          if (typeof (window as unknown as { __ffReady?: () => void }).__ffReady === "function") {
            (window as unknown as { __ffReady: () => void }).__ffReady();
          }
        }
      });
    });

    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [isFirstRealScreenReady]);

  // Gate onboarding and modals until launch animation completes
  useEffect(() => {
    if (launchDone) return;
    const handleLaunchDone = () => {
      setLaunchDone(true);
    };
    window.addEventListener("ff:launch-done", handleLaunchDone);
    const fallbackTimer = setTimeout(handleLaunchDone, 280);
    return () => {
      window.removeEventListener("ff:launch-done", handleLaunchDone);
      clearTimeout(fallbackTimer);
    };
  }, [launchDone]);

  // Restore persisted sidebar collapsed state
  useEffect(() => {
    try {
      const saved = localStorage.getItem("focusforge_sidebar_collapsed");
      if (saved !== null) {
        setSidebarCollapsed(saved === "true");
      }
    } catch {}
  }, []);

  const handleToggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("focusforge_sidebar_collapsed", String(next));
      } catch {}
      return next;
    });
  };

  // Activate daily plan and task reminder scheduler
  useDailyPlan();

  // Smart Review & Feedback System Hook
  const {
    isOpen: showReviewModal,
    isSubmitting: isReviewSubmitting,
    skip: skipReview,
    submit: submitReview,
  } = useReviewPrompt();

  // Smart Contextual Notification Permission Prompt Hook
  const {
    isOpen: showNotificationPermissionPrompt,
    handleEnable: handleEnableNotificationPermission,
    handleLater: handleLaterNotificationPermission,
  } = useNotificationPermissionPrompt();

  useEffect(() => {
    const root = document.documentElement;
    root.lang = state.lang === "bn" ? "bn" : "en";
    try {
      localStorage.setItem("focusforge_lang", root.lang);
    } catch {}
  }, [state.lang]);

  useEffect(() => {
    if (!user && !isGuest) return;
    const root = document.documentElement;
    const mode = state.theme?.mode || "light";

    const applyTheme = (isLight: boolean) => {
      root.dataset.theme = isLight ? "light" : "dark";
      root.classList.toggle("dark", !isLight);
      root.classList.toggle("light", isLight);
      root.style.colorScheme = isLight ? "light" : "dark";
      const themeHex = isLight ? "#F3F6FB" : "#0A0E1A";
      const metaTags = document.querySelectorAll('meta[name="theme-color"]');
      metaTags.forEach((tag) => tag.setAttribute("content", themeHex));
      const ffTheme = document.getElementById("ff-theme-color");
      if (ffTheme) ffTheme.setAttribute("content", themeHex);
    };

    const isLight = mode !== "dark";
    applyTheme(isLight);
  }, [state.theme, user, isGuest]);

  // First-time onboarding & auth gate check (resolves before rendering Dashboard or Auth UI)
  useEffect(() => {
    if (isAuthLoading || onboardingChecked) return;

    async function checkOnboarding() {
      try {
        if (typeof window !== "undefined" && window.location.search.includes("shared_note=")) {
          setShowOnboarding(false);
          navigateTo("tasks");
          return;
        }

        if (user && user.id) {
          setShowOnboarding(false);
          onboardingStorage.markCompleted("authenticated");
          const dbState = await userService.fetchOnboardingState(user.id);
          if (!dbState?.onboardingCompleted) {
            const local = onboardingStorage.getLocalState();
            await userService.saveOnboardingState(user.id, {
              onboardingCompleted: true,
              preferredLanguage: local?.preferredLanguage || "en",
              preferredTheme: local?.preferredTheme || "light",
              accountMode: "authenticated",
              productTourCompleted: true,
            }).catch((err) => {
              console.warn("[Onboarding] Failed to sync onboarding to server:", err);
            });
          }
          return;
        }

        const alreadyCompleted = await onboardingStorage.resolveOnboardingCompletedAsync();
        if (alreadyCompleted) {
          setShowOnboarding(false);
        } else if (!isGuest) {
          navigateTo("today");
          setShowOnboarding(true);
        }
      } catch (err) {
        console.warn("[Onboarding check error]:", err);
      } finally {
        setOnboardingChecked(true);
      }
    }

    void checkOnboarding();
  }, [isAuthLoading, user, isGuest, onboardingChecked, navigateTo]);

  const handleEnterAppFromOnboarding = () => {
    setShowOnboarding(false);
    setFlowCompletedNow(true);
  };

  // Prevent flash of Dashboard or wrong screen before auth session and onboarding state are resolved
  if (!mounted || isAuthLoading || (!user && !onboardingChecked)) {
    return (
      <div
        className="min-h-[100dvh] w-full"
        style={{ background: "var(--background, #F3F6FB)" }}
        aria-busy="true"
      />
    );
  }

  // Dedicated Standalone Shared Note View (100% focused, persistent, read-only)
  if (sharedNoteId) {
    return <SharedNoteStandaloneView shareId={sharedNoteId} />;
  }

  // 1. First-time user (no session, no active guest, onboarding not completed) -> Onboarding Flow
  // 2. Returning logged-out user (no session, not active guest, onboarding completed) -> Login Flow directly
  if ((!user && !isGuest && !flowCompletedNow) || authTransitionPending) {
    return (
      <OnboardingFlow
        initialScreen={showOnboarding ? "start" : "login"}
        onAuthenticated={handleEnterAppFromOnboarding}
        onEnteredGuest={handleEnterAppFromOnboarding}
      />
    );
  }

  const ActivePage = pageComponents[state.activePage] || DashboardPage;
  const resolvedMode = state.theme?.mode || "light";
  const isLight =
    resolvedMode === "light" ||
    (resolvedMode === "system" &&
      typeof window !== "undefined" &&
      !window.matchMedia("(prefers-color-scheme: dark)").matches);

  return (
    <GloryRuntimeProvider>
      <PageErrorBoundary
        fallbackPage={state.activePage}
        onNavigateHome={() => navigateTo("today")}
        lang={state.lang}
      >
      <div className={`flex h-full w-full overflow-hidden ${state.lang === 'bn' ? 'font-bengali' : ''} bg-[var(--background)]`}>
        <Sidebar 
          isOpen={sidebarOpen} 
          onClose={() => setSidebarOpen(false)} 
          isCollapsed={sidebarCollapsed}
          onToggleCollapse={handleToggleSidebarCollapse}
        />

        {/* Main Content Area */}
        <div className={`flex-1 ${sidebarCollapsed ? 'md:ml-[76px]' : 'md:ml-[260px]'} w-full min-w-0 h-full min-h-0 flex flex-col overflow-hidden transition-[margin] duration-200 ease-in-out`}>
          {/* Mobile / Compact Header: [ App Icon ] FocusForge ... [ Bell ] */}
          <MobileHeader />
          <BlockerWatchdogBanner />

          {/* Primary Viewport Scroll Container */}
          <main ref={scrollContainerRef} className="flex-1 w-full min-w-0 h-full min-h-0 flex flex-col overflow-y-auto overflow-x-hidden">
            {/* Page Content */}
            <div className={`w-full min-w-0 ${
              state.activePage === 'ai-agent'
                ? 'flex-1 flex flex-col p-0 min-h-0 max-w-none w-full h-full overflow-hidden'
                : state.activePage === 'permissions'
                ? 'flex-1 flex flex-col p-0 min-h-0 max-w-none w-full h-full overflow-y-auto'
                : state.activePage === 'planner'
                ? 'flex-1 flex flex-col p-0 max-w-none pb-[calc(6.75rem+var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] md:pb-0'
                : state.activePage === 'today'
                ? 'flex-1 px-4 sm:px-6 md:px-8 pt-2 sm:pt-3 md:pt-4 pb-[calc(6.75rem+var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] md:pb-8 max-w-[1600px] mx-auto'
                : `flex-1 px-4 sm:px-6 md:px-8 ${isSubViewActive ? 'pt-0 md:pt-4' : 'pt-3 sm:pt-4 md:pt-5'} pb-[calc(6.75rem+var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] md:pb-10 max-w-7xl mx-auto`
            }`}>
              <Suspense fallback={<PageSkeleton page={state.activePage} />}>
                {/* Keep primary tabs mounted once ready so returning to Home/Planner/Focus/Glory is instant */}
                {visitedKeepAlivePages.map((pageId) => {
                  const PageComp = pageComponents[pageId] || DashboardPage;
                  const isActive = state.activePage === pageId && isActivePageReady && !isPageLoading;
                  return (
                    <div
                      key={pageId}
                      style={{ display: isActive ? undefined : "none" }}
                      className={`${isActive ? "app-page-transition" : ""} ${
                        pageId === "ai-agent" ? "flex-1 flex flex-col h-full" : ""
                      }`}
                    >
                      <PageErrorBoundary
                        fallbackPage={pageId}
                        onNavigateHome={() => navigateTo("today")}
                        lang={state.lang}
                      >
                        <PageComp onOpenSidebar={() => setSidebarOpen(true)} />
                      </PageErrorBoundary>
                    </div>
                  );
                })}

                {(!isActivePageReady || isPageLoading) ? (
                  <div className="app-page-transition flex-1 flex flex-col h-full" key={`loading-${state.activePage}`}>
                    <PageSkeleton page={state.activePage} />
                  </div>
                ) : !KEEP_ALIVE_PAGES.has(state.activePage) ? (
                  <div className="app-page-transition" key={state.activePage}>
                    <PageErrorBoundary
                      fallbackPage={state.activePage}
                      onNavigateHome={() => navigateTo("today")}
                      lang={state.lang}
                    >
                      <ActivePage onOpenSidebar={() => setSidebarOpen(true)} />
                    </PageErrorBoundary>
                  </div>
                ) : null}
              </Suspense>
            </div>
          </main>
        </div>

        {/* Responsive Mobile Bottom Navigation */}
        <BottomNav />

        {/* Global Components */}
        <QuickCapture />
        <Toast />
        <NotificationBanner />
        <NotificationPermissionPrompt
          isOpen={isNativeAndroidApp() && showNotificationPermissionPrompt && !showOnboarding && launchDone}
          onEnable={handleEnableNotificationPermission}
          onLater={handleLaterNotificationPermission}
        />
        <AuthModal />
        <AuthGuardModal />

        {/* Smart Review & Feedback Modal */}
        <ReviewModal
          isOpen={showReviewModal && !showOnboarding && launchDone}
          onClose={skipReview}
          onSubmit={submitReview}
          isSubmitting={isReviewSubmitting}
        />

        {/* In-App GitHub-Driven OTA Update Popup */}
        <UpdatePopup />
        <NotchSyncController />
      </div>
    </PageErrorBoundary>
    </GloryRuntimeProvider>
  );
}
