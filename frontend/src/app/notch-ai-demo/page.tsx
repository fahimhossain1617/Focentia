"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  AudioLines,
  ExternalLink,
  Home,
  Mic,
  MonitorUp,
  Moon,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Sun,
  Target,
  Timer,
  Undo2,
  X,
} from "lucide-react";
import GloryMarkdown from "@/components/ui/GloryMarkdown";
import MessageActionBar, { type MessageVote } from "@/components/ui/MessageActionBar";
import ThoughtLine from "@/components/ui/ThoughtLine";
import LatticeLoader from "@/components/ui/LatticeLoader";
import { NotchVoiceCard } from "@/features/notch/NotchVoiceCard";
import { createDots, type DotsController } from "@/features/notch/voice-kit/dots";
import "@/features/notch/voice-kit/ui.css";
import { getOrCreateGuestId } from "@/lib/guestId";

type BgSceneId = "math" | "tasks" | "diary" | "drm";
type DemoSurface = "chat" | "voice" | "screenshare" | "bg-thinking";

interface DemoMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  hasMarkedImage?: boolean;
}

interface Stroke {
  points: Array<{ x: number; y: number }>;
}

const PHONE_W = 360;
const PHONE_H = 740;

/**
 * Animated sequential dot-matrix bar matching Image #9 (styled in Focentia Navy/Blue, NO mic icon).
 */
function AnimatedListeningDots({
  active,
  rmsLevel = 0.25,
}: {
  active: boolean;
  thinking?: boolean;
  accentHex?: string;
  rmsLevel?: number;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<DotsController | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || !active) return;
    const dots = createDots(el);
    ctrlRef.current = dots;
    return () => {
      dots.stop();
      ctrlRef.current = null;
    };
  }, [active]);

  useEffect(() => {
    ctrlRef.current?.setRms(active ? rmsLevel : 0);
  }, [active, rmsLevel]);

  return <div ref={hostRef} className="dots shrink-0" aria-hidden="true" />;
}

/**
 * Render the currently active phone background scene onto a canvas,
 * optionally compositing user pencil strokes in memory (never saved to disk).
 */
function renderSceneToCanvas(
  canvas: HTMLCanvasElement,
  scene: BgSceneId,
  isDark: boolean,
  isBn: boolean,
  strokes: Stroke[]
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = isDark ? "#0A0E1A" : "#F3F6FB";
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = isDark ? "#94A3B8" : "#52627A";
  ctx.font = "600 12px Inter, sans-serif";
  ctx.fillText("10:42", 20, 26);
  ctx.fillText("5G • 92%", w - 76, 26);

  if (scene === "math") {
    ctx.fillStyle = isDark ? "#F5F7FA" : "#111827";
    ctx.font = "700 20px Inter, sans-serif";
    ctx.fillText(isBn ? "পদার্থবিজ্ঞান ও গণিত নোট" : "Physics & Math Notes", 22, 74);

    ctx.fillStyle = isDark ? "#131C2E" : "#FFFFFF";
    ctx.beginPath();
    ctx.roundRect(18, 96, w - 36, 130, 16);
    ctx.fill();
    ctx.strokeStyle = isDark ? "#1F2937" : "#DCE5F0";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = isDark ? "#8AAEE0" : "#3A67B0";
    ctx.font = "600 12px Inter, sans-serif";
    ctx.fillText("Problem 1 • Algebra", 34, 122);

    ctx.fillStyle = isDark ? "#F5F7FA" : "#111827";
    ctx.font = "700 22px Georgia, serif";
    ctx.fillText("2x² + 5x - 3 = 0", 34, 158);

    ctx.fillStyle = isDark ? "#94A3B8" : "#52627A";
    ctx.font = "500 13px Inter, sans-serif";
    ctx.fillText(
      isBn ? "দ্বিঘাত সমীকরণটির মূল দুটি নির্ণয় করো।" : "Find the roots using the quadratic formula.",
      34,
      192
    );

    ctx.fillStyle = isDark ? "#131C2E" : "#FFFFFF";
    ctx.beginPath();
    ctx.roundRect(18, 244, w - 36, 128, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isDark ? "#8AAEE0" : "#3A67B0";
    ctx.font = "600 12px Inter, sans-serif";
    ctx.fillText("Problem 2 • Mechanics", 34, 270);

    ctx.fillStyle = isDark ? "#F5F7FA" : "#111827";
    ctx.font = "700 20px Georgia, serif";
    ctx.fillText("m = 4 kg, a = 3.5 m/s²", 34, 306);

    ctx.fillStyle = isDark ? "#94A3B8" : "#52627A";
    ctx.font = "500 13px Inter, sans-serif";
    ctx.fillText(
      isBn ? "বস্তুটির ওপর প্রযুক্ত নিট বল (F = ma) কত?" : "Calculate the net force F = ma acting on it.",
      34,
      340
    );
  } else if (scene === "tasks") {
    ctx.fillStyle = isDark ? "#F5F7FA" : "#111827";
    ctx.font = "700 20px Inter, sans-serif";
    ctx.fillText(isBn ? "আজকের পড়াশোনার তালিকা" : "Today's Study Plan", 22, 74);

    const items = isBn
      ? ["অধ্যায় ৪: তড়িৎ প্রবাহ রিভিশন (৪৫ মি.)", "গণিত অনুশীলনী ৩.২ সমাধান", "ইংরেজি ভোকাবুলারি ২০টি শব্দ"]
      : ["Chapter 4: Electric Current revision (45m)", "Solve Calculus Exercise 3.2", "Review 20 English vocabulary cards"];

    items.forEach((label, idx) => {
      const y = 104 + idx * 78;
      ctx.fillStyle = isDark ? "#131C2E" : "#FFFFFF";
      ctx.beginPath();
      ctx.roundRect(18, y, w - 36, 62, 14);
      ctx.fill();
      ctx.strokeStyle = isDark ? "#1F2937" : "#DCE5F0";
      ctx.stroke();
      ctx.fillStyle = isDark ? "#F5F7FA" : "#111827";
      ctx.font = "600 13.5px Inter, sans-serif";
      ctx.fillText(`${idx + 1}. ${label}`, 34, y + 36);
    });
  } else if (scene === "diary") {
    ctx.fillStyle = isDark ? "#F5F7FA" : "#111827";
    ctx.font = "700 20px Inter, sans-serif";
    ctx.fillText(isBn ? "আমার ব্যক্তিগত ডায়েরি" : "My Private Diary", 22, 74);
    ctx.fillStyle = isDark ? "#131C2E" : "#FFFFFF";
    ctx.beginPath();
    ctx.roundRect(18, 102, w - 36, 220, 16);
    ctx.fill();
    ctx.fillStyle = isDark ? "#94A3B8" : "#52627A";
    ctx.font = "500 14px Inter, sans-serif";
    ctx.fillText(isBn ? "ব্যক্তিগত লেখা (স্ক্রিন শেয়ার ব্লকড)" : "Personal diary entry (blocked from capture)", 34, 150);
  } else {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 44, w, h - 44);
    ctx.fillStyle = "#475569";
    ctx.font = "600 14px Inter, sans-serif";
    ctx.fillText("DRM / Protected Banking Screen", 68, 300);
  }

  if (strokes.length > 0) {
    ctx.strokeStyle = "#3A67B0";
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const st of strokes) {
      if (st.points.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(st.points[0].x, st.points[0].y);
      for (let i = 1; i < st.points.length; i++) {
        ctx.lineTo(st.points[i].x, st.points[i].y);
      }
      ctx.stroke();
    }
  }
}

