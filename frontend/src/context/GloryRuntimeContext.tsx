"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Capacitor } from "@capacitor/core";
import { useAppContext } from "@/context/AppContext";
import { useAuth } from "@/context/AuthContext";
import { useAIAgent } from "@/hooks/useAIAgent";
import { saveComposerAttachmentLocal } from "@/lib/ai/attachmentStorage";
import type { GloryRepositories } from "@/lib/ai/gloryToolExecutor";
import { resolveOwnerId } from "@/lib/guestId";
import type { AgentMessage, AIAgentLanguage, WorkspaceContext } from "@/types/aiAgent";
import type { GloryAttachmentInput, GloryComposerAttachment, GloryMode } from "@/types/glory";

export interface NotchBackgroundStatus {
  active: boolean;
  running: boolean;
  doneReady: boolean;
  failed: boolean;
  statusText: string;
  answerSessionId: string | null;
  errorText: string | null;
}

export interface SubmitGloryMessageParams {
  text: string;
  attachments?: GloryComposerAttachment[];
  mode?: GloryMode;
  notchMode?: boolean;
  voiceChatMode?: boolean;
  assistantName?: "Glory" | "Figi";
  sessionId?: string;
  clientMessageId?: string;
  source?: "app" | "notch" | "voice" | "pencil" | "enter";
  signal?: AbortSignal;
  deferCommit?: boolean;
}

interface GloryRuntimeContextValue {
  ownerId: string;
  systemLang: "en" | "bn";
  isSystemBn: boolean;
  canUseCamera: boolean;
  workspaceContext: WorkspaceContext;
  gloryRepos: GloryRepositories;
  agent: ReturnType<typeof useAIAgent>;
  isLimitExhausted: boolean;
  isGuestLimit: boolean;
  resetCountdownText: string;
  greetingText: string;
  greetingFallbackText: string;
  submitGloryMessage: (params: SubmitGloryMessageParams) => Promise<AgentMessage | undefined>;
  openInFullGlory: (sessionId?: string | null) => void;
  notchCollapseHandlerRef: React.MutableRefObject<(() => void) | null>;
  setNotchAiFocused: (open: boolean) => void;
  backgroundStatus: NotchBackgroundStatus;
  dismissBackgroundStatus: () => void;
  openBackgroundAnswer: () => void;
  retryBackgroundRequest: () => void;
}

const GloryRuntimeContext = createContext<GloryRuntimeContextValue | null>(null);

