"use client";

import React, { useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useTranslation } from "../../hooks/useTranslation";
import { AlertCircle, ShieldCheck, X } from "lucide-react";
import { useAnimateExit } from "../../hooks/useAnimateExit";

function GoogleIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05"/>
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" fill="#EA4335"/>
    </svg>
  );
}

export default function AuthGuardModal() {
  const { 
    authGuardModal, 
    closeAuthGuard, 
    openAuth, 
    loginWithGoogle 
  } = useAuth();
  const { t } = useTranslation();
  const { shouldRender, isExiting } = useAnimateExit({ isOpen: authGuardModal.isOpen, durationMs: 200 });
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);

  useEffect(() => {
    if (!authGuardModal.isOpen) {
      setGoogleError(null);
      setGoogleLoading(false);
    }
  }, [authGuardModal.isOpen]);

  const handleGoogleSignIn = async () => {
    if (googleLoading) return;
    setGoogleError(null);
    setGoogleLoading(true);
    try {
      const res = await loginWithGoogle({
        onError: (msg) => setGoogleError(msg),
      });
      if (!res.success && !res.cancelled && !res.redirecting) {
        setGoogleError((prev) => prev || "Google sign-in failed. Please try again.");
      }
      if (!res.redirecting) {
        setGoogleLoading(false);
      }
    } catch (err: any) {
      setGoogleError(err?.message || "Google sign-in failed. Please try again.");
      setGoogleLoading(false);
    }
  };

  if (!shouldRender) return null;

  return (
    <div className={`fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md ${isExiting ? "motion-exit-fade" : "motion-overlay"}`}>
      <div 
        className={`relative w-full max-w-md rounded-3xl border shadow-none p-6 sm:p-8 overflow-hidden text-center ${isExiting ? "motion-exit-reveal" : "motion-scale-in"}`}
        style={{
          background: "var(--surface)",
          borderColor: "var(--border)",
          boxShadow: "none"
        }}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={closeAuthGuard}
          className="absolute top-5 right-5 p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X size={18} />
        </button>

        {/* Shield Icon Badge */}
        <div 
          className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-5 border border-[var(--border)] bg-[var(--secondary-soft)]"
        >
          <ShieldCheck size={28} className="text-[var(--secondary-ink)]" />
        </div>

        {/* Headings */}
        <h3 className="text-xl font-bold text-[var(--text)] tracking-tight mb-2">
          {t.auth.authGuardTitle}
        </h3>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed mb-6 max-w-sm mx-auto">
          {t.auth.authGuardDesc}
        </p>

        {googleError && (
          <div className="mb-4 p-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--danger)] flex items-start gap-2.5 text-xs text-[var(--danger)] text-left">
            <AlertCircle size={15} className="shrink-0 mt-0.5 text-[var(--danger)]" />
            <span>{googleError}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="space-y-3">
          {/* Continue with Google */}
          <button
            type="button"
            onClick={() => { void handleGoogleSignIn(); }}
            disabled={googleLoading}
            className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl font-semibold text-sm text-[var(--text)] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] transition-all cursor-pointer shadow-none disabled:opacity-60"
          >
            <GoogleIcon />
            <span>{googleLoading ? "Signing in..." : t.auth.continueWithGoogle}</span>
          </button>

          {/* Log In Button */}
          <button
            type="button"
            onClick={() => {
              openAuth('login', {
                targetPage: authGuardModal.targetPage,
                onAuthenticated: authGuardModal.onAuthenticated
              });
            }}
            className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] transition-all cursor-pointer"
          >
            {t.auth.logIn}
          </button>

          {/* Create Account Button */}
          <button
            type="button"
            onClick={() => {
              openAuth('signup', {
                targetPage: authGuardModal.targetPage,
                onAuthenticated: authGuardModal.onAuthenticated
              });
            }}
            className="w-full py-3 px-4 rounded-xl font-semibold text-sm text-[var(--text)] hover:bg-[var(--surface-muted)] border border-[var(--border)] transition-all cursor-pointer"
          >
            {t.auth.signUp}
          </button>

          {/* Secondary Action: Not Now / Maybe Later */}
          <button
            type="button"
            onClick={closeAuthGuard}
            className="pt-2 text-xs text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            {t.auth.maybeLater}
          </button>
        </div>
      </div>
    </div>
  );
}