export default function NotchAiDemoPage() {
  const [isDark, setIsDark] = useState(true);
  const [isBn, setIsBn] = useState(true);
  const [scene, setScene] = useState<BgSceneId>("math");
  const [surface, setSurface] = useState<DemoSurface>("chat");

  const [isMicPaused, setIsMicPaused] = useState(false);
  const [drawOpen, setDrawOpen] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [markedBase64, setMarkedBase64] = useState<string | null>(null);

  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<DemoMessage[]>([]);
  const [votes, setVotes] = useState<Record<string, MessageVote>>({});
  const [isThinking, setIsThinking] = useState(false);
  const [gloryPhase, setGloryPhase] = useState<"thinking" | "reading" | "acting">("thinking");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const [simWaveLevel, setSimWaveLevel] = useState(0.35);
  const [bgReady, setBgReady] = useState(false);

  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (surface !== "voice" || isMicPaused) return;
    let frame = 0;
    const id = setInterval(() => {
      frame += 1;
      setSimWaveLevel(0.26 + Math.abs(Math.sin(frame * 0.24)) * 0.48);
    }, 90);
    return () => clearInterval(id);
  }, [surface, isMicPaused]);

  useEffect(() => {
    if (!drawOpen || !drawCanvasRef.current) return;
    renderSceneToCanvas(drawCanvasRef.current, scene, isDark, isBn, strokes);
  }, [drawOpen, scene, isDark, isBn, strokes]);

  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, isThinking]);

  const showNotice = useCallback((msg: string) => {
    setInlineNotice(msg);
    setTimeout(() => {
      setInlineNotice((cur) => (cur === msg ? null : cur));
    }, 3400);
  }, []);

  const captureCurrentScreenBase64 = useCallback(
    (includeStrokes: Stroke[]): { ok: true; base64: string } | { ok: false; reason: "diary" | "drm" } => {
      if (scene === "diary") return { ok: false, reason: "diary" };
      if (scene === "drm") return { ok: false, reason: "drm" };
      const off = document.createElement("canvas");
      off.width = PHONE_W;
      off.height = PHONE_H;
      renderSceneToCanvas(off, scene, isDark, isBn, includeStrokes);
      const dataUrl = off.toDataURL("image/jpeg", 0.85);
      return { ok: true, base64: dataUrl.replace(/^data:image\/jpeg;base64,/, "") };
    },
    [scene, isDark, isBn]
  );

  const sendToRealServer = useCallback(
    async (promptText: string, explicitMarkedB64?: string | null) => {
      const clean = promptText.trim();
      if (!clean || isThinking) return;

      let attachB64: string | null = explicitMarkedB64 ?? markedBase64;
      if (!attachB64 && surface === "screenshare") {
        const cap = captureCurrentScreenBase64([]);
        if (!cap.ok) {
          showNotice(
            cap.reason === "diary"
              ? isBn
                ? "ডায়েরি ব্যক্তিগত। এটি শেয়ার করা যায় না।"
                : "Diary is private and cannot be shared."
              : isBn
                ? "এই অ্যাপটি স্ক্রিন শেয়ার করার অনুমতি দেয় না।"
                : "This app blocks screen sharing."
          );
          return;
        }
        attachB64 = cap.base64;
      }

      setMarkedBase64(null);
      setLiveTranscript("");
      setIsThinking(true);
      setGloryPhase(attachB64 ? "reading" : "thinking");
      setBgReady(false);

      const userMsg: DemoMessage = {
        id: `u_${Date.now()}`,
        role: "user",
        content: clean,
        hasMarkedImage: Boolean(attachB64),
      };
      setMessages((prev) => [...prev, userMsg]);

      try {
        const guestId = getOrCreateGuestId();
        const attachmentsPayload = attachB64
          ? [
              {
                id: `screen_${Date.now()}`,
                kind: "image",
                name: "notch_screen_marked.jpg",
                mimeType: "image/jpeg",
                sizeBytes: Math.round((attachB64.length * 3) / 4),
                inlineBase64: attachB64,
              },
            ]
          : [];

        const res = await fetch("/api/glory/chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-guest-id": guestId,
            "x-app-lang": isBn ? "bn" : "en",
          },
          body: JSON.stringify({
            message: clean,
            language: isBn ? "bn" : "en",
            mode: "default",
            notchMode: true,
            voiceChatMode: surface === "voice" || surface === "screenshare",
            attachments: attachmentsPayload,
            history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
          }),
        });

        const data = await res.json().catch(() => ({}));
        const replyText =
          (typeof data?.reply === "string" && data.reply.trim()) ||
          (typeof data?.message === "string" && data.message.trim()) ||
          (typeof data?.text === "string" && data.text.trim()) ||
          (typeof data?.error === "string" && data.error.trim()) ||
          (isBn ? "সার্ভার থেকে উত্তর পাওয়া গেছে।" : "Received reply from server.");

        setMessages((prev) => [
          ...prev,
          { id: `a_${Date.now()}`, role: "assistant", content: replyText },
        ]);
        if (surface === "bg-thinking") {
          setBgReady(true);
        }
      } catch {
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: "assistant",
            content: isBn
              ? "সার্ভারের সাথে সংযোগ করতে সমস্যা হয়েছে।"
              : "Could not reach /api/glory/chat server.",
          },
        ]);
      } finally {
        setIsThinking(false);
      }
    },
    [captureCurrentScreenBase64, isBn, isThinking, markedBase64, messages, showNotice, surface]
  );

  const handleOpenScreenShare = () => {
    if (scene === "diary") {
      showNotice(isBn ? "ডায়েরি ব্যক্তিগত। এটি শেয়ার করা যায় না।" : "Diary is private and cannot be shared.");
      return;
    }
    if (scene === "drm") {
      showNotice(isBn ? "এই অ্যাপটি স্ক্রিন শেয়ার করার অনুমতি দেয় না।" : "This app blocks screen sharing.");
      return;
    }
    setSurface("screenshare");
    setDrawOpen(false);
  };

  const handleOpenPencil = () => {
    if (scene === "diary") {
      showNotice(isBn ? "ডায়েরি ব্যক্তিগত। এটি শেয়ার করা যায় না।" : "Diary is private and cannot be shared.");
      return;
    }
    if (scene === "drm") {
      showNotice(isBn ? "এই অ্যাপটি স্ক্রিন শেয়ার করার অনুমতি দেয় না।" : "This app blocks screen sharing.");
      return;
    }
    setStrokes([]);
    setDrawOpen(true);
  };

  const handleDrawPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * PHONE_W;
    const y = ((e.clientY - rect.top) / rect.height) * PHONE_H;
    setIsDrawing(true);
    setStrokes((prev) => [...prev, { points: [{ x, y }] }]);
  };

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * PHONE_W;
    const y = ((e.clientY - rect.top) / rect.height) * PHONE_H;
    setStrokes((prev) => {
      if (prev.length === 0) return prev;
      const copy = [...prev];
      copy[copy.length - 1] = { points: [...copy[copy.length - 1].points, { x, y }] };
      return copy;
    });
  };

  const handleDrawPointerUp = () => setIsDrawing(false);

  const handleDrawDone = () => {
    const cap = captureCurrentScreenBase64(strokes);
    setDrawOpen(false);
    if (!cap.ok) {
      showNotice(isBn ? "স্ক্রিন ক্যাপচার ব্লকড।" : "Screen capture blocked.");
      return;
    }
    setMarkedBase64(cap.base64);
    const defaultPrompt = isBn
      ? "আমার দাগ দেওয়া অংশটা বুঝিয়ে দাও।"
      : "Explain the part I circled on the screen.";
    void sendToRealServer(defaultPrompt, cap.base64);
  };

  const accentHex = isDark ? "#8AAEE0" : "#3A67B0";
  const onAccentHex = isDark ? "#0F1A2E" : "#FFFFFF";
  const panelBg = isDark ? "rgba(17, 24, 39, 0.94)" : "rgba(255, 255, 255, 0.95)";
  const railBg = isDark ? "rgba(15, 23, 41, 0.78)" : "rgba(247, 250, 254, 0.85)";
  const innerCardBg = isDark ? "#0F1729" : "#F3F6FB";
  const borderCol = isDark ? "rgba(138, 174, 224, 0.20)" : "rgba(34, 58, 94, 0.14)";
  const textPrimary = isDark ? "#F5F7FA" : "#111827";
  const textSecondary = isDark ? "#94A3B8" : "#52627A";

  const latestUserMsg = [...messages].reverse().find((m) => m.role === "user");
  const latestAiMsg = [...messages].reverse().find((m) => m.role === "assistant");

  const themeCssVars = (
    isDark
      ? {
          "--ink": "#F5F7FA",
          "--text": "#F5F7FA",
          "--text-strong": "#FFFFFF",
          "--foreground": "#F5F7FA",
          "--muted": "#94A3B8",
          "--text-muted": "#94A3B8",
          "--primary": "#8AAEE0",
          "--secondary": "#8AAEE0",
          "--surface": "#111827",
          "--surface-muted": "#0F1729",
          "--border": "#1F2937",
        }
      : {
          "--ink": "#111827",
          "--text": "#111827",
          "--text-strong": "#0F172A",
          "--foreground": "#111827",
          "--muted": "#52627A",
          "--text-muted": "#52627A",
          "--primary": "#3A67B0",
          "--secondary": "#3A67B0",
          "--surface": "#FFFFFF",
          "--surface-muted": "#F3F6FB",
          "--border": "#DCE5F0",
        }
  ) as React.CSSProperties;

  return (
    <div
      data-theme={isDark ? "dark" : "light"}
      className="min-h-screen w-full flex flex-col lg:flex-row items-center lg:items-start justify-center gap-8 px-4 py-8"
      style={{
        ...themeCssVars,
        background: isDark ? "#0A0E1A" : "#EEF3F9",
        color: textPrimary,
      }}
    >
      {/* Left Control & Walkthrough Panel */}
      <div className="w-full max-w-[440px] space-y-4">
        <div
          className="rounded-2xl p-5 space-y-3"
          style={{ background: isDark ? "#111827" : "#FFFFFF", border: `1px solid ${borderCol}` }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold"
              style={{ background: `${accentHex}22`, color: accentHex }}
            >
              <Sparkles size={12} />
              {isBn ? "নতুন Android Notch লাইভ ডেমো" : "Redesigned Android Notch Live Demo"}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsBn((v) => !v)}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                style={{ background: innerCardBg, border: `1px solid ${borderCol}`, color: textPrimary }}
              >
                {isBn ? "English" : "বাংলা"}
              </button>
              <button
                type="button"
                onClick={() => setIsDark((v) => !v)}
                aria-label="Toggle theme"
                className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer"
                style={{ background: innerCardBg, border: `1px solid ${borderCol}`, color: textPrimary }}
              >
                {isDark ? <Sun size={13} /> : <Moon size={13} />}
              </button>
            </div>
          </div>

          <h1 className="text-lg font-bold leading-snug" style={{ color: textPrimary }}>
            {isBn
              ? "নতুন Notch AI, Glass Voice Card, Top Screen Share ও Floating Pencil"
              : "Redesigned Notch AI, Glass Voice Card, Top Screen Share & Floating Pencil"}
          </h1>
          <p className="text-[12.5px] leading-relaxed" style={{ color: textSecondary }}>
            {isBn
              ? "সবগুলো নতুন স্টেট সরাসরি ডানপাশের ফোনে ক্লিক করে টেস্ট করো — আসল `/api/glory/chat` সার্ভারের সাথে যুক্ত।"
              : "Test every redesigned state live on the phone simulator — wired directly to `/api/glory/chat`."}
          </p>
        </div>

        {/* Step Switcher */}
        <div
          className="rounded-2xl p-4 space-y-2.5"
          style={{ background: isDark ? "#111827" : "#FFFFFF", border: `1px solid ${borderCol}` }}
        >
          <p className="text-[12px] font-semibold" style={{ color: textPrimary }}>
            {isBn ? "১. মোড বেছে নাও (এক ক্লিকে দেখো)" : "1. Switch Notch Mode"}
          </p>
          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => {
                setDrawOpen(false);
                setSurface("chat");
              }}
              className="px-3 py-2.5 rounded-xl text-[12px] font-semibold text-left cursor-pointer"
              style={{
                background: surface === "chat" ? `${accentHex}24` : innerCardBg,
                border: `1px solid ${surface === "chat" ? accentHex : borderCol}`,
                color: textPrimary,
              }}
            >
              {isBn
                ? "ক) নরমাল Notch Glory AI (কম্প্যাক্ট Ask Glory AI + Action Bar)"
                : "A) Normal Notch Glory AI (Compact Ask Glory AI + Action Bar)"}
            </button>

            <button
              type="button"
              onClick={() => {
                setDrawOpen(false);
                setSurface("voice");
              }}
              className="px-3 py-2.5 rounded-xl text-[12px] font-semibold text-left cursor-pointer"
              style={{
                background: surface === "voice" ? `${accentHex}24` : innerCardBg,
                border: `1px solid ${surface === "voice" ? accentHex : borderCol}`,
                color: textPrimary,
              }}
            >
              {isBn
                ? "খ) Standalone Glass Voice Card (Silk Wave + উপরে Screen Share)"
                : "B) Standalone Glass Voice Card (Silk Wave + Top-Right Screen Share)"}
            </button>

            <button
              type="button"
              onClick={handleOpenScreenShare}
              className="px-3 py-2.5 rounded-xl text-[12px] font-semibold text-left cursor-pointer"
              style={{
                background: surface === "screenshare" && !drawOpen ? `${accentHex}24` : innerCardBg,
                border: `1px solid ${surface === "screenshare" && !drawOpen ? accentHex : borderCol}`,
                color: textPrimary,
              }}
            >
              {isBn
                ? "গ) Android Screen Share Top Pill + সাইড Floating Pencil"
                : "C) Android Screen Share Top Pill + Side Floating Pencil"}
            </button>

            <button
              type="button"
              onClick={() => {
                setSurface("screenshare");
                handleOpenPencil();
              }}
              className="px-3 py-2.5 rounded-xl text-[12px] font-semibold text-left cursor-pointer"
              style={{
                background: drawOpen ? `${accentHex}24` : innerCardBg,
                border: `1px solid ${drawOpen ? accentHex : borderCol}`,
                color: textPrimary,
              }}
            >
              {isBn
                ? "ঘ) Floating Pencil দিয়ে স্ক্রিনে দাগ দাও -> Gemini Vision উত্তর"
                : "D) Mark with Floating Pencil -> Live Gemini Vision Reply"}
            </button>

            <button
              type="button"
              onClick={() => {
                setDrawOpen(false);
                setSurface("bg-thinking");
                setBgReady(false);
                void sendToRealServer(
                  isBn ? "২x² + ৫x - ৩ = ০ সমাধান করো সংক্ষেপে।" : "Solve 2x² + 5x - 3 = 0 briefly."
                );
              }}
              className="px-3 py-2.5 rounded-xl text-[12px] font-semibold text-left cursor-pointer"
              style={{
                background: surface === "bg-thinking" ? `${accentHex}24` : innerCardBg,
                border: `1px solid ${surface === "bg-thinking" ? accentHex : borderCol}`,
                color: textPrimary,
              }}
            >
              {isBn
                ? "ঙ) Background Notch Thinking (Dynamic Island অ্যানিমেশন -> উত্তর তৈরি)"
                : "E) Background Notch Thinking (Dynamic Island Animation -> Answer Ready)"}
            </button>
          </div>
        </div>

        {/* Scene Switcher */}
        <div
          className="rounded-2xl p-4 space-y-2.5"
          style={{ background: isDark ? "#111827" : "#FFFFFF", border: `1px solid ${borderCol}` }}
        >
          <p className="text-[12px] font-semibold" style={{ color: textPrimary }}>
            {isBn ? "২. ব্যাকগ্রাউন্ড স্ক্রিন বদলাও" : "2. Switch Phone Screen"}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["math", isBn ? "গণিত / পদার্থ নোট" : "Math & Physics"],
                ["tasks", isBn ? "আজকের টাস্ক" : "Today's Tasks"],
                ["diary", isBn ? "ডায়েরি (ব্লকড)" : "Diary (Blocked)"],
                ["drm", isBn ? "সুরক্ষিত / DRM" : "DRM / Protected"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setScene(id)}
                className="px-3 py-2 rounded-xl text-[12px] font-medium text-left cursor-pointer"
                style={{
                  background: scene === id ? `${accentHex}24` : innerCardBg,
                  border: `1px solid ${scene === id ? accentHex : borderCol}`,
                  color: textPrimary,
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right Interactive Android Phone Frame */}
      <div
        className="relative shrink-0 overflow-hidden shadow-2xl select-none"
        style={{
          width: `${PHONE_W}px`,
          height: `${PHONE_H}px`,
          borderRadius: "42px",
          border: `6px solid ${isDark ? "#1E293B" : "#CBD5E1"}`,
          background: isDark ? "#0A0E1A" : "#F3F6FB",
        }}
      >
        {/* Status Bar */}
        <div className="relative z-10 flex items-center justify-between px-6 pt-3 pb-1 text-[11px] font-semibold" style={{ color: textSecondary }}>
          <span>10:42</span>
          <div className="w-[74px] h-[20px] rounded-full bg-black/80" />
          <span>5G • 92%</span>
        </div>

        {/* Underlying Full Android Screen */}
        <div className="relative z-0 px-4 pt-3 space-y-3">
          {scene === "math" && (
            <>
              <h2 className="text-[19px] font-bold" style={{ color: textPrimary }}>
                {isBn ? "পদার্থবিজ্ঞান ও গণিত নোট" : "Physics & Math Notes"}
              </h2>
              <div className="rounded-2xl p-4 space-y-1.5" style={{ background: isDark ? "#131C2E" : "#FFFFFF", border: `1px solid ${borderCol}` }}>
                <p className="text-[11px] font-semibold" style={{ color: accentHex }}>Problem 1 • Algebra</p>
                <p className="text-[20px] font-bold font-serif" style={{ color: textPrimary }}>2x² + 5x - 3 = 0</p>
                <p className="text-[12px]" style={{ color: textSecondary }}>
                  {isBn ? "দ্বিঘাত সমীকরণটির মূল দুটি নির্ণয় করো।" : "Find the roots using the quadratic formula."}
                </p>
              </div>
              <div className="rounded-2xl p-4 space-y-1.5" style={{ background: isDark ? "#131C2E" : "#FFFFFF", border: `1px solid ${borderCol}` }}>
                <p className="text-[11px] font-semibold" style={{ color: accentHex }}>Problem 2 • Mechanics</p>
                <p className="text-[19px] font-bold font-serif" style={{ color: textPrimary }}>m = 4 kg, a = 3.5 m/s²</p>
                <p className="text-[12px]" style={{ color: textSecondary }}>
                  {isBn ? "বস্তুটির ওপর প্রযুক্ত নিট বল (F = ma) কত?" : "Calculate the net force F = ma."}
                </p>
              </div>
            </>
          )}

          {scene === "tasks" && (
            <>
              <h2 className="text-[19px] font-bold" style={{ color: textPrimary }}>
                {isBn ? "আজকের পড়াশোনার তালিকা" : "Today's Study Plan"}
              </h2>
              {(isBn
                ? ["অধ্যায় ৪: তড়িৎ প্রবাহ রিভিশন (৪৫ মি.)", "গণিত অনুশীলনী ৩.২ সমাধান", "ইংরেজি ভোকাবুলারি ২০টি শব্দ"]
                : ["Chapter 4: Electric Current revision (45m)", "Solve Calculus Exercise 3.2", "Review 20 English vocabulary cards"]
              ).map((item, i) => (
                <div key={i} className="rounded-2xl p-3.5 text-[13px] font-medium" style={{ background: isDark ? "#131C2E" : "#FFFFFF", border: `1px solid ${borderCol}` }}>
                  {i + 1}. {item}
                </div>
              ))}
            </>
          )}

          {scene === "diary" && (
            <div className="rounded-2xl p-5 space-y-2 mt-4" style={{ background: isDark ? "#131C2E" : "#FFFFFF", border: `1px solid ${borderCol}` }}>
              <h2 className="text-[18px] font-bold">{isBn ? "আমার ব্যক্তিগত ডায়েরি" : "My Private Diary"}</h2>
              <p className="text-[13px]" style={{ color: textSecondary }}>
                {isBn ? "ব্যক্তিগত ডায়েরি — স্ক্রিন শেয়ার সম্পূর্ণভাবে ব্লকড।" : "Personal diary — screen share is blocked."}
              </p>
            </div>
          )}

          {scene === "drm" && (
            <div className="rounded-2xl p-8 text-center mt-8 bg-black text-slate-400">
              <p className="text-[13px] font-semibold">FLAG_SECURE / DRM Protected App</p>
            </div>
          )}
        </div>

        {/* Inline Notice Toast inside phone */}
        {inlineNotice && (
          <div
            className="absolute top-[52px] left-4 right-4 z-40 px-3 py-2 rounded-xl text-[11.5px] font-medium text-center shadow-lg"
            style={{ background: panelBg, border: `1px solid ${borderCol}`, color: textPrimary }}
          >
            {inlineNotice}
          </div>
        )}

        {/* SURFACE 1: NORMAL NOTCH GLORY AI (No Screen Share / Pencil clutter!) */}
        {surface === "chat" && !drawOpen && (
          <div
            className="absolute left-3 right-3 top-[118px] z-20 flex overflow-hidden rounded-[22px] shadow-2xl"
            style={{
              background: panelBg,
              border: `1px solid ${borderCol}`,
              backdropFilter: "blur(24px) saturate(165%)",
              maxHeight: "480px",
            }}
          >
            {/* Left Vertical Rail */}
            <div className="w-[40px] shrink-0 flex flex-col items-center py-3 gap-2" style={{ background: railBg }}>
              <div className="w-7 h-7 rounded-xl flex items-center justify-center" style={{ color: textSecondary }}>
                <Home size={14} />
              </div>
              <div className="w-7 h-7 rounded-xl flex items-center justify-center" style={{ background: `${accentHex}28`, color: accentHex }}>
                <Sparkles size={14} />
              </div>
              <div className="w-7 h-7 rounded-xl flex items-center justify-center" style={{ color: textSecondary }}>
                <Target size={14} />
              </div>
              <div className="w-7 h-7 rounded-xl flex items-center justify-center" style={{ color: textSecondary }}>
                <Timer size={14} />
              </div>
            </div>

            {/* Right Glory AI Content */}
            <div className="flex-1 min-w-0 p-2.5 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold" style={{ color: textSecondary }}>
                  {isBn ? "গ্লোরি AI" : "Glory AI"}
                </span>
                <ExternalLink size={12} style={{ color: textSecondary }} />
              </div>

              <div ref={chatScrollRef} className="flex-1 min-h-[120px] max-h-[270px] overflow-y-auto space-y-2.5 pr-0.5">
                {messages.length === 0 && !isThinking ? (
                  <div className="h-[120px] flex items-center justify-center text-center px-2">
                    <p className="text-[13px] font-medium" style={{ color: textPrimary }}>
                      {isBn ? "হ্যালো! আমি কীভাবে সাহায্য করতে পারি?" : "Hi! What shall we work on today?"}
                    </p>
                  </div>
                ) : (
                  messages.map((m, idx) => (
                    <div key={m.id} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                      {m.role === "user" ? (
                        <div
                          className="max-w-[88%] rounded-2xl rounded-br-sm px-2.5 py-1.5 text-[11.5px] leading-snug"
                          style={{ background: accentHex, color: onAccentHex }}
                        >
                          {m.content}
                        </div>
                      ) : (
                        <div className="w-full text-[11.5px] leading-relaxed" style={{ color: textPrimary }}>
                          <GloryMarkdown content={m.content} lang={isBn ? "bn" : "en"} />
                          <div className="mt-0.5 origin-left scale-[0.9]">
                            <MessageActionBar
                              vote={votes[m.id] ?? null}
                              onVote={(next) => setVotes((prev) => ({ ...prev, [m.id]: next }))}
                              onCopy={() => void navigator.clipboard?.writeText(m.content)}
                              onRetry={() => {
                                const prevU = messages[idx - 1];
                                if (prevU?.role === "user") void sendToRealServer(prevU.content);
                              }}
                              limitLeftPercent={96}
                              showLimitLeft
                              lang={isBn ? "bn" : "en"}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}

                {isThinking && (
                  <ThoughtLine
                    label={gloryPhase === "reading" ? (isBn ? "পড়ছি…" : "Reading…") : isBn ? "ভাবছি…" : "Thinking…"}
                    doneLabel={isBn ? "ভেবেছি" : "Thought"}
                    steps={[]}
                    kind={gloryPhase === "reading" ? "reading" : "thinking"}
                    working={true}
                  />
                )}
              </div>

              {/* Compact Chat Pill (Ask Glory AI — NO Screen Share/Pencil clutter!) */}
              <div className="flex items-end gap-1.5 pt-0.5">
                <div
                  className="flex-1 min-w-0 flex items-center gap-1 px-1.5 py-1 rounded-[20px]"
                  style={{ background: innerCardBg, border: `1px solid ${borderCol}` }}
                >
                  <button
                    type="button"
                    className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
                    style={{ color: textPrimary }}
                  >
                    <Plus size={13} />
                  </button>
                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && input.trim()) {
                        const q = input;
                        setInput("");
                        void sendToRealServer(q);
                      }
                    }}
                    placeholder={isBn ? "গ্লোরি AI কে জিজ্ঞাসা করো" : "Ask Glory AI"}
                    className="prompt-bar__input flex-1 min-w-0 bg-transparent border-0 outline-none text-[11px] placeholder:opacity-65"
                    style={{
                      color: textPrimary,
                      background: "transparent",
                      border: "none",
                      boxShadow: "none",
                      padding: "3px 4px",
                      minHeight: 0,
                      height: "24px",
                    }}
                  />
                  <Mic size={13} style={{ color: textSecondary }} className="shrink-0 mx-0.5" />
                  {input.trim() ? (
                    <button
                      type="button"
                      onClick={() => {
                        const q = input;
                        setInput("");
                        void sendToRealServer(q);
                      }}
                      className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                      style={{ background: accentHex, color: onAccentHex }}
                    >
                      <ArrowUp size={12} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label="Open Voice Card"
                      onClick={() => setSurface("voice")}
                      className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                      style={{ background: accentHex, color: onAccentHex }}
                    >
                      <AudioLines size={12} />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                  style={{ background: innerCardBg, border: `1px solid ${borderCol}`, color: textSecondary }}
                >
                  <X size={12} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SURFACE 2: STANDALONE GLASSMORPHISM VOICE CARD (Image #8 style, Android top-right Screen Share!) */}
        {surface === "voice" && !drawOpen && (
          <div className="absolute left-2.5 right-2.5 top-[120px] z-20 flex justify-center">
            <NotchVoiceCard
              isDark={isDark}
              isBn={isBn}
              sessionState={isMicPaused ? "off" : isThinking ? "thinking" : "listening"}
              rmsLevel={simWaveLevel}
              isTranscribing={false}
              isThinking={isThinking}
              isTyping={false}
              gloryPhase={gloryPhase}
              liveTranscript={liveTranscript}
              messages={messages}
              showScreenShareTopRight={true}
              onScreenShareClick={handleOpenScreenShare}
              onClose={() => setSurface("chat")}
              onToggleMic={() => {
                if (isMicPaused) {
                  setIsMicPaused(false);
                } else {
                  setLiveTranscript(
                    isBn ? "২x² + ৫x - ৩ = ০ এর সমাধান কী হবে?" : "How do I solve 2x² + 5x - 3 = 0?"
                  );
                  setTimeout(() => {
                    void sendToRealServer(
                      isBn ? "২x² + ৫x - ৩ = ০ এর সমাধান কী হবে?" : "How do I solve 2x² + 5x - 3 = 0?"
                    );
                  }, 700);
                }
              }}
            />
          </div>
        )}

        {/* SURFACE 3: ANDROID SCREEN SHARE SLIM TOP PILL (Image #9 style) + FLOATING SIDE PENCIL */}
        {surface === "screenshare" && !drawOpen && (
          <div data-voice-kit="true" data-theme={isDark ? "dark" : "light"}>
            <div
              className="absolute left-1/2 -translate-x-1/2 top-[46px] z-20 overflow-hidden transition-all duration-300 shadow-2xl"
              style={{
                width: "min(300px, calc(100% - 24px))",
                borderRadius: "26px",
                background: "var(--glass)",
                border: "1px solid var(--edge)",
                color: "var(--text)",
                backdropFilter: "blur(22px)",
                maxHeight: "340px",
              }}
            >
              {/* Slim Top Row: Listening/Thinking left | 3x10 dots middle | Stop right (NO mic icon) */}
              <div className="pill" style={{ width: "100%", border: 0, background: "transparent", backdropFilter: "none" }}>
                <div className="flex items-center gap-2 min-w-0">
                  {isThinking && (
                    <LatticeLoader iconOnly autoShuffle cellSize={3.2} gap={1.4} color={accentHex} />
                  )}
                  <span className="truncate">
                    {isThinking
                      ? isBn
                        ? "ভাবছি…"
                        : "Thinking…"
                      : isBn
                        ? "শুনছি..."
                        : "Listening..."}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <AnimatedListeningDots
                    active={true}
                    rmsLevel={simWaveLevel}
                  />
                  <button
                    type="button"
                    aria-label={isBn ? "স্ক্রিন শেয়ার বন্ধ" : "Stop screen share"}
                    onClick={() => setSurface("chat")}
                    className="ibtn"
                  >
                    <span className="stop" />
                  </button>
                </div>
              </div>

              {/* Smooth downward expansion ONLY for AI answer (user words hidden) */}
              {latestAiMsg && !isThinking && (
                <div
                  className="px-4 pb-3 pt-2 overflow-y-auto max-h-[250px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  style={{ borderTop: "1px solid var(--edge)" }}
                >
                  <div className="text-[12px] leading-relaxed" style={{ color: "var(--text)" }}>
                    <GloryMarkdown content={latestAiMsg.content} lang={isBn ? "bn" : "en"} />
                  </div>
                </div>
              )}
            </div>

            {/* Separate Floating Round Pencil Button on the Right Edge of Screen */}
            <button
              type="button"
              onClick={handleOpenPencil}
              aria-label={isBn ? "পেন্সিল দিয়ে দাগ দাও" : "Draw with pencil"}
              className="absolute right-3 top-1/2 -translate-y-1/2 z-30 w-12 h-12 rounded-full flex items-center justify-center cursor-pointer shadow-xl transition-transform active:scale-95"
              style={{
                background: accentHex,
                color: onAccentHex,
                boxShadow: "0 10px 26px rgba(15, 32, 60, 0.35)",
              }}
            >
              <Pencil size={19} />
            </button>
          </div>
        )}

        {/* SURFACE 4: BACKGROUND NOTCH THINKING (MP4 Video Dynamic-Island style) */}
        {surface === "bg-thinking" && !drawOpen && (
          <button
            type="button"
            onClick={() => {
              if (bgReady) setSurface("chat");
            }}
            className="absolute top-[46px] left-1/2 -translate-x-1/2 z-30 min-w-[220px] max-w-[310px] rounded-[20px] px-4 py-2.5 flex items-center gap-3 shadow-2xl cursor-pointer transition-all"
            style={{
              background: isDark ? "#0D1526" : "#FFFFFF",
              border: `1px solid ${borderCol}`,
            }}
          >
            {isThinking ? (
              <LatticeLoader iconOnly autoShuffle cellSize={4} gap={1.5} color={accentHex} />
            ) : (
              <span className="w-3 h-3 rounded-full shrink-0" style={{ background: accentHex }} />
            )}
            <div className="flex flex-col text-left leading-tight min-w-0">
              <span className="text-[10px] font-medium truncate" style={{ color: textSecondary }}>
                {isBn ? "গ্লোরি AI" : "Glory AI"}
              </span>
              <span className="text-[13px] font-semibold truncate" style={{ color: textPrimary }}>
                {isThinking
                  ? isBn
                    ? "ভাবছি…"
                    : "Thinking…"
                  : isBn
                    ? "তোমার উত্তর তৈরি"
                    : "Your answer is ready"}
              </span>
            </div>
          </button>
        )}

        {/* FROZEN-SCREEN PENCIL DRAW OVERLAY */}
        {drawOpen && (
          <div className="absolute inset-0 z-40">
            <canvas
              ref={drawCanvasRef}
              width={PHONE_W}
              height={PHONE_H}
              onPointerDown={handleDrawPointerDown}
              onPointerMove={handleDrawPointerMove}
              onPointerUp={handleDrawPointerUp}
              onPointerLeave={handleDrawPointerUp}
              className="w-full h-full touch-none cursor-crosshair"
            />
            <div
              className="absolute top-11 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full text-[11px] font-semibold shadow-lg whitespace-nowrap"
              style={{ background: "rgba(17, 24, 39, 0.90)", color: "#F5F7FA", border: `1px solid ${borderCol}` }}
            >
              {isBn ? "যেখানে প্রশ্ন আছে সেখানে দাগ দাও" : "Circle what you want to ask about"}
            </div>
            <div
              className="absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-2 rounded-full shadow-2xl"
              style={{ background: "rgba(17, 24, 39, 0.94)", border: `1px solid ${borderCol}` }}
            >
              <button
                type="button"
                onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold text-slate-200 cursor-pointer"
              >
                <Undo2 size={13} />
                {isBn ? "আনডু" : "Undo"}
              </button>
              <button
                type="button"
                onClick={() => setStrokes([])}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold text-slate-200 cursor-pointer"
              >
                <RotateCcw size={13} />
                {isBn ? "মুছো" : "Clear"}
              </button>
              <button
                type="button"
                onClick={() => setDrawOpen(false)}
                className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold text-slate-400 cursor-pointer"
              >
                {isBn ? "বাতিল" : "Cancel"}
              </button>
              <button
                type="button"
                onClick={handleDrawDone}
                className="px-3.5 py-1 rounded-full text-[11.5px] font-bold cursor-pointer"
                style={{ background: accentHex, color: onAccentHex }}
              >
                {isBn ? "হয়েছে" : "Done"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
