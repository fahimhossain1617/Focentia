"use client";

import React, { useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import OnboardingFlow from "@/components/auth-flow/OnboardingFlow";
import { useAuth } from "@/context/AuthContext";
import { onboardingStorage } from "@/services/onboardingStorage";

function SignupContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading: isAuthLoading, authTransitionPending } = useAuth();

  useEffect(() => {
    if (!isAuthLoading && user && !authTransitionPending) {
      onboardingStorage.markCompleted("authenticated");
      router.replace("/app");
    }
  }, [user, isAuthLoading, authTransitionPending, router]);

  if (!authTransitionPending && (isAuthLoading || user)) {
    return (
      <div
        className="min-h-[100dvh] w-full"
        style={{ background: "var(--background, #F3F6FB)" }}
        aria-busy="true"
      />
    );
  }

  return (
    <OnboardingFlow
      initialScreen="signup"
      initialEmail={searchParams?.get("email") || ""}
      onAuthenticated={() => router.replace("/app")}
      onEnteredGuest={() => router.replace("/app")}
    />
  );
}

export default function SignupPage() {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-[100dvh] w-full"
          style={{ background: "var(--background, #F3F6FB)" }}
        />
      }
    >
      <SignupContent />
    </Suspense>
  );
}
