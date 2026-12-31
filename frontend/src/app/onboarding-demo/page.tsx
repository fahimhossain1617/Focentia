"use client";

import React, { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import OnboardingFlow, { type FlowScreenId } from "@/components/auth-flow/OnboardingFlow";

function OnboardingDemoContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const screenParam = (searchParams?.get("screen") || "start") as FlowScreenId;
  const emailParam = searchParams?.get("email") || "";

  return (
    <OnboardingFlow
      initialScreen={screenParam}
      initialEmail={emailParam}
      demoOtpCode="123456"
      onAuthenticated={() => router.replace("/app")}
      onEnteredGuest={() => router.replace("/app")}
    />
  );
}

export default function OnboardingDemoPage() {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-[100dvh] w-full"
          style={{ background: "var(--background, #F3F6FB)" }}
        />
      }
    >
      <OnboardingDemoContent />
    </Suspense>
  );
}
