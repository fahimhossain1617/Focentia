"use client";

import { useCallback, useState, useEffect, useRef } from "react";
import { 
  sendAgentMessage, 
  getChatSessions, 
  getChatMessages, 
  deleteChatSession,
  clearAllChatSessions,
  getAITokenStatus,
  detectFastPathNavigation,
  generateSmartTitle,
  TokenStatus
} from "@/services/aiAgentService";
import type { 
  AIAgentLanguage, 
  AIAgentModel, 
  AgentMessage, 
  WorkspaceContext,
  OrbState,
  PrivacyMode,
  ActionStatus,
  ActionRequest
} from "@/types/aiAgent";
import { useAuth } from "@/context/AuthContext";
import { aiConsentService } from "@/services/aiConsentService";
import { connectivityService } from "@/services/connectivityService";
import { routeUserMessage, normalizeInput } from "@/lib/ai/router";
import { localDb } from "@/services/localDbService";
import { syncService } from "@/services/syncService";
import {
  buildLocalChatTitle,
  clearAllConversationFileRefs,
  clearAllConversationsLocal,
  deleteConversationLocal,
  isMessageRelatedToFile,
  isPlaceholderTitle,
  loadConversationFileRef,
  loadConversationsLocal,
  loadDeletedConversationIdsLocal,
  loadMessagesLocal,
  saveConversationFileRef,
  saveConversationLocal,
  saveMessageLocal,
  togglePinConversationLocal,
} from "@/lib/ai/gloryChatHistory";

import {
  extractLeakedButtonCalls,
  stripToolSyntaxFromText,
} from "@/lib/ai/formatCopyText";
import { dedupePlannerTaskItems } from "@/lib/ai/plannerDedupe";

function stripTitleTag(text: string, isStreaming: boolean): string {
  return stripToolSyntaxFromText(text, isStreaming);
}
import { fetchGloryQuota, streamGloryChatClient } from "@/services/gloryClient";
import type {
  GloryAttachmentInput,
  GloryErrorCode,
  GloryMode,
  GlorySourceLink,
  GloryStatusPhase,
  GloryToolResultInput,
  PdfJob,
} from "@/types/glory";
import {
  buildActionCardFromToolCall,
  executeGloryToolCall,
  toolCallNeedsConfirmation,
  type GloryRepositories,
  type GloryUndoRecord,
} from "@/lib/ai/gloryToolExecutor";

let memoryMessages: AgentMessage[] | null = null;
let memoryActiveSessionId: string | null = null;
let memoryGuestCount: number = 0;
let memoryUserId: string | null = null;

export function clearAIGlobals() {
  memoryMessages = null;
  memoryActiveSessionId = null;
  memoryGuestCount = 0;
  memoryUserId = null;
}

export interface ChatSession {
  id: string;
  title: string;
  titleSource?: "fallback" | "ai" | "user";
  isPinned?: boolean;
  pinnedAt?: string | null;
  created_at?: string;
  messageCount?: number;
  topicSummary?: string;
  updated_at: string;
}

function getSessionsCacheKey(userId?: string | null): string {
  return userId ? `focusforge_ai_sessions_${userId}` : "focusforge_guest_sessions_list";
}

function getActiveSessionCacheKey(userId?: string | null): string {
  return userId ? `focusforge_ai_active_session_${userId}` : "focusforge_guest_active_session";
}

function getMsgCacheKey(userId: string | null | undefined, sessionId: string): string {
  return userId ? `focusforge_ai_msg_${userId}_${sessionId}` : `focusforge_guest_msg_${sessionId}`;
}

function deriveAutoTitleFromMessages(
  msgs: Array<{ role: string; content?: string }>,
  latestUserText: string,
  isBn: boolean
): string {
  const candidates: string[] = [];
  for (const m of msgs) {
    if (m.role === "user" && typeof m.content === "string" && m.content.trim()) {
      candidates.push(m.content.trim());
    }
  }
  if (latestUserText.trim()) {
    candidates.push(latestUserText.trim());
  }
  for (const cand of candidates) {
    const built = buildLocalChatTitle(cand);
    if (built && !isPlaceholderTitle(built)) return built;
  }
  const firstMeaningful = candidates[0] || "";
  if (firstMeaningful) {
    const cleaned = firstMeaningful.normalize("NFC").replace(/\s+/g, " ").trim();
    if (cleaned.length > 0) {
      return cleaned.length <= 36 ? cleaned : `${cleaned.slice(0, 36).trim()}…`;
    }
  }
  return isBn ? "সংক্ষিপ্ত আলাপ" : "Quick chat";
}

