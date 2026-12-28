"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { Capacitor } from "@capacitor/core";
import { resolveIsLightTheme } from "@/utils/resolveTheme";
import {
  MoreVertical,
  SquarePen,
  Plus,
  ArrowUp,
  ArrowDown,
  AudioLines,
  Camera,
  Mic,
  MicOff,
  Image as ImageIcon,
  FileText,
  Link2,
  X,
  Calendar,
  CircleHelp,
  Lightbulb,
  BookOpen,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Trash2,
  Square,
  AlertCircle,
  LogIn,
  Compass,
  CheckCircle2,
  Clock,
  ListTodo,
  Timer,
  Pencil,
  Bell,
  Shield,
  Layers,
  ThumbsUp,
  ThumbsDown,
  Copy,
  Check,
} from "lucide-react";
import { useAppContext } from "@/context/AppContext";
import Spinner from "@/components/ui/Spinner";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";
import { useAuth } from "@/context/AuthContext";
import { useAIAgent, clearAIGlobals } from "@/hooks/useAIAgent";
import type { AIAgentLanguage, ActionRequest, ActionItem } from "@/types/aiAgent";
import { MAX_RECORDING_SECONDS, useGloryVoice } from "@/hooks/useGloryVoice";
import PromptBar from "./PromptBar";
import { AttachmentPreviewModal } from "./AttachmentPreviewModal";
import GloryPdfProgressCard from "./GloryPdfProgressCard";
import { saveComposerAttachmentLocal } from "@/lib/ai/attachmentStorage";
import { createDriveChip, createYouTubeChip } from "@/lib/ai/composerLinkUtils";
import { prepareLectureAudioAttachment } from "@/lib/ai/gloryAudioAttachment";
import {
  downloadGloryPdfToDevice,
  generateGloryPdfArtifact,
  saveGloryPdfToDestination,
} from "@/lib/ai/gloryPdfGenerator";
import { resolveOwnerId } from "@/lib/guestId";
import { AIOrbFace } from "./AIOrbFace";
import { useOrbMood } from "./useOrbMood";
import { AIActionCard } from "./AIActionCard";
import { AIRoadmapCard } from "./AIRoadmapCard";
import { roadmapService } from "@/services/roadmapService";
import styles from "./ai-agent.module.css";
import { AIChatAnimatedTypingInput } from "./AIChatAnimatedTypingInput";
import AIConsentModal from "../ai/AIConsentModal";
import MessageActionBar, { type MessageVote } from "../ui/MessageActionBar";
import {
  fetchDriveLinkAttachment,
  preparePdfAttachment,
  resizeImageMax1600,
} from "@/lib/ai/gloryAttachments";
import {
  GloryVoiceCallSession,
  type GloryVoiceCallState,
} from "@/lib/ai/gloryVoiceCall";
import type {
  GloryAttachmentInput,
  GloryComposerAttachment,
  GloryMode,
  GlorySourceLink,
  PdfDestination,
  PdfJob,
} from "@/types/glory";
import GloryMarkdown from "../ui/GloryMarkdown";
import ThoughtLine from "../ui/ThoughtLine";
import LatticeLoader from "../ui/LatticeLoader";
import GlorySplitBeam from "../ui/GlorySplitBeam";
import InChatBlockerPicker from "./InChatBlockerPicker";
import AIReasoning from "@/components/smoothui/ai-reasoning";
import AIConversation from "@/components/smoothui/ai-conversation";
import AIMessage from "@/components/smoothui/ai-message";
import { formatMessageForCopy } from "@/lib/ai/formatCopyText";
import { buildAllGlorySuggestions, buildGloryQuickChips } from "@/lib/ai/glorySuggestions";
import { backNavigationStack } from "@/lib/backNavigationStack";
import { captureCameraPhotoNative } from "@/features/study-pages/studyPagesCapture";
import {
  executeGloryToolCall,
  executeNotesOrganizeTree,
  hasExecutedToolId,
  markToolIdExecuted,
  type GloryRepositories,
} from "@/lib/ai/gloryToolExecutor";
import { dedupePlannerTaskItems } from "@/lib/ai/plannerDedupe";
import { loadGloryVotesFromDexie, saveGloryVote } from "@/services/gloryClient";
import VoiceWaveform from "../voice/VoiceWaveform";
import VoiceStatusStrip from "../voice/VoiceStatusStrip";
import { FigiPlayer } from "./FigiPlayer";
import { useFigiController } from "./useFigiController";
import { GloryMenuButton, GloryMenuPanel } from "./GloryMenuPanel";
import { GloryVoiceChatScreen } from "./GloryVoiceChatScreen";
import { GloryGreeting } from "./GloryGreeting";
import { settingsRepository } from "@/lib/repositories/settingsRepository";
import { localDb } from "@/services/localDbService";
import { syncService } from "@/services/syncService";
import notificationService from "@/services/notificationService";
import { subscribeUserToPush } from "@/utils/pushSubscription";

type AssistantCharacter = "glory" | "figi";

function getAssistantPrefKey(ownerId: string): string {
  return `focentia_ai_assistant_${ownerId}`;
}

function getAssistantEnabledPrefKey(ownerId: string): string {
  return `focentia_ai_assistant_enabled_${ownerId}`;
}

function UserMessageCopyButton({
  onCopy,
  lang = "en",
}: {
  onCopy: () => Promise<boolean>;
  lang?: "en" | "bn";
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = async () => {
    const ok = await onCopy();
    if (ok) {
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1500);
    }
  };

  const label = copied
    ? lang === "bn"
      ? "কপি হয়েছে"
      : "Copied"
    : lang === "bn"
      ? "বার্তা কপি করো"
      : "Copy message";

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      aria-label={label}
      title={label}
      data-user-copy-btn="true"
      style={{
        marginTop: 2,
        minWidth: 32,
        minHeight: 28,
        padding: "4px 2px 4px 8px",
        background: "transparent",
        border: 0,
        cursor: "pointer",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "flex-end",
        gap: 4,
        color: copied ? "var(--secondary-ink)" : "var(--text-muted)",
        WebkitTapHighlightColor: "transparent",
        transition: "color 150ms ease",
      }}
    >
      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      {copied && (
        <span style={{ fontSize: 11, fontWeight: 500, lineHeight: 1 }}>
          {lang === "bn" ? "কপি হয়েছে" : "Copied"}
        </span>
      )}
    </button>
  );
}

