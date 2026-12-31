import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Reset Sync PIN",
  robots: {
    index: false,
    follow: false,
  },
};

export default function ResetPinLayout({ children }: { children: React.ReactNode }) {
  return children;
}