export function useAIAgent(
  context: WorkspaceContext,
  initialLang: string = "bn",
  repos?: GloryRepositories
) {
  const { isGuest, user } = useAuth();
  const currentUserId = user?.id || null;

  // Reset in-memory cache if user changed
  if (memoryUserId !== currentUserId) {
    clearAIGlobals();
    if (memoryUserId !== null) clearAllConversationFileRefs();
    memoryUserId = currentUserId;
  }

  const [activeSessionId, setActiveSessionId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    if (memoryUserId === currentUserId && memoryActiveSessionId) return memoryActiveSessionId;
    try {
      const saved = sessionStorage.getItem(getActiveSessionCacheKey(currentUserId)) || localStorage.getItem(getActiveSessionCacheKey(currentUserId));
      if (saved) return saved;
    } catch {}
    return null;
  });

  const [messages, setMessages] = useState<AgentMessage[]>(() => {
    if (typeof window === "undefined") return [];
    if (memoryMessages && memoryUserId === currentUserId) return memoryMessages;
    try {
      const activeSess = sessionStorage.getItem(getActiveSessionCacheKey(currentUserId)) || localStorage.getItem(getActiveSessionCacheKey(currentUserId));
      if (activeSess) {
        const msgKey = getMsgCacheKey(currentUserId, activeSess);
        const savedMsgs = sessionStorage.getItem(msgKey) || localStorage.getItem(msgKey);
        if (savedMsgs) {
          const parsed = JSON.parse(savedMsgs);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed.map((m: any) => ({
              ...m,
              createdAt: new Date(m.createdAt || m.created_at || Date.now()),
              payload: m.payload || m.payload_json,
            }));
          }
        }
      }
    } catch {}
    return [];
  });

  const [guestCount, setGuestCount] = useState<number>(() => {
    if (typeof window === "undefined") return 0;
    return memoryGuestCount;
  });

  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const key = getSessionsCacheKey(currentUserId);
      const storedCache = localStorage.getItem(key) || (currentUserId ? null : (localStorage.getItem("focusforge_guest_sessions_list") || sessionStorage.getItem("focusforge_guest_sessions_list")));
      return storedCache ? JSON.parse(storedCache) : [];
    } catch {
      return [];
    }
  });

  const [tokenStatus, setTokenStatus] = useState<TokenStatus | null>(null);
  const [limitLeftPercent, setLimitLeftPercent] = useState<number>(100);
  const [maxPdfPages, setMaxPdfPages] = useState<number>(() => (isGuest ? 10 : 0));
  const [gloryPhase, setGloryPhase] = useState<GloryStatusPhase | null>(null);
  const [gloryErrorCode, setGloryErrorCode] = useState<GloryErrorCode | null>(null);
  const [thoughtSummary, setThoughtSummary] = useState<string>("");
  const [toolSteps, setToolSteps] = useState<string[]>([]);
  const [activeToolsCount, setActiveToolsCount] = useState<number>(0);
  const [completedToolsCount, setCompletedToolsCount] = useState<number>(0);
  const [activeToolKind, setActiveToolKind] = useState<'thinking' | 'reading' | 'adding' | 'notes' | 'blocker' | 'timer'>('thinking');
  const [requestStartedAt, setRequestStartedAt] = useState<number | null>(null);
  const [usedFeatures, setUsedFeatures] = useState<Array<"planner" | "notes" | "blocker">>([]);
  const [lastUndo, setLastUndo] = useState<GloryUndoRecord | null>(null);
  const [newlyDeliveredIds, setNewlyDeliveredIds] = useState<Record<string, boolean>>({});
  const [isThinking, setIsThinking] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [thoughtText, setThoughtText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const abortControllerRef = useRef<AbortController | null>(null);
  const typingIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const orbResetTimerRef = useRef<NodeJS.Timeout | null>(null);
  const partialStreamRef = useRef<{ text: string; sessionId: string | null }>({
    text: "",
    sessionId: null,
  });
  const pendingOfferRef = useRef<{ ownerId: string; sessionId: string; offerText: string } | null>(null);

  // Privacy & Improvement Modes: "improvement" (default) | "private"
  const [privacyMode, setPrivacyModeState] = useState<PrivacyMode>(() => {
    return aiConsentService.getEffectivePrivacyMode(currentUserId);
  });
  const [isConsentOpen, setIsConsentOpen] = useState<boolean>(false);
  const [isMemoryModalOpen, setIsMemoryModalOpen] = useState<boolean>(false);

  const isDisappearing = false;
  // Keep local on-device chat history enabled even when AI improvement consent is "private".
  const isPrivateMode = isDisappearing;

  const setPrivacyMode = useCallback((mode: PrivacyMode) => {
    setPrivacyModeState(mode);
    aiConsentService.setConsent(currentUserId, mode === "improvement" ? "granted" : "private");
  }, [currentUserId]);

  const togglePrivateMode = useCallback(() => {
    setPrivacyModeState((prev) => {
      const next: PrivacyMode = prev === "private" ? "improvement" : "private";
      aiConsentService.setConsent(currentUserId, next === "improvement" ? "granted" : "private");
      return next;
    });
  }, [currentUserId]);

  const toggleDisappearingMode = useCallback(() => {
    // No-op - disappearing mode removed per user request
  }, []);

  const stopGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      try {
        abortControllerRef.current.abort();
      } catch {}
      abortControllerRef.current = null;
    }
    if (typingIntervalRef.current) {
      clearInterval(typingIntervalRef.current);
      typingIntervalRef.current = null;
    }
    if (orbResetTimerRef.current) {
      clearTimeout(orbResetTimerRef.current);
      orbResetTimerRef.current = null;
    }
    const partial = stripTitleTag(partialStreamRef.current.text, true);
    const partialSessId = partialStreamRef.current.sessionId;
    partialStreamRef.current = { text: "", sessionId: null };
    if (partial && partialSessId && !isPrivateMode) {
      const partialMsg: AgentMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: partial,
        intent: "GREETING_OR_GENERAL",
        privacyMode,
        createdAt: new Date(),
      };
      setMessages((prev) => [...prev, partialMsg]);
      void saveMessageLocal({
        userId: currentUserId,
        conversationId: partialSessId,
        message: partialMsg,
        source: "gemini",
      });
    }
    setIsThinking(false);
    setIsTyping(false);
    setGloryPhase(null);
    setToolSteps([]);
    setActiveToolsCount(0);
    setCompletedToolsCount(0);
    setActiveToolKind("thinking");
    setRequestStartedAt(null);
    setStreamingText("");
    setThoughtText(null);
    setOrbState("idle");
  }, [currentUserId, isPrivateMode, privacyMode]);
  
  const loadedSessionRef = useRef<string | null>(activeSessionId);
  const activeSessionIdRef = useRef<string | null>(activeSessionId);
  const persistActiveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectRequestSeqRef = useRef<number>(0);
  const prevUserIdRef = useRef<string | null>(currentUserId);
  const activeOwnerRef = useRef<string | null>(currentUserId);
  activeSessionIdRef.current = activeSessionId;

  // Immediately abort any in-flight AI stream and clear state whenever account/guest changes
  useEffect(() => {
    if (activeOwnerRef.current !== currentUserId) {
      activeOwnerRef.current = currentUserId;
      if (abortControllerRef.current) {
        try {
          abortControllerRef.current.abort();
        } catch {}
        abortControllerRef.current = null;
      }
      if (typingIntervalRef.current) {
        clearInterval(typingIntervalRef.current);
        typingIntervalRef.current = null;
      }
      partialStreamRef.current = { text: "", sessionId: null };
      pendingOfferRef.current = null;
      activeSessionIdRef.current = null;
      loadedSessionRef.current = null;
      selectRequestSeqRef.current += 1;
      setMessages([]);
      setActiveSessionId(null);
      setStreamingText("");
      setThoughtText(null);
      setThoughtSummary("");
      setIsThinking(false);
      setIsTyping(false);
      setOrbState("idle");
      clearAIGlobals();
      memoryUserId = currentUserId;
    }
  }, [currentUserId]);

  // Persist current active messages & activeSessionId to memory / session safely scoped by user ID
  useEffect(() => {
    if (typeof window === "undefined") return;
    memoryMessages = messages;
    memoryActiveSessionId = activeSessionId;
    memoryGuestCount = guestCount;
    memoryUserId = currentUserId;

    if (persistActiveTimerRef.current) {
      clearTimeout(persistActiveTimerRef.current);
      persistActiveTimerRef.current = null;
    }

    persistActiveTimerRef.current = setTimeout(() => {
      persistActiveTimerRef.current = null;
      try {
        if (!isPrivateMode && activeSessionId) {
          sessionStorage.setItem(getActiveSessionCacheKey(currentUserId), activeSessionId);
          localStorage.setItem(getActiveSessionCacheKey(currentUserId), activeSessionId);
          if (messages.length > 0) {
            const msgKey = getMsgCacheKey(currentUserId, activeSessionId);
            const serialized = JSON.stringify(messages);
            sessionStorage.setItem(msgKey, serialized);
            localStorage.setItem(msgKey, serialized);
          }
        } else if (!activeSessionId) {
          // Explicitly clear active session cache in new chat mode
          const key = getActiveSessionCacheKey(currentUserId);
          localStorage.removeItem(key);
          sessionStorage.removeItem(key);
        }
      } catch {}
    }, 300);

    return () => {
      if (persistActiveTimerRef.current) {
        clearTimeout(persistActiveTimerRef.current);
        persistActiveTimerRef.current = null;
      }
    };
  }, [messages, activeSessionId, guestCount, isGuest, user, currentUserId, isPrivateMode]);

  // Refresh token status & real Glory quota percentage
  const refreshTokenStatus = useCallback(async (lang: string = initialLang) => {
    try {
      const [status, gloryQuota] = await Promise.all([
        getAITokenStatus(lang),
        fetchGloryQuota(lang === 'en' ? 'en' : 'bn'),
      ]);
      if (gloryQuota) {
        setLimitLeftPercent(gloryQuota.limitLeftPercent);
        if (typeof gloryQuota.maxPdfPages === "number") setMaxPdfPages(gloryQuota.maxPdfPages);
        setTokenStatus({
          total: gloryQuota.isGuest ? 10000 : 0,
          used: 0,
          remaining: gloryQuota.isExhausted ? 0 : 1,
          resetAt: gloryQuota.resetAtIso,
          isExhausted: gloryQuota.isExhausted,
        });
      } else {
        setTokenStatus(status);
      }
    } catch (err) {
      console.warn("Could not refresh token status:", err);
    }
  }, [initialLang]);

  // Load sessions and token status on mount / user change
  useEffect(() => {
    let isCancelled = false;

    const fetchInitialData = async () => {
      try {
        // Reset state whenever user switches (guest -> user, user -> guest, or userA -> userB)
        if (prevUserIdRef.current !== currentUserId) {
          prevUserIdRef.current = currentUserId;
          setMessages([]);
          setActiveSessionId(null);
          loadedSessionRef.current = null;
          clearAIGlobals();
          memoryUserId = currentUserId;
        }

        const isGuestSession = isGuest || !currentUserId;
        const [localConvs, deletedIds, sessionsData, tokensData, gloryQuota] = await Promise.all([
          loadConversationsLocal(currentUserId),
          loadDeletedConversationIdsLocal(currentUserId),
          isGuestSession
            ? Promise.resolve([])
            : getChatSessions().catch((err) => {
                console.warn("[useAIAgent] Server sessions fetch failed:", err);
                return [];
              }),
          getAITokenStatus(initialLang),
          fetchGloryQuota(initialLang === 'en' ? 'en' : 'bn'),
        ]);

        if (isCancelled) return;
        if (gloryQuota) {
          setLimitLeftPercent(gloryQuota.limitLeftPercent);
          if (typeof gloryQuota.maxPdfPages === "number") setMaxPdfPages(gloryQuota.maxPdfPages);
          setTokenStatus({
            total: gloryQuota.isGuest ? 10000 : 0,
            used: 0,
            remaining: gloryQuota.isExhausted ? 0 : 1,
            resetAt: gloryQuota.resetAtIso,
            isExhausted: gloryQuota.isExhausted,
          });
        }

        // Merge Dexie local-first conversations with any legacy server sessions (newest first), excluding tombstones
        const mergedMap = new Map<string, ChatSession>();
        for (const s of [...(Array.isArray(sessionsData) ? sessionsData : []), ...localConvs]) {
          if (!s?.id || deletedIds.has(String(s.id))) continue;
          const prev = mergedMap.get(s.id);
          if (!prev || new Date(s.updated_at || 0).getTime() >= new Date(prev.updated_at || 0).getTime()) {
            mergedMap.set(s.id, {
              id: s.id,
              title: s.title || "New Chat",
              titleSource: (s as any).titleSource || prev?.titleSource,
              isPinned: Boolean((s as any).isPinned ?? prev?.isPinned),
              pinnedAt: (s as any).pinnedAt ?? prev?.pinnedAt ?? null,
              created_at: (s as any).created_at ?? prev?.created_at,
              messageCount: typeof (s as any).messageCount === "number" ? (s as any).messageCount : prev?.messageCount,
              topicSummary: (s as any).topicSummary ?? prev?.topicSummary,
              updated_at: s.updated_at || new Date().toISOString(),
            });
          }
        }
        const resolvedSessions = Array.from(mergedMap.values()).sort((a, b) => {
          if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
            return a.isPinned ? -1 : 1;
          }
          return new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime();
        });

        // Backfill any session that has messages while still holding a placeholder "New Chat" title
        const sessionsWithTitles = await Promise.all(
          resolvedSessions.map(async (s) => {
            if (!isPlaceholderTitle(s.title)) return s;
            try {
              const msgs = await loadMessagesLocal(currentUserId, s.id);
              if (msgs.length === 0) return s;
              const derived = deriveAutoTitleFromMessages(
                msgs,
                "",
                initialLang === "bn"
              );
              if (!derived || isPlaceholderTitle(derived)) return s;
              void saveConversationLocal({
                userId: currentUserId,
                conversationId: s.id,
                title: derived,
                titleSource: "fallback",
                updatedAt: s.updated_at,
              });
              return { ...s, title: derived, titleSource: "fallback" as const };
            } catch {
              return s;
            }
          })
        );

        if (isCancelled) return;
        if (sessionsWithTitles.length > 0) {
          setSessions(sessionsWithTitles);
          if (typeof window !== "undefined") {
            try {
              localStorage.setItem(getSessionsCacheKey(currentUserId), JSON.stringify(sessionsWithTitles));
            } catch {}
          }
        } else {
          setSessions([]);
        }

        // Sessions list is populated for history menu.
        // Never auto-load resolvedSessions[0] fallback — Glory AI starts with a clean new chat
        // unless an existing session is STILL active (read from live ref, never stale closure).
        const liveActiveId = activeSessionIdRef.current;
        if (!isCancelled && liveActiveId && liveActiveId !== loadedSessionRef.current) {
          selectSession(liveActiveId);
        }

        if (tokensData && !isCancelled) {
          setTokenStatus(tokensData);
        }
      } catch (err) {
        console.error("Failed to load initial AI agent data", err);
      }
    };

    fetchInitialData();

    const unsubPull = syncService.onPull(() => {
      if (isCancelled || isGuest || !currentUserId) return;
      void Promise.all([
        loadConversationsLocal(currentUserId),
        loadDeletedConversationIdsLocal(currentUserId),
      ]).then(([convs, deletedIds]) => {
        if (isCancelled) return;
        const mapped = convs
          .filter((c) => !deletedIds.has(String(c.id)))
          .map((c) => ({
            id: c.id,
            title: c.title,
            titleSource: c.titleSource,
            isPinned: Boolean(c.isPinned),
            pinnedAt: c.pinnedAt ?? null,
            created_at: c.created_at,
            messageCount: c.messageCount,
            topicSummary: c.topicSummary,
            updated_at: c.updated_at,
          }));
        setSessions(mapped);
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(getSessionsCacheKey(currentUserId), JSON.stringify(mapped));
            const liveIds = new Set(mapped.map((m) => m.id));
            const prefix = currentUserId ? `focusforge_ai_msg_${currentUserId}_` : "focusforge_guest_msg_";
            Object.keys(localStorage).forEach((k) => {
              if (k.startsWith(prefix)) {
                const sid = k.slice(prefix.length);
                if (!liveIds.has(sid)) {
                  localStorage.removeItem(k);
                }
              }
            });
          } catch {}
        }
        const liveActiveId = activeSessionIdRef.current;
        if (liveActiveId && !mapped.some((m) => m.id === liveActiveId)) {
          createNewSession();
        }
      });
    });

    return () => {
      isCancelled = true;
      unsubPull();
    };
  }, [initialLang, currentUserId]);

  const createNewSession = useCallback(() => {
    // 1. Detach UI from any in-flight stream (do NOT abort it so the old answer finishes saving to the old chat only)
    if (persistActiveTimerRef.current) {
      clearTimeout(persistActiveTimerRef.current);
      persistActiveTimerRef.current = null;
    }
    if (typingIntervalRef.current) {
      clearInterval(typingIntervalRef.current);
      typingIntervalRef.current = null;
    }
    if (orbResetTimerRef.current) {
      clearTimeout(orbResetTimerRef.current);
      orbResetTimerRef.current = null;
    }
    setIsThinking(false);
    setIsTyping(false);
    setGloryPhase(null);
    setToolSteps([]);
    setActiveToolsCount(0);
    setCompletedToolsCount(0);
    setActiveToolKind("thinking");
    setRequestStartedAt(null);
    setUsedFeatures([]);
    setStreamingText("");
    setThoughtText(null);
    setThoughtSummary("");
    setOrbState("idle");

    // 2. Clear state synchronously for a brand new conversation
    selectRequestSeqRef.current += 1;
    activeSessionIdRef.current = null;
    loadedSessionRef.current = null;
    setActiveSessionId(null);
    setMessages([]);
    setNewlyDeliveredIds({});
    setGuestCount(0);
    setError(null);
    memoryMessages = [];
    memoryActiveSessionId = null;
    memoryGuestCount = 0;

    // 3. Clear stored active session pointer immediately so it never reverts
    if (typeof window !== "undefined") {
      try {
        const key = getActiveSessionCacheKey(currentUserId);
        localStorage.removeItem(key);
        sessionStorage.removeItem(key);
      } catch {}
    }
  }, [currentUserId]);

  const selectSession = useCallback(async (sessionId: string) => {
    if (!sessionId) return;
    const reqSeq = ++selectRequestSeqRef.current;
    setError(null);
    setNewlyDeliveredIds({});
    activeSessionIdRef.current = sessionId;
    loadedSessionRef.current = sessionId;
    setActiveSessionId(sessionId);
    memoryActiveSessionId = sessionId;

    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(getActiveSessionCacheKey(currentUserId), sessionId);
      } catch {}
    }

    // 1. Try instant load from user-scoped storage cache
    let foundInCache = false;
    if (typeof window !== "undefined") {
      try {
        const msgKey = getMsgCacheKey(currentUserId, sessionId);
        const savedMsgs = localStorage.getItem(msgKey) || sessionStorage.getItem(msgKey);
        
        if (savedMsgs) {
          const parsed = JSON.parse(savedMsgs);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const loaded = parsed.map((m: any) => ({
              ...m,
              createdAt: new Date(m.createdAt || m.created_at || Date.now()),
              payload: m.payload || m.payload_json
            }));
            setMessages(loaded);
            memoryMessages = loaded;
            foundInCache = true;
          }
        }
      } catch {}
    }

    if (!foundInCache) {
      setMessages([]);
      memoryMessages = [];
      setIsThinking(true);
    }

    // 2. Load from Dexie local-first E2EE store (and legacy server messages only when authenticated)
    try {
      const isGuestSession = isGuest || !currentUserId;
      const [localMsgs, serverData] = await Promise.all([
        loadMessagesLocal(currentUserId, sessionId),
        isGuestSession ? Promise.resolve([]) : getChatMessages(sessionId).catch(() => []),
      ]);
      // Bail if user pressed New Chat or switched to another session while loading
      if (selectRequestSeqRef.current !== reqSeq || activeSessionIdRef.current !== sessionId) {
        return;
      }
      const data = localMsgs.length > 0 ? localMsgs : serverData;
      if (Array.isArray(data) && data.length > 0) {
        const normalized = data.map((m: any) => ({
          ...m,
          createdAt: new Date(m.created_at || m.createdAt || Date.now()),
          payload: m.payload || m.payload_json,
        }));

        memoryMessages = normalized;
        setMessages(normalized);

        if (typeof window !== "undefined") {
          try {
            const msgKey = getMsgCacheKey(currentUserId, sessionId);
            localStorage.setItem(msgKey, JSON.stringify(normalized));
            if (isGuest || !user) {
              sessionStorage.setItem(msgKey, JSON.stringify(normalized));
            }
          } catch {}
        }
      } else if (!foundInCache) {
        memoryMessages = [];
        setMessages([]);
      }
    } catch (err) {
      console.error("Failed to load messages", err);
      if (selectRequestSeqRef.current === reqSeq && activeSessionIdRef.current === sessionId && !foundInCache && messages.length === 0) {
        setError("Failed to load conversation history.");
      }
    } finally {
      if (selectRequestSeqRef.current === reqSeq && activeSessionIdRef.current === sessionId) {
        setIsThinking(false);
      }
    }
  }, [isGuest, user, currentUserId, messages.length]);

  const togglePinSession = useCallback(async (sessionId: string) => {
    if (!sessionId) return;
    let nextPinned = true;
    setSessions((prev) => {
      const target = prev.find((s) => s.id === sessionId);
      nextPinned = !Boolean(target?.isPinned);
      const nowIso = new Date().toISOString();
      const updated = prev
        .map((s) =>
          s.id === sessionId
            ? { ...s, isPinned: nextPinned, pinnedAt: nextPinned ? nowIso : null }
            : s
        )
        .sort((a, b) => {
          if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
            return a.isPinned ? -1 : 1;
          }
          return new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime();
        });
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(getSessionsCacheKey(currentUserId), JSON.stringify(updated));
        } catch {}
      }
      return updated;
    });
    try {
      await togglePinConversationLocal(currentUserId, sessionId, nextPinned);
    } catch (err) {
      console.warn("Failed to toggle pin session:", err);
    }
  }, [currentUserId]);

  const removeSession = useCallback(async (sessionId: string) => {
    if (!sessionId) return;

    // 1. Immediately update UI state (optimistic)
    setSessions((prev) => {
      const updated = prev.filter((s) => s.id !== sessionId);
      if (typeof window !== "undefined") {
        try {
          const key = getSessionsCacheKey(currentUserId);
          localStorage.setItem(key, JSON.stringify(updated));
        } catch {}
      }
      return updated;
    });

    if (activeSessionId === sessionId) {
      createNewSession();
    }

    // 2. Clean browser storage
    if (typeof window !== "undefined") {
      try {
        const msgKey = getMsgCacheKey(currentUserId, sessionId);
        sessionStorage.removeItem(msgKey);
        localStorage.removeItem(msgKey);
      } catch {}
    }

    // 3. Delete from Dexie (with E2EE sync) + legacy backend only when authenticated
    try {
      const tasks: Promise<unknown>[] = [deleteConversationLocal(currentUserId, sessionId)];
      if (!isGuest && currentUserId) {
        tasks.push(deleteChatSession(sessionId).catch(() => {}));
      }
      await Promise.all(tasks);
    } catch (err) {
      console.warn("Failed to delete session:", err);
    }
  }, [activeSessionId, createNewSession, currentUserId, isGuest]);

  const clearAllSessions = useCallback(async () => {
    // 1. Immediately clear UI
    setSessions([]);
    createNewSession();

    // 2. Clear browser storage for this user
    if (typeof window !== "undefined") {
      try {
        const key = getSessionsCacheKey(currentUserId);
        localStorage.removeItem(key);
        sessionStorage.removeItem(key);

        const prefix = currentUserId ? `focusforge_ai_msg_${currentUserId}_` : "focusforge_guest_msg_";
        Object.keys(localStorage).forEach((k) => {
          if (k.startsWith(prefix)) {
            localStorage.removeItem(k);
          }
        });
        Object.keys(sessionStorage).forEach((k) => {
          if (k.startsWith(prefix)) {
            sessionStorage.removeItem(k);
          }
        });
      } catch {}
    }

    // 3. Clear from Dexie (with E2EE sync) + legacy backend only when authenticated
    try {
      const tasks: Promise<unknown>[] = [clearAllConversationsLocal(currentUserId)];
      if (!isGuest && currentUserId) {
        tasks.push(clearAllChatSessions().catch(() => {}));
      }
      await Promise.all(tasks);
    } catch (err) {
      console.warn("Failed to clear all sessions:", err);
    }
  }, [createNewSession, currentUserId, isGuest]);

  const send = useCallback(async (
    content: string, 
    language: AIAgentLanguage = "auto",
    model: AIAgentModel | GloryMode = "default",
    attachments?: GloryAttachmentInput[],
    options?: {
      forceDifferentVariant?: boolean;
      appContext?: any;
      mode?: GloryMode;
      youtubeUrl?: string;
    assistantName?: "Glory" | "Figi";
      attachmentBlobRefs?: Record<string, string>;
      attachmentThumbnails?: Record<string, string>;
      voiceChatMode?: boolean;
      notchMode?: boolean;
      sessionId?: string;
      clientMessageId?: string;
      signal?: AbortSignal;
      deferCommit?: boolean;
    }
  ) => {
    const extSignal = options?.signal;
    if (extSignal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    if (!content.trim() && (!attachments || attachments.length === 0)) { 
      setError(language === "bn" ? "প্রথমে তোমার প্রশ্ন বা টাস্ক লেখো।" : "Tell Focentia what you need help with first."); 
      return; 
    }
    setError(null); 

    const resolvedMode: GloryMode =
      options?.voiceChatMode
        ? "default"
        : options?.mode === "max" || model === "max"
          ? "max"
          : "default";
    const norm = normalizeInput(content);
    // User writes in English -> AI replies in English; User writes in Bengali or Banglish -> AI replies in Bengali
    const langParam: AIAgentLanguage = norm.detectedLang === "bn" ? "bn" : "en";
    const isBn = langParam === "bn";
    const isGuestUser = isGuest || !user;

    const attachmentMetadata =
      Array.isArray(attachments) && attachments.length > 0
        ? attachments.map((a) => ({
            ...(a.id ? { id: a.id } : {}),
            kind: a.kind,
            name: a.name || a.mimeType,
            mimeType: a.mimeType,
            ...(typeof a.sizeBytes === "number" ? { sizeBytes: a.sizeBytes } : {}),
            ...(typeof a.pageCount === "number" ? { pageCount: a.pageCount } : {}),
            ...(a.youtubeUrl ? { youtubeUrl: a.youtubeUrl } : {}),
            ...(a.id && options?.attachmentBlobRefs?.[a.id]
              ? { blobRef: options.attachmentBlobRefs[a.id] }
              : {}),
            ...(a.kind === "text" && a.textContent ? { textContent: a.textContent } : {}),
            ...(a.id && options?.attachmentThumbnails?.[a.id]
              ? { thumbnailUrl: options.attachmentThumbnails[a.id] }
              : a.kind === "image" && a.inlineBase64
              ? { thumbnailUrl: `data:${a.mimeType};base64,${a.inlineBase64}` }
              : {}),
          }))
        : undefined;

    const resolvedClientMsgId = options?.clientMessageId || crypto.randomUUID();
    const userMsg: AgentMessage = { 
      id: resolvedClientMsgId, 
      role: "user", 
      content: content.trim(), 
      ...(attachmentMetadata ? { payload: { attachmentMetadata } } : {}),
      createdAt: new Date() 
    };

    // 0. Instantly append user message to chat UI unless already present (retry) or deferred
    if (!options?.deferCommit) {
      setMessages((items) =>
        items.some((m) => m.id === userMsg.id) ? items : [...items, userMsg]
      );
    }
    setIsThinking(true);
    setOrbState("attentive");
    setThoughtText(isBn ? "ভাবছি…" : "Thinking…");

    // Ensure activeSessionId is a stable, standard UUID so conversations are cleanly persisted without duplicate sessions
    const explicitUuid = Boolean(options?.sessionId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.sessionId));
    const isCurrentUuid = Boolean(activeSessionId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(activeSessionId));
    const currentSessionId = explicitUuid
      ? (options!.sessionId as string)
      : isCurrentUuid
        ? (activeSessionId as string)
        : crypto.randomUUID();
    const isViewingThisSession = () =>
      activeOwnerRef.current === currentUserId && activeSessionIdRef.current === currentSessionId;
    const nowIso = new Date().toISOString();
    const existingSess = sessions.find((s) => s.id === currentSessionId);
    const localTitle = buildLocalChatTitle(content);
    const fallbackTitle = deriveAutoTitleFromMessages(messages, content, isBn);
    const isUserTitle = existingSess?.titleSource === "user";
    const hasAiTitle = existingSess?.titleSource === "ai" && !isPlaceholderTitle(existingSess?.title);
    const canUpgradeFallback =
      existingSess?.titleSource === "fallback" && Boolean(localTitle) && !isPlaceholderTitle(localTitle);
    const nextTitle =
      isUserTitle || hasAiTitle
        ? existingSess!.title
        : !existingSess || isPlaceholderTitle(existingSess.title) || canUpgradeFallback
        ? localTitle || (!isPlaceholderTitle(existingSess?.title) ? existingSess?.title : "") || fallbackTitle
        : existingSess.title;
    const nextTitleSource: "fallback" | "ai" | "user" =
      isUserTitle ? "user" : hasAiTitle ? "ai" : "fallback";
    const needsTitle = !isUserTitle && !hasAiTitle;

    if (!activeSessionId || !isCurrentUuid) {
      activeSessionIdRef.current = currentSessionId;
      loadedSessionRef.current = currentSessionId;
      setActiveSessionId(currentSessionId);
      memoryActiveSessionId = currentSessionId;
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(getActiveSessionCacheKey(currentUserId), currentSessionId);
        } catch {}
      }
    }

    const persistConversationSafe = async (titleToSave: string, titleSourceToSave: "fallback" | "ai" | "user", updatedAtIso: string) => {
      if (isPrivateMode) return;
      try {
        await saveConversationLocal({
          userId: currentUserId,
          conversationId: currentSessionId,
          title: titleToSave,
          titleSource: titleSourceToSave,
          createdAt: existingSess ? undefined : nowIso,
          updatedAt: updatedAtIso,
        });
      } catch (saveErr) {
        console.error("[useAIAgent] Failed to save conversation locally:", saveErr);
        setError(isBn ? "চ্যাট হিস্ট্রি সেভ করা যায়নি। আবার চেষ্টা করো।" : "Failed to save chat history locally.");
      }
    };

    const persistMessageSafe = async (msgToSave: AgentMessage, source?: "local" | "gemini") => {
      if (isPrivateMode) return;
      try {
        await saveMessageLocal({
          userId: currentUserId,
          conversationId: currentSessionId,
          message: msgToSave,
          attachments: msgToSave.id === userMsg.id ? attachments : undefined,
          source,
        });
      } catch (saveErr) {
        console.error("[useAIAgent] Failed to save message locally:", saveErr);
        setError(isBn ? "মেসেজ সেভ করা যায়নি।" : "Failed to save message locally.");
      }
    };

    if (!isPrivateMode && !options?.deferCommit) {
      const updatedSess: ChatSession = {
        id: currentSessionId,
        title: nextTitle,
        titleSource: nextTitleSource,
        isPinned: Boolean(existingSess?.isPinned),
        pinnedAt: existingSess?.pinnedAt ?? null,
        created_at: existingSess?.created_at || nowIso,
        messageCount: messages.length + 1,
        updated_at: nowIso,
      };
      setSessions((prev) => {
        const updated = [updatedSess, ...prev.filter((s) => s.id !== currentSessionId)].sort((a, b) => {
          if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
            return a.isPinned ? -1 : 1;
          }
          return new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime();
        });
        if (typeof window !== "undefined") {
          try {
            const key = getSessionsCacheKey(currentUserId);
            localStorage.setItem(key, JSON.stringify(updated));
            if (!currentUserId) {
              localStorage.setItem("focusforge_guest_sessions_list", JSON.stringify(updated));
            }
          } catch {}
        }
        return updated;
      });
      void persistConversationSafe(nextTitle, nextTitleSource, nowIso);
      void persistMessageSafe(userMsg, "local");
    }

    // 1. Run Local Router FIRST (works offline & even when daily quota is used up)
    const userName = user?.displayName || user?.fullName || '';
    const recentMsgs = options?.voiceChatMode ? messages.slice(-3) : messages.slice(-6);
    const history = recentMsgs.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.role === 'assistant'
        ? (m.content || '').slice(0, options?.voiceChatMode ? 800 : 1600)
        : (m.content || '').slice(0, options?.voiceChatMode ? 600 : 1200),
    }));
    const olderMsgs = !options?.voiceChatMode && messages.length > 6 ? messages.slice(0, -6).slice(-6) : [];
    const rollingSummary = olderMsgs.length > 0
      ? olderMsgs
          .map((m) => `${m.role === 'user' ? 'U' : 'A'}: ${(m.content || '').replace(/\s+/g, ' ').slice(0, 90)}`)
          .join(' | ')
          .slice(0, 550)
      : undefined;

    const ownerKey = currentUserId || 'guest';
    const lastAssistantText = [...messages].reverse().find((m) => m.role === 'assistant')?.content || '';
    const inferredOffer =
      pendingOfferRef.current &&
      pendingOfferRef.current.ownerId === ownerKey &&
      pendingOfferRef.current.sessionId === currentSessionId
        ? pendingOfferRef.current.offerText
        : /(?:\b(?:want\s+me\s+to|would\s+you\s+like\s+me\s+to|should\s+i|say\s+yes|shall\s+i)\b|চাইলে\s+আমি|নোটসে\s+(?:সেভ|লিখে)|সেভ\s+করে\s+দে|যোগ\s+করে\s+দে|লিখে\s+দেবো)/i.test(
            lastAssistantText
          )
        ? lastAssistantText.slice(-360)
        : undefined;

    const normLatest = normalizeInput(content);
    const hasAlphabeticOrBn = /[a-zA-Z\u0980-\u09FF]/.test(content || '');
    const resolvedMsgLang: "bn" | "en" = hasAlphabeticOrBn
      ? normLatest.detectedLang
      : langParam === "en"
      ? "en"
      : "bn";
    const isTurnBn = resolvedMsgLang === "bn";

    const localResolution = await routeUserMessage(content, context, history, Boolean(user?.id), userName, {
      hasAttachments: Boolean(attachments && attachments.length > 0),
      hasPendingOffer: Boolean(inferredOffer),
      forceDifferentVariant: options?.forceDifferentVariant,
      appContext: {
        ...(options?.appContext || {}),
        limitLeftPercent,
        lang: resolvedMsgLang,
      },
    });

    // 2. OFFLINE GUARD (Only blocks Gemini calls; local instant replies & commands work offline!)
    if (localResolution.shouldCallGemini && !connectivityService.isOnline()) {
      const offlineMsg: AgentMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: isBn
          ? "তুমি এখন অনলাইনে নেই, বর্তমানে অফলাইনে আছো। অফলাইনে থাকায় এই মুহূর্তে আমি তোমাকে কোনো সাহায্য করতে বা উত্তর দিতে পারছি না। অনুগ্রহ করে ইন্টারনেট সংযোগ চালু করো, আমি সবসময় তোমার পাশে আছি!"
          : "You are not online right now, you are currently offline. Because you are offline, I cannot assist or answer at this moment. Please connect to the internet, I'll be right here to help you!",
        intent: "GREETING_OR_GENERAL",
        actions: [],
        emotion: "supportive",
        privacyMode,
        createdAt: new Date()
      };
      if (!options?.deferCommit) {
        setMessages((items) => {
          const nextList = [...items, offlineMsg];
          if (!isPrivateMode && currentSessionId) {
            try {
              const msgKey = getMsgCacheKey(currentUserId, currentSessionId);
              localStorage.setItem(msgKey, JSON.stringify(nextList));
              if (!currentUserId) sessionStorage.setItem(msgKey, JSON.stringify(nextList));
            } catch {}
          }
          return nextList;
        });
        void persistMessageSafe(offlineMsg, "local");
        void persistConversationSafe(nextTitle, nextTitleSource, new Date().toISOString());
      }
      setIsThinking(false);
      setIsTyping(false);
      setStreamingText("");
      setThoughtText(null);
      setOrbState("supportive");
      setTimeout(() => setOrbState("idle"), 4000);
      return offlineMsg;
    }

    // 2. INSTANT LOCAL-FIRST PATH (0 tokens; deliver immediately without artificial animation delays)
    if (!localResolution.shouldCallGemini) {
      const localAiMessage: AgentMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: localResolution.message,
        intent: localResolution.intent as any,
        actions: localResolution.actions || [],
        roadmap: localResolution.roadmap || null,
        emotion: localResolution.orbEmotion || "idle",
        payload: { source: "local" },
        privacyMode,
        createdAt: new Date()
      };

      setIsThinking(false);
      setIsTyping(false);
      setGloryPhase(null);
      setStreamingText("");
      setThoughtText(null);
      setNewlyDeliveredIds((prev) => ({ ...prev, [localAiMessage.id]: true }));

      // Step C: Deliver assistant response into conversation and persist immediately (unless deferred)
      if (!options?.deferCommit) {
        setMessages((items) => {
          const nextList = [...items, localAiMessage];
          if (!isPrivateMode && currentSessionId) {
            try {
              const msgKey = getMsgCacheKey(currentUserId, currentSessionId);
              localStorage.setItem(msgKey, JSON.stringify(nextList));
              localStorage.setItem(getActiveSessionCacheKey(currentUserId), currentSessionId);
              if (!currentUserId) {
                sessionStorage.setItem(msgKey, JSON.stringify(nextList));
              }
              void persistMessageSafe(localAiMessage, "local");
              void persistConversationSafe(nextTitle, nextTitleSource, new Date().toISOString());
            } catch {}
          }
          return nextList;
        });
      }

      // Step D: Expressive response emotion on Glory face
      const emo = localAiMessage.emotion;
      let nextOrbState: OrbState = "idle";
      if (emo === "laughing" || emo === "playful") nextOrbState = "laughing";
      else if (emo === "empathetic" || emo === "supportive" || emo === "caring") nextOrbState = "empathetic";
      else if (emo === "encouraging") nextOrbState = "encouraging";
      else if (emo === "proud" || emo === "celebrating" || emo === "celebratory") nextOrbState = "proud";
      else if (emo === "happy") nextOrbState = "happy";
      else if (emo === "focused") nextOrbState = "focused";
      else nextOrbState = "idle";

      setOrbState(nextOrbState);
      if (nextOrbState !== "idle") {
        setTimeout(() => setOrbState("idle"), 3200);
      }
      return localAiMessage;
    }

    // 3. REAL STREAMING GEMINI QUERY (/api/glory/chat, up to 6 tool rounds)
    setIsThinking(true);
    setIsTyping(false);
    setGloryPhase("thinking");
    setGloryErrorCode(null);
    setToolSteps([]);
    setActiveToolsCount(0);
    setCompletedToolsCount(0);
    setActiveToolKind("thinking");
    setUsedFeatures([]);
    setRequestStartedAt(Date.now());
    setStreamingText("");
    setThoughtSummary("");
    setThoughtText(langParam === "bn" ? "ভাবছি…" : "Thinking…");
    setOrbState("thinking");

    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    const onExternalAbort = () => {
      try {
        abortController.abort();
      } catch {}
    };
    if (extSignal) {
      extSignal.addEventListener("abort", onExternalAbort, { once: true });
    }

    const deviceDate = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Dhaka";

    let streamedText = "";
    let streamedThoughts = "";
    let streamedSources: GlorySourceLink[] = [];
    const streamedPdfOffers: PdfJob[] = [];
    let streamOfferDefault = false;
    let streamGroundingStatus: "ok" | "unavailable" | undefined = undefined;
    let streamErrorCode: GloryErrorCode | null = null;
    let streamErrorMsg: string | null = null;
    const collectedActions: ActionRequest[] = [];
    let blockerPickerPayload: { suggestedApps?: string[]; defaultMode?: "always" | "schedule" | "focus" } | null = null;
    const turnFeatures = new Set<"planner" | "notes" | "blocker">();
    let anyWriteFailed = false;
    let anyWriteSucceeded = false;
    let lastFailedMessage = "";
    let lastSuccessSummary = "";

    // Persist or reuse Gemini Files API URI for PDF/audio follow-up questions (never resend base64)
    let effectiveAttachments: GloryAttachmentInput[] | undefined =
      attachments && attachments.length > 0 ? attachments : undefined;
    if (effectiveAttachments) {
      const fileWithUri = effectiveAttachments.find(
        (a) =>
          Boolean(a.fileUri) &&
          (a.kind === "pdf" || a.kind === "image" || a.kind === "drive" || a.kind === "audio")
      );
      if (fileWithUri?.fileUri && currentSessionId) {
        saveConversationFileRef(currentUserId, currentSessionId, {
          kind: fileWithUri.kind as "pdf" | "image" | "drive" | "audio",
          fileUri: fileWithUri.fileUri,
          mimeType: fileWithUri.mimeType,
          name: fileWithUri.name,
          pageCount: fileWithUri.pageCount,
          expiresAt: fileWithUri.expiresAt || Date.now() + 47 * 60 * 60 * 1000,
        });
      }
    } else if (currentSessionId && isMessageRelatedToFile(content)) {
      const storedFile = loadConversationFileRef(currentUserId, currentSessionId);
      if (storedFile) {
        if (!storedFile.fileUri || Date.now() >= storedFile.expiresAt) {
          const expiredMsg: AgentMessage = {
            id: `msg_file_expired_${Date.now()}`,
            role: "assistant",
            content: isTurnBn
              ? "আগের PDF ফাইলটির মেয়াদ শেষ হয়ে গেছে বা আর পাওয়া যাচ্ছে না। অনুগ্রহ করে ফাইলটি আবার অ্যাটাচ করো।"
              : "The previous PDF file has expired or is no longer available. Please attach it again.",
            createdAt: new Date(),
          };
          setIsThinking(false);
          setIsTyping(false);
          setOrbState("idle");
          setThoughtText(null);
          setMessages((prev) => [...prev, expiredMsg]);
          return expiredMsg;
        }
        effectiveAttachments = [
          {
            kind: storedFile.kind,
            mimeType: storedFile.mimeType,
            name: storedFile.name,
            fileUri: storedFile.fileUri,
            pageCount: storedFile.pageCount,
          },
        ];
      }
    }

    const formatToolStepLabel = (toolName: string): string => {
      if (toolName.startsWith("planner_")) return isTurnBn ? "প্ল্যানার চেক করছি" : "Checking your planner";
      if (toolName.startsWith("notes_")) return isTurnBn ? "নোটস গুছিয়ে নিচ্ছি" : "Organizing notes";
      if (toolName.startsWith("timelog_")) return isTurnBn ? "টাইম লগ দেখছি" : "Updating time log";
      if (toolName.startsWith("focus_")) return isTurnBn ? "ফোকাস টাইমার" : "Focus timer";
      if (toolName.startsWith("blocker_")) return isTurnBn ? "অ্যাপ ব্লকার" : "App blocker";
      if (toolName.startsWith("mind_")) return isTurnBn ? "মাইন্ড স্পেস" : "Mind Space";
      if (toolName.startsWith("learning_")) return isTurnBn ? "লার্নিং রোডম্যাপ" : "Learning roadmap";
      return toolName;
    };

    try {
      const turnOwnerId = currentUserId;
      const tAiReqSent = typeof performance !== "undefined" ? performance.now() : Date.now();
      let tFirstTokenLogged: number | null = null;
      let tLastTokenLogged: number | null = null;
      let round = 1;
      let pendingToolResults: GloryToolResultInput[] | undefined = undefined;
      let pendingModelParts: unknown[] | undefined = undefined;

      while (round <= 6 && !abortController.signal.aborted && activeOwnerRef.current === turnOwnerId) {
        const roundToolCalls: Array<{ id: string; name: string; args: Record<string, any> }> = [];
        let roundModelParts: unknown[] | undefined = undefined;

        await streamGloryChatClient(
          {
            message: content,
            history: history.map((h) => ({
              id: h.id,
              role: h.role === "assistant" ? "assistant" : "user",
              content: h.content,
            })),
            ...(rollingSummary ? { summary: rollingSummary } : {}),
            ...(inferredOffer ? { pendingOffer: inferredOffer } : {}),
            deviceDate,
            timeZone,
            lang: resolvedMsgLang,
            mode: resolvedMode,
            round,
            needsTitle,
            ...(options?.voiceChatMode ? { voiceChatMode: true } : {}),
            ...(options?.notchMode ? { notchMode: true } : {}),
            ...(options?.youtubeUrl ? { youtubeUrl: options.youtubeUrl } : {}),
            ...(options?.assistantName ? { assistantName: options.assistantName } : {}),
            ...(round === 1 && effectiveAttachments && effectiveAttachments.length > 0
              ? { attachments: effectiveAttachments }
              : {}),
            ...(pendingToolResults ? { toolResults: pendingToolResults } : {}),
            ...(pendingModelParts ? { modelParts: pendingModelParts } : {}),
          },
          (ev) => {
            if (abortController.signal.aborted || activeOwnerRef.current !== turnOwnerId) {
              return;
            }
            if (ev.type === "status") {
              if (!isViewingThisSession()) return;
              setGloryPhase(ev.phase);
              if (ev.phase === "thinking") {
                setOrbState("thinking");
                setThoughtText(isTurnBn ? "ভাবছি…" : "Thinking…");
              } else if (ev.phase === "reading" || ev.phase === "acting") {
                setOrbState("focused");
                setThoughtText(
                  ev.phase === "reading"
                    ? isTurnBn
                      ? "পড়ছি…"
                      : "Reading…"
                    : isTurnBn
                    ? "কাজ করছি…"
                    : "Acting…"
                );
              } else if (ev.phase === "writing") {
                setIsThinking(false);
                setIsTyping(true);
                setOrbState("working");
                setThoughtText(null);
              }
            } else if (ev.type === "restart") {
              // Cleanly clear partial streamed text before retry/fallback model streams
              streamedText = "";
              partialStreamRef.current = { text: "", sessionId: currentSessionId };
              if (isViewingThisSession()) setStreamingText("");
            } else if (ev.type === "sources") {
              if (Array.isArray(ev.sources) && ev.sources.length > 0) {
                streamedSources = ev.sources;
              }
            } else if (ev.type === "meta") {
              if (ev.groundingStatus) streamGroundingStatus = ev.groundingStatus;
            } else if (ev.type === "pdf_offer") {
              streamedPdfOffers.push({
                id: `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                title: ev.title,
                topic: ev.topic,
                orientation: "portrait",
                stage: "awaiting_destination",
                progressPercent: 0,
                completedSections: 0,
                totalSections: 0,
                renderedPages: 0,
                totalPages: 0,
              });
            } else if (ev.type === "thought_summary") {
              streamedThoughts += ev.delta;
              if (isViewingThisSession()) setThoughtSummary(streamedThoughts);
            } else if (ev.type === "model_parts") {
              roundModelParts = ev.parts;
            } else if (ev.type === "tool_call") {
              const argsObj = (ev.args && typeof ev.args === "object" ? ev.args : {}) as Record<string, any>;
              roundToolCalls.push({ id: ev.id, name: ev.name, args: argsObj });
              if (ev.name.startsWith("planner_")) turnFeatures.add("planner");
              if (ev.name.startsWith("notes_")) turnFeatures.add("notes");
              if (ev.name.startsWith("blocker_")) turnFeatures.add("blocker");
              if (isViewingThisSession()) {
                setActiveToolsCount((c) => c + 1);
                setToolSteps((prev) => [...prev, formatToolStepLabel(ev.name)]);
                if (ev.name.includes("add") || ev.name.includes("create")) setActiveToolKind("adding");
                else if (ev.name.startsWith("notes_")) setActiveToolKind("notes");
                else if (ev.name.startsWith("blocker_")) setActiveToolKind("blocker");
                else if (ev.name.startsWith("focus_") || ev.name.startsWith("timelog_")) setActiveToolKind("timer");
                else if (ev.name.startsWith("planner_")) setActiveToolKind("reading");
                else setActiveToolKind("thinking");
                setUsedFeatures(Array.from(turnFeatures));
              }
            } else if (ev.type === "text") {
              const nowPerf = typeof performance !== "undefined" ? performance.now() : Date.now();
              if (tFirstTokenLogged === null) {
                tFirstTokenLogged = nowPerf;
              }
              tLastTokenLogged = nowPerf;
              if (!streamedText && isViewingThisSession()) {
                setIsThinking(false);
                setIsTyping(true);
                setOrbState("working");
                setThoughtText(null);
              }
              streamedText += ev.delta;
              partialStreamRef.current = { text: streamedText, sessionId: currentSessionId };
              if (isViewingThisSession()) setStreamingText(stripTitleTag(streamedText, true));
            } else if (ev.type === "usage") {
              setLimitLeftPercent(ev.limitLeftPercent);
              if (isGuestUser && ev.limitLeftPercent <= 0) {
                setTokenStatus((prev) => ({
                  total: prev?.total || 10000,
                  used: prev?.total || 10000,
                  remaining: 0,
                  resetAt: prev?.resetAt || new Date(Date.now() + 3600000).toISOString(),
                  isExhausted: true,
                }));
              }
            } else if (ev.type === "error") {
              streamErrorCode = ev.code;
              streamErrorMsg = ev.message || null;
              if (ev.offerDefault) streamOfferDefault = true;
              setGloryErrorCode(ev.code);
              if (isGuestUser && ev.code === "QUOTA_EXCEEDED" && !ev.offerDefault) {
                setLimitLeftPercent(0);
                setTokenStatus((prev) => ({
                  total: prev?.total || 10000,
                  used: prev?.total || 10000,
                  remaining: 0,
                  resetAt: prev?.resetAt || new Date(Date.now() + 3600000).toISOString(),
                  isExhausted: true,
                }));
              }
            }
          },
          abortController.signal
        );

        if (abortController.signal.aborted || activeOwnerRef.current !== turnOwnerId) {
          if (abortController.signal.aborted && options?.deferCommit) {
            if (isViewingThisSession()) {
              setMessages((items) => items.filter((m) => m.id !== userMsg.id));
              setIsThinking(false);
              setIsTyping(false);
              setGloryPhase(null);
              setStreamingText("");
              setThoughtText(null);
              setOrbState("idle");
            }
            throw new DOMException("Aborted", "AbortError");
          }
          return;
        }
        if (streamErrorCode || roundToolCalls.length === 0) {
          break;
        }

        // Merge multiple planner_add_tasks tool calls in the same round into ONE deduplicated call
        const plannerAddCalls = roundToolCalls.filter((tc) => tc.name === "planner_add_tasks");
        let mergedRoundToolCalls = roundToolCalls;
        if (plannerAddCalls.length > 1) {
          const allTasks = plannerAddCalls.flatMap((tc) =>
            Array.isArray(tc.args?.tasks) ? tc.args.tasks : []
          );
          const mergedTasks = dedupePlannerTaskItems(
            allTasks.map((t: any, idx: number) => ({
              title: String(t?.title || `Task ${idx + 1}`).trim(),
              targetDate: String(t?.targetDate || t?.date || deviceDate),
              time: typeof t?.time === "string" && t.time.trim() ? t.time.trim() : undefined,
              endTime: typeof t?.endTime === "string" && t.endTime.trim() ? t.endTime.trim() : undefined,
              estimatedMinutes: Number(t?.estimatedMinutes) || 30,
              priority: (['low', 'medium', 'high', 'urgent'].includes(t?.priority) ? t.priority : 'medium') as any,
              category: String(t?.category || 'Study'),
            })),
            repos?.state?.tasks || []
          );
          const primaryPlannerCall = {
            ...plannerAddCalls[0],
            args: { ...plannerAddCalls[0].args, tasks: mergedTasks },
          };
          mergedRoundToolCalls = [
            ...roundToolCalls.filter((tc) => tc.name !== "planner_add_tasks"),
            primaryPlannerCall,
          ];
        }

        const effectiveRepos: GloryRepositories | undefined = repos
          ? {
              ...repos,
              getMessageById: (msgId: string) =>
                messages.find((m) => m.id === msgId)?.content,
            }
          : undefined;

        // Execute tool calls on device through repositories
        const nextRoundResults: GloryToolResultInput[] = [];
        for (const tc of mergedRoundToolCalls) {
          if (tc.name === "blocker_open_picker") {
            blockerPickerPayload = {
              suggestedApps: Array.isArray(tc.args?.suggestedApps) ? tc.args.suggestedApps : [],
              defaultMode:
                tc.args?.mode === "schedule" || tc.args?.mode === "focus" ? tc.args.mode : "always",
            };
            nextRoundResults.push({ id: tc.id, name: tc.name, result: { pickerOpened: true } });
            continue;
          }

          if (tc.name === "glory_create_pdf") {
            const pdfTitle = String(tc.args?.title || (isTurnBn ? "গ্লোরি নোট PDF" : "Glory Study PDF")).trim();
            const pdfTopic = String(tc.args?.topic || content.slice(0, 200)).trim();
            const orientation = tc.args?.orientation === "landscape" ? "landscape" : "portrait";
            streamedPdfOffers.push({
              id: `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              title: pdfTitle,
              topic: pdfTopic,
              orientation,
              stage: "queued",
              progressPercent: 0,
              completedSections: 0,
              totalSections: 0,
              renderedPages: 0,
              totalPages: 0,
            });
            nextRoundResults.push({
              id: tc.id,
              name: tc.name,
              result: { startedGeneration: true, title: pdfTitle },
            });
            continue;
          }

          if (tc.name === "show_action_button" || tc.name === "open_page" || toolCallNeedsConfirmation(tc)) {
            const card = buildActionCardFromToolCall(
              tc,
              deviceDate,
              isTurnBn,
              effectiveRepos?.state?.tasks || []
            );
            if (card) collectedActions.push(card);
            nextRoundResults.push({
              id: tc.id,
              name: tc.name,
              result:
                tc.name === "show_action_button" || tc.name === "open_page"
                  ? { buttonShown: true, target: tc.args?.target || tc.args?.page }
                  : { awaitingUserConfirmation: true },
            });
            continue;
          }

          if (effectiveRepos) {
            const execRes = await executeGloryToolCall(tc, effectiveRepos, deviceDate, isTurnBn);
            setCompletedToolsCount((c) => c + 1);
            if (execRes.undoRecord) {
              setLastUndo(execRes.undoRecord);
            }
            if (execRes.actionCard) {
              collectedActions.push(execRes.actionCard);
            }
            if (execRes.failed) {
              anyWriteFailed = true;
              lastFailedMessage = String((execRes.result as any)?.error || "");
            } else if (execRes.executed && !execRes.duplicate) {
              anyWriteSucceeded = true;
              if ((execRes.result as any)?.title) {
                const loc = (execRes.result as any)?.location || "Notes & Files";
                lastSuccessSummary = isTurnBn
                  ? `"${(execRes.result as any).title}" (${loc}) সফলভাবে সেভ করা হয়েছে।`
                  : `Saved "${(execRes.result as any).title}" in ${loc}.`;
              }
            }
            if (execRes.featureUsed) {
              turnFeatures.add(execRes.featureUsed);
              setUsedFeatures(Array.from(turnFeatures));
            }
            nextRoundResults.push({ id: tc.id, name: tc.name, result: execRes.result });
          } else {
            nextRoundResults.push({ id: tc.id, name: tc.name, result: { deferredToUi: true } });
          }
        }

        // If Gemini only asked for confirmation / UI buttons, stop looping and show review-ready text.
        const onlyUiCards = mergedRoundToolCalls.every(
          (tc) =>
            tc.name === "show_action_button" ||
            tc.name === "open_page" ||
            tc.name === "blocker_open_picker" ||
            toolCallNeedsConfirmation(tc)
        );
        if (onlyUiCards) {
          if (!streamedText.trim()) {
            const addTasksTc = mergedRoundToolCalls.find((tc) => tc.name === "planner_add_tasks");
            if (addTasksTc) {
              const count = Array.isArray(addTasksTc.args?.tasks) ? addTasksTc.args.tasks.length : 1;
              streamedText = isTurnBn
                ? `${count}টি টাস্ক রিভিউয়ের জন্য প্রস্তুত। প্ল্যানারে যোগ করতে নিচে কনফার্ম করো।`
                : `Ready to review ${count} task${count > 1 ? "s" : ""}. Tap Add Selected to save to your Planner.`;
            }
          }
          if (streamedText.trim().length > 0) {
            break;
          }
        }

        // For simple successful single-round writes (no confirmation needed), skip extra round-2 model call.
        const SIMPLE_WRITE_TOOLS = new Set(["focus_start", "timelog_log_minutes", "create_note", "append_note", "notes_save"]);
        const allSimpleWritesHandled =
          round === 1 &&
          mergedRoundToolCalls.length > 0 &&
          mergedRoundToolCalls.every((tc) => SIMPLE_WRITE_TOOLS.has(tc.name));

        if (allSimpleWritesHandled && (!streamedText.trim() || anyWriteFailed)) {
          if (anyWriteFailed) {
            streamedText = isTurnBn
              ? `দুঃখিত, নোটটি সেভ করা যায়নি (${lastFailedMessage || 'স্টোরেজ ত্রুটি'})। নিচের Retry বাটনে চাপ দিয়ে আবার চেষ্টা করো।`
              : `Could not save the note (${lastFailedMessage || 'storage error'}). Tap Retry below to try again.`;
          } else if (!streamedText.trim()) {
            const firstTc = mergedRoundToolCalls[0];
            if (firstTc.name === "focus_start") {
              streamedText = isTurnBn
                ? "ফোকাস টাইমার শুরু করা হয়েছে। মনোযোগ দিয়ে শুরু করো!"
                : "Focus timer started. Stay focused!";
            } else if (firstTc.name === "timelog_log_minutes") {
              streamedText = isTurnBn
                ? "পড়ার সময় টাইম লগে যোগ করা হয়েছে।"
                : "Study time logged to Time Log.";
            } else if (lastSuccessSummary) {
              streamedText = lastSuccessSummary;
            }
          }
          break;
        }

        if (allSimpleWritesHandled && nextRoundResults.every((r) => !(r.result as any)?.error)) {
          break;
        }

        pendingToolResults = nextRoundResults;
        pendingModelParts = roundModelParts;
        round++;
      }

      partialStreamRef.current = { text: "", sessionId: null };
      setIsThinking(false);
      setIsTyping(false);
      setGloryPhase(null);
      setRequestStartedAt(null);
      setStreamingText("");
      setThoughtText(null);

      if (streamErrorCode) {
        const cleanPartialOnErr = stripTitleTag(streamedText, true);
        if (cleanPartialOnErr && !isPrivateMode) {
          const partialMsg: AgentMessage = {
            id: crypto.randomUUID(),
            role: "assistant",
            content: cleanPartialOnErr,
            intent: "GREETING_OR_GENERAL",
            privacyMode,
            createdAt: new Date(),
          };
          setMessages((items) => [...items, partialMsg]);
          void persistMessageSafe(partialMsg, "gemini");
        }
        setOrbState("sad");
        setTimeout(() => setOrbState("idle"), 3000);
        const friendlyErr =
          streamOfferDefault && streamErrorMsg
            ? streamErrorMsg
            : streamErrorCode === "NO_KEY"
            ? langParam === "bn"
              ? "GLORY_GEMINI_API_KEY সার্ভারে সেট করা নেই।"
              : "GLORY_GEMINI_API_KEY is missing on the server."
            : streamErrorCode === "QUOTA_EXCEEDED"
            ? streamErrorMsg ||
              (langParam === "bn"
                ? "আজকের Glory AI লিমিট শেষ হয়ে গেছে। রাত ১২:০০টায় (Asia/Dhaka) রিসেট হবে।"
                : "Daily Glory AI limit reached. Resets at 12:00 AM Asia/Dhaka.")
            : streamErrorCode === "RATE_LIMIT"
            ? streamErrorMsg ||
              (langParam === "bn"
                ? "এখন AI ব্যস্ত আছে। একটু পরে আবার চেষ্টা করো।"
                : "AI is busy right now. Please come back again shortly.")
            : streamErrorMsg ||
              (langParam === "bn"
                ? "AI-এর সাথে সংযোগে সমস্যা হয়েছে। আবার চেষ্টা করো।"
                : "Could not reach Glory AI. Please try again.");
        setError(friendlyErr);
        const errMsg: AgentMessage = {
          id: "err_" + Date.now(),
          role: "assistant",
          content: friendlyErr,
          ...(streamOfferDefault ? { payload: { offerDefault: true } } : {}),
          createdAt: new Date(),
        };
        if (!options?.deferCommit) {
          setMessages((items) => [...items, errMsg]);
          void persistMessageSafe(errMsg, "gemini");
          void persistConversationSafe(nextTitle, nextTitleSource, new Date().toISOString());
        }
        return errMsg;
      }

      const leakedButtons = extractLeakedButtonCalls(streamedText);
      if (leakedButtons.length > 0 && collectedActions.length === 0) {
        leakedButtons.forEach((btn, idx) => {
          const btnCard = buildActionCardFromToolCall(
            {
              id: `intercept_btn_${Date.now()}_${idx}`,
              name: "show_action_button",
              args: { target: btn.target, label: btn.label },
            },
            deviceDate,
            isTurnBn,
            repos?.state?.tasks || []
          );
          if (btnCard) collectedActions.push(btnCard);
        });
      }

      const titleMatch = streamedText.match(/\[TITLE:\s*([^\]]+)\]/i);
      const aiGeneratedTitle = titleMatch ? titleMatch[1].trim().slice(0, 60) : "";
      const cleanFinalText = stripTitleTag(streamedText, false);
      const synthesizedFallback = anyWriteFailed
        ? isTurnBn
          ? `দুঃখিত, কাজটি সম্পন্ন করা যায়নি (${lastFailedMessage || "ত্রুটি"})। আবার চেষ্টা করো।`
          : `Sorry, could not complete that (${lastFailedMessage || "error"}). Please retry.`
        : anyWriteSucceeded && lastSuccessSummary
        ? lastSuccessSummary
        : collectedActions.length > 0
        ? isTurnBn
          ? "নিচের বাটনটি ব্যবহার করে সরাসরি যেতে পারো।"
          : "Here is the button you requested."
        : isTurnBn
        ? "দুঃখিত, স্পষ্ট উত্তর তৈরি করা যায়নি। আরেকবার একটু স্পষ্ট করে বলবে?"
        : "I couldn't produce a clear answer for that. Could you rephrase once?";
      let effectiveTitle = nextTitle;
      let effectiveTitleSource = nextTitleSource;

      if (aiGeneratedTitle && !isPrivateMode && currentSessionId && !isUserTitle) {
        effectiveTitle = aiGeneratedTitle;
        effectiveTitleSource = "ai";
        const titleNowIso = new Date().toISOString();
        setSessions((prev) => {
          const updated = prev.map((s) =>
            s.id === currentSessionId
              ? { ...s, title: aiGeneratedTitle, titleSource: "ai" as const, updated_at: titleNowIso }
              : s
          );
          if (typeof window !== "undefined") {
            try {
              const key = getSessionsCacheKey(currentUserId);
              localStorage.setItem(key, JSON.stringify(updated));
              if (!currentUserId) {
                localStorage.setItem("focusforge_guest_sessions_list", JSON.stringify(updated));
              }
            } catch {}
          }
          return updated;
        });
        void persistConversationSafe(aiGeneratedTitle, "ai", titleNowIso);
      }

      const finalReplyContent = cleanFinalText || synthesizedFallback;
      if (
        !anyWriteSucceeded &&
        /(?:\b(?:want\s+me\s+to|would\s+you\s+like\s+me\s+to|should\s+i|say\s+yes|shall\s+i)\b|চাইলে\s+আমি|নোটসে\s+(?:সেভ|লিখে)|সেভ\s+করে\s+দে|যোগ\s+করে\s+দে|লিখে\s+দেবো)/i.test(
          finalReplyContent
        )
      ) {
        pendingOfferRef.current = {
          ownerId: ownerKey,
          sessionId: currentSessionId,
          offerText: finalReplyContent.slice(-400),
        };
      } else {
        pendingOfferRef.current = null;
      }

      const normalizedAiMessage: AgentMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: finalReplyContent,
        intent: "GREETING_OR_GENERAL",
        actions: collectedActions,
        payload: {
          ...(blockerPickerPayload ? { blockerPicker: blockerPickerPayload } : {}),
          ...(streamedThoughts ? { thoughtSummary: streamedThoughts } : {}),
          ...(streamedSources.length > 0 ? { sources: streamedSources } : {}),
          ...(streamGroundingStatus ? { groundingStatus: streamGroundingStatus } : {}),
          ...(streamedPdfOffers.length > 0 ? { pdfJobs: streamedPdfOffers } : {}),
          ...(turnFeatures.size > 0 ? { usedFeatures: Array.from(turnFeatures) } : {}),
          ...(options?.voiceChatMode ? { fromVoiceChat: true } : {}),
          mode: resolvedMode,
        },
        emotion: collectedActions.length > 0 ? "waiting_confirmation" : "proud",
        privacyMode,
        createdAt: new Date(),
      };

      // Persist only when not deferred & not aborted (deferred callers persist in onReply if !signal.aborted)
      if (!isPrivateMode && currentSessionId && !options?.deferCommit) {
        try {
          const msgKey = getMsgCacheKey(currentUserId, currentSessionId);
          const prevCachedRaw = localStorage.getItem(msgKey);
          const prevCached = prevCachedRaw ? JSON.parse(prevCachedRaw) : [];
          const nextCached = Array.isArray(prevCached)
            ? [...prevCached.filter((m: any) => m?.id !== normalizedAiMessage.id), normalizedAiMessage]
            : [userMsg, normalizedAiMessage];
          localStorage.setItem(msgKey, JSON.stringify(nextCached));
          if (!currentUserId) {
            sessionStorage.setItem(msgKey, JSON.stringify(nextCached));
          }
          void persistMessageSafe(normalizedAiMessage, "gemini");
          void persistConversationSafe(effectiveTitle, effectiveTitleSource, new Date().toISOString());
        } catch {}
      }

      if (isViewingThisSession()) {
        setNewlyDeliveredIds((prev) => ({ ...prev, [normalizedAiMessage.id]: true }));

        if (options?.voiceChatMode) {
          const tRendered = typeof performance !== "undefined" ? performance.now() : Date.now();
          console.info(
            "[gloryVoiceChatAI]",
            JSON.stringify({
              firstTokenMs: tFirstTokenLogged !== null ? Math.round(tFirstTokenLogged - tAiReqSent) : null,
              lastTokenMs: tLastTokenLogged !== null ? Math.round(tLastTokenLogged - tAiReqSent) : null,
              renderedMs: Math.round(tRendered - tAiReqSent),
              replyChars: finalReplyContent.length,
            })
          );
        }

        setOrbState("proud");
        orbResetTimerRef.current = setTimeout(() => {
          setOrbState("idle");
          orbResetTimerRef.current = null;
        }, 2800);

        if (!options?.deferCommit) {
          setMessages((items) => {
            const nextList = [...items, normalizedAiMessage];
            if (!isPrivateMode && currentSessionId) {
              try {
                const msgKey = getMsgCacheKey(currentUserId, currentSessionId);
                localStorage.setItem(msgKey, JSON.stringify(nextList));
                localStorage.setItem(getActiveSessionCacheKey(currentUserId), currentSessionId);
                if (!currentUserId) {
                  sessionStorage.setItem(msgKey, JSON.stringify(nextList));
                }
              } catch {}
            }
            return nextList;
          });
        }
      }

      return normalizedAiMessage;
    } catch (err: any) {
      if (isViewingThisSession()) {
        setIsThinking(false);
        setIsTyping(false);
        setGloryPhase(null);
        setStreamingText("");
        setThoughtText(null);
      }
      if (err?.name === 'AbortError' || abortController.signal.aborted) {
        if (options?.deferCommit && isViewingThisSession()) {
          setMessages((items) => items.filter((m) => m.id !== userMsg.id));
          setOrbState("idle");
        } else if (isViewingThisSession()) {
          setOrbState("idle");
        }
        if (extSignal) {
          throw new DOMException("Aborted", "AbortError");
        }
        return;
      }

      const fallbackMsg =
        langParam === "bn"
          ? "সংযোগে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করো।"
          : "Connection error. Please try again.";
      const errorResponse: AgentMessage = {
        id: 'err_' + Date.now(),
        role: "assistant",
        content: fallbackMsg,
        createdAt: new Date()
      };
      void persistMessageSafe(errorResponse, "gemini");
      void persistConversationSafe(nextTitle, nextTitleSource, new Date().toISOString());

      if (isViewingThisSession()) {
        setOrbState("sad");
        setTimeout(() => setOrbState("idle"), 3000);
        setError(fallbackMsg);
        setMessages((items) => [...items, errorResponse]);
      }
    } finally {
      if (extSignal) {
        extSignal.removeEventListener("abort", onExternalAbort);
      }
      if (isViewingThisSession()) {
        setIsThinking(false);
      }
      if (abortControllerRef.current === abortController) {
        abortControllerRef.current = null;
      }
    }
  }, [context, activeSessionId, messages, sessions, tokenStatus, isGuest, user, currentUserId, privacyMode, isPrivateMode, repos, limitLeftPercent]);

  const updateActionStatus = useCallback((messageId: string, actionId: string, status: ActionStatus, updates?: Partial<ActionRequest>, nextContent?: string) => {
    setMessages((prev) => {
      let updatedMsg: AgentMessage | null = null;
      const nextList = prev.map((msg) => {
        if (msg.id !== messageId || !msg.actions) return msg;
        updatedMsg = {
          ...msg,
          ...(typeof nextContent === "string" ? { content: nextContent } : {}),
          actions: msg.actions.map((act) => act.id === actionId ? { ...act, status, ...updates } : act)
        };
        return updatedMsg;
      });
      if (updatedMsg && !isPrivateMode && activeSessionId) {
        try {
          const msgKey = getMsgCacheKey(currentUserId, activeSessionId);
          if (typeof window !== "undefined") {
            localStorage.setItem(msgKey, JSON.stringify(nextList));
            if (!currentUserId) {
              sessionStorage.setItem(msgKey, JSON.stringify(nextList));
            }
          }
          void saveMessageLocal({
            userId: currentUserId,
            conversationId: activeSessionId,
            message: updatedMsg,
          });
        } catch {}
      }
      return nextList;
    });
  }, [activeSessionId, currentUserId, isPrivateMode]);

  const commitDeferredTurn = useCallback(
    async (
      targetSessionId: string | undefined | null,
      userText: string,
      aiMessage: AgentMessage
    ) => {
      const cleanUser = userText.trim();
      const sid =
        targetSessionId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetSessionId)
          ? targetSessionId
          : activeSessionIdRef.current && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(activeSessionIdRef.current)
            ? activeSessionIdRef.current
            : crypto.randomUUID();

      const nowIso = new Date().toISOString();
      const committedUserMsg: AgentMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: cleanUser,
        createdAt: new Date(),
      };

      activeSessionIdRef.current = sid;
      loadedSessionRef.current = sid;
      setActiveSessionId(sid);
      memoryActiveSessionId = sid;

      setIsThinking(false);
      setIsTyping(false);
      setStreamingText("");
      setGloryPhase(null);
      setThoughtText(null);
      setNewlyDeliveredIds((prev) => ({ ...prev, [aiMessage.id]: true }));

      let finalList: AgentMessage[] = [];
      setMessages((items) => {
        const alreadyHasAi = items.some((m) => m.id === aiMessage.id);
        finalList = alreadyHasAi ? items : [...items, committedUserMsg, aiMessage];
        if (!isPrivateMode && typeof window !== "undefined") {
          try {
            const msgKey = getMsgCacheKey(currentUserId, sid);
            localStorage.setItem(msgKey, JSON.stringify(finalList));
            localStorage.setItem(getActiveSessionCacheKey(currentUserId), sid);
            if (!currentUserId) sessionStorage.setItem(msgKey, JSON.stringify(finalList));
          } catch {}
        }
        return finalList;
      });

      if (!isPrivateMode) {
        const fallbackTitle = buildLocalChatTitle(cleanUser) || (initialLang === "bn" ? "ভয়েস চ্যাট" : "Voice chat");
        setSessions((prev) => {
          const existing = prev.find((s) => s.id === sid);
          const titleToKeep = existing && !isPlaceholderTitle(existing.title) ? existing.title : fallbackTitle;
          const titleSource = existing?.titleSource || "fallback";
          const nextSess: ChatSession = {
            id: sid,
            title: titleToKeep,
            titleSource,
            isPinned: Boolean(existing?.isPinned),
            pinnedAt: existing?.pinnedAt ?? null,
            created_at: existing?.created_at || nowIso,
            messageCount: Math.max(finalList.length, 2),
            updated_at: nowIso,
          };
          const updated = [nextSess, ...prev.filter((s) => s.id !== sid)];
          if (typeof window !== "undefined") {
            try {
              localStorage.setItem(getSessionsCacheKey(currentUserId), JSON.stringify(updated));
              if (!currentUserId) localStorage.setItem("focusforge_guest_sessions_list", JSON.stringify(updated));
            } catch {}
          }
          void saveConversationLocal({
            userId: currentUserId,
            conversationId: sid,
            title: titleToKeep,
            titleSource,
            createdAt: existing ? undefined : nowIso,
            updatedAt: nowIso,
          }).catch(() => {});
          return updated;
        });

        await Promise.all([
          saveMessageLocal({ userId: currentUserId, conversationId: sid, message: committedUserMsg, source: "local" }).catch(() => {}),
          saveMessageLocal({ userId: currentUserId, conversationId: sid, message: aiMessage, source: "gemini" }).catch(() => {}),
        ]);
      }
    },
    [currentUserId, initialLang, isPrivateMode]
  );

  const guestLimitExceeded = Boolean((isGuest || !user) && (tokenStatus?.isExhausted || (tokenStatus && tokenStatus.remaining <= 0)));

  const undoLastBatch = useCallback(() => {
    if (!lastUndo) return;
    lastUndo.undo();
    setLastUndo(null);
  }, [lastUndo]);

  return { 
    messages, 
    sessions,
    activeSessionId,
    tokenStatus,
    limitLeftPercent,
    maxPdfPages,
    gloryPhase,
    gloryErrorCode,
    thoughtSummary,
    toolSteps,
    activeToolsCount,
    completedToolsCount,
    activeToolKind,
    requestStartedAt,
    usedFeatures,
    lastUndo,
    undoLastBatch,
    newlyDeliveredIds,
    refreshTokenStatus,
    isThinking,
    isTyping,
    streamingText,
    thoughtText,
    stopGeneration,
    error, 
    send, 
    commitDeferredTurn,
    setMessages,
    createNewSession,
    selectSession,
    togglePinSession,
    removeSession,
    clearAllSessions,
    guestCount,
    guestLimitExceeded,
    isPrivateMode,
    togglePrivateMode,
    privacyMode,
    setPrivacyMode,
    isDisappearing,
    toggleDisappearingMode,
    orbState,
    setOrbState,
    updateActionStatus,
    isConsentOpen,
    setIsConsentOpen,
    isMemoryModalOpen,
    setIsMemoryModalOpen,
  };
}
