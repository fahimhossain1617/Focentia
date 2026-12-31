"use client";

import React, { useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import OnboardingFlow from "@/components/auth-flow/OnboardingFlow";
import { useAuth } from "@/context/AuthContext";
import { onboardingStorage } from "@/services/onboardingStorage";

function VerifyContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading: isAuthLoading } = useAuth();

  useEffect(() => {
    if (!isAuthLoading && user) {
      onboardingStorage.markCompleted("authenticated");
      router.replace("/app");
    }
  }, [user, isAuthLoading, router]);

  if (isAuthLoading || user) {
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
      initialScreen="verify"
      initialEmail={searchParams?.get("email") || ""}
      onAuthenticated={() => router.replace("/app")}
      onEnteredGuest={() => router.replace("/app")}
    />
  );
}

export default function VerifyPage() {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-[100dvh] w-full"
          style={{ background: "var(--background, #F3F6FB)" }}
        />
      }
    >
      <VerifyContent />
    </Suspense>
  );
}
