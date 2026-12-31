"use client";

import React, { Suspense } from "react";
import ResetPasswordView from "@/components/auth-flow/ResetPasswordView";

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-[100dvh] w-full"
          style={{ background: "var(--background, #F3F6FB)" }}
        />
      }
    >
      <ResetPasswordView />
    </Suspense>
  );
}
