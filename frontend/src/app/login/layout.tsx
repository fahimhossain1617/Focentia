import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Log In",
  description: "Log in to Focentia to access your tasks, notes, planner, and personal productivity suite.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
