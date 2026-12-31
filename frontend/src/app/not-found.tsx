"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export default function NotFound() {
  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center p-6 text-center animate-fade-in"
      style={{ background: "var(--background)" }}
    >
      <div className="max-w-md space-y-6">
        <h1 className="text-6xl font-bold" style={{ color: "var(--secondary-ink)" }}>
          404
        </h1>
        <h2 className="text-2xl font-bold" style={{ color: "var(--text)" }}>
          Page not found
        </h2>
        <p style={{ color: "var(--text-muted)" }}>
          We couldn&apos;t find the page you were looking for. It might have been moved or
          doesn&apos;t exist.
        </p>
        <Link
          href="/"
          className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl font-semibold transition-transform"
          style={{ background: "var(--primary)", color: "var(--on-primary)" }}
        >
          <ArrowLeft className="w-5 h-5" />
          Back to Home
        </Link>
      </div>
    </div>
  );
}
