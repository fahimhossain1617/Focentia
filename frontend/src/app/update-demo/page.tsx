"use client";

import React, { useEffect, useRef, useState } from "react";
import UpdatePopup from "../../components/update/UpdatePopup";
import { useUpdate } from "../../hooks/useUpdate";
import { useAppContext } from "../../context/AppContext";
import type { SimulationScenario } from "../../services/update/UpdateService";

const SCENARIOS: Array<{ id: SimulationScenario; label: string }> = [
  { id: "normal", label: "Normal Update" },
  { id: "mandatory", label: "Mandatory Update" },
  { id: "apk_required", label: "APK Required" },
  { id: "checksum_error", label: "Checksum Error" },
  { id: "offline_error", label: "Offline Error" },
  { id: "reset", label: "Reset / Hide" },
];

export default function UpdateDemoPage() {
  const { simulateScenario } = useUpdate();
  const { state, updateState } = useAppContext();
  const initializedRef = useRef(false);
  const [activeScenario, setActiveScenario] = useState<SimulationScenario>("normal");
  const [isDark, setIsDark] = useState(false);

  const lang = state.lang === "bn" ? "bn" : "en";

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    void simulateScenario("normal");
  }, [simulateScenario]);

  const toggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    const root = document.documentElement;
    root.classList.remove("light", "dark");
    root.classList.add(nextDark ? "dark" : "light");
    root.setAttribute("data-theme", nextDark ? "dark" : "light");
  };

  const toggleLang = () => {
    updateState({ lang: lang === "bn" ? "en" : "bn" });
  };

  return (
    <main
      className={`min-h-screen w-full flex flex-col items-center justify-start p-6 transition-colors ${
        isDark ? "bg-[#0A0E1A] text-[#F5F7FA]" : "bg-[#F3F6FB] text-[#111827]"
      }`}
    >
      <div
        className={`w-full max-w-2xl rounded-2xl border p-4 shadow-sm flex flex-wrap items-center justify-between gap-3 ${
          isDark ? "bg-[#111827] border-[#1F2937]" : "bg-[#FFFFFF] border-[#DCE5F0]"
        }`}
      >
        <div>
          <h1 className="text-sm font-bold">Focentia Update Popup — UI Demo</h1>
          <p className="text-xs opacity-70">
            Standalone preview of the in-app OTA update popup design
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLang}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
              isDark ? "border-[#1F2937] hover:bg-[#1B2A44]" : "border-[#DCE5F0] hover:bg-[#E5EDF8]"
            }`}
          >
            {lang === "bn" ? "English" : "বাংলা"}
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
              isDark ? "border-[#1F2937] hover:bg-[#1B2A44]" : "border-[#DCE5F0] hover:bg-[#E5EDF8]"
            }`}
          >
            {isDark ? "Light" : "Dark"}
          </button>
        </div>

        <div className="w-full flex flex-wrap gap-2 pt-1">
          {SCENARIOS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveScenario(item.id);
                void simulateScenario(item.id);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                activeScenario === item.id
                  ? "bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]"
                  : isDark ? "border-[#1F2937] hover:bg-[#1B2A44]" : "border-[#DCE5F0] hover:bg-[#E5EDF8]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <UpdatePopup />
    </main>
  );
}
