"use client";

import React, { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import OnboardingFlow, { type FlowScreenId } from "@/components/auth-flow/OnboardingFlow";
import { useAuth } from "@/context/AuthContext";
import { onboardingStorage } from "@/services/onboardingStorage";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isGuest, isLoading: isAuthLoading, authTransitionPending } = useAuth();
  const [onboardingReady, setOnboardingReady] = useState(false);
  const [shouldShowOnboarding, setShouldShowOnboarding] = useState(false);

  useEffect(() => {
    let active = true;

    async function checkBoot() {
      if (isAuthLoading) return;
      if (authTransitionPending) return;
      if (user || isGuest) {
        onboardingStorage.markCompleted(user ? "authenticated" : "guest");
        router.replace("/app");
        return;
      }

      const completed = await onboardingStorage.resolveOnboardingCompletedAsync();
      if (!active) return;
      const requested = searchParams?.get("screen") || searchParams?.get("view");
      // Explicit ?screen=forgot / ?screen=signup / ?screen=login honors deep links;
      // otherwise first-time visitors see onboarding before login.
      setShouldShowOnboarding(!completed && !requested);
      setOnboardingReady(true);
    }

    void checkBoot();
    return () => {
      active = false;
    };
  }, [isAuthLoading, authTransitionPending, user, isGuest, router, searchParams]);

  if (!authTransitionPending && (isAuthLoading || !onboardingReady || user || isGuest)) {
    return (
      <div
        className="min-h-[100dvh] w-full"
        style={{ background: "var(--background, #F3F6FB)" }}
        aria-busy="true"
      />
    );
  }

  const screenParam = searchParams?.get("screen") || searchParams?.get("view");
  const initialScreen: FlowScreenId =
    screenParam === "start"
      ? "start"
      : screenParam === "name"
        ? "name"
        : screenParam === "dob"
          ? "dob"
          : screenParam === "forgot"
            ? "forgot"
            : screenParam === "check-email"
              ? "check-email"
              : screenParam === "signup"
                ? "signup"
                : screenParam === "verify"
                  ? "verify"
                  : screenParam === "login"
                    ? "login"
                    : shouldShowOnboarding
                      ? "start"
                      : "login";

  const initialEmail = searchParams?.get("email") || "";

  return (
    <OnboardingFlow
      initialScreen={initialScreen}
      initialEmail={initialEmail}
      onAuthenticated={() => router.replace("/app")}
      onEnteredGuest={() => router.replace("/app")}
    />
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-[100dvh] w-full"
          style={{ background: "var(--background, #F3F6FB)" }}
        />
      }
    >
      <LoginContent />
    </Suspense>
  );
}
