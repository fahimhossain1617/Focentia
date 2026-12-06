import React from "react";
import { instrumentSerif, jetbrainsMono } from "./downloadFonts";
import "./download.css";

export default function DownloadLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div
      className={`${instrumentSerif.variable} ${jetbrainsMono.variable} h-full w-full`}
    >
      {children}
    </div>
  );
}