export function AIAgentPage() {
  const { 
    state, 
    updateState,
    showToast, 
    navigateTo, 
    addTask, 
    updateTask,
    deleteTask,
    addTimeBlock, 
    addMindItem, 
    deleteMindItem,
    addNote, 
    updateNote,
    deleteNote,
    addLearningFolder,
    addLearningLog,
    deleteLearningLog,
    saveRoutineTemplate,
    isOnline, 
    trackMeaningfulAction 
  } = useAppContext();
  const { user, isGuest, openAuth } = useAuth();
  const prefersReducedMotion = useReducedMotion();
  const isSystemBn = state?.lang === "bn";

  // Mode & Language State (ONLY two modes: Default always at start, Max per chat)
  const [gloryMode, setGloryMode] = useState<GloryMode>("default");
  const [language, setLanguage] = useState<AIAgentLanguage>(() => (state?.lang === "bn" ? "bn" : "en"));
  const [input, setInput] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeLinkKind, setActiveLinkKind] = useState<"drive" | "youtube" | null>(null);
  const [linkDraftUrl, setLinkDraftUrl] = useState("");
  const [previewAttachment, setPreviewAttachment] = useState<GloryComposerAttachment | null>(null);
  const [jumpState, setJumpState] = useState<{ show: boolean; jumpToLatest: () => void }>({
    show: false,
    jumpToLatest: () => {},
  });
  const handleJumpStateChange = useCallback(
    (next: { show: boolean; jumpToLatest: () => void }) => {
      setJumpState(next);
    },
    []
  );
  const [voiceCallState, setVoiceCallState] = useState<GloryVoiceCallState>("idle");
  const [voiceCallMuted, setVoiceCallMuted] = useState(false);
  const voiceCallRef = useRef<GloryVoiceCallSession | null>(null);
  const [attachments, setAttachments] = useState<GloryComposerAttachment[]>([]);
  const [votes, setVotes] = useState<Record<string, MessageVote>>({});
  const [deleteConfirm, setDeleteConfirm] = useState<{ type: "single"; id: string; title: string } | { type: "all" } | null>(null);

  // Keep chat language in sync whenever global Settings language changes
  useEffect(() => {
    setLanguage(state?.lang === "bn" ? "bn" : "en");
  }, [state?.lang]);

  const baseInputRef = useRef<string>("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const quickChipsRef = useRef<HTMLDivElement>(null);
  const ownerId = useMemo(() => resolveOwnerId(user?.id), [user?.id]);
  const activeOwnerRef = useRef<string>(ownerId);
  activeOwnerRef.current = ownerId;

  const [assistantCharacter, setAssistantCharacter] = useState<AssistantCharacter>("glory");
  const [assistantEnabled, setAssistantEnabled] = useState<boolean>(true);
  const assistantSelectionSeqRef = useRef(0);
  useEffect(() => {
    let active = true;
    const seq = ++assistantSelectionSeqRef.current;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem(getAssistantPrefKey(ownerId));
        setAssistantCharacter(saved === "figi" ? "figi" : "glory");
        const savedEnabled = localStorage.getItem(getAssistantEnabledPrefKey(ownerId));
        setAssistantEnabled(savedEnabled === "false" ? false : true);
      } catch {
        setAssistantCharacter("glory");
        setAssistantEnabled(true);
      }
    }
    void settingsRepository
      .getPreferences(ownerId)
      .then((prefs) => {
        if (!active || assistantSelectionSeqRef.current !== seq || !prefs) return;
        if (prefs.assistantCharacter === "figi" || prefs.assistantCharacter === "glory") {
          setAssistantCharacter(prefs.assistantCharacter);
          try {
            localStorage.setItem(getAssistantPrefKey(ownerId), prefs.assistantCharacter);
          } catch {}
        }
        if (typeof prefs.assistantEnabled === "boolean") {
          setAssistantEnabled(prefs.assistantEnabled);
          try {
            localStorage.setItem(
              getAssistantEnabledPrefKey(ownerId),
              prefs.assistantEnabled ? "true" : "false"
            );
          } catch {}
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [ownerId]);

  const [avatarSizePx, setAvatarSizePx] = useState<number>(() => {
    if (typeof window === "undefined") return 96;
    return Math.round(Math.min(96, Math.max(76, window.innerWidth * 0.215)));
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncAvatarSize = () => {
      setAvatarSizePx(Math.round(Math.min(96, Math.max(76, window.innerWidth * 0.215))));
    };
    syncAvatarSize();
    window.addEventListener("resize", syncAvatarSize);
    return () => window.removeEventListener("resize", syncAvatarSize);
  }, []);

  const [figiSentNonce, setFigiSentNonce] = useState(0);
  const [figiSuccessNonce, setFigiSuccessNonce] = useState(0);
  const [figiErrorNonce, setFigiErrorNonce] = useState(0);
  const [figiUserActivityNonce, setFigiUserActivityNonce] = useState(0);
  const [figiIsMaxMode, setFigiIsMaxMode] = useState(false);
  const figiAwaitingReplyRef = useRef(false);

  const [voiceChatOpen, setVoiceChatOpen] = useState(false);
  const [voiceChatMicActive, setVoiceChatMicActive] = useState(false);
  const [voiceEndedBanner, setVoiceEndedBanner] = useState<{
    durationSec: number;
    vote: "up" | "down" | null;
  } | null>(null);
  const voiceBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!voiceEndedBanner) return;
    if (voiceBannerTimerRef.current) clearTimeout(voiceBannerTimerRef.current);
    voiceBannerTimerRef.current = setTimeout(() => {
      setVoiceEndedBanner(null);
    }, 5000);
    return () => {
      if (voiceBannerTimerRef.current) clearTimeout(voiceBannerTimerRef.current);
    };
  }, [voiceEndedBanner]);

  // Glory-only whole-utterance Gemini voice (NO live typing, NO pause-splitting, dot-wave at bottom edge)
  const {
    voiceState: gloryVoiceState,
    analyser: gloryVoiceAnalyser,
    elapsedSec: gloryVoiceElapsedSec,
    error: voiceError,
    canRetry: canRetryVoice,
    start: startVoiceListening,
    stop: stopVoiceListening,
    cancel: cancelVoiceListening,
    retry: retryVoiceTranscription,
    dismissError: dismissVoiceError,
  } = useGloryVoice({
    lang: isSystemBn ? "bn" : "en",
    onTranscript: (nfcText) => {
      if (!nfcText) return;
      setInput((prev) => {
        const trimmedPrev = prev.trimEnd();
        return trimmedPrev ? `${trimmedPrev} ${nfcText}` : nfcText;
      });
      throttledResetInactivity();
    },
  });
  const isVoiceListening = gloryVoiceState === "listening" || gloryVoiceState === "starting";
  const isVoiceStarting = gloryVoiceState === "starting";
  const isVoiceTranscribing = gloryVoiceState === "transcribing";
  const hasVoiceError = gloryVoiceState === "error" && Boolean(voiceError);
  const resetVoiceTranscript = useCallback(() => {
    cancelVoiceListening();
  }, [cancelVoiceListening]);

  // Release Glory voice immediately on account switch or logout
  useEffect(() => {
    return () => {
      cancelVoiceListening();
    };
  }, [user?.id, cancelVoiceListening]);

  const chatAreaRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const [allSuggestionsOpen, setAllSuggestionsOpen] = useState(false);
  const [canUseCamera, setCanUseCamera] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const plusBtnRef = useRef<HTMLButtonElement>(null);
  const plusPopoverRef = useRef<HTMLDivElement>(null);
  const [plusPopoverPos, setPlusPopoverPos] = useState<{ bottom: number; left: number } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const isNative = Capacitor.isNativePlatform();
    const isCoarseOrTouch =
      window.matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;
    setCanUseCamera(isNative || isCoarseOrTouch);
  }, []);

  // Close expanded suggestions on outside pointerdown or Escape key
  useEffect(() => {
    if (!allSuggestionsOpen) return;
    const handleOutsidePointerDown = (e: PointerEvent) => {
      if (quickChipsRef.current && !quickChipsRef.current.contains(e.target as Node)) {
        setAllSuggestionsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAllSuggestionsOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [allSuggestionsOpen]);

  useEffect(() => {
    if (!allSuggestionsOpen) return;
    const token = backNavigationStack.push({
      subViewName: "glory-all-suggestions",
      onBack: () => setAllSuggestionsOpen(false),
    });
    return () => {
      backNavigationStack.remove(token);
    };
  }, [allSuggestionsOpen]);

  // Anchor + menu directly to the + button (bottom = button top - 8px, left edges aligned)
  const updatePlusPopoverPosition = useCallback(() => {
    const btn = plusBtnRef.current;
    if (!btn || typeof window === "undefined") return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 196;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - menuWidth - 12));
    const bottom = Math.max(12, window.innerHeight - rect.top + 8);
    setPlusPopoverPos({ bottom, left });
  }, []);

  useEffect(() => {
    if (!plusMenuOpen) {
      setPlusPopoverPos(null);
      return;
    }
    updatePlusPopoverPosition();
    const vv = window.visualViewport;
    window.addEventListener("resize", updatePlusPopoverPosition);
    window.addEventListener("scroll", updatePlusPopoverPosition, true);
    vv?.addEventListener("resize", updatePlusPopoverPosition);
    vv?.addEventListener("scroll", updatePlusPopoverPosition);
    return () => {
      window.removeEventListener("resize", updatePlusPopoverPosition);
      window.removeEventListener("scroll", updatePlusPopoverPosition, true);
      vv?.removeEventListener("resize", updatePlusPopoverPosition);
      vv?.removeEventListener("scroll", updatePlusPopoverPosition);
    };
  }, [plusMenuOpen, updatePlusPopoverPosition]);

  // Close + menu / inline link row when clicking outside (GloryMenuPanel handles its own backdrop)
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inBtn = plusBtnRef.current?.contains(target);
      const inPopover = plusPopoverRef.current?.contains(target);
      if (!inBtn && !inPopover) {
        setPlusMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPlusMenuOpen(false);
        setAllSuggestionsOpen(false);
        setActiveLinkKind(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Load persisted Like/Dislike votes from Dexie
  useEffect(() => {
    let active = true;
    loadGloryVotesFromDexie(user?.id).then((loaded) => {
      if (active) setVotes(loaded);
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  // In-app navigation preserves ongoing chat state so switching to Planner/Dashboard
  // does not wipe the active conversation. New session is explicitly triggered via createNewSession.

  const context = useMemo(() => {
    const today = new Date().toISOString().split("T")[0];
    const completedList = (state.tasks || []).filter((t: any) => t.status === "completed");
    const todaySessions = (state.focusSessions || []).filter((s: any) => s.date === today || s.createdAt?.startsWith(today));
    const focusMinutesToday = todaySessions.reduce((acc: number, s: any) => {
      const mins = typeof s.durationMinutes === "number" ? s.durationMinutes : Math.round((s.durationSeconds || 0) / 60);
      return acc + (mins > 0 ? mins : 0);
    }, 0);

    const learningTopics = (state.learningFolders || []).slice(0, 20).map((f: any) => {
      const logs = (state.learningLogs || []).filter((l: any) => l.folderId === f.id);
      const totalMins = logs.reduce((sum: number, l: any) => sum + (l.durationMinutes || 0), 0);

      const importantSet = new Set<string>();
      const weakSet = new Set<string>();
      const noteParts: string[] = [];
      if (f.notes && typeof f.notes === "string" && f.notes.trim()) {
        noteParts.push(f.notes.trim());
      }

      if (Array.isArray(f.importantTopics)) {
        f.importantTopics.forEach((t: string) => typeof t === "string" && t.trim() && importantSet.add(t.trim()));
      } else if (typeof f.importantTopics === "string" && f.importantTopics.trim()) {
        f.importantTopics.split(/[,;\n]+/).map((s: string) => s.trim()).filter(Boolean).forEach((s: string) => importantSet.add(s));
      }

      if (Array.isArray(f.weakTopics)) {
        f.weakTopics.forEach((w: string) => typeof w === "string" && w.trim() && weakSet.add(w.trim()));
      } else if (typeof f.weakTopics === "string" && f.weakTopics.trim()) {
        f.weakTopics.split(/[,;\n]+/).map((s: string) => s.trim()).filter(Boolean).forEach((s: string) => weakSet.add(s));
      }

      logs.forEach((l: any) => {
        if (l.importantTopics && typeof l.importantTopics === "string") {
          l.importantTopics
            .split(/[,;\n]+/)
            .map((s: string) => s.trim())
            .filter(Boolean)
            .forEach((s: string) => importantSet.add(s));
        } else if (Array.isArray(l.importantTopics)) {
          l.importantTopics.forEach((s: string) => typeof s === "string" && s.trim() && importantSet.add(s.trim()));
        }
        if (l.blockers && typeof l.blockers === "string") {
          l.blockers
            .split(/[,;\n]+/)
            .map((s: string) => s.trim())
            .filter(Boolean)
            .forEach((s: string) => weakSet.add(s));
        }
        if (l.weakTopics && typeof l.weakTopics === "string") {
          l.weakTopics
            .split(/[,;\n]+/)
            .map((s: string) => s.trim())
            .filter(Boolean)
            .forEach((s: string) => weakSet.add(s));
        } else if (Array.isArray(l.weakTopics)) {
          l.weakTopics.forEach((s: string) => typeof s === "string" && s.trim() && weakSet.add(s.trim()));
        }
        if (l.notes && typeof l.notes === "string" && l.notes.trim()) {
          noteParts.push(l.notes.trim());
        }
      });

      return {
        name: f.name || f.title || "Topic",
        targetHours: f.targetHours || 0,
        loggedMinutes: totalMins,
        importantTopics: Array.from(importantSet),
        weakTopics: Array.from(weakSet),
        notes: noteParts.join(" | ").slice(0, 220)
      };
    });

    const notesSummary = (state.notes || []).slice(-15).map((n: any) => {
      let rawText = "";
      if (Array.isArray(n.blocks) && n.blocks.length > 0) {
        rawText = n.blocks
          .map((b: any) => b?.content || b?.fileName || b?.url || "")
          .filter(Boolean)
          .join(" ");
      } else if (typeof n.content === "string") {
        rawText = n.content;
      }
      const cleanPreview = rawText.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 220);
      return {
        title: n.title || "Untitled",
        category: n.category || "General",
        contentPreview: cleanPreview
      };
    });

    const mindSummary = (state.mindItems || []).slice(-20).map((m: any) => {
      const parts = [
        m.content,
        m.details,
        m.rootCause ? `Root cause: ${m.rootCause}` : "",
        Array.isArray(m.steps) && m.steps.length > 0 ? `Steps: ${m.steps.filter(Boolean).join("; ")}` : "",
        m.nextAction ? `Next: ${m.nextAction}` : ""
      ]
        .filter(Boolean)
        .join(" | ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 220);

      return {
        title: m.title || "Untitled",
        type: (m.type === "idea" || m.type === "problem" ? m.type : "free") as "free" | "idea" | "problem",
        contentPreview: parts
      };
    });

    return {
      tasks: state.tasks,
      notesCount: state.notes.length,
      timeBlocksCount: state.timeBlocks.length,
      productivityScore: state.productivityScore,
      completedTasksCount: completedList.length,
      completedTasksSummary: completedList.slice(-10).map((t: any) => t.title || t.name || ""),
      focusMinutesToday,
      focusSessionsCount: todaySessions.length,
      learningTopics,
      notesSummary,
      mindSummary,
      isGuest: Boolean(isGuest || !user?.id)
    };
  }, [
    state.tasks,
    state.notes,
    state.mindItems,
    state.timeBlocks.length,
    state.productivityScore,
    state.focusSessions,
    state.learningFolders,
    state.learningLogs,
    state.lang,
    isGuest,
    user?.id
  ]);

  const gloryRepos: GloryRepositories = useMemo(
    () => ({
      state,
      userId: user?.id,
      addTask,
      updateTask,
      deleteTask,
      addTimeBlock,
      addNote,
      updateNote,
      deleteNote,
      addMindItem,
      deleteMindItem,
      addLearningFolder,
      addLearningLog,
      deleteLearningLog,
      saveRoutineTemplate,
      setThemeMode: (mode) => updateState({ theme: { ...state.theme, mode } }),
      setLanguage: (lang) => updateState({ lang }),
      navigateTo,
      showToast,
    }),
    [
      state,
      user?.id,
      addTask,
      updateTask,
      deleteTask,
      addTimeBlock,
      addNote,
      updateNote,
      deleteNote,
      addMindItem,
      deleteMindItem,
      addLearningFolder,
      addLearningLog,
      deleteLearningLog,
      saveRoutineTemplate,
      updateState,
      navigateTo,
      showToast,
    ]
  );

  const [notifSystemDenied, setNotifSystemDenied] = useState(false);

  // Sync true system notification permission state (on mount, restart, and menu open)
  useEffect(() => {
    let active = true;
    const syncNotifPermission = async () => {
      try {
        if (Capacitor.isNativePlatform()) {
          const { LocalNotifications } = await import("@capacitor/local-notifications");
          const perm = await LocalNotifications.checkPermissions();
          if (active) setNotifSystemDenied(perm.display === "denied");
          return;
        }
        if (notificationService.isSupported()) {
          if (active) setNotifSystemDenied(notificationService.getPermission() === "denied");
        } else if (active) {
          setNotifSystemDenied(false);
        }
      } catch {
        if (active) setNotifSystemDenied(false);
      }
    };
    void syncNotifPermission();
    const onVisibility = () => {
      if (!document.hidden) void syncNotifPermission();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [menuOpen]);

  const effectiveNotificationsEnabled =
    !notifSystemDenied && (state.notifPreferences?.enabled ?? true);

  const handleToggleNotificationsFromMenu = useCallback(
    async (nextEnabled: boolean) => {
      if (nextEnabled) {
        let denied = false;
        try {
          if (Capacitor.isNativePlatform()) {
            const { LocalNotifications } = await import("@capacitor/local-notifications");
            const res = await LocalNotifications.requestPermissions();
            denied = res.display !== "granted";
          } else if (notificationService.isSupported()) {
            const perm = await notificationService.requestPermission();
            denied = perm === "denied";
          }
        } catch {
          denied = notificationService.isSupported() && notificationService.getPermission() === "denied";
        }

        if (denied) {
          setNotifSystemDenied(true);
          updateState({
            notifPreferences: {
              ...state.notifPreferences,
              enabled: false,
            },
          });
          showToast(
            isSystemBn
              ? "ডিভাইস বা ব্রাউজারে নোটিফিকেশন পারমিশন বন্ধ আছে। চালু করতে অ্যাপ/সাইট সেটিংস থেকে অনুমতি দিন।"
              : "Notifications are blocked in your device or browser settings. Allow permission there to turn them on.",
            "error"
          );
          return;
        }

        setNotifSystemDenied(false);
        if (user?.id) {
          subscribeUserToPush(user.id).catch(() => {});
        }
        updateState({
          notifPreferences: {
            ...state.notifPreferences,
            enabled: true,
          },
        });
        showToast(
          isSystemBn ? "নোটিফিকেশন চালু হয়েছে" : "Notifications enabled",
          "success"
        );
      } else {
        updateState({
          notifPreferences: {
            ...state.notifPreferences,
            enabled: false,
          },
        });
        showToast(
          isSystemBn ? "নোটিফিকেশন বন্ধ করা হয়েছে" : "Notifications disabled",
          "info"
        );
      }
    },
    [state.notifPreferences, updateState, showToast, isSystemBn, user?.id]
  );

  const {
    messages,
    sessions,
    activeSessionId,
    tokenStatus,
    isThinking,
    isTyping,
    streamingText,
    thoughtText: agentThoughtText,
    limitLeftPercent,
    maxPdfPages,
    gloryPhase,
    toolSteps,
    activeToolsCount,
    activeToolKind,
    lastUndo,
    undoLastBatch,
    newlyDeliveredIds,
    stopGeneration,
    error,
    send,
    setMessages,
    createNewSession,
    selectSession,
    togglePinSession,
    removeSession,
    clearAllSessions,
    guestLimitExceeded,
    orbState,
    setOrbState,
    updateActionStatus,
    isConsentOpen,
    setIsConsentOpen,
    isPrivateMode,
    togglePrivateMode
  } = useAIAgent(context, language, gloryRepos);

  const quickChips = useMemo(
    () => buildGloryQuickChips(state, isSystemBn ? "bn" : "en", false),
    [state, isSystemBn]
  );

  const allSuggestions = useMemo(
    () => buildAllGlorySuggestions(state, isSystemBn ? "bn" : "en", false),
    [state, isSystemBn]
  );

  // Cleanly extract user's first name without awkward fallbacks
  const rawName = user?.displayName || user?.fullName || "";
  const cleanName = rawName.trim().split(/\s+/)[0] || "";

  // Short one-line time-of-day greetings (<= ~30 chars) with name-drop fallback
  const { greetingText, greetingFallbackText } = useMemo(() => {
    const hour = new Date().getHours();
    const hasShortName = Boolean(cleanName && cleanName.length <= 12);

    if (hour >= 5 && hour < 12) {
      return isSystemBn
        ? {
            greetingText: hasShortName ? `সুপ্রভাত ${cleanName}, শুরু করি?` : "সুপ্রভাত, শুরু করি?",
            greetingFallbackText: "সুপ্রভাত, শুরু করি?",
          }
        : {
            greetingText: hasShortName ? `Good morning, ${cleanName}!` : "Good morning, ready to start?",
            greetingFallbackText: "Good morning, ready to start?",
          };
    } else if (hour >= 12 && hour < 15) {
      return isSystemBn
        ? {
            greetingText: hasShortName ? `শুভ দুপুর ${cleanName}, শুরু করি?` : "শুভ দুপুর, শুরু করি?",
            greetingFallbackText: "শুভ দুপুর, শুরু করি?",
          }
        : {
            greetingText: hasShortName ? `Noon ${cleanName}, what's next?` : "Good noon, ready to focus?",
            greetingFallbackText: "Good noon, ready to focus?",
          };
    } else if (hour >= 15 && hour < 18) {
      return isSystemBn
        ? {
            greetingText: hasShortName ? `${cleanName}, এখন কী পড়বে?` : "এখন কী পড়বে?",
            greetingFallbackText: "এখন কী পড়বে?",
          }
        : {
            greetingText: hasShortName ? `Afternoon ${cleanName}, what's next?` : "Afternoon, what's next?",
            greetingFallbackText: "Afternoon, what's next?",
          };
    } else if (hour >= 18 && hour < 21) {
      return isSystemBn
        ? {
            greetingText: hasShortName ? `${cleanName}, দিনটা কেমন গেল?` : "দিনটা কেমন গেল?",
            greetingFallbackText: "দিনটা কেমন গেল?",
          }
        : {
            greetingText: hasShortName ? `Evening ${cleanName}, how'd it go?` : "Good evening, how did it go?",
            greetingFallbackText: "Good evening, how did it go?",
          };
    } else {
      return isSystemBn
        ? {
            greetingText: hasShortName ? `রাত জাগছ ${cleanName}, কী করছ?` : "রাত জাগছ? কী করছ?",
            greetingFallbackText: "রাত জাগছ? কী করছ?",
          }
        : {
            greetingText: hasShortName ? `Hey ${cleanName}, still up?` : "Hey night owl, still up?",
            greetingFallbackText: "Hey night owl, still up?",
          };
    }
  }, [isSystemBn, cleanName]);

  const isLight = resolveIsLightTheme(state?.theme?.mode);

  const lastUserMsg = useMemo(() => {
    const userMsgs = messages.filter((m) => m.role === "user");
    return userMsgs[userMsgs.length - 1]?.content || "";
  }, [messages]);

  const lastAssistantMsg = useMemo(() => {
    const aiMsgs = messages.filter((m) => m.role === "assistant");
    return aiMsgs[aiMsgs.length - 1];
  }, [messages]);

  const lastAiMsg = useMemo(() => {
    return lastAssistantMsg?.content || "";
  }, [lastAssistantMsg]);

  const lastAiReaction = lastAssistantMsg?.reaction;

  const hasFailedMessage = useMemo(() => {
    if (!messages || messages.length === 0) return false;
    const lastMsg = messages[messages.length - 1];
    return (
      lastMsg?.intent === "FAILED_TO_SEND" ||
      lastMsg?.content?.toLowerCase().includes("failed to send") ||
      lastMsg?.content?.toLowerCase().includes("ফেইল্ড টু সেন্ড") ||
      lastMsg?.id?.startsWith("failed_") ||
      lastMsg?.id?.startsWith("err_")
    );
  }, [messages]);

  const isLimitExhausted = Boolean(tokenStatus?.isExhausted || (tokenStatus && tokenStatus.remaining <= 0) || guestLimitExceeded);
  const isGuestLimit = Boolean(guestLimitExceeded || (isLimitExhausted && (isGuest || !user)));

  const [nowTime, setNowTime] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowTime(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  const resetCountdownText = useMemo(() => {
    if (!tokenStatus?.resetAt) return "";
    const resetMs = new Date(tokenStatus.resetAt).getTime();
    const diffMs = resetMs - nowTime;
    if (diffMs <= 0) return isSystemBn ? "কিছুক্ষণের মধ্যে" : "shortly";
    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    if (isSystemBn) {
      if (hours > 0) return `${hours} ঘণ্টা ${mins} মিনিট পর`;
      return `${mins} মিনিট পর`;
    } else {
      if (hours > 0) return `in ${hours}h ${mins}m`;
      return `in ${mins}m`;
    }
  }, [tokenStatus?.resetAt, nowTime, isSystemBn]);

  // Measure visual viewport + Capacitor native keyboard events for mobile keyboard awareness
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const [isShortPhone, setIsShortPhone] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncShortPhone = () => {
      setIsShortPhone(window.innerWidth < 768 && window.innerHeight <= 700);
    };
    syncShortPhone();
    window.addEventListener("resize", syncShortPhone);
    return () => window.removeEventListener("resize", syncShortPhone);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const vv = window.visualViewport;

    const syncKbState = () => {
      const hasCapClass = document.documentElement.classList.contains("cap-keyboard-open");
      const vvDelta = vv ? Math.max(0, Math.round(window.innerHeight - vv.height)) : 0;
      const vvKb = vvDelta > 140;
      if (!hasCapClass && vvKb) {
        document.documentElement.style.setProperty("--ff-kb-height", `${vvDelta}px`);
      } else if (!hasCapClass && !vvKb) {
        document.documentElement.style.setProperty("--ff-kb-height", "0px");
      }
      const open = hasCapClass || vvKb;
      setIsKeyboardOpen(open);
      if (open) {
        requestAnimationFrame(() => {
          const viewport = chatAreaRef.current?.parentElement;
          if (viewport && viewport.scrollHeight > viewport.clientHeight) {
            viewport.scrollTop = viewport.scrollHeight;
          } else if (chatAreaRef.current) {
            chatAreaRef.current.scrollTop = chatAreaRef.current.scrollHeight;
          }
        });
      }
    };

    const handleCustomKb = () => syncKbState();
    window.addEventListener("focentia:keyboard", handleCustomKb);
    if (vv) {
      vv.addEventListener("resize", syncKbState);
      vv.addEventListener("scroll", syncKbState);
    }
    syncKbState();

    return () => {
      window.removeEventListener("focentia:keyboard", handleCustomKb);
      if (vv) {
        vv.removeEventListener("resize", syncKbState);
        vv.removeEventListener("scroll", syncKbState);
      }
    };
  }, []);

  const {
    mood,
    thoughtText,
    isGiggling,
    isEnjoying,
    triggerGiggle,
    setManualMood,
    resetInactivityTimer
  } = useOrbMood({
    orbState,
    isThinking,
    isTyping,
    userInput: input ? "typing" : "",
    lastUserMessage: lastUserMsg,
    lastAiMessage: lastAiMsg,
    hasFailedMessage,
    error,
    appState: state,
    language,
    greetingText,
    isLimitExhausted,
    isGuestLimit,
    messagesCount: messages.length,
    isOnline
  });

  const isGloryPageActive = state.activePage === "ai-agent";

  const figiController = useFigiController({
    enabled: assistantEnabled && assistantCharacter === "figi",
    isPageActive: isGloryPageActive,
    mode: voiceChatOpen ? "voice" : "chat",
    isThinking,
    isTyping,
    hasError: Boolean(error || hasFailedMessage),
    userIsTyping: input.trim().length > 0,
    isMaxMode: figiIsMaxMode,
    userActivityNonce: figiUserActivityNonce,
    isVoiceInputActive: isVoiceListening || isVoiceStarting || isVoiceTranscribing || voiceChatOpen,
    isVoiceMicActive: voiceChatMicActive,
    lastMessageSentNonce: figiSentNonce,
    lastReplySuccessNonce: figiSuccessNonce,
    lastErrorOrCancelNonce: figiErrorNonce,
  });

  // Track reply completion for Figi without touching Glory's existing logic
  const prevBusyForFigiRef = useRef(false);
  useEffect(() => {
    const busyNow = isThinking || isTyping;
    if (prevBusyForFigiRef.current && !busyNow) {
      if (figiAwaitingReplyRef.current) {
        figiAwaitingReplyRef.current = false;
        if (error || hasFailedMessage) {
          setFigiErrorNonce((n) => n + 1);
        } else {
          setFigiSuccessNonce((n) => n + 1);
        }
      }
    }
    prevBusyForFigiRef.current = busyNow;
  }, [isThinking, isTyping, error, hasFailedMessage]);

  const handleNewChat = useCallback(() => {
    createNewSession();
    setGloryMode("default"); // New chat ALWAYS starts in Default mode
    setInput("");
    resetVoiceTranscript();
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.focus();
    }
    appliedPayloadsRef.current.clear();
    setMenuOpen(false);
    setPlusMenuOpen(false);
    setActiveLinkKind(null);
    setLinkDraftUrl("");
    setAttachments([]);
  }, [createNewSession, resetVoiceTranscript]);

  // Smoothly scroll chat area to bottom when new messages arrive or when AI is typing
  const scrollToBottom = useCallback((smooth = true) => {
    if (chatAreaRef.current) {
      chatAreaRef.current.scrollTo({
        top: chatAreaRef.current.scrollHeight,
        behavior: smooth ? "smooth" : "auto",
      });
    }
  }, []);

  useEffect(() => {
    scrollToBottom(!isTyping && !streamingText);
  }, [messages.length, isThinking, isTyping, streamingText, scrollToBottom]);

  const appliedPayloadsRef = useRef<Set<string>>(new Set());

  const applyPayloadToApp = useCallback((msgId: string, intent: string | undefined, payload: any) => {
    if (!payload || !intent || appliedPayloadsRef.current.has(msgId)) return;
    appliedPayloadsRef.current.add(msgId);

    const fallbackDate = payload.targetDate || new Date().toISOString().split("T")[0];

    if (intent === "PLANNER_CREATE") {
      const tasks = Array.isArray(payload.tasks) ? payload.tasks : [payload];
      tasks.forEach((t: any, idx: number) => {
        const totalMins = t.estimatedMinutes || 45;
        const taskId = Date.now() + idx + Math.floor(Math.random() * 1000);
        const taskDate = t.targetDate || fallbackDate;
        const taskTitle = t.title || (isSystemBn ? "নতুন স্টাডি টাস্ক" : "New Study Task");
        const startTime = t.time || t.startTime || "";
        const endTime = t.endTime || "";

        addTask({
          id: taskId,
          name: taskTitle,
          title: taskTitle,
          priority: t.priority || "medium",
          estHours: Math.floor(totalMins / 60),
          estMinutes: totalMins % 60,
          targetDate: taskDate,
          date: taskDate,
          time: startTime,
          endTime: endTime,
          category: "Study",
          status: "not_started",
          notes: t.enableNotification ? "[Notification Reminders: ON]" : "",
          tier: "now"
        });

        addTimeBlock({
          date: taskDate,
          startTime: startTime,
          endTime: endTime,
          label: taskTitle,
          category: "Study",
          isBreak: false,
          taskId: taskId
        });
      });
      showToast(isSystemBn ? "টাস্ক ও স্টাডি প্ল্যান সফলভাবে প্ল্যানারে যুক্ত হয়েছে!" : "Tasks & schedule added to Planner!", "success");
    } else if (intent === "NOTES_FILES") {
      addNote({
        title: payload.title || (isSystemBn ? "নতুন স্টাডি নোট" : "New Study Note"),
        blocks: [
          {
            id: "block_" + Date.now(),
            type: "paragraph",
            content: payload.content || ""
          }
        ],
        category: payload.category || "AI Generated"
      });
      showToast(isSystemBn ? "নোটটি সফলভাবে নোটস ও ফাইলস-এ যুক্ত হয়েছে!" : "Note added to Notes & Files!", "success");
    } else if (intent === "PROBLEM_SOLVER") {
      const content = `[Problem]: ${payload.problem || ""}\n\nSteps:\n${(payload.solutionSteps || []).map((s: string, idx: number) => `${idx + 1}. ${s}`).join("\n")}`;
      addMindItem(content, "problem_solver");
      showToast(isSystemBn ? "সমাধান পরিকল্পনা মাইন্ড ট্র্যাকারে যুক্ত হয়েছে!" : "Solution added to Mind Hub!", "success");
    } else if (intent === "IDEA_CAPTURE") {
      const content = `[Idea]: ${payload.idea || ""}\n\nKey Points:\n${(payload.keyPoints || []).map((k: string) => `- ${k}`).join("\n")}${payload.nextAction ? `\nNext: ${payload.nextAction}` : ''}`;
      addMindItem(content, "idea_capture");
      showToast(isSystemBn ? "আইডিয়াটি মাইন্ড ট্র্যাকারে যুক্ত হয়েছে!" : "Idea saved to Mind Hub!", "success");
    } else if (intent === "LEARNING_HUB" || intent === "SKILL_BUILDER") {
      const folderName = payload.folderName || payload.skillName || payload.topic || payload.subject || payload.title || (isSystemBn ? "লার্নিং টপিক" : "Learning Topic");
      const exists = state.learningFolders.some((f) => f.name.toLowerCase() === folderName.toLowerCase());
      if (!exists) {
        addLearningFolder(folderName);
      }
      showToast(isSystemBn ? `'${folderName}' টাইম লগে যুক্ত হয়েছে!` : `'${folderName}' added to Time Log!`, "success");
    } else if (intent === "MY_DIARY" || intent === "DIARY_ENTRY") {
      navigateTo("diary");
      showToast(isSystemBn ? "তোমার ডায়েরি সম্পূর্ণ ব্যক্তিগত—মাই ডায়েরি খোলা হচ্ছে।" : "Your Diary is private—opening My Diary.", "info");
    } else if (intent === "FOCUS_SESSION") {
      const mins = payload.durationMinutes || 25;
      const taskName = payload.goal || (isSystemBn ? "ডিপ ওয়ার্ক সেশন" : "Deep Work Session");
      localStorage.setItem(
        "focusforge_pending_focus_launch",
        JSON.stringify({
          taskName,
          category: "Study",
          durationMinutes: mins,
          autoStart: true,
          timestamp: Date.now()
        })
      );
      showToast(isSystemBn ? `${mins} মিনিটের ফোকাস সেশন প্রস্তুত হয়েছে!` : `${mins}m Focus session ready!`, "success");
    }
  }, [addTask, addTimeBlock, addNote, addMindItem, addLearningFolder, navigateTo, showToast, isSystemBn]);

  const inFlightActionIdsRef = useRef<Set<string>>(new Set());

  const handleConfirmAction = useCallback(async (msgId: string, action: ActionRequest) => {
    const isOpenNavAction = action.type.startsWith("open_");
    if (!isOpenNavAction) {
      if (hasExecutedToolId(action.id) || inFlightActionIdsRef.current.has(action.id)) {
        updateActionStatus(msgId, action.id, "completed");
        return;
      }
      inFlightActionIdsRef.current.add(action.id);
      updateActionStatus(msgId, action.id, "executing");
      setOrbState("working");
    }

    try {
      const p = action.parameters || {};

      switch (action.type) {
        case "create_task":
        case "create_planner_task": {
          const totalMins = p.estimatedMinutes || 45;
          const taskId = Date.now() + Math.floor(Math.random() * 1000);
          const taskDate = p.targetDate || new Date().toISOString().split("T")[0];
          const taskTitle = p.title || (isSystemBn ? "নতুন স্টাডি টাস্ক" : "New Task");
          const startTime = p.time || p.startTime || "";
          const endTime = p.endTime || "";

          addTask({
            id: taskId,
            name: taskTitle,
            title: taskTitle,
            priority: p.priority || "medium",
            targetDate: taskDate,
            date: taskDate,
            time: startTime,
            endTime: endTime,
            category: "Study",
            status: "not_started",
            notes: p.enableNotification ? "[Notification Reminders: ON]" : "",
            tier: "now"
          });

          addTimeBlock({
            date: taskDate,
            startTime,
            endTime,
            label: taskTitle,
            category: "Study",
            isBreak: false,
            taskId
          });

          showToast(isSystemBn ? "টাস্কটি প্ল্যানারে যোগ করা হয়েছে!" : "Task added to Planner!", "success");
          markToolIdExecuted(action.id);
          updateActionStatus(
            msgId,
            action.id,
            "completed",
            undefined,
            isSystemBn ? "১টি টাস্ক প্ল্যানারে যোগ করা হয়েছে। আর কিছু?" : "Added 1 task to your Planner. Anything else?"
          );
          setOrbState("success");
          setTimeout(() => setOrbState("idle"), 3500);
          return;
        }

        case "create_tasks":
        case "create_multiple_tasks": {
          const rawTasks = Array.isArray(p.tasks) ? p.tasks : (action.items || []);
          const todayIso = new Date().toISOString().split("T")[0];
          const dedupedTasks = dedupePlannerTaskItems(
            rawTasks.map((t: any, idx: number) => {
              const rawTitle = t.title || t.label || (isSystemBn ? `টাস্ক ${idx + 1}` : `Task ${idx + 1}`);
              const cleanTitle = rawTitle.replace(/^[\s/#\\-]+|[\s/#\\-]+$/g, '').replace(/\/\/\s*\d{4}[^\n]*/g, '').trim() || (isSystemBn ? `টাস্ক ${idx + 1}` : `Task ${idx + 1}`);
              return {
                title: cleanTitle,
                targetDate: t.targetDate || todayIso,
                time: typeof (t.time || t.startTime) === "string" && (t.time || t.startTime).trim() ? (t.time || t.startTime).trim() : undefined,
                endTime: typeof t.endTime === "string" && t.endTime.trim() ? t.endTime.trim() : undefined,
                estimatedMinutes: Number(t.estimatedMinutes) || 45,
                priority: t.priority || "medium",
                category: String(t.category || "Study"),
              };
            }),
            state.tasks || []
          );
          const toAdd = dedupedTasks.filter((t) => !t.alreadyAdded);
          let addedCount = 0;
          toAdd.forEach((t, idx) => {
            const totalMins = t.estimatedMinutes || 45;
            const taskId = Date.now() + idx + Math.floor(Math.random() * 1000);
            const taskDate = t.targetDate || todayIso;
            const taskTitle = t.title;
            const startTime = t.time || "";
            const endTime = t.endTime || "";

            addTask({
              id: taskId,
              name: taskTitle,
              title: taskTitle,
              priority: t.priority || "medium",
              estHours: Math.floor(totalMins / 60),
              estMinutes: totalMins % 60,
              targetDate: taskDate,
              date: taskDate,
              time: startTime,
              endTime: endTime,
              category: t.category || "Study",
              status: "not_started",
              tier: "now"
            });

            addTimeBlock({
              date: taskDate,
              startTime,
              endTime,
              label: taskTitle,
              category: t.category || "Study",
              isBreak: false,
              taskId
            });
            addedCount++;
          });

          showToast(isSystemBn ? `${addedCount}টি টাস্ক প্ল্যানারে যোগ করা হয়েছে!` : `${addedCount} tasks added to Planner!`, "success");
          markToolIdExecuted(action.id);
          updateActionStatus(
            msgId,
            action.id,
            "completed",
            undefined,
            isSystemBn
              ? `${addedCount}টি টাস্ক প্ল্যানারে যোগ করা হয়েছে। আর কিছু?`
              : `Added ${addedCount} task${addedCount !== 1 ? "s" : ""} to your Planner. Anything else?`
          );
          setOrbState("success");
          setTimeout(() => setOrbState("idle"), 3500);
          return;
        }

        case "create_focus_session": {
          const mins = p.durationMinutes || 25;
          const taskName = p.goal || (isSystemBn ? "ডিপ ওয়ার্ক সেশন" : "Deep Work Session");
          localStorage.setItem(
            "focusforge_pending_focus_launch",
            JSON.stringify({
              taskName,
              category: "Study",
              durationMinutes: mins,
              autoStart: true,
              timestamp: Date.now()
            })
          );
          showToast(isSystemBn ? `${mins} মিনিটের ফোকাস সেশন প্রস্তুত!` : `${mins}m Focus session ready!`, "success");
          navigateTo("focus");
          break;
        }

        case "create_note": {
          addNote({
            title: p.title || (isSystemBn ? "নতুন স্টাডি নোট" : "New Study Note"),
            blocks: [
              {
                id: "block_" + Date.now(),
                type: "paragraph",
                content: p.content || ""
              }
            ],
            category: p.category || "AI Generated"
          });
          showToast(isSystemBn ? "নোট সেভ করা হয়েছে!" : "Note saved to Notes & Files!", "success");
          break;
        }

        case "create_notes_tree": {
          const { createdIds } = executeNotesOrganizeTree(
            Array.isArray(p.folders) ? p.folders : [],
            { state, addNote, deleteNote },
            String(p.toolCallId || action.id),
            isSystemBn
          );
          showToast(
            isSystemBn
              ? `${createdIds.length}টি নোট সংরক্ষণ করা হয়েছে!`
              : `Saved ${createdIds.length} organized note(s)!`,
            "success"
          );
          break;
        }

        case "create_problem":
        case "create_problem_solver": {
          const content = `[Problem]: ${p.problem || ""}\n\nSteps:\n${(p.solutionSteps || []).map((s: string, idx: number) => `${idx + 1}. ${s}`).join("\n")}`;
          addMindItem(content, "problem_solver");
          showToast(isSystemBn ? "সমাধান পরিকল্পনা মাইন্ড ট্র্যাকারে যুক্ত হয়েছে!" : "Solution added to Mind Hub!", "success");
          break;
        }

        case "create_multiple_problems": {
          const problems = Array.isArray(p.problems) ? p.problems : [];
          problems.forEach((item: any) => {
            const content = `[Problem]: ${item.problem || item.title || ""}\n\nSteps:\n${(item.solutionSteps || []).map((s: string, idx: number) => `${idx + 1}. ${s}`).join("\n")}`;
            addMindItem(content, "problem_solver");
          });
          showToast(isSystemBn ? `${problems.length}টি সমস্যা মাইন্ড ট্র্যাকারে যুক্ত হয়েছে!` : `${problems.length} problems added to Mind Hub!`, "success");
          break;
        }

        case "create_idea": {
          const content = `[Idea]: ${p.idea || ""}\n\nKey Points:\n${(p.keyPoints || []).map((k: string) => `- ${k}`).join("\n")}${p.nextAction ? `\nNext: ${p.nextAction}` : ""}`;
          addMindItem(content, "idea_capture");
          showToast(isSystemBn ? "আইডিয়াটি মাইন্ড ট্র্যাকারে যুক্ত হয়েছে!" : "Idea saved to Mind Hub!", "success");
          break;
        }

        case "create_multiple_ideas": {
          const ideas = Array.isArray(p.ideas) ? p.ideas : [];
          ideas.forEach((item: any) => {
            const content = `[Idea]: ${item.idea || item.title || ""}\n\nKey Points:\n${(item.keyPoints || []).map((k: string) => `- ${k}`).join("\n")}${item.nextAction ? `\nNext: ${item.nextAction}` : ""}`;
            addMindItem(content, "idea_capture");
          });
          showToast(isSystemBn ? `${ideas.length}টি আইডিয়া মাইন্ড ট্র্যাকারে যুক্ত হয়েছে!` : `${ideas.length} ideas saved to Mind Hub!`, "success");
          break;
        }

        case "create_skill":
        case "create_learning_topic":
        case "create_skill_roadmap": {
          const folderName = p.folderName || p.skillName || p.topic || p.subject || p.title || (isSystemBn ? "লার্নিং টপিক" : "Learning Topic");
          addLearningFolder(folderName);
          showToast(isSystemBn ? `'${folderName}' টাইম লগে যুক্ত হয়েছে!` : `'${folderName}' added to Time Log!`, "success");
          break;
        }

        case "create_multiple_skills":
        case "create_multiple_learning_topics": {
          const folders = Array.isArray(p.folders) ? p.folders : (Array.isArray(p.topics) ? p.topics : []);
          folders.forEach((f: any) => {
            const name = typeof f === "string" ? f : (f.name || f.title || f.subject);
            if (name) addLearningFolder(name);
          });
          showToast(isSystemBn ? `${folders.length}টি ফোল্ডার টাইম লগে যোগ করা হয়েছে!` : `${folders.length} folders added to Time Log!`, "success");
          break;
        }

        case "log_activity": {
          const folderName = p.folderName || p.subject || p.category || "Study";
          const existing = (state.learningFolders || []).find((f: any) => f.name?.toLowerCase() === folderName.toLowerCase());
          const targetFolderId = existing ? existing.id : addLearningFolder(folderName);
          const totalMins = typeof p.durationMinutes === "number" ? p.durationMinutes : (typeof p.hours === "number" ? Math.round(p.hours * 60) : 60);
          addLearningLog({
            folderId: targetFolderId,
            date: p.date || new Date().toISOString().split("T")[0],
            watchMinutes: 0,
            practiceMinutes: totalMins,
            practiceDetails: p.notes || `Studied ${folderName}`,
            topics: folderName,
            blockers: "",
            importantTopics: ""
          });
          showToast(isSystemBn ? `'${folderName}' ফোল্ডারে টাইম লগ যুক্ত হয়েছে!` : `Logged time in '${folderName}'!`, "success");
          break;
        }

        case "log_multiple_activities": {
          const logs = Array.isArray(p.logs) ? p.logs : [];
          logs.forEach((item: any) => {
            const folderName = item.folderName || item.subject || item.category || "Study";
            const existing = (state.learningFolders || []).find((f: any) => f.name?.toLowerCase() === folderName.toLowerCase());
            const targetFolderId = existing ? existing.id : addLearningFolder(folderName);
            const totalMins = typeof item.durationMinutes === "number" ? item.durationMinutes : (typeof item.hours === "number" ? Math.round(item.hours * 60) : 60);
            addLearningLog({
              folderId: targetFolderId,
              date: item.date || new Date().toISOString().split("T")[0],
              watchMinutes: 0,
              practiceMinutes: totalMins,
              practiceDetails: item.notes || `Studied ${folderName}`,
              topics: folderName,
              blockers: "",
              importantTopics: ""
            });
          });
          showToast(isSystemBn ? `${logs.length}টি বিষয়ে পড়ার সময় লগ করা হয়েছে!` : `Logged time across ${logs.length} subjects!`, "success");
          break;
        }

        case "complete_task": {
          const targetTask = state.tasks.find((t: any) => 
            t.id === p.taskId || (p.title && t.title?.toLowerCase() === p.title.toLowerCase())
          );
          if (targetTask) {
            updateTask(targetTask.id, { status: "completed" });
            showToast(isSystemBn ? `'${targetTask.title}' সম্পন্ন হয়েছে!` : `'${targetTask.title}' completed!`, "success");
          } else {
            showToast(isSystemBn ? "টাস্কটি খুঁজে পাওয়া যায়নি।" : "Task could not be found.", "info");
          }
          break;
        }

        case "delete_task": {
          const targetTask = state.tasks.find((t: any) => 
            t.id === p.taskId || (p.title && t.title?.toLowerCase() === p.title.toLowerCase())
          );
          if (targetTask) {
            deleteTask(targetTask.id);
            showToast(isSystemBn ? `'${targetTask.title}' মুছে ফেলা হয়েছে!` : `'${targetTask.title}' deleted!`, "info");
          } else if (p.taskId) {
            deleteTask(p.taskId);
            showToast(isSystemBn ? "টাস্কটি মুছে ফেলা হয়েছে!" : "Task deleted!", "info");
          } else {
            showToast(isSystemBn ? "মুছে ফেলার টাস্ক পাওয়া যায়নি।" : "Task not found to delete.", "info");
          }
          break;
        }

        case "delete_note": {
          const targetNote = (state.notes || []).find((n: any) => 
            n.id === p.noteId || (p.title && n.title?.toLowerCase() === p.title.toLowerCase())
          );
          if (targetNote) {
            deleteNote(targetNote.id);
            showToast(isSystemBn ? `'${targetNote.title}' নোট মুছে ফেলা হয়েছে!` : `'${targetNote.title}' note deleted!`, "info");
          } else if (p.noteId) {
            deleteNote(p.noteId);
            showToast(isSystemBn ? "নোট মুছে ফেলা হয়েছে!" : "Note deleted!", "info");
          } else {
            showToast(isSystemBn ? "মুছে ফেলার নোট পাওয়া যায়নি।" : "Note not found to delete.", "info");
          }
          break;
        }

        case "open_timer":
          if (typeof window !== "undefined") {
            localStorage.setItem("focusforge_focus_initial_tab", "timer");
          }
          navigateTo("focus");
          break;
        case "open_focus":
          if (action.parameters?.tab === "timer" && typeof window !== "undefined") {
            localStorage.setItem("focusforge_focus_initial_tab", "timer");
          }
          navigateTo("focus");
          break;
        case "open_planner":
          navigateTo("planner");
          break;
        case "open_diary":
          navigateTo("diary");
          break;
        case "open_notes":
        case "open_tasks":
          navigateTo("tasks");
          break;
        case "open_mind":
        case "open_problem_solver":
        case "open_idea_space":
          navigateTo("mind");
          break;
        case "open_dashboard":
        case "open_today":
          navigateTo("today");
          break;
        case "open_learning":
        case "open_timelog":
        case "open_skill_builder":
          navigateTo("learning");
          break;
        case "open_pdf":
          navigateTo("pdf");
          break;
        case "open_note": {
          const noteTargetId = p.noteId || action.targetId;
          if (typeof window !== "undefined" && noteTargetId) {
            try {
              sessionStorage.setItem("focusforge_workspace_open_note", String(noteTargetId));
              window.dispatchEvent(
                new CustomEvent("focusforge:open_workspace_note", {
                  detail: { noteId: Number(noteTargetId) || noteTargetId },
                })
              );
            } catch {}
          }
          navigateTo("tasks");
          break;
        }
        case "retry_save_note": {
          const retryToolCall = action.retryPayload?.toolCall || p.toolCall;
          if (!retryToolCall) {
            throw new Error("Missing retry payload");
          }
          const todayIso = new Date().toISOString().split("T")[0];
          const retryRes = await executeGloryToolCall(
            retryToolCall,
            {
              ...gloryRepos,
              getMessageById: (id: string) => messages.find((m) => m.id === id)?.content,
            },
            todayIso,
            isSystemBn
          );
          if (retryRes.executed && !retryRes.failed) {
            markToolIdExecuted(action.id);
            updateActionStatus(msgId, action.id, "completed", {
              type: "open_note",
              title: retryRes.actionCard?.title || action.title,
              locationLabel: retryRes.actionCard?.locationLabel || "Notes & Files",
              targetId: retryRes.actionCard?.targetId,
              navigationRoute: "tasks",
              parameters: retryRes.actionCard?.parameters || {},
              resultMessage: isSystemBn ? "নোটস ও ফাইলসে সেভ হয়েছে" : "Saved in Notes & Files",
            });
            showToast(isSystemBn ? "নোট সেভ হয়েছে!" : "Note saved!", "success");
            setOrbState("success");
            setTimeout(() => setOrbState("idle"), 3500);
          } else {
            updateActionStatus(
              msgId,
              action.id,
              "failed",
              undefined,
              String((retryRes.result as any)?.error || (isSystemBn ? "আবারও সেভ করা যায়নি।" : "Save failed again."))
            );
            setOrbState("error");
            setTimeout(() => setOrbState("idle"), 3000);
          }
          return;
        }
        case "open_settings":
          navigateTo("settings");
          break;
        case "open_blocker":
          if (typeof window !== "undefined") {
            localStorage.setItem("focusforge_focus_initial_tab", "blocker");
          }
          navigateTo("focus");
          break;
        case "change_theme": {
          const isCurrentlyLight = resolveIsLightTheme(state?.theme?.mode);
          updateState({
            theme: {
              ...(state?.theme || {}),
              mode: isCurrentlyLight ? "dark" : "light",
            } as any,
          });
          break;
        }
        case "change_language": {
          const nextLang = state?.lang === "bn" ? "en" : "bn";
          updateState({ lang: nextLang });
          break;
        }
        case "new_chat":
          createNewSession();
          break;
        case "open_profile":
          navigateTo("profile");
          break;
        case "open_notifications":
          navigateTo("notifications");
          break;
      }

      if (!isOpenNavAction) {
        markToolIdExecuted(action.id);
        updateActionStatus(msgId, action.id, "completed");
        setOrbState("success");
        setTimeout(() => setOrbState("idle"), 3500);
      }
    } catch (err: any) {
      console.error("Action execution error:", err);
      updateActionStatus(
        msgId,
        action.id,
        "failed",
        undefined,
        isSystemBn ? "কাজটি সম্পন্ন করতে সমস্যা হয়েছে — আবার চেষ্টা করো।" : "Failed to save changes — please try again."
      );
      setOrbState("error");
      setTimeout(() => setOrbState("idle"), 3000);
      showToast(isSystemBn ? "কাজটি সম্পন্ন করতে সমস্যা হয়েছে।" : "Failed to execute action.", "error");
    } finally {
      inFlightActionIdsRef.current.delete(action.id);
    }
  }, [addTask, addTimeBlock, addNote, addMindItem, addLearningFolder, updateTask, navigateTo, showToast, isSystemBn, state.tasks, updateActionStatus, setOrbState, gloryRepos, messages]);

  const handleCancelAction = useCallback((msgId: string, action: ActionRequest) => {
    updateActionStatus(
      msgId,
      action.id,
      "cancelled",
      undefined,
      isSystemBn ? "বাতিল করা হয়েছে — কিছু যোগ করা হয়নি।" : "Cancelled — no changes were saved."
    );
    setOrbState("idle");
  }, [updateActionStatus, setOrbState, isSystemBn]);

  const handleExecutePartialAction = useCallback(async (msgId: string, action: ActionRequest, selectedItems: ActionItem[]) => {
    if (hasExecutedToolId(action.id) || inFlightActionIdsRef.current.has(action.id)) {
      updateActionStatus(msgId, action.id, "completed");
      return;
    }
    inFlightActionIdsRef.current.add(action.id);
    updateActionStatus(msgId, action.id, "executing");
    setOrbState("working");

    try {
      const todayIso = new Date().toISOString().split("T")[0];
      const dedupedItems = dedupePlannerTaskItems(
        selectedItems.map((t: any, idx: number) => ({
          title: String(t.title || t.label || (isSystemBn ? `টাস্ক ${idx + 1}` : `Task ${idx + 1}`)).trim(),
          targetDate: String(t.targetDate || todayIso),
          time: typeof (t.time || t.startTime) === "string" && (t.time || t.startTime).trim() ? (t.time || t.startTime).trim() : undefined,
          endTime: typeof t.endTime === "string" && t.endTime.trim() ? t.endTime.trim() : undefined,
          estimatedMinutes: Number(t.estimatedMinutes) || 45,
          priority: t.priority || "medium",
          category: String(t.category || "Study"),
          alreadyAdded: Boolean(t.alreadyAdded),
        })),
        state.tasks || []
      );
      const toCreate = dedupedItems.filter((t) => !t.alreadyAdded);
      let addedCount = 0;
      toCreate.forEach((t, idx) => {
        const totalMins = t.estimatedMinutes || 45;
        const taskId = Date.now() + idx + Math.floor(Math.random() * 1000);
        const taskDate = t.targetDate || todayIso;
        const taskTitle = t.title;
        const startTime = t.time || "";
        const endTime = t.endTime || "";

        addTask({
          id: taskId,
          name: taskTitle,
          title: taskTitle,
          priority: t.priority || "medium",
          estHours: Math.floor(totalMins / 60),
          estMinutes: totalMins % 60,
          targetDate: taskDate,
          date: taskDate,
          time: startTime,
          endTime: endTime,
          category: t.category || "Study",
          status: "not_started",
          tier: "now"
        });

        addTimeBlock({
          date: taskDate,
          startTime,
          endTime,
          label: taskTitle,
          category: t.category || "Study",
          isBreak: false,
          taskId
        });
        addedCount++;
      });

      showToast(
        addedCount > 0
          ? isSystemBn
            ? `${addedCount}টি টাস্ক যোগ করা হয়েছে!`
            : `${addedCount} tasks added!`
          : isSystemBn
          ? "সব কাজ আগেই যোগ করা ছিল।"
          : "All selected tasks were already in Planner.",
        addedCount > 0 ? "success" : "info"
      );
      markToolIdExecuted(action.id);
      updateActionStatus(
        msgId,
        action.id,
        "completed",
        undefined,
        addedCount > 0
          ? isSystemBn
            ? `${addedCount}টি টাস্ক প্ল্যানারে যোগ করা হয়েছে। আর কিছু?`
            : `Added ${addedCount} task${addedCount !== 1 ? "s" : ""} to your Planner. Anything else?`
          : isSystemBn
          ? "সব নির্বাচিত টাস্ক আগেই প্ল্যানারে ছিল।"
          : "All selected tasks were already added."
      );
      setOrbState("success");
      setTimeout(() => setOrbState("idle"), 3500);
    } catch (err) {
      updateActionStatus(
        msgId,
        action.id,
        "failed",
        undefined,
        isSystemBn ? "টাস্ক যোগ করতে সমস্যা হয়েছে — আবার চেষ্টা করো।" : "Failed to add tasks — please try again."
      );
      setOrbState("error");
      setTimeout(() => setOrbState("idle"), 3000);
    } finally {
      inFlightActionIdsRef.current.delete(action.id);
    }
  }, [addTask, addTimeBlock, showToast, isSystemBn, state.tasks, updateActionStatus, setOrbState]);

  // Dynamically auto-growing textarea: 1-5 lines (~26px -> 128px), then scrolls
  const adjustTextareaHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    const singleLineHeight = 26;
    const maxHeight = 128;
    el.style.height = "auto";
    const nextHeight = Math.max(singleLineHeight, el.scrollHeight);
    if (nextHeight > maxHeight) {
      el.style.height = `${maxHeight}px`;
      el.style.overflowY = "auto";
    } else {
      el.style.height = `${nextHeight}px`;
      el.style.overflowY = "hidden";
    }
  }, []);

  const wasVoiceListeningRef = useRef(false);

  useLayoutEffect(() => {
    if (isVoiceListening) {
      wasVoiceListeningRef.current = true;
      return;
    }
    adjustTextareaHeight();
    if (wasVoiceListeningRef.current) {
      wasVoiceListeningRef.current = false;
      const el = textareaRef.current;
      if (el) {
        const len = el.value.length;
        el.focus();
        try {
          el.setSelectionRange(len, len);
        } catch {}
        el.scrollTop = el.scrollHeight;
      }
    }
  }, [input, isVoiceListening, adjustTextareaHeight]);

  const lastInactivityResetRef = useRef<number>(0);
  const throttledResetInactivity = useCallback(() => {
    const now = Date.now();
    if (now - lastInactivityResetRef.current > 2500) {
      lastInactivityResetRef.current = now;
      resetInactivityTimer();
    }
  }, [resetInactivityTimer]);

  useEffect(() => {
    const handleResize = () => adjustTextareaHeight();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [adjustTextareaHeight]);

  const submit = async (value = input, overrideAttachments?: GloryComposerAttachment[], overrideMode?: GloryMode) => {
    if (isVoiceListening) {
      void stopVoiceListening();
    }
    const activeAttachments = overrideAttachments ?? attachments;
    const readyPayloads = activeAttachments
      .map((a) => a.payload)
      .filter((p): p is GloryAttachmentInput => Boolean(p));
    const hasUploading = activeAttachments.some((a) => a.loading);
    if (hasUploading) {
      showToast(isSystemBn ? "ফাইল এখনো প্রস্তুত হচ্ছে, একটু অপেক্ষা করো।" : "Attachment is still preparing, please wait.", "info");
      return;
    }
    if ((!value.trim() && readyPayloads.length === 0) || guestLimitExceeded || isThinking || isTyping) return;

    const blobRefs: Record<string, string> = {};
    const thumbnails: Record<string, string> = {};
    for (const att of activeAttachments) {
      if (att.thumbnail) thumbnails[att.id] = att.thumbnail;
      try {
        const ref = await saveComposerAttachmentLocal(ownerId, att);
        if (ref) blobRefs[att.id] = ref;
      } catch {
        // Non-fatal
      }
    }

    const youtubeAtt = activeAttachments.find((a) => a.kind === "youtube" && (a.url || a.payload?.youtubeUrl));
    const chosenMode: GloryMode = overrideMode ?? gloryMode;

    setInput("");
    setAttachments([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    try {
      const effectiveText =
        value.trim() ||
        (youtubeAtt
          ? isSystemBn
            ? "এই YouTube ভিডিওটি বিস্তারিতভাবে বুঝিয়ে দাও।"
            : "Please explain this YouTube video thoroughly."
          : activeAttachments.some((a) => a.kind === "audio")
          ? isSystemBn
            ? "এই অডিও লেকচার থেকে গোছানো নোট তৈরি করে দাও।"
            : "Please create structured notes from this lecture audio."
          : isSystemBn
          ? "সংযুক্ত ফাইলটি বিশ্লেষণ করে সংক্ষেপে বুঝিয়ে দাও।"
          : "Please analyze and summarize the attached file.");

      figiAwaitingReplyRef.current = true;
      setFigiIsMaxMode(chosenMode === "max");
      setFigiSentNonce((n) => n + 1);

      const aiMsg = await send(effectiveText, "auto", chosenMode, readyPayloads, {
        mode: chosenMode,
        youtubeUrl: youtubeAtt?.url || youtubeAtt?.payload?.youtubeUrl,
        attachmentBlobRefs: blobRefs,
        attachmentThumbnails: thumbnails,
        appContext: {
          state,
          isNativeAndroid: Capacitor.isNativePlatform(),
        },
      });
      if (aiMsg) {
        trackMeaningfulAction?.("ai_agent_interaction");
      }
    } catch (err) {
      console.warn("[AIAgentPage] Send error:", err);
    }
  };

  const startedPdfJobsRef = useRef<Set<string>>(new Set());

  const handleUpdatePdfJobInMessage = useCallback(
    (messageId: string, updatedJob: PdfJob) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          const existingJobs: PdfJob[] = Array.isArray((m.payload as any)?.pdfJobs)
            ? (m.payload as any).pdfJobs
            : [];
          const nextJobs = existingJobs.some((j) => j.id === updatedJob.id)
            ? existingJobs.map((j) => (j.id === updatedJob.id ? updatedJob : j))
            : [...existingJobs, updatedJob];
          return {
            ...m,
            payload: { ...(m.payload || {}), pdfJobs: nextJobs },
          };
        })
      );
    },
    [setMessages]
  );

  const handleRunPdfJob = useCallback(
    async (messageId: string, job: PdfJob, sourceContent?: string) => {
      const startJob: PdfJob = {
        ...job,
        stage: "queued",
        progressPercent: 0,
        error: undefined,
      };
      handleUpdatePdfJobInMessage(messageId, startJob);

      const finalJob = await generateGloryPdfArtifact({
        jobId: startJob.id,
        title: startJob.title,
        topic: startJob.topic,
        orientation: startJob.orientation,
        sourceContent,
        userId: user?.id ?? null,
        lang: isSystemBn ? "bn" : "en",
        onProgress: (progressJob) => {
          handleUpdatePdfJobInMessage(messageId, progressJob);
        },
      });
      handleUpdatePdfJobInMessage(messageId, finalJob);

      if (finalJob.stage === "failed") {
        showToast(
          finalJob.error || (isSystemBn ? "PDF তৈরি করা যায়নি।" : "Could not create PDF."),
          "error"
        );
      }
    },
    [handleUpdatePdfJobInMessage, user?.id, isSystemBn, showToast]
  );

  const handleDownloadPdfJob = useCallback(
    async (job: PdfJob) => {
      const res = await downloadGloryPdfToDevice(job);
      if (res.saved) {
        showToast(isSystemBn ? "PDF ডাউনলোড হয়েছে!" : "PDF downloaded!", "success");
      } else if (!res.cancelled && res.error) {
        showToast(res.error, "error");
      }
    },
    [isSystemBn, showToast]
  );

  const handleSavePdfJob = useCallback(
    async (messageId: string, job: PdfJob, destination: PdfDestination) => {
      try {
        const res = await saveGloryPdfToDestination(job, destination, {
          userId: user?.id ?? null,
          lang: isSystemBn ? "bn" : "en",
          addNote: (noteInput) => {
            addNote(noteInput as any);
          },
        });
        const prevDests = job.savedDestinations || [];
        const nextDests = prevDests.includes(destination)
          ? prevDests
          : [...prevDests, destination];
        handleUpdatePdfJobInMessage(messageId, {
          ...job,
          destination,
          savedRecordId: res.savedRecordId,
          savedDestinations: nextDests,
        });
        showToast(
          destination === "pdf_section"
            ? isSystemBn
              ? "PDF সেকশনে সেভ হয়েছে!"
              : "Saved to PDF section!"
            : isSystemBn
              ? "নোটস ও ফাইলস-এ সেভ হয়েছে!"
              : "Saved to Notes & Files!",
          "success"
        );
      } catch (err: any) {
        showToast(
          err?.message || (isSystemBn ? "PDF সেভ করা যায়নি।" : "Could not save PDF."),
          "error"
        );
      }
    },
    [user?.id, isSystemBn, addNote, handleUpdatePdfJobInMessage, showToast]
  );

  // Auto-start chat-triggered PDF creation jobs once per job ID
  useEffect(() => {
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      const jobs = (m.payload as any)?.pdfJobs as PdfJob[] | undefined;
      if (!Array.isArray(jobs)) continue;
      for (const job of jobs) {
        if (job.stage === "queued" && !startedPdfJobsRef.current.has(job.id)) {
          startedPdfJobsRef.current.add(job.id);
          const prevAssistant = [...messages.slice(0, i)]
            .reverse()
            .find((pm) => pm.role === "assistant" && pm.content?.trim());
          const src =
            (m.payload as any)?.pdfSourceContent ||
            prevAssistant?.content ||
            m.content ||
            job.topic ||
            "";
          void handleRunPdfJob(m.id, job, src);
        }
      }
    }
  }, [messages, handleRunPdfJob]);

  const startVoice = async () => {
    if (guestLimitExceeded || isVoiceTranscribing) return;
    if (!isOnline) {
      showToast(
        isSystemBn 
          ? "তুমি এখন অফলাইনে আছো। ভয়েস ইনপুট ব্যবহার করতে ইন্টারনেট সংযোগ প্রয়োজন।" 
          : "You are currently offline. Voice input requires an internet connection.", 
        "info"
      );
      return;
    }
    baseInputRef.current = input;
    await startVoiceListening();
  };

  const stopVoice = async () => {
    await stopVoiceListening();
  };

  useEffect(() => {
    return () => {
      if (voiceCallRef.current) {
        void voiceCallRef.current.end("user_ended");
      }
    };
  }, []);

  const handleToggleVoiceCall = useCallback(async () => {
    if (voiceChatOpen) {
      setVoiceChatOpen(false);
      return;
    }
    if (!isOnline) {
      showToast(
        isSystemBn
          ? "তুমি এখন অফলাইনে আছো। ভয়েস চ্যাট করতে ইন্টারনেট সংযোগ প্রয়োজন।"
          : "You are currently offline. Voice chat requires an internet connection.",
        "info"
      );
      return;
    }
    if (isLimitExhausted || guestLimitExceeded) {
      showToast(
        isSystemBn ? "আজকের গ্লোরি লিমিট শেষ হয়েছে।" : "Today's Glory limit is reached.",
        "info"
      );
      return;
    }
    if (isVoiceListening) {
      cancelVoiceListening();
    }
    setVoiceEndedBanner(null);
    setVoiceChatOpen(true);
  }, [
    voiceChatOpen,
    isOnline,
    isLimitExhausted,
    guestLimitExceeded,
    isSystemBn,
    showToast,
    isVoiceListening,
    cancelVoiceListening,
  ]);

  const writeTextToClipboard = useCallback(async (text: string): Promise<boolean> => {
    if (!text) return false;
    let copied = false;
    if (Capacitor.isNativePlatform()) {
      try {
        const { FocentiaNative } = await import("@/plugins/focentia-native");
        const res = await FocentiaNative.copyToClipboard({ text });
        if (res?.copied) copied = true;
      } catch {}
    }
    if (!copied && typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {}
    }
    if (!copied && typeof document !== "undefined") {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-9999px";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, text.length);
        copied = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {}
    }
    if (copied) {
      showToast(isSystemBn ? "কপি হয়েছে" : "Copied", "success");
    } else {
      showToast(isSystemBn ? "কপি করা যায়নি" : "Could not copy", "error");
    }
    return copied;
  }, [isSystemBn, showToast]);

  const handleCopyMessage = useCallback(async (rawText: string): Promise<boolean> => {
    const cleanText = formatMessageForCopy(rawText);
    if (!cleanText) return false;
    return writeTextToClipboard(cleanText);
  }, [writeTextToClipboard]);

  const handleCopyUserMessage = useCallback(async (rawText: string): Promise<boolean> => {
    const exactText = typeof rawText === "string" ? rawText.normalize("NFC") : "";
    if (!exactText) return false;
    return writeTextToClipboard(exactText);
  }, [writeTextToClipboard]);

  const handleVoteMessage = useCallback((messageId: string, nextVote: MessageVote) => {
    setVotes((prev) => ({ ...prev, [messageId]: nextVote }));
    void saveGloryVote({
      messageId,
      vote: nextVote,
      userId: user?.id,
      lang: isSystemBn ? "bn" : "en",
    });
  }, [user?.id, isSystemBn]);

  const handleRetryMessage = useCallback((assistantIndex: number) => {
    if (isThinking || isTyping) return;
    for (let i = assistantIndex - 1; i >= 0; i--) {
      if (messages[i]?.role === "user" && messages[i]?.content?.trim()) {
        figiAwaitingReplyRef.current = true;
        setFigiIsMaxMode(gloryMode === "max");
        setFigiSentNonce((n) => n + 1);
        // Re-run prompt cleanly without repeating any already executed write action
        void send(messages[i].content, "auto", gloryMode, undefined, {
          mode: gloryMode,
          forceDifferentVariant: true,
          appContext: {
            state,
            isNativeAndroid: Capacitor.isNativePlatform(),
          },
        });
        break;
      }
    }
  }, [isThinking, isTyping, messages, send, gloryMode, state]);

  const hydrateDriveChip = useCallback(
    async (chip: GloryComposerAttachment) => {
      const targetUrl = chip.url || chip.payload?.textContent || "";
      if (!targetUrl) {
        setAttachments((prev) =>
          prev.map((a) => (a.id === chip.id ? { ...a, loading: false } : a))
        );
        return;
      }
      const requestOwnerId = activeOwnerRef.current;
      try {
        const prepared = await fetchDriveLinkAttachment(targetUrl, {
          lang: isSystemBn ? "bn" : "en",
        });
        if (activeOwnerRef.current !== requestOwnerId) return;
        setAttachments((prev) =>
          prev.map((a) =>
            a.id === chip.id
              ? {
                  ...a,
                  kind: prepared.kind === "image" ? "image" : "drive",
                  name: prepared.name || a.name,
                  size: prepared.sizeBytes ?? a.size,
                  mime: prepared.mimeType || a.mime,
                  loading: false,
                  error: undefined,
                  thumbnail:
                    prepared.kind === "image" && prepared.inlineBase64
                      ? `data:${prepared.mimeType};base64,${prepared.inlineBase64}`
                      : a.thumbnail,
                  payload: {
                    ...prepared,
                    id: a.id,
                  },
                }
              : a
          )
        );
      } catch {
        if (activeOwnerRef.current !== requestOwnerId) return;
        // Preserve the user-added chip even if background fetch fails (e.g. private/test URL)
        setAttachments((prev) =>
          prev.map((a) => (a.id === chip.id ? { ...a, loading: false } : a))
        );
      }
    },
    [isSystemBn]
  );

  const handleHydrateDriveChips = useCallback(
    (chips: GloryComposerAttachment[]) => {
      chips.forEach((chip) => {
        void hydrateDriveChip(chip);
      });
    },
    [hydrateDriveChip]
  );

  const handleAddInlineLink = useCallback(
    (rawUrl: string) => {
      if (!activeLinkKind) return;
      const langCode = isSystemBn ? "bn" : "en";
      const result =
        activeLinkKind === "youtube"
          ? createYouTubeChip(rawUrl, attachments, langCode)
          : createDriveChip(rawUrl, attachments, langCode);

      if (!result.ok) {
        showToast(
          result.error ||
            (activeLinkKind === "youtube"
              ? isSystemBn
                ? "সঠিক YouTube ভিডিও লিংক দাও।"
                : "Please enter a valid YouTube video URL."
              : isSystemBn
              ? "শুধু drive.google.com বা docs.google.com লিংক দাও"
              : "Only drive.google.com or docs.google.com links are allowed"),
          "info"
        );
        return;
      }

      if (result.warning) {
        showToast(result.warning, "info");
      }

      if (result.duplicate) {
        showToast(
          isSystemBn ? "এই লিংকটি আগেই যুক্ত করা হয়েছে।" : "This link is already attached.",
          "info"
        );
        setLinkDraftUrl("");
        setActiveLinkKind(null);
        return;
      }

      if (result.chip) {
        const newChip = result.chip;
        setAttachments((prev) => [...prev, newChip]);
        setLinkDraftUrl("");
        setActiveLinkKind(null);
        if (newChip.kind === "drive") {
          void hydrateDriveChip(newChip);
        }
      }
    },
    [activeLinkKind, attachments, isSystemBn, showToast, hydrateDriveChip]
  );

  const hasContent =
    Boolean(activeLinkKind) ||
    attachments.length > 0 ||
    input.length > 0 ||
    messages.length > 0 ||
    isThinking ||
    isTyping;

  const renderedConversation = useMemo(() => {
    return messages.map((message, idx) => {
      const isUser = message.role === "user";
      const isFailed = message.intent === "FAILED_TO_SEND" || message.id?.startsWith("failed_");

      if (isFailed) {
        return (
          <div
            key={message.id}
            className={`${styles.messageRow} ${styles.messageRowAssistant}`}
          >
            <div className="flex items-center gap-1.5 text-xs text-[var(--danger)] bg-[var(--surface-muted)] border border-[var(--danger)] px-3 py-1.5 rounded-full select-none max-w-fit">
              <AlertCircle size={13} className="shrink-0 text-[var(--danger)]" />
              <span>{message.content}</span>
            </div>
          </div>
        );
      }

      if (isUser) {
        const metaList: Array<{
          id?: string;
          kind: string;
          name?: string;
          mimeType?: string;
          sizeBytes?: number;
          pageCount?: number;
          thumbnailUrl?: string;
          blobRef?: string;
          textContent?: string;
          youtubeUrl?: string;
        }> = Array.isArray((message.payload as any)?.attachmentMetadata)
          ? (message.payload as any).attachmentMetadata
          : [];

        const rawText = typeof message.content === "string" ? message.content : "";
        const detectedUrls = Array.from(new Set(rawText.match(/https?:\/\/[^\s<>()]+/gi) || [])).slice(0, 3);
        const linkChips = detectedUrls.filter(
          (url) => !metaList.some((m) => (m.kind === "drive" && m.name && url.includes(m.name)) || (m.kind === "youtube" && m.youtubeUrl === url))
        );

        const formatBytesShort = (bytes?: number) => {
          if (!bytes || bytes <= 0) return "";
          if (bytes < 1024) return `${bytes} B`;
          if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
          return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
        };

        return (
          <div key={message.id} className={`${styles.messageRow} ${styles.messageRowUser}`}>
            <AIMessage from="user" bubble={false}>
              <div className="flex flex-col items-end max-w-full">
                {(metaList.length > 0 || linkChips.length > 0) && (
                  <div className="flex flex-wrap justify-end gap-1.5 mb-1.5 max-w-full">
                    {metaList.map((att, aIdx) => {
                      const sizeLabel = formatBytesShort(att.sizeBytes);
                      const typeLabel =
                        att.kind === "pdf"
                          ? "PDF"
                          : att.kind === "drive"
                          ? "Drive"
                          : att.kind === "youtube"
                          ? "YouTube"
                          : att.kind === "audio"
                          ? "Audio"
                          : att.kind === "text"
                          ? "TXT"
                          : att.mimeType?.split("/")[1]?.toUpperCase() || "IMG";
                      const subLabel = [typeLabel, sizeLabel].filter(Boolean).join(" • ");
                      const chipObj: GloryComposerAttachment = {
                        id: att.id || `${message.id}_att_${aIdx}`,
                        kind: (att.kind as GloryComposerAttachment["kind"]) || "text",
                        name: att.name || typeLabel,
                        size: att.sizeBytes || 0,
                        mime: att.mimeType || "application/octet-stream",
                        thumbnail: att.thumbnailUrl,
                        blobRef: att.blobRef,
                        textContent: att.textContent,
                        url: att.youtubeUrl,
                      };
                      return (
                        <button
                          key={chipObj.id}
                          type="button"
                          onClick={() => setPreviewAttachment(chipObj)}
                          className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-xs max-w-[240px] cursor-pointer hover:bg-[var(--surface-muted)] transition-colors text-left"
                        >
                          {att.kind === "image" && att.thumbnailUrl ? (
                            <img
                              src={att.thumbnailUrl}
                              alt={att.name || "Image"}
                              className="w-7 h-7 rounded-md object-cover shrink-0 border border-[var(--border)]"
                            />
                          ) : att.kind === "pdf" ? (
                            <FileText size={14} className="shrink-0 text-[var(--secondary-ink)]" />
                          ) : att.kind === "drive" || att.kind === "youtube" ? (
                            <Link2 size={14} className="shrink-0 text-[var(--secondary-ink)]" />
                          ) : att.kind === "audio" ? (
                            <AudioLines size={14} className="shrink-0 text-[var(--secondary-ink)]" />
                          ) : att.kind === "text" ? (
                            <FileText size={14} className="shrink-0 text-[var(--secondary-ink)]" />
                          ) : (
                            <ImageIcon size={14} className="shrink-0 text-[var(--secondary-ink)]" />
                          )}
                          <div className="min-w-0 flex flex-col">
                            <span className="truncate font-medium text-[11.5px] leading-tight">
                              {att.name || typeLabel}
                            </span>
                            {subLabel && (
                              <span className="text-[10px] text-[var(--text-muted)] leading-tight">
                                {subLabel}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                    {linkChips.map((url, lIdx) => {
                      let domain = url;
                      try {
                        domain = new URL(url).hostname.replace(/^www\./, "");
                      } catch {}
                      return (
                        <div
                          key={`${message.id}_lnk_${lIdx}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-[11.5px] max-w-[220px]"
                        >
                          <Link2 size={13} className="shrink-0 text-[var(--secondary-ink)]" />
                          <span className="truncate font-medium">{domain}</span>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div
                  className={styles.userBubble}
                  style={{ maxWidth: "100%" }}
                  lang={/[\u0980-\u09FF]/.test(message.content || "") ? "bn" : isSystemBn ? "bn" : "en"}
                >
                  {typeof message.content === "string" ? message.content.normalize("NFC") : message.content}
                </div>
                {rawText.trim().length > 0 && (
                  <UserMessageCopyButton
                    onCopy={() => handleCopyUserMessage(rawText)}
                    lang={isSystemBn ? "bn" : "en"}
                  />
                )}
              </div>
            </AIMessage>
          </div>
        );
      }

      return (
        <div
          key={message.id}
          className={`${styles.messageRow} ${styles.messageRowAssistant}`}
        >
          <AIMessage from="assistant" bubble={false}>
            <div
              className="w-full max-w-[min(620px,100%)] text-left"
              lang={/[\u0980-\u09FF]/.test(message.content || "") ? "bn" : isSystemBn ? "bn" : "en"}
            >
              {typeof message.payload?.thoughtSummary === "string" && message.payload.thoughtSummary.trim().length > 0 && (
                <div className="mb-2">
                  <AIReasoning isStreaming={false} collapseWhenDone>
                    {message.payload.thoughtSummary}
                  </AIReasoning>
                </div>
              )}

              {(message.payload as any)?.fromVoiceChat && (
                <div className="inline-flex items-center gap-1 text-[11px] text-[var(--secondary-ink)] mb-1">
                  <AudioLines size={13} aria-hidden="true" />
                </div>
              )}

              <GloryMarkdown
                content={typeof message.content === "string" ? message.content : ""}
                animateReveal={Boolean(newlyDeliveredIds[message.id])}
                lang={isSystemBn ? "bn" : "en"}
                onFollowUpClick={(followUpText) => {
                  setInput(followUpText);
                  void submit(followUpText);
                }}
              />

              {/* Grounded Search Source Link Chips */}
              {Array.isArray((message.payload as any)?.sources) &&
                (message.payload as any).sources.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2.5 transition-opacity duration-200">
                    {((message.payload as any).sources as GlorySourceLink[]).map((src, sIdx) => (
                      <a
                        key={`${message.id}_src_${sIdx}`}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--secondary-ink)] text-[11px] hover:bg-[var(--surface-muted)] transition-colors max-w-[220px]"
                      >
                        <Link2 size={11} className="shrink-0" />
                        <span className="truncate">{src.domain || src.title || src.url}</span>
                      </a>
                    ))}
                  </div>
                )}

              {/* Offer Default button when guest hits Max token warning */}
              {(message.payload as any)?.offerDefault && (
                <div className="mt-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setGloryMode("default");
                      const prevUser = [...messages.slice(0, idx)].reverse().find((m) => m.role === "user");
                      if (prevUser?.content) {
                        void submit(prevUser.content, undefined, "default");
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] text-xs font-medium transition-colors"
                  >
                    <span>{isSystemBn ? "Default মোডে চেষ্টা করো" : "Switch to Default"}</span>
                  </button>
                </div>
              )}

              {/* Glory PDF Generation Cards (Two-Destination Choice + Real Milestone Scan-Line Card) */}
              {Array.isArray((message.payload as any)?.pdfJobs) &&
                ((message.payload as any).pdfJobs as PdfJob[]).map((job) => (
                  <div key={job.id} className="mt-3">
                    <GloryPdfProgressCard
                      job={job}
                      lang={isSystemBn ? "bn" : "en"}
                      onDownload={(targetJob) => handleDownloadPdfJob(targetJob)}
                      onSaveToDestination={(targetJob, dest) =>
                        handleSavePdfJob(message.id, targetJob, dest)
                      }
                      onRetry={() => {
                        const src =
                          (message.payload as any)?.pdfSourceContent ||
                          message.content ||
                          job.topic ||
                          "";
                        void handleRunPdfJob(message.id, job, src);
                      }}
                    />
                  </div>
                ))}

              {Array.isArray(message.payload?.usedFeatures) && (
                <div className="mt-2.5">
                  <GlorySplitBeam
                    caption={isSystemBn ? "প্ল্যানার, নোটস এবং ব্লকার সমন্বয়" : "Coordinating Planner, Notes & Blocker"}
                    usedFeatures={message.payload.usedFeatures as string[]}
                  />
                </div>
              )}

              {message.payload?.blockerPicker && (
                <InChatBlockerPicker
                  suggestedApps={message.payload.blockerPicker.suggestedApps}
                  defaultMode={message.payload.blockerPicker.defaultMode}
                  isBn={isSystemBn}
                />
              )}

              {/* Interactive Learning Roadmap Card */}
              {(message.roadmap || (message.payload && message.payload.stages) || (message.structuredResponse && message.structuredResponse.roadmap)) && (
                <div className="w-full mt-2.5">
                  <AIRoadmapCard
                    roadmap={(message.roadmap || (message.payload?.stages ? message.payload : message.structuredResponse?.roadmap)) as any}
                    isBn={isSystemBn}
                    onSave={(savedRoadmap) => {
                      const topicName = (savedRoadmap as any)?.subject || (savedRoadmap as any)?.title || (isSystemBn ? "লার্নিং রোডম্যাপ" : "Learning Roadmap");
                      let targetFolderId = savedRoadmap.folderId;
                      if (!targetFolderId) {
                        targetFolderId = addLearningFolder(topicName);
                        savedRoadmap.folderId = targetFolderId;
                      }
                      roadmapService.saveRoadmap(savedRoadmap, user?.id);
                      showToast(
                        isSystemBn
                          ? `'${topicName}' রোডম্যাপ সংরক্ষিত ও টাইম লগে যুক্ত হয়েছে!`
                          : `'${topicName}' roadmap saved to Time Log!`,
                        "success"
                      );
                    }}
                    onNavigate={(route) => navigateTo(route as any)}
                  />
                </div>
              )}

              {/* Interactive Production Action Cards */}
              {message.actions && message.actions.length > 0 && (
                <div className="flex flex-col gap-2.5 mt-2.5 w-full">
                  {message.actions.map((action) => (
                    <AIActionCard
                      key={action.id}
                      action={action}
                      onConfirm={(_actionId, selectedItemIds, updatedItemsOrAction) => {
                        if (updatedItemsOrAction && Array.isArray(updatedItemsOrAction)) {
                          handleExecutePartialAction(message.id, action, updatedItemsOrAction);
                        } else if (updatedItemsOrAction && typeof updatedItemsOrAction === "object" && updatedItemsOrAction.type) {
                          handleConfirmAction(message.id, updatedItemsOrAction);
                        } else if (selectedItemIds && selectedItemIds.length > 0 && action.items && action.items.length > 0) {
                          const selectedItems = action.items.filter((item) => selectedItemIds.includes(item.id));
                          handleExecutePartialAction(message.id, action, selectedItems);
                        } else {
                          handleConfirmAction(message.id, action);
                        }
                      }}
                      onCancel={() => handleCancelAction(message.id, action)}
                      onNavigate={(route) => navigateTo(route as any)}
                      isBn={isSystemBn}
                    />
                  ))}
                </div>
              )}

              {(message.intent === "REQUIRE_LOGIN" || message.payload?.requireLogin) && (
                <div className={styles.proposalCard}>
                  <div className={styles.proposalTitle}>
                    {isSystemBn ? "লগইন প্রয়োজন" : "Login Required"}
                  </div>
                  <div className={styles.proposalDesc}>
                    {isSystemBn
                      ? "লগইন করলে AI জেগে উঠবে এবং আনলিমিটেড ব্যবহার ও ক্লাউড সেভ সুবিধা পাবেন।"
                      : "Log in to wake up AI and enjoy full conversations and cloud sync."}
                  </div>
                  <div className={styles.proposalActions}>
                    <button
                      type="button"
                      className={styles.proposalPrimaryBtn}
                      onClick={() => openAuth("initial")}
                    >
                      <LogIn size={14} />
                      <span>{isSystemBn ? "লগইন করুন" : "Log In"}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Icon-only action bar under every assistant reply (Copy, Retry, Like, Dislike + % limit left) */}
              <div className="flex items-center gap-2 flex-wrap">
                <MessageActionBar
                  vote={votes[message.id] ?? null}
                  onVote={(next) => handleVoteMessage(message.id, next)}
                  onCopy={() => handleCopyMessage(message.content || "")}
                  onRetry={() => handleRetryMessage(idx)}
                  limitLeftPercent={limitLeftPercent}
                  showLimitLeft={isGuest || Boolean(tokenStatus && tokenStatus.total > 0)}
                  lang={isSystemBn ? "bn" : "en"}
                />
                {idx === messages.length - 1 && lastUndo && (
                  <button
                    type="button"
                    onClick={() => {
                      undoLastBatch();
                      showToast(
                        isSystemBn ? "আগের অবস্থায় ফিরিয়ে আনা হয়েছে" : "Last batch undone",
                        "info"
                      );
                    }}
                    className="mt-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border border-[var(--border)] bg-[var(--surface)] text-[var(--secondary-ink)] hover:bg-[var(--surface-muted)]"
                  >
                    {isSystemBn ? "Undo" : "Undo"}
                  </button>
                )}
              </div>
            </div>
          </AIMessage>
        </div>
      );
    });
  }, [
    messages,
    isSystemBn,
    isGuest,
    tokenStatus,
    user?.id,
    votes,
    limitLeftPercent,
    lastUndo,
    undoLastBatch,
    addLearningFolder,
    showToast,
    navigateTo,
    openAuth,
    handleExecutePartialAction,
    handleConfirmAction,
    handleCancelAction,
    handleCopyMessage,
    handleCopyUserMessage,
    handleVoteMessage,
    handleRetryMessage,
    newlyDeliveredIds,
    handleRunPdfJob,
    gloryMode,
    setPreviewAttachment,
  ]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (voiceChatOpen) {
      document.documentElement.setAttribute("data-ff-voice-chat", "true");
    } else {
      document.documentElement.removeAttribute("data-ff-voice-chat");
    }
    return () => {
      document.documentElement.removeAttribute("data-ff-voice-chat");
    };
  }, [voiceChatOpen]);

  return (
    <section
      className={styles.agentShell}
      data-assistant-enabled={assistantEnabled ? "true" : "false"}
      aria-label="Glory AI"
    >
      {/* Shared Fixed Top-Center Character Layer (front layer over navbar/time pill, never clipped, never moves) */}
      {assistantEnabled && (
        <div className={styles.fixedCharacterAnchor}>
          {assistantCharacter === "figi" ? (
            <FigiPlayer
              clipId={figiController.clipId}
              nextClipId={figiController.nextClipId}
              transitionNonce={figiController.transitionNonce}
              urgent={figiController.urgent}
              ignoreCursor={figiController.ignoreCursor}
              fastExit={figiController.fastExit}
              isPageActive={isGloryPageActive}
              sizePx={avatarSizePx}
              onClipNearEnd={figiController.onClipNearEnd}
              onClipError={figiController.onClipError}
              onCursorActiveChange={figiController.onCursorActiveChange}
              onCursorPreempted={figiController.onCursorPreempted}
            />
          ) : (
            <div className={styles.fixedCharacterInteractive}>
              <AIOrbFace
                mood={mood}
                orbState={orbState}
                thoughtText={null}
                hideSpeechBubble={true}
                speechSide="top"
                isThinking={isThinking}
                isTypingStream={isTyping}
                isGiggling={isGiggling}
                isEnjoying={isEnjoying}
                isLight={isLight}
                language={language}
                sizePx={avatarSizePx}
                onTap={triggerGiggle}
              />
            </div>
          )}
        </div>
      )}

      {voiceChatOpen ? (
        <GloryVoiceChatScreen
          isOpen={voiceChatOpen}
          onClose={({ durationSec }) => {
            setVoiceChatOpen(false);
            setVoiceChatMicActive(false);
            setVoiceEndedBanner({ durationSec, vote: null });
          }}
          onOpenMenu={() => setMenuOpen(true)}
          assistantEnabled={assistantEnabled}
          assistantCharacter={assistantCharacter}
          figiController={figiController}
          gloryOrbProps={{
            mood,
            orbState,
            thoughtText: isThinking ? (agentThoughtText || thoughtText) : null,
            isThinking,
            isGiggling,
            isEnjoying,
            isLight,
            language,
            onTap: triggerGiggle,
          }}
          isThinking={isThinking}
          isTyping={isTyping}
          isOnline={isOnline}
          isLimitExhausted={isLimitExhausted}
          onMicActivityChange={setVoiceChatMicActive}
          onOpenPlus={() => imageInputRef.current?.click()}
          onSendTranscript={async (transcriptText) => {
            figiAwaitingReplyRef.current = true;
            setFigiIsMaxMode(false);
            setFigiSentNonce((n) => n + 1);
            await send(transcriptText, "auto", "default", undefined, {
              mode: "default",
              voiceChatMode: true,
              appContext: {
                state,
                isNativeAndroid: Capacitor.isNativePlatform(),
              },
            });
          }}
          renderedConversation={renderedConversation}
          thinkingIndicator={
            isThinking && !streamingText ? (
              <div className={`${styles.messageRow} ${styles.messageRowAssistant}`}>
                <AIMessage from="assistant" bubble={false}>
                  <ThoughtLine
                    label={isSystemBn ? "ভাবছি…" : "Thinking…"}
                    doneLabel={isSystemBn ? "ভেবেছি" : "Thought for"}
                    steps={[]}
                    kind="thinking"
                    working={true}
                  />
                </AIMessage>
              </div>
            ) : null
          }
          streamingIndicator={
            isTyping && streamingText ? (
              <div className={`${styles.messageRow} ${styles.messageRowAssistant}`}>
                <AIMessage from="assistant" bubble={false}>
                  <div className="w-full max-w-[min(620px,100%)] text-left">
                    <GloryMarkdown
                      content={streamingText}
                      isStreaming
                      animateReveal
                      lang={isSystemBn ? "bn" : "en"}
                    />
                  </div>
                </AIMessage>
              </div>
            ) : null
          }
          isLight={isLight}
          isBn={isSystemBn}
        />
      ) : (
      <>
      {/* FULL-WIDTH TOP BAR: Left Glory AI brand, Right New Chat & Menu */}
      <header className={styles.topBar}>
        <div className={styles.topBarLeft}>
          <span className={styles.brandTitle}>{isSystemBn ? "গ্লোরি এআই" : "Glory AI"}</span>
        </div>

        <div className={styles.topBarRight} ref={menuRef}>
          {/* Remaining daily limit percentage pill (guests only, visible when <= 10% left) */}
          {isGuest && Math.round(limitLeftPercent) <= 10 && (
            <span className={styles.quotaPill}>
              {isSystemBn
                ? `${Math.max(0, Math.min(10, Math.round(limitLeftPercent)))}% লিমিট বাকি`
                : `${Math.max(0, Math.min(10, Math.round(limitLeftPercent)))}% limit left`}
            </span>
          )}

          {/* New Chat Button */}
          <button
            type="button"
            className={styles.iconButton}
            onClick={handleNewChat}
            aria-label={isSystemBn ? "নতুন চ্যাট" : "New chat"}
            title={isSystemBn ? "নতুন চ্যাট" : "New Chat"}
          >
            <SquarePen size={19} strokeWidth={1.8} />
          </button>

          {/* New Round Menu Button (two short horizontal lines, replaces old 3-dot button) */}
          <GloryMenuButton
            onClick={() => setMenuOpen((prev) => !prev)}
            ariaLabel={isSystemBn ? "মেনু ও চ্যাট হিস্ট্রি" : "Menu and chat history"}
            ariaExpanded={menuOpen}
          />
        </div>
      </header>

      {/* CENTERED LAYOUT CONTAINER */}
      <LayoutGroup id="glory-stage">
      <div className={styles.layoutContainer}>
        {/* MAIN CONTENT / CHAT AREA (always starts below fixed character) */}
        {messages.length === 0 && !isThinking && !isTyping ? (
          <div className={`${styles.chatArea} ${isKeyboardOpen ? styles.chatAreaKeyboardOpen : ""}`} ref={chatAreaRef}>
            {/* HOME (EMPTY STATE): Greeting sits comfortably below fixed top-center character */}
            {!hasContent ? (
              <div className={`${styles.homeContainer} ${isKeyboardOpen ? styles.homeContainerKeyboardOpen : ""}`}>
                <GloryGreeting
                  text={greetingText}
                  fallbackText={greetingFallbackText}
                  isBn={isSystemBn}
                  isLight={isLight}
                />
              </div>
            ) : (
              <div className={styles.emptyContentSpacer} aria-hidden="true" />
            )}
          </div>
        ) : (
          <AIConversation
            className={styles.chatAreaActive}
            viewportClassName={`${styles.chatViewport} ${isKeyboardOpen ? styles.chatAreaKeyboardOpen : ""}`}
            hideJumpButton
            onJumpStateChange={handleJumpStateChange}
            contentKey={messages.length + streamingText.length + (isKeyboardOpen ? 1 : 0)}
          >
            <div className={styles.conversation} aria-live="polite" ref={chatAreaRef}>
              {renderedConversation}

              {/* Real-event single activity indicator (no fake "Building your plan" on normal replies) */}
              {isThinking && !streamingText ? (
                <div className={`${styles.messageRow} ${styles.messageRowAssistant}`}>
                  <AIMessage from="assistant" bubble={false}>
                    {activeToolsCount >= 2 && toolSteps.length > 0 ? (
                      <ThoughtLine
                        label={toolSteps[toolSteps.length - 1]}
                        doneLabel={isSystemBn ? "সম্পন্ন" : "Done in"}
                        steps={toolSteps}
                        kind={activeToolKind}
                        working={true}
                      />
                    ) : activeToolsCount === 1 && toolSteps.length > 0 ? (
                      <LatticeLoader
                        label={toolSteps[0]}
                        doneLabel={isSystemBn ? "সম্পন্ন" : "Done in"}
                        errorLabel={isSystemBn ? "ব্যর্থ" : "Failed after"}
                        doneColor="var(--primary)"
                      />
                    ) : (
                      <ThoughtLine
                        label={
                          gloryPhase === "reading"
                            ? isSystemBn
                              ? "পড়ছি…"
                              : "Reading…"
                            : isSystemBn
                            ? "ভাবছি…"
                            : "Thinking…"
                        }
                        doneLabel={isSystemBn ? "ভেবেছি" : "Thought for"}
                        steps={[]}
                        kind={gloryPhase === "reading" ? "reading" : "thinking"}
                        working={true}
                      />
                    )}
                  </AIMessage>
                </div>
              ) : null}

              {isTyping && streamingText && (
                <div className={`${styles.messageRow} ${styles.messageRowAssistant}`}>
                  <AIMessage from="assistant" bubble={false}>
                    <div className="w-full max-w-[min(620px,100%)] text-left">
                      <GloryMarkdown
                        content={streamingText}
                        isStreaming
                        animateReveal
                        lang={isSystemBn ? "bn" : "en"}
                      />
                    </div>
                  </AIMessage>
                </div>
              )}
            </div>
          </AIConversation>
        )}

        {/* COMPOSER (Normal flex child at bottom — zero overlap across desktop & phone) */}
        <div className={`${styles.composerWrapper} ${isKeyboardOpen ? styles.composerWrapperKeyboardOpen : ""}`}>
          <div className={styles.composerContainer}>
            {/* Plain-row Quick Suggestion Rows + quiet "More ideas" / "Less" toggle (smooth Motion AnimatePresence) */}
            <AnimatePresence initial={false}>
            {messages.length === 0 && !isThinking && !isTyping && !hasContent && !isKeyboardOpen && (
              <motion.div
                key="glory-quick-suggestions"
                className={styles.quickChipsStack}
                ref={quickChipsRef}
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, height: 0, marginBottom: 0 }}
                animate={
                  prefersReducedMotion
                    ? { opacity: 1, transition: { duration: 0.15, ease: "linear" } }
                    : {
                        opacity: 1,
                        y: 0,
                        height: "auto",
                        marginBottom: 10,
                        transition: {
                          duration: 0.32,
                          delay: 0.08,
                          ease: [0.22, 1, 0.36, 1],
                        },
                      }
                }
                exit={
                  prefersReducedMotion
                    ? { opacity: 0, transition: { duration: 0.15, ease: "linear" } }
                    : {
                        opacity: 0,
                        y: 8,
                        height: 0,
                        marginBottom: 0,
                        pointerEvents: "none",
                        transition: {
                          duration: 0.22,
                          ease: [0.22, 1, 0.36, 1],
                        },
                      }
                }
              >
                <div
                  className={allSuggestionsOpen ? styles.quickChipsExpandedList : styles.quickChipsCollapsedList}
                  role={allSuggestionsOpen ? "list" : undefined}
                  aria-label={allSuggestionsOpen ? (isSystemBn ? "সকল সাজেশন" : "All suggestions") : undefined}
                >
                  {(allSuggestionsOpen ? allSuggestions : quickChips).map((chip) => {
                    const iconProps = {
                      size: 18,
                      strokeWidth: 1.75,
                      className: styles.quickChipIcon,
                      "aria-hidden": true as const,
                    };
                    let iconNode;
                    switch (chip.id) {
                      case "plan_today":
                      case "plan_tomorrow":
                        iconNode = <Calendar {...iconProps} />;
                        break;
                      case "pending_today":
                      case "pending_all":
                        iconNode = <ListTodo {...iconProps} />;
                        break;
                      case "start_focus_25":
                      case "focus_status":
                        iconNode = <Timer {...iconProps} />;
                        break;
                      case "log_study_time":
                        iconNode = <Clock {...iconProps} />;
                        break;
                      case "make_note":
                      case "make_note_subject":
                        iconNode = <Pencil {...iconProps} />;
                        break;
                      case "organise_notes":
                        iconNode = <BookOpen {...iconProps} />;
                        break;
                      case "brain_dump":
                        iconNode = <Lightbulb {...iconProps} />;
                        break;
                      case "break_down_problem":
                        iconNode = <Layers {...iconProps} />;
                        break;
                      case "learning_roadmap":
                        iconNode = <Compass {...iconProps} />;
                        break;
                      case "set_reminder":
                        iconNode = <Bell {...iconProps} />;
                        break;
                      case "block_apps":
                        iconNode = <Shield {...iconProps} />;
                        break;
                      case "summarise_pdf":
                        iconNode = <FileText {...iconProps} />;
                        break;
                      default:
                        switch (chip.category) {
                          case "planner":
                            iconNode = <Calendar {...iconProps} />;
                            break;
                          case "focus":
                            iconNode = <Timer {...iconProps} />;
                            break;
                          case "notes":
                            iconNode = <Pencil {...iconProps} />;
                            break;
                          case "mind":
                            iconNode = <Lightbulb {...iconProps} />;
                            break;
                          case "learning":
                            iconNode = <Compass {...iconProps} />;
                            break;
                          case "blocker":
                            iconNode = <Shield {...iconProps} />;
                            break;
                          default:
                            iconNode = <Lightbulb {...iconProps} />;
                            break;
                        }
                    }

                    return (
                      <button
                        key={chip.id}
                        type="button"
                        className={styles.quickChip}
                        onClick={() => {
                          setInput(chip.label);
                          setAllSuggestionsOpen(false);
                          requestAnimationFrame(() => {
                            adjustTextareaHeight();
                            textareaRef.current?.focus();
                          });
                        }}
                      >
                        {iconNode}
                        <span className={styles.quickChipLabel}>{chip.label}</span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className={styles.viewAllChipsBtn}
                  onClick={() => setAllSuggestionsOpen((prev) => !prev)}
                  aria-expanded={allSuggestionsOpen}
                >
                  {allSuggestionsOpen ? (
                    <ChevronUp size={18} strokeWidth={1.75} className={styles.quickChipIcon} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={18} strokeWidth={1.75} className={styles.quickChipIcon} aria-hidden="true" />
                  )}
                  <span className={styles.quickChipLabel}>
                    {allSuggestionsOpen
                      ? isSystemBn
                        ? "কম দেখাও"
                        : "Less"
                      : isSystemBn
                      ? "আরও আইডিয়া"
                      : "More ideas"}
                  </span>
                </button>
              </motion.div>
            )}
            </AnimatePresence>

            {/* Sticky Token Limit Banner with Live Countdown */}
            {isLimitExhausted && (
              <div className={styles.tokenBanner}>
                <div className="flex items-center gap-2">
                  <Clock size={14} className="shrink-0 text-[var(--warning)]" />
                  <span className="font-semibold text-xs">
                    {isSystemBn ? "লিমিট রিচ (সীমা সমাপ্ত)" : "Limit Reached"}
                  </span>
                  {resetCountdownText && (
                    <span className="text-[11px] opacity-85">
                      • {isSystemBn ? `রিস্টোর হবে: ${resetCountdownText}` : `Restores: ${resetCountdownText}`}
                    </span>
                  )}
                </div>
                {isGuestLimit && (
                  <button
                    type="button"
                    className={styles.tokenLoginBtn}
                    onClick={() => openAuth("login")}
                  >
                    {isSystemBn ? "লগইন" : "Log In"}
                  </button>
                )}
              </div>
            )}

            {/* Hidden file inputs for + Attachment Menu */}
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                const chipId = `cam_${Date.now()}`;
                setAttachments((prev) => [
                  ...prev,
                  { id: chipId, kind: "image", name: file.name || "camera.jpg", size: file.size, mime: file.type || "image/jpeg", loading: true },
                ]);
                try {
                  const prepared = await resizeImageMax1600(file, isSystemBn ? "bn" : "en");
                  setAttachments((prev) =>
                    prev.map((a) =>
                      a.id === chipId
                        ? {
                            ...a,
                            loading: false,
                            thumbnail: prepared.inlineBase64
                              ? `data:${prepared.mimeType};base64,${prepared.inlineBase64}`
                              : undefined,
                            payload: { ...prepared, id: chipId },
                          }
                        : a
                    )
                  );
                } catch (err: any) {
                  setAttachments((prev) => prev.filter((a) => a.id !== chipId));
                  showToast(
                    err?.message || (isSystemBn ? "ছবি প্রস্তুত করা যায়নি।" : "Could not prepare photo."),
                    "info"
                  );
                }
              }}
            />
            <input
              ref={imageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                const chipId = `img_${Date.now()}`;
                setAttachments((prev) => [
                  ...prev,
                  { id: chipId, kind: "image", name: file.name, size: file.size, mime: file.type || "image/jpeg", loading: true },
                ]);
                try {
                  const prepared = await resizeImageMax1600(file, isSystemBn ? "bn" : "en");
                  setAttachments((prev) =>
                    prev.map((a) =>
                      a.id === chipId
                        ? {
                            ...a,
                            loading: false,
                            thumbnail: prepared.inlineBase64
                              ? `data:${prepared.mimeType};base64,${prepared.inlineBase64}`
                              : undefined,
                            payload: { ...prepared, id: chipId },
                          }
                        : a
                    )
                  );
                } catch (err: any) {
                  setAttachments((prev) => prev.filter((a) => a.id !== chipId));
                  showToast(
                    err?.message || (isSystemBn ? "ছবি প্রস্তুত করা যায়নি।" : "Could not prepare image."),
                    "info"
                  );
                }
              }}
            />
            <input
              ref={pdfInputRef}
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                const chipId = `pdf_${Date.now()}`;
                setAttachments((prev) => [
                  ...prev,
                  { id: chipId, kind: "pdf", name: file.name, size: file.size, mime: file.type || "application/pdf", loading: true },
                ]);
                try {
                  const prepared = await preparePdfAttachment(file, {
                    lang: isSystemBn ? "bn" : "en",
                    maxPdfPages,
                  });
                  setAttachments((prev) =>
                    prev.map((a) =>
                      a.id === chipId ? { ...a, loading: false, uploadProgress: 100, payload: { ...prepared, id: chipId } } : a
                    )
                  );
                } catch (err: any) {
                  setAttachments((prev) => prev.filter((a) => a.id !== chipId));
                  showToast(
                    err?.message || (isSystemBn ? "PDF প্রস্তুত করা যায়নি।" : "Could not prepare PDF."),
                    "info"
                  );
                }
              }}
            />
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm,.aac,.flac"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                const chipId = `aud_${Date.now()}`;
                setAttachments((prev) => [
                  ...prev,
                  {
                    id: chipId,
                    kind: "audio",
                    name: file.name,
                    size: file.size,
                    mime: file.type || "audio/mpeg",
                    uploadProgress: 5,
                    loading: true,
                  },
                ]);
                try {
                  const prepared = await prepareLectureAudioAttachment(file, {
                    lang: isSystemBn ? "bn" : "en",
                    onProgress: (pct) => {
                      setAttachments((prev) =>
                        prev.map((a) => (a.id === chipId ? { ...a, uploadProgress: pct } : a))
                      );
                    },
                  });
                  setAttachments((prev) =>
                    prev.map((a) =>
                      a.id === chipId
                        ? { ...a, loading: false, uploadProgress: 100, payload: { ...prepared, id: chipId } }
                        : a
                    )
                  );
                } catch (err: any) {
                  setAttachments((prev) => prev.filter((a) => a.id !== chipId));
                  showToast(
                    err?.message || (isSystemBn ? "অডিও আপলোড করা যায়নি।" : "Could not upload audio."),
                    "info"
                  );
                }
              }}
            />

            {/* Talk with Glory Live Voice Bar */}
            {voiceCallState !== "idle" && voiceCallState !== "ended" && (
              <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-2xl border border-[var(--primary)]/30 bg-[var(--surface)] shadow-sm">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--primary)] animate-pulse shrink-0" />
                  <span className="text-xs font-medium text-[var(--text)] truncate">
                    {voiceCallState === "connecting"
                      ? isSystemBn
                        ? "Glory-র সাথে যুক্ত হচ্ছে…"
                        : "Connecting to Talk with Glory…"
                      : voiceCallState === "speaking"
                      ? isSystemBn
                        ? "Glory কথা বলছে…"
                        : "Glory is speaking…"
                      : voiceCallState === "muted"
                      ? isSystemBn
                        ? "মাইক মিউট করা আছে"
                        : "Microphone muted"
                      : isSystemBn
                      ? "Glory-র সাথে কথা বলো — শুনছি"
                      : "Talk with Glory — listening"}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !voiceCallMuted;
                      setVoiceCallMuted(next);
                      voiceCallRef.current?.setMuted(next);
                    }}
                    className="px-2.5 py-1 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] text-xs text-[var(--text)] inline-flex items-center gap-1"
                    aria-label={voiceCallMuted ? (isSystemBn ? "আনমিউট" : "Unmute") : isSystemBn ? "মিউট" : "Mute"}
                  >
                    {voiceCallMuted ? <MicOff size={13} /> : <Mic size={13} />}
                    <span>{voiceCallMuted ? (isSystemBn ? "আনমিউট" : "Unmute") : isSystemBn ? "মিউট" : "Mute"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void voiceCallRef.current?.end("user_ended")}
                    className="px-2.5 py-1 rounded-full bg-red-600 text-white text-xs font-medium inline-flex items-center gap-1"
                    aria-label={isSystemBn ? "শেষ করো" : "End"}
                  >
                    <X size={13} />
                    <span>{isSystemBn ? "শেষ" : "End"}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Compact "Voice chat ended" card fixed at bottom right above the message box */}
            <AnimatePresence>
              {voiceEndedBanner && (
                <motion.div
                  key="voice-ended-card"
                  initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
                  animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
                  transition={{
                    duration: prefersReducedMotion ? 0.12 : 0.24,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className="w-full px-3 py-2 mb-1.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AudioLines size={15} className="text-[var(--secondary-ink)] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold text-[var(--text)] leading-tight truncate">
                        {isSystemBn ? "ভয়েস চ্যাট শেষ হয়েছে" : "Voice chat ended"}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] leading-tight">
                        {voiceEndedBanner.durationSec >= 60
                          ? `${Math.floor(voiceEndedBanner.durationSec / 60)}m ${voiceEndedBanner.durationSec % 60}s`
                          : `${voiceEndedBanner.durationSec}s`}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={isSystemBn ? "ভালো লেগেছে" : "Like"}
                      onClick={() =>
                        setVoiceEndedBanner((prev) =>
                          prev ? { ...prev, vote: prev.vote === "up" ? null : "up" } : null
                        )
                      }
                      className={`w-7 h-7 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                        voiceEndedBanner.vote === "up"
                          ? "bg-[var(--primary-soft)] text-[var(--primary)]"
                          : "text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
                      }`}
                    >
                      <ThumbsUp size={14} />
                    </button>
                    <button
                      type="button"
                      aria-label={isSystemBn ? "ভালো লাগেনি" : "Dislike"}
                      onClick={() =>
                        setVoiceEndedBanner((prev) =>
                          prev ? { ...prev, vote: prev.vote === "down" ? null : "down" } : null
                        )
                      }
                      className={`w-7 h-7 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                        voiceEndedBanner.vote === "down"
                          ? "bg-[var(--primary-soft)] text-[var(--primary)]"
                          : "text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
                      }`}
                    >
                      <ThumbsDown size={14} />
                    </button>
                    <button
                      type="button"
                      aria-label={isSystemBn ? "বন্ধ করুন" : "Close"}
                      onClick={() => setVoiceEndedBanner(null)}
                      className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* React Bits PromptBar Composer (TypeScript, navy-blue tokens, Max-only glow, >500-word auto-chip) */}
            <div className="relative w-full">
              {jumpState.show && messages.length > 0 && (
                <button
                  type="button"
                  aria-label="Jump to latest"
                  className={styles.jumpToLatestBtn}
                  onClick={jumpState.jumpToLatest}
                >
                  <ArrowDown size={20} strokeWidth={2} aria-hidden="true" />
                </button>
              )}

              <PromptBar
                value={input}
                onValueChange={(val) => {
                  if (isLimitExhausted) return;
                  setInput(val);
                  setFigiUserActivityNonce((n) => n + 1);
                  throttledResetInactivity();
                }}
                models={[]}
                efforts={["Default", "Max"]}
                defaultEffort="Default"
                effort={gloryMode === "max" ? "Max" : "Default"}
                onEffortChange={(next) => {
                  setGloryMode(next === "Max" ? "max" : "default");
                }}
                attachments={attachments}
                onAttachmentsChange={setAttachments}
                onRemoveAttachment={(att) =>
                  setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                }
                onPreviewAttachment={(att) => setPreviewAttachment(att)}
                onAutoChip={(chip) => {
                  showToast(
                    isSystemBn
                      ? `৫০০+ শব্দের লেখা ${chip.name} হিসেবে যুক্ত হয়েছে।`
                      : `Long text (500+ words) attached as ${chip.name}.`,
                    "info"
                  );
                }}
                ownerId={ownerId}
                lang={isSystemBn ? "bn" : "en"}
                placeholder={
                  isLimitExhausted
                    ? isSystemBn
                      ? `আজকের লিমিট শেষ। ${resetCountdownText ? `রিস্টোর হবে ${resetCountdownText}` : "অপেক্ষা করুন..."}`
                      : `Daily limit reached. ${resetCountdownText ? `Restores ${resetCountdownText}` : "Please wait..."}`
                    : isVoiceTranscribing
                    ? isSystemBn
                      ? "প্রসেস হচ্ছে…"
                      : "Processing…"
                    : isSystemBn
                    ? "গ্লোরিকে যেকোনো কিছু জিজ্ঞাসা করো..."
                    : "Ask Glory anything..."
                }
                busy={isThinking || isTyping}
                onSend={(text, detail) => {
                  if (isLimitExhausted) return;
                  void submit(text, detail.attachments, detail.mode);
                }}
                onStop={() => {
                  figiAwaitingReplyRef.current = false;
                  setFigiErrorNonce((n) => n + 1);
                  stopGeneration();
                }}
                onPickCamera={
                  canUseCamera
                    ? async () => {
                        if (Capacitor.isNativePlatform()) {
                          const res = await captureCameraPhotoNative();
                          if (res.status === "ok" && res.blobs?.[0]) {
                            const blob = res.blobs[0];
                            const file = new File([blob], `camera_${Date.now()}.jpg`, {
                              type: blob.type || "image/jpeg",
                            });
                            const chipId = `cam_${Date.now()}`;
                            setAttachments((prev) => [
                              ...prev,
                              { id: chipId, kind: "image", name: file.name, size: file.size, mime: file.type, loading: true },
                            ]);
                            try {
                              const prepared = await resizeImageMax1600(file, isSystemBn ? "bn" : "en");
                              setAttachments((prev) =>
                                prev.map((a) =>
                                  a.id === chipId
                                    ? {
                                        ...a,
                                        loading: false,
                                        thumbnail: prepared.inlineBase64
                                          ? `data:${prepared.mimeType};base64,${prepared.inlineBase64}`
                                          : undefined,
                                        payload: { ...prepared, id: chipId },
                                      }
                                    : a
                                )
                              );
                            } catch (err: any) {
                              setAttachments((prev) => prev.filter((a) => a.id !== chipId));
                              showToast(err?.message || (isSystemBn ? "ছবি প্রস্তুত করা যায়নি।" : "Could not prepare photo."), "info");
                            }
                          }
                        } else {
                          cameraInputRef.current?.click();
                        }
                      }
                    : undefined
                }
                onPickPhotos={() => imageInputRef.current?.click()}
                onPickPdf={() => pdfInputRef.current?.click()}
                onPickAudio={() => audioInputRef.current?.click()}
                onPickDriveLink={() => setActiveLinkKind("drive")}
                onPickYouTubeLink={() => setActiveLinkKind("youtube")}
                activeLinkKind={activeLinkKind}
                linkDraftUrl={linkDraftUrl}
                onLinkDraftUrlChange={setLinkDraftUrl}
                onLinkSubmit={handleAddInlineLink}
                onLinkClose={() => setActiveLinkKind(null)}
                onHydrateDriveChips={handleHydrateDriveChips}
                onVoiceCall={() => {
                  setFigiUserActivityNonce((n) => n + 1);
                  void handleToggleVoiceCall();
                }}
                isVoiceActive={isVoiceListening}
                isVoiceTranscribing={isVoiceTranscribing}
                voiceAnalyser={gloryVoiceAnalyser}
                voiceElapsedSec={gloryVoiceElapsedSec}
                voiceMaxSec={MAX_RECORDING_SECONDS}
                voiceError={hasVoiceError ? voiceError : null}
                canRetryVoice={canRetryVoice}
                onVoiceRetry={() => void retryVoiceTranscription()}
                onDismissVoiceError={dismissVoiceError}
                onVoiceStart={() => {
                  if (isThinking || isVoiceStarting || isVoiceTranscribing || tokenStatus?.isExhausted) return;
                  setFigiUserActivityNonce((n) => n + 1);
                  void startVoice();
                }}
                onVoiceStop={() => void stopVoice()}
                onVoiceCancel={() => cancelVoiceListening()}
              />
            </div>

            {/* Attachment Preview Modal (for sent chips after reload & composer chips) */}
            <AttachmentPreviewModal
              open={Boolean(previewAttachment)}
              attachment={previewAttachment}
              ownerId={ownerId}
              lang={isSystemBn ? "bn" : "en"}
              onClose={() => setPreviewAttachment(null)}
            />

            {/* Footer disclaimer (visible on both desktop and phone below composer) */}
            <p className={styles.disclaimerText}>
              {isSystemBn
                ? "Glory একটি AI, তাই ভুল হতে পারে।"
                : "Glory is AI and it can make mistakes."}
            </p>
          </div>
        </div>
      </div>
      </LayoutGroup>
      </>
      )}

        {/* Sliding Menu Panel (Pinned, Recents, View All, Settings Rows) */}
        <GloryMenuPanel
          isOpen={menuOpen}
          onClose={() => setMenuOpen(false)}
          sessions={sessions}
          activeSessionId={activeSessionId}
          onSelectSession={(sid) => selectSession(sid)}
          onNewChat={handleNewChat}
          onTogglePinSession={(sid) => void togglePinSession(sid)}
          onRequestDeleteSession={(sess) =>
            setDeleteConfirm({ type: "single", id: sess.id, title: sess.title })
          }
          onRequestClearAll={() => setDeleteConfirm({ type: "all" })}
          assistantCharacter={assistantCharacter}
          onSelectAssistant={(next) => {
            assistantSelectionSeqRef.current += 1;
            setAssistantCharacter(next);
            try {
              localStorage.setItem(getAssistantPrefKey(ownerId), next);
            } catch {}
            void settingsRepository
              .savePreferences(ownerId, { assistantCharacter: next })
              .then(async () => {
                if (user?.id) {
                  const prefs = await settingsRepository.getPreferences(user.id);
                  if (prefs) {
                    await localDb.put("app_preferences", {
                      id: "prefs",
                      ...prefs,
                      userId: user.id,
                    });
                    syncService.scheduleSync(user.id, 600);
                  }
                }
              })
              .catch(() => {});
          }}
          assistantEnabled={assistantEnabled}
          onToggleAssistantEnabled={(next) => {
            assistantSelectionSeqRef.current += 1;
            setAssistantEnabled(next);
            try {
              localStorage.setItem(
                getAssistantEnabledPrefKey(ownerId),
                next ? "true" : "false"
              );
            } catch {}
            void settingsRepository
              .savePreferences(ownerId, { assistantEnabled: next })
              .then(async () => {
                if (user?.id) {
                  const prefs = await settingsRepository.getPreferences(user.id);
                  if (prefs) {
                    await localDb.put("app_preferences", {
                      id: "prefs",
                      ...prefs,
                      userId: user.id,
                    });
                    syncService.scheduleSync(user.id, 600);
                  }
                }
              })
              .catch(() => {});
          }}
          notificationsEnabled={effectiveNotificationsEnabled}
          onToggleNotifications={(next) => void handleToggleNotificationsFromMenu(next)}
          userId={user?.id ?? null}
          isLight={isLight}
          isBn={isSystemBn}
        />

        {/* AI Privacy Consent Modal */}
        <AIConsentModal
          isOpen={isConsentOpen}
          userId={user?.id}
          lang={isSystemBn ? "bn" : "en"}
          onClose={() => setIsConsentOpen(false)}
        />

        <ConfirmDeleteModal
          isOpen={Boolean(deleteConfirm)}
          onClose={() => setDeleteConfirm(null)}
          onConfirm={() => {
            if (deleteConfirm?.type === "all") {
              clearAllSessions();
              showToast(isSystemBn ? "সকল হিস্ট্রি মুছে ফেলা হয়েছে" : "All chat history cleared", "info");
            } else if (deleteConfirm?.type === "single") {
              removeSession(deleteConfirm.id);
              showToast(isSystemBn ? "চ্যাট মুছে ফেলা হয়েছে" : "Chat deleted", "info");
            }
            setDeleteConfirm(null);
          }}
          title={
            deleteConfirm?.type === "all"
              ? (isSystemBn ? "সব চ্যাট মুছে ফেলবেন?" : "Clear All Chats?")
              : (isSystemBn ? "চ্যাটটি মুছে ফেলবেন?" : "Delete Chat?")
          }
          message={
            deleteConfirm?.type === "all"
              ? (isSystemBn
                  ? "আপনার সমস্ত সংরক্ষিত চ্যাট হিস্ট্রি স্থায়ীভাবে মুছে যাবে। আপনি কি নিশ্চিত?"
                  : "All saved chat history will be permanently deleted. Are you sure?")
              : (isSystemBn
                  ? `"${deleteConfirm?.title || "নতুন আলাপ"}" চ্যাটটি স্থায়ীভাবে মুছে যাবে। আপনি কি নিশ্চিত?`
                  : `This will permanently delete "${deleteConfirm?.title || "New Chat"}".`)
          }
          confirmLabel={isSystemBn ? "মুছুন" : "Delete"}
          cancelLabel={isSystemBn ? "বাতিল" : "Cancel"}
        />
    </section>
  );
}

export default AIAgentPage;