export function GloryRuntimeProvider({ children }: { children: React.ReactNode }) {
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
    trackMeaningfulAction,
  } = useAppContext();
  const { user, isGuest } = useAuth();

  const ownerId = resolveOwnerId(user?.id);
  const systemLang: "en" | "bn" = state?.lang === "bn" ? "bn" : "en";
  const isSystemBn = systemLang === "bn";

  const [canUseCamera, setCanUseCamera] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const isNative = Capacitor.isNativePlatform();
    const isCoarseOrTouch =
      window.matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;
    setCanUseCamera(isNative || isCoarseOrTouch);
  }, []);

  const workspaceContext: WorkspaceContext = useMemo(() => {
    const today = new Date().toISOString().split("T")[0];
    const completedList = (state.tasks || []).filter((t: any) => t.status === "completed");
    const todaySessions = (state.focusSessions || []).filter(
      (s: any) => s.date === today || s.createdAt?.startsWith(today)
    );
    const focusMinutesToday = todaySessions.reduce((acc: number, s: any) => {
      const mins =
        typeof s.durationMinutes === "number"
          ? s.durationMinutes
          : Math.round((s.durationSeconds || 0) / 60);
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
        f.importantTopics.forEach(
          (t: string) => typeof t === "string" && t.trim() && importantSet.add(t.trim())
        );
      } else if (typeof f.importantTopics === "string" && f.importantTopics.trim()) {
        f.importantTopics
          .split(/[,;\n]+/)
          .map((s: string) => s.trim())
          .filter(Boolean)
          .forEach((s: string) => importantSet.add(s));
      }

      if (Array.isArray(f.weakTopics)) {
        f.weakTopics.forEach(
          (w: string) => typeof w === "string" && w.trim() && weakSet.add(w.trim())
        );
      } else if (typeof f.weakTopics === "string" && f.weakTopics.trim()) {
        f.weakTopics
          .split(/[,;\n]+/)
          .map((s: string) => s.trim())
          .filter(Boolean)
          .forEach((s: string) => weakSet.add(s));
      }

      logs.forEach((l: any) => {
        if (l.importantTopics && typeof l.importantTopics === "string") {
          l.importantTopics
            .split(/[,;\n]+/)
            .map((s: string) => s.trim())
            .filter(Boolean)
            .forEach((s: string) => importantSet.add(s));
        } else if (Array.isArray(l.importantTopics)) {
          l.importantTopics.forEach(
            (s: string) => typeof s === "string" && s.trim() && importantSet.add(s.trim())
          );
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
          l.weakTopics.forEach(
            (s: string) => typeof s === "string" && s.trim() && weakSet.add(s.trim())
          );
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
        notes: noteParts.join(" | ").slice(0, 220),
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
        contentPreview: cleanPreview,
      };
    });

    const mindSummary = (state.mindItems || []).slice(-20).map((m: any) => {
      const parts = [
        m.content,
        m.details,
        m.rootCause ? `Root cause: ${m.rootCause}` : "",
        Array.isArray(m.steps) && m.steps.length > 0 ? `Steps: ${m.steps.filter(Boolean).join("; ")}` : "",
        m.nextAction ? `Next: ${m.nextAction}` : "",
      ]
        .filter(Boolean)
        .join(" | ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 220);

      return {
        title: m.title || "Untitled",
        type: (m.type === "idea" || m.type === "problem" ? m.type : "free") as
          | "free"
          | "idea"
          | "problem",
        contentPreview: parts,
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
      isGuest: Boolean(isGuest || !user?.id),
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
    isGuest,
    user?.id,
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

  const agent = useAIAgent(workspaceContext, systemLang, gloryRepos);
  const {
    messages,
    tokenStatus,
    guestLimitExceeded,
    isThinking,
    isTyping,
    streamingText,
    gloryPhase,
    toolSteps,
    error,
    activeSessionId,
    send,
    selectSession,
  } = agent;

  const isLimitExhausted = Boolean(
    tokenStatus?.isExhausted || (tokenStatus && tokenStatus.remaining <= 0) || guestLimitExceeded
  );
  const isGuestLimit = Boolean(
    guestLimitExceeded || (isLimitExhausted && (isGuest || !user))
  );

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
      return hours > 0 ? `${hours} ঘণ্টা ${mins} মিনিট পর` : `${mins} মিনিট পর`;
    }
    return hours > 0 ? `in ${hours}h ${mins}m` : `in ${mins}m`;
  }, [tokenStatus?.resetAt, nowTime, isSystemBn]);

  const rawName = user?.displayName || user?.fullName || "";
  const cleanName = rawName.trim().split(/\s+/)[0] || "";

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
            greetingText: hasShortName
              ? `Good morning, ${cleanName}!`
              : "Good morning, ready to start?",
            greetingFallbackText: "Good morning, ready to start?",
          };
    }
    if (hour >= 12 && hour < 15) {
      return isSystemBn
        ? {
            greetingText: hasShortName ? `শুভ দুপুর ${cleanName}, শুরু করি?` : "শুভ দুপুর, শুরু করি?",
            greetingFallbackText: "শুভ দুপুর, শুরু করি?",
          }
        : {
            greetingText: hasShortName ? `Good afternoon, ${cleanName}!` : "Good afternoon, ready?",
            greetingFallbackText: "Good afternoon, ready?",
          };
    }
    if (hour >= 15 && hour < 18) {
      return isSystemBn
        ? {
            greetingText: hasShortName ? `${cleanName}, এখন কী পড়বে?` : "এখন কী পড়বে?",
            greetingFallbackText: "এখন কী পড়বে?",
          }
        : {
            greetingText: hasShortName
              ? `Afternoon ${cleanName}, what's next?`
              : "Afternoon, what's next?",
            greetingFallbackText: "Afternoon, what's next?",
          };
    }
    if (hour >= 18 && hour < 21) {
      return isSystemBn
        ? {
            greetingText: hasShortName ? `${cleanName}, দিনটা কেমন গেল?` : "দিনটা কেমন গেল?",
            greetingFallbackText: "দিনটা কেমন গেল?",
          }
        : {
            greetingText: hasShortName
              ? `Evening ${cleanName}, how'd it go?`
              : "Good evening, how did it go?",
            greetingFallbackText: "Good evening, how did it go?",
          };
    }
    return isSystemBn
      ? {
          greetingText: hasShortName ? `রাত জাগছ ${cleanName}, কী করছ?` : "রাত জাগছ? কী করছ?",
          greetingFallbackText: "রাত জাগছ? কী করছ?",
        }
      : {
          greetingText: hasShortName
            ? `Hey ${cleanName}, still up?`
            : "Hey night owl, still up?",
          greetingFallbackText: "Hey night owl, still up?",
        };
  }, [cleanName, isSystemBn]);

  const notchCollapseHandlerRef = useRef<(() => void) | null>(null);
  const notchAiFocusedRef = useRef<boolean>(false);
  const lastSubmitParamsRef = useRef<SubmitGloryMessageParams | null>(null);
  const inFlightClientIdsRef = useRef<Set<string>>(new Set());

  const submitGloryMessage = useCallback(
    async (params: SubmitGloryMessageParams): Promise<AgentMessage | undefined> => {
      const activeAttachments = params.attachments ?? [];
      const readyPayloads = activeAttachments
        .map((a) => a.payload)
        .filter((p): p is GloryAttachmentInput => Boolean(p));

      if ((!params.text.trim() && readyPayloads.length === 0) || guestLimitExceeded) {
        return undefined;
      }
      if (!params.signal && (isThinking || isTyping)) {
        return undefined;
      }

      const clientMessageId =
        params.clientMessageId ||
        (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `cmsg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);

      // A1: synchronous same-tick deduplication before React commits isThinking
      if (inFlightClientIdsRef.current.has(clientMessageId)) {
        return undefined;
      }
      inFlightClientIdsRef.current.add(clientMessageId);

      lastSubmitParamsRef.current = { ...params, clientMessageId };

      try {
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

        const youtubeAtt = activeAttachments.find(
          (a) => a.kind === "youtube" && (a.url || a.payload?.youtubeUrl)
        );
        const chosenMode: GloryMode = params.mode ?? "default";

        const effectiveText =
          params.text.trim() ||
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

        const aiMsg = await send(effectiveText, "auto" as AIAgentLanguage, chosenMode, readyPayloads, {
          mode: chosenMode,
          youtubeUrl: youtubeAtt?.url || youtubeAtt?.payload?.youtubeUrl,
          attachmentBlobRefs: blobRefs,
          attachmentThumbnails: thumbnails,
          clientMessageId,
          ...(params.notchMode ? { notchMode: true } : {}),
          ...(params.voiceChatMode ? { voiceChatMode: true } : {}),
          ...(params.assistantName ? { assistantName: params.assistantName } : {}),
          ...(params.sessionId ? { sessionId: params.sessionId } : {}),
          ...(params.signal ? { signal: params.signal } : {}),
          ...(params.deferCommit ? { deferCommit: true } : {}),
          appContext: {
            state,
            isNativeAndroid: Capacitor.isNativePlatform(),
          },
        });
        if (aiMsg) {
          trackMeaningfulAction?.("ai_agent_interaction");
        }
        return aiMsg;
      } finally {
        inFlightClientIdsRef.current.delete(clientMessageId);
      }
    },
    [guestLimitExceeded, isThinking, isTyping, ownerId, isSystemBn, send, state, trackMeaningfulAction]
  );

  const openInFullGlory = useCallback(
    (sessionId?: string | null) => {
      if (sessionId && sessionId !== activeSessionId) {
        void selectSession(sessionId);
      }
      notchCollapseHandlerRef.current?.();
      navigateTo("ai-agent");
    },
    [activeSessionId, selectSession, navigateTo]
  );

  // Background Notch Status Tracking (used in Section 7 and reset cleanly on account change)
  const [backgroundStatus, setBackgroundStatus] = useState<NotchBackgroundStatus>({
    active: false,
    running: false,
    doneReady: false,
    failed: false,
    statusText: "",
    answerSessionId: null,
    errorText: null,
  });

  const bgTrackingRef = useRef<{
    wasBusy: boolean;
    sawAwayWhileBusy: boolean;
    sessionId: string | null;
  }>({ wasBusy: false, sawAwayWhileBusy: false, sessionId: null });

  const isAwayFromChat = useCallback(() => {
    const hidden = typeof document !== "undefined" && document.hidden;
    if (hidden) return true;
    return state.activePage !== "ai-agent" && !notchAiFocusedRef.current;
  }, [state.activePage]);

  const setNotchAiFocused = useCallback((open: boolean) => {
    notchAiFocusedRef.current = open;
  }, []);

  useEffect(() => {
    // Wipe background status immediately on account switch/logout (Data Isolation Rule)
    bgTrackingRef.current = { wasBusy: false, sawAwayWhileBusy: false, sessionId: null };
    setBackgroundStatus({
      active: false,
      running: false,
      doneReady: false,
      failed: false,
      statusText: "",
      answerSessionId: null,
      errorText: null,
    });
  }, [ownerId]);

  useEffect(() => {
    const busyNow = isThinking || isTyping;
    const tr = bgTrackingRef.current;

    if (busyNow) {
      if (!tr.wasBusy) {
        tr.wasBusy = true;
        tr.sessionId = activeSessionId;
        tr.sawAwayWhileBusy = isAwayFromChat();
      } else if (isAwayFromChat()) {
        tr.sawAwayWhileBusy = true;
      }

      if (tr.sawAwayWhileBusy) {
        const currentStep = toolSteps.length > 0 ? toolSteps[toolSteps.length - 1] : "";
        const phaseLabel =
          currentStep ||
          (isTyping && streamingText
            ? isSystemBn
              ? "উত্তর লিখছি…"
              : "Writing answer…"
            : gloryPhase === "reading"
            ? isSystemBn
              ? "পড়ছি…"
              : "Reading…"
            : gloryPhase === "acting"
            ? isSystemBn
              ? "কাজ করছি…"
              : "Working…"
            : gloryPhase === "writing"
            ? isSystemBn
              ? "লিখছি…"
              : "Writing…"
            : isSystemBn
            ? "ভাবছি…"
            : "Thinking…");

        setBackgroundStatus({
          active: true,
          running: true,
          doneReady: false,
          failed: false,
          statusText: phaseLabel,
          answerSessionId: tr.sessionId || activeSessionId,
          errorText: null,
        });
      }
      return;
    }

    if (tr.wasBusy) {
      const completedSessionId = tr.sessionId || activeSessionId;
      const wasAway = tr.sawAwayWhileBusy;
      tr.wasBusy = false;
      tr.sawAwayWhileBusy = false;

      if (wasAway) {
        const lastMsg = messages[messages.length - 1];
        const didFail = Boolean(
          error ||
            lastMsg?.intent === "FAILED_TO_SEND" ||
            lastMsg?.id?.startsWith("failed_") ||
            lastMsg?.id?.startsWith("err_")
        );

        if (didFail) {
          setBackgroundStatus({
            active: true,
            running: false,
            doneReady: false,
            failed: true,
            statusText: isSystemBn ? "উত্তর আনা যায়নি" : "Could not get answer",
            answerSessionId: completedSessionId,
            errorText:
              error ||
              (isSystemBn ? "আবার চেষ্টা করো।" : "Tap retry to try again."),
          });
        } else {
          setBackgroundStatus({
            active: true,
            running: false,
            doneReady: true,
            failed: false,
            statusText: isSystemBn ? "তোমার উত্তর তৈরি" : "Your answer is ready",
            answerSessionId: completedSessionId,
            errorText: null,
          });
        }
      }
    }
  }, [
    isThinking,
    isTyping,
    gloryPhase,
    toolSteps,
    streamingText,
    activeSessionId,
    messages,
    error,
    isSystemBn,
    isAwayFromChat,
  ]);

  const dismissBackgroundStatus = useCallback(() => {
    setBackgroundStatus({
      active: false,
      running: false,
      doneReady: false,
      failed: false,
      statusText: "",
      answerSessionId: null,
      errorText: null,
    });
  }, []);

  const openBackgroundAnswer = useCallback(() => {
    const targetSid = backgroundStatus.answerSessionId;
    dismissBackgroundStatus();
    openInFullGlory(targetSid);
  }, [backgroundStatus.answerSessionId, dismissBackgroundStatus, openInFullGlory]);

  const retryBackgroundRequest = useCallback(() => {
    const last = lastSubmitParamsRef.current;
    if (!last) {
      dismissBackgroundStatus();
      return;
    }
    dismissBackgroundStatus();
    void submitGloryMessage(last);
  }, [dismissBackgroundStatus, submitGloryMessage]);

  const value = useMemo<GloryRuntimeContextValue>(
    () => ({
      ownerId,
      systemLang,
      isSystemBn,
      canUseCamera,
      workspaceContext,
      gloryRepos,
      agent,
      isLimitExhausted,
      isGuestLimit,
      resetCountdownText,
      greetingText,
      greetingFallbackText,
      submitGloryMessage,
      openInFullGlory,
      notchCollapseHandlerRef,
      setNotchAiFocused,
      backgroundStatus,
      dismissBackgroundStatus,
      openBackgroundAnswer,
      retryBackgroundRequest,
    }),
    [
      ownerId,
      systemLang,
      isSystemBn,
      canUseCamera,
      workspaceContext,
      gloryRepos,
      agent,
      isLimitExhausted,
      isGuestLimit,
      resetCountdownText,
      greetingText,
      greetingFallbackText,
      submitGloryMessage,
      openInFullGlory,
      setNotchAiFocused,
      backgroundStatus,
      dismissBackgroundStatus,
      openBackgroundAnswer,
      retryBackgroundRequest,
    ]
  );

  return (
    <GloryRuntimeContext.Provider value={value}>{children}</GloryRuntimeContext.Provider>
  );
}

export function useGloryRuntime(): GloryRuntimeContextValue {
  const ctx = useContext(GloryRuntimeContext);
  if (!ctx) {
    throw new Error("useGloryRuntime must be used inside GloryRuntimeProvider");
  }
  return ctx;
}
