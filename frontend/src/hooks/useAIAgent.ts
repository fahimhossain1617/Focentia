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
import { fetchGloryQuota, streamGloryChatClient } from "@/services/gloryClient";
import type { GloryAttachmentInput, GloryErrorCode, GloryStatusPhase, GloryToolResultInput } from "@/types/glory";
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
  const [gloryPhase, setGloryPhase] = useState<GloryStatusPhase | null>(null);
  const [gloryErrorCode, setGloryErrorCode] = useState<GloryErrorCode | null>(null);
  const [thoughtSummary, setThoughtSummary] = useState<string>("");
  const [toolSteps, setToolSteps] = useState<string[]>([]);
  const [activeToolsCount, setActiveToolsCount] = useState<number>(0);
  const [requestStartedAt, setRequestStartedAt] = useState<number | null>(null);
  const [usedFeatures, setUsedFeatures] = useState<Array<"planner" | "notes" | "blocker">>([]);
  const [lastUndo, setLastUndo] = useState<GloryUndoRecord | null>(null);
  const [isThinking, setIsThinking] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [thoughtText, setThoughtText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const abortControllerRef = useRef<AbortController | null>(null);
  const typingIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const orbResetTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Privacy & Improvement Modes: "improvement" (default) | "private"
  const [privacyMode, setPrivacyModeState] = useState<PrivacyMode>(() => {
    return aiConsentService.getEffectivePrivacyMode(currentUserId);
  });
  const [isConsentOpen, setIsConsentOpen] = useState<boolean>(false);
  const [isMemoryModalOpen, setIsMemoryModalOpen] = useState<boolean>(false);

  const isDisappearing = false;
  const isPrivateMode = privacyMode === "private";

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
    setIsThinking(false);
    setIsTyping(false);
    setGloryPhase(null);
    setToolSteps([]);
    setActiveToolsCount(0);
    setRequestStartedAt(null);
    setStreamingText("");
    setThoughtText(null);
    setOrbState("idle");
  }, []);
  
  const loadedSessionRef = useRef<string | null>(activeSessionId);
  const prevUserIdRef = useRef<string | null>(currentUserId);

  // Persist current active messages & activeSessionId to memory / session safely scoped by user ID
  useEffect(() => {
    if (typeof window === "undefined") return;
    memoryMessages = messages;
    memoryActiveSessionId = activeSessionId;
    memoryGuestCount = guestCount;
    memoryUserId = currentUserId;

    const timer = setTimeout(() => {
      try {
        if (!isPrivateMode && activeSessionId) {
          sessionStorage.setItem(getActiveSessionCacheKey(currentUserId), activeSessionId);
          localStorage.setItem(getActiveSessionCacheKey(currentUserId), activeSessionId);
          if (messages.length > 0) {
            const msgKey = getMsgCacheKey(currentUserId, activeSessionId);
            const serialized = JSON.stringify(messages);
            sessionStorage.setItem(msgKey, serialized);
            localStorage.setItem(msgKey, serialized);
            // Mirror recent messages into Dexie without re-writing entire history on every tick
            const targetUserId = currentUserId || "guest";
            messages.slice(-2).forEach((m) => {
              localDb.put("ai_messages", {
                id: m.id || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                sessionId: activeSessionId,
                userId: targetUserId,
                role: m.role,
                content: m.content,
                intent: m.intent || null,
                payload: m.payload || null,
                createdAt: (m.createdAt instanceof Date ? m.createdAt.toISOString() : m.createdAt) || new Date().toISOString(),
              } as any).catch(() => {});
            });
          }
        } else if (!activeSessionId) {
          // Explicitly clear active session cache in new chat mode
          const key = getActiveSessionCacheKey(currentUserId);
          localStorage.removeItem(key);
          sessionStorage.removeItem(key);
        }
      } catch {}
    }, 300);

    return () => clearTimeout(timer);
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
        setTokenStatus({
          total: gloryQuota.isGuest ? 4000 : 30000,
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
        // Reset state ONLY when user actually switches (e.g. login/logout) from an existing loaded user
        if (prevUserIdRef.current !== null && prevUserIdRef.current !== currentUserId) {
          prevUserIdRef.current = currentUserId;
          setMessages([]);
          setActiveSessionId(null);
          loadedSessionRef.current = null;
          clearAIGlobals();
          memoryUserId = currentUserId;
        } else {
          prevUserIdRef.current = currentUserId;
        }

        const [sessionsData, tokensData, gloryQuota] = await Promise.all([
          getChatSessions(),
          getAITokenStatus(initialLang),
          fetchGloryQuota(initialLang === 'en' ? 'en' : 'bn'),
        ]);

        if (isCancelled) return;
        if (gloryQuota) {
          setLimitLeftPercent(gloryQuota.limitLeftPercent);
          setTokenStatus({
            total: gloryQuota.isGuest ? 4000 : 30000,
            used: 0,
            remaining: gloryQuota.isExhausted ? 0 : 1,
            resetAt: gloryQuota.resetAtIso,
            isExhausted: gloryQuota.isExhausted,
          });
        }

        let resolvedSessions: ChatSession[] = [];
        if (Array.isArray(sessionsData) && sessionsData.length > 0) {
          resolvedSessions = sessionsData;
          setSessions(sessionsData);
          if (typeof window !== "undefined") {
            try {
              const key = getSessionsCacheKey(currentUserId);
              localStorage.setItem(key, JSON.stringify(sessionsData));
            } catch {}
          }
        } else if (typeof window !== "undefined") {
          // Local scoped cache fallback
          try {
            const key = getSessionsCacheKey(currentUserId);
            const sessionsRaw = localStorage.getItem(key) || (currentUserId ? null : sessionStorage.getItem("focusforge_guest_sessions_list"));
            if (sessionsRaw) {
              const parsedSessions = JSON.parse(sessionsRaw);
              if (Array.isArray(parsedSessions)) {
                resolvedSessions = parsedSessions;
                setSessions(parsedSessions);
              }
            } else {
              setSessions([]);
            }
          } catch {
            setSessions([]);
          }
        }

        // Sessions list is populated for history menu.
        // Never auto-load resolvedSessions[0] fallback — Glory AI starts with a clean new chat
        // unless an existing session is explicitly selected from the history menu or active.
        if (activeSessionId && activeSessionId !== loadedSessionRef.current) {
          selectSession(activeSessionId);
        }

        if (tokensData && !isCancelled) {
          setTokenStatus(tokensData);
        }
      } catch (err) {
        console.error("Failed to load initial AI agent data", err);
      }
    };

    fetchInitialData();

    return () => {
      isCancelled = true;
    };
  }, [initialLang, currentUserId]);

  const createNewSession = useCallback(() => {
    // 1. Abort any active streaming / generation timers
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
    setIsThinking(false);
    setIsTyping(false);
    setStreamingText("");
    setThoughtText(null);
    setOrbState("idle");

    // 2. Clear state for brand new conversation
    loadedSessionRef.current = null;
    setActiveSessionId(null);
    setMessages([]);
    setGuestCount(0);
    setError(null);
    memoryMessages = [];
    memoryActiveSessionId = null;
    memoryGuestCount = 0;

    // 3. Clear stored active session pointer so it never reverts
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
    setError(null);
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

    if (!foundInCache && messages.length === 0) {
      setIsThinking(true);
    }

    // 2. Fetch latest synced history from backend database and smart-merge
    try {
      const data = await getChatMessages(sessionId);
      if (Array.isArray(data) && data.length > 0) {
        const normalized = data.map((m: any) => ({
          ...m,
          createdAt: new Date(m.created_at || m.createdAt || Date.now()),
          payload: m.payload || m.payload_json,
        }));
        
        setMessages((current) => {
          if (!current || current.length === 0) {
            memoryMessages = normalized;
            return normalized;
          }
          const serverIds = new Set(normalized.map(m => m.id));
          const localOnly = current.filter(m => !serverIds.has(m.id));
          const merged = [...normalized, ...localOnly].sort((a, b) => {
            const timeA = new Date(a.createdAt).getTime();
            const timeB = new Date(b.createdAt).getTime();
            return timeA - timeB;
          });
          memoryMessages = merged;
          return merged;
        });

        if (typeof window !== "undefined") {
          try {
            const msgKey = getMsgCacheKey(currentUserId, sessionId);
            localStorage.setItem(msgKey, JSON.stringify(memoryMessages || normalized));
            if (isGuest || !user) {
              sessionStorage.setItem(msgKey, JSON.stringify(memoryMessages || normalized));
            }
          } catch {}
        }
      } else if (!foundInCache) {
        setMessages((current) => {
          if (current && current.length > 0) return current;
          memoryMessages = [];
          return [];
        });
      }
    } catch (err) {
      console.error("Failed to load messages", err);
      if (!foundInCache && messages.length === 0) {
        setError("Failed to load conversation history.");
      }
    } finally {
      setIsThinking(false);
    }
  }, [isGuest, user, currentUserId, messages.length]);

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

    // 3. Delete from backend/database asynchronously
    try {
      await deleteChatSession(sessionId);
    } catch (err) {
      console.warn("Failed to delete session on backend:", err);
    }
  }, [activeSessionId, createNewSession, currentUserId]);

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

    // 3. Clear from backend/database asynchronously
    try {
      await clearAllChatSessions();
    } catch (err) {
      console.warn("Failed to clear all sessions on backend:", err);
    }
  }, [createNewSession, currentUserId]);

  const send = useCallback(async (
    content: string, 
    language: AIAgentLanguage = "auto",
    model: AIAgentModel = "smart",
    attachments?: GloryAttachmentInput[]
  ) => {
    if (!content.trim() && (!attachments || attachments.length === 0)) { 
      setError(language === "bn" ? "প্রথমে তোমার প্রশ্ন বা টাস্ক লেখো।" : "Tell Focentia what you need help with first."); 
      return; 
    }
    setError(null); 

    const norm = normalizeInput(content);
    // User writes in English -> AI replies in English; User writes in Bengali or Banglish -> AI replies in Bengali
    const langParam: AIAgentLanguage = norm.detectedLang === "bn" ? "bn" : "en";
    const isBn = langParam === "bn";
    const isGuestUser = isGuest || !user;

    const userMsg: AgentMessage = { 
      id: crypto.randomUUID(), 
      role: "user", 
      content: content.trim(), 
      createdAt: new Date() 
    };

    // 0. Instantly append user message to chat UI with zero delay!
    setMessages((items) => [...items, userMsg]);
    setIsThinking(true);
    setOrbState("attentive");
    setThoughtText(isBn ? "ভাবছি…" : "Thinking…");

    // 1. OFFLINE GUARD (AI will not run offline - all messages require an active internet connection)
    if (!connectivityService.isOnline()) {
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
      setMessages((items) => [...items, offlineMsg]);
      setIsThinking(false);
      setIsTyping(false);
      setStreamingText("");
      setThoughtText(null);
      setOrbState("supportive");
      setTimeout(() => setOrbState("idle"), 4000);
      return offlineMsg;
    }

    // Fast local routing check (Online only)
    const userName = user?.displayName || user?.fullName || '';
    const history = messages.slice(-8).map((m) => ({ role: m.role, content: m.content }));
    const localResolution = await routeUserMessage(content, context, history, Boolean(user?.id), userName);

    // Ensure activeSessionId is a stable, standard UUID so conversations are cleanly persisted without duplicate sessions
    const isCurrentUuid = Boolean(activeSessionId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(activeSessionId));
    const currentSessionId = isCurrentUuid ? (activeSessionId as string) : crypto.randomUUID();
    if (!activeSessionId || !isCurrentUuid) {
      setActiveSessionId(currentSessionId);
      memoryActiveSessionId = currentSessionId;
      const targetUserId = currentUserId || "guest";
      const titleSnippet = await generateSmartTitle(content);
      const newSess: ChatSession = {
        id: currentSessionId,
        title: titleSnippet,
        updated_at: new Date().toISOString(),
      };

      // Save new session into Dexie localDb
      localDb.put("ai_sessions", {
        id: currentSessionId,
        title: titleSnippet,
        userId: targetUserId,
        createdAt: newSess.updated_at,
        updatedAt: newSess.updated_at,
      } as any).catch(() => {});

      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(getActiveSessionCacheKey(currentUserId), currentSessionId);
        } catch {}
      }

      setSessions((prev) => {
        const updated = [newSess, ...prev.filter((s) => s.id !== currentSessionId)];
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
    }

    // 2. INSTANT LOCAL-FIRST PATH (0 tokens, 0 fake delay)
    if (!localResolution.shouldCallGemini) {
      const localAiMessage: AgentMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: localResolution.message,
        intent: localResolution.intent as any,
        actions: localResolution.actions || [],
        roadmap: localResolution.roadmap || null,
        emotion: localResolution.orbEmotion || "idle",
        privacyMode,
        createdAt: new Date()
      };

      setIsThinking(false);
      setIsTyping(false);
      setGloryPhase(null);
      setStreamingText("");
      setThoughtText(null);

      // Step C: Deliver assistant response into conversation and persist immediately
      setMessages((items) => {
        const nextList = [...items, localAiMessage];
        if (!isPrivateMode && currentSessionId) {
          try {
            const targetUserId = currentUserId || "guest";
            const msgKey = getMsgCacheKey(currentUserId, currentSessionId);
            localStorage.setItem(msgKey, JSON.stringify(nextList));
            localStorage.setItem(getActiveSessionCacheKey(currentUserId), currentSessionId);
            if (!currentUserId) {
              sessionStorage.setItem(msgKey, JSON.stringify(nextList));
            }
            [userMsg, localAiMessage].forEach((m) => {
              localDb.put("ai_messages", {
                id: m.id || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                sessionId: currentSessionId,
                userId: targetUserId,
                role: m.role,
                content: m.content,
                intent: m.intent || null,
                payload: m.payload || null,
                createdAt: (m.createdAt instanceof Date ? m.createdAt.toISOString() : m.createdAt) || new Date().toISOString(),
              } as any).catch(() => {});
            });
          } catch {}
        }
        return nextList;
      });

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
    setUsedFeatures([]);
    setRequestStartedAt(Date.now());
    setStreamingText("");
    setThoughtSummary("");
    setThoughtText(langParam === "bn" ? "ভাবছি…" : "Thinking…");
    setOrbState("thinking");

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    const deviceDate = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Dhaka";

    let streamedText = "";
    let streamedThoughts = "";
    let streamErrorCode: GloryErrorCode | null = null;
    let streamErrorMsg: string | null = null;
    const collectedActions: ActionRequest[] = [];
    let blockerPickerPayload: { suggestedApps?: string[]; defaultMode?: "always" | "schedule" | "focus" } | null = null;
    const turnFeatures = new Set<"planner" | "notes" | "blocker">();

    const resolvedMsgLang: "bn" | "en" =
      langParam === "en" ? "en" : langParam === "bn" ? "bn" : normalizeInput(content).detectedLang === "bn" ? "bn" : "en";
    const isTurnBn = resolvedMsgLang === "bn";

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
      let round = 1;
      let pendingToolResults: GloryToolResultInput[] | undefined = undefined;

      while (round <= 6 && !abortController.signal.aborted) {
        const roundToolCalls: Array<{ id: string; name: string; args: Record<string, any> }> = [];

        await streamGloryChatClient(
          {
            message: content,
            history: history.map((h) => ({
              role: h.role === "assistant" ? "assistant" : "user",
              content: h.content,
            })),
            deviceDate,
            timeZone,
            lang: resolvedMsgLang,
            mode: model === "focentia-pro" || model === "planning" ? "deep" : "default",
            round,
            ...(round === 1 && attachments && attachments.length > 0 ? { attachments } : {}),
            ...(pendingToolResults ? { toolResults: pendingToolResults } : {}),
          },
          (ev) => {
            if (ev.type === "status") {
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
            } else if (ev.type === "thought_summary") {
              streamedThoughts += ev.delta;
              setThoughtSummary(streamedThoughts);
            } else if (ev.type === "tool_call") {
              const argsObj = (ev.args && typeof ev.args === "object" ? ev.args : {}) as Record<string, any>;
              roundToolCalls.push({ id: ev.id, name: ev.name, args: argsObj });
              setActiveToolsCount((c) => c + 1);
              setToolSteps((prev) => [...prev, formatToolStepLabel(ev.name)]);
              if (ev.name.startsWith("planner_")) turnFeatures.add("planner");
              if (ev.name.startsWith("notes_")) turnFeatures.add("notes");
              if (ev.name.startsWith("blocker_")) turnFeatures.add("blocker");
              setUsedFeatures(Array.from(turnFeatures));
            } else if (ev.type === "text") {
              if (!streamedText) {
                setIsThinking(false);
                setIsTyping(true);
                setOrbState("working");
                setThoughtText(null);
              }
              streamedText += ev.delta;
              setStreamingText(streamedText);
            } else if (ev.type === "usage") {
              setLimitLeftPercent(ev.limitLeftPercent);
              if (ev.limitLeftPercent <= 0) {
                setTokenStatus((prev) => ({
                  total: prev?.total || (isGuestUser ? 4000 : 30000),
                  used: prev?.total || (isGuestUser ? 4000 : 30000),
                  remaining: 0,
                  resetAt: prev?.resetAt || new Date(Date.now() + 3600000).toISOString(),
                  isExhausted: true,
                }));
              }
            } else if (ev.type === "error") {
              streamErrorCode = ev.code;
              streamErrorMsg = ev.message || null;
              setGloryErrorCode(ev.code);
              if (ev.code === "QUOTA_EXCEEDED") {
                setLimitLeftPercent(0);
                setTokenStatus((prev) => ({
                  total: prev?.total || (isGuestUser ? 4000 : 30000),
                  used: prev?.total || (isGuestUser ? 4000 : 30000),
                  remaining: 0,
                  resetAt: prev?.resetAt || new Date(Date.now() + 3600000).toISOString(),
                  isExhausted: true,
                }));
              }
            }
          },
          abortController.signal
        );

        if (streamErrorCode || roundToolCalls.length === 0) {
          break;
        }

        // Execute tool calls on device through repositories
        const nextRoundResults: GloryToolResultInput[] = [];
        for (const tc of roundToolCalls) {
          if (tc.name === "blocker_open_picker") {
            blockerPickerPayload = {
              suggestedApps: Array.isArray(tc.args?.suggestedApps) ? tc.args.suggestedApps : [],
              defaultMode:
                tc.args?.mode === "schedule" || tc.args?.mode === "focus" ? tc.args.mode : "always",
            };
            nextRoundResults.push({ id: tc.id, name: tc.name, result: { pickerOpened: true } });
            continue;
          }

          if (tc.name === "open_page" || toolCallNeedsConfirmation(tc)) {
            const card = buildActionCardFromToolCall(tc, deviceDate, isTurnBn);
            if (card) collectedActions.push(card);
            nextRoundResults.push({
              id: tc.id,
              name: tc.name,
              result:
                tc.name === "open_page"
                  ? { buttonOffered: true, page: tc.args?.page }
                  : { awaitingUserConfirmation: true },
            });
            continue;
          }

          if (repos) {
            const execRes = executeGloryToolCall(tc, repos, deviceDate, isTurnBn);
            if (execRes.undoRecord) {
              setLastUndo(execRes.undoRecord);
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

        // If Gemini only asked for confirmation / UI buttons and already wrote text, stop looping.
        const onlyUiCards = roundToolCalls.every(
          (tc) => tc.name === "open_page" || tc.name === "blocker_open_picker" || toolCallNeedsConfirmation(tc)
        );
        if (onlyUiCards && streamedText.trim().length > 0) {
          break;
        }

        pendingToolResults = nextRoundResults;
        round++;
      }

      setIsThinking(false);
      setIsTyping(false);
      setGloryPhase(null);
      setRequestStartedAt(null);
      setStreamingText("");
      setThoughtText(null);

      if (streamErrorCode) {
        setOrbState("sad");
        setTimeout(() => setOrbState("idle"), 3000);
        const friendlyErr =
          streamErrorCode === "NO_KEY"
            ? langParam === "bn"
              ? "GLORY_GEMINI_API_KEY সার্ভারে সেট করা নেই।"
              : "GLORY_GEMINI_API_KEY is missing on the server."
            : streamErrorCode === "QUOTA_EXCEEDED"
            ? langParam === "bn"
              ? "আজকের Glory AI লিমিট শেষ হয়ে গেছে। রাত ১২:০০টায় (Asia/Dhaka) রিসেট হবে।"
              : "Daily Glory AI limit reached. Resets at 12:00 AM Asia/Dhaka."
            : streamErrorCode === "RATE_LIMIT"
            ? langParam === "bn"
              ? "একসাথে অনেকগুলো অনুরোধ গেছে। একটু অপেক্ষা করে আবার চেষ্টা করো।"
              : "Too many requests right now. Please wait a moment and try again."
            : streamErrorMsg ||
              (langParam === "bn"
                ? "AI-এর সাথে সংযোগে সমস্যা হয়েছে। আবার চেষ্টা করো।"
                : "Could not reach Glory AI. Please try again.");
        setError(friendlyErr);
        const errMsg: AgentMessage = {
          id: "err_" + Date.now(),
          role: "assistant",
          content: friendlyErr,
          createdAt: new Date(),
        };
        setMessages((items) => [...items, errMsg]);
        return errMsg;
      }

      const normalizedAiMessage: AgentMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: streamedText.trim() || (langParam === "bn" ? "বুঝতে পেরেছি।" : "Got it."),
        intent: "GREETING_OR_GENERAL",
        actions: collectedActions,
        payload: {
          ...(blockerPickerPayload ? { blockerPicker: blockerPickerPayload } : {}),
          ...(streamedThoughts ? { thoughtSummary: streamedThoughts } : {}),
          ...(turnFeatures.size > 0 ? { usedFeatures: Array.from(turnFeatures) } : {}),
        },
        emotion: collectedActions.length > 0 ? "waiting_confirmation" : "proud",
        privacyMode,
        createdAt: new Date(),
      };

      setOrbState("proud");
      orbResetTimerRef.current = setTimeout(() => {
        setOrbState("idle");
        orbResetTimerRef.current = null;
      }, 2800);

      setMessages((items) => {
        const nextList = [...items, normalizedAiMessage];
        if (!isPrivateMode && currentSessionId) {
          try {
            const targetUserId = currentUserId || "guest";
            const msgKey = getMsgCacheKey(currentUserId, currentSessionId);
            localStorage.setItem(msgKey, JSON.stringify(nextList));
            localStorage.setItem(getActiveSessionCacheKey(currentUserId), currentSessionId);
            if (!currentUserId) {
              sessionStorage.setItem(msgKey, JSON.stringify(nextList));
            }
            [userMsg, normalizedAiMessage].forEach((m) => {
              localDb.put("ai_messages", {
                id: m.id || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                sessionId: currentSessionId,
                userId: targetUserId,
                role: m.role,
                content: m.content,
                intent: m.intent || null,
                payload: m.payload || null,
                createdAt:
                  (m.createdAt instanceof Date ? m.createdAt.toISOString() : m.createdAt) ||
                  new Date().toISOString(),
              } as any).catch(() => {});
            });
          } catch {}
        }
        return nextList;
      });

      return normalizedAiMessage;
    } catch (err: any) {
      setIsThinking(false);
      setIsTyping(false);
      setGloryPhase(null);
      setStreamingText("");
      setThoughtText(null);
      if (err?.name === 'AbortError' || abortController.signal.aborted) {
        setOrbState("idle");
        return;
      }

      setOrbState("sad");
      setTimeout(() => setOrbState("idle"), 3000);
      const fallbackMsg =
        langParam === "bn"
          ? "সংযোগে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করো।"
          : "Connection error. Please try again.";
      setError(fallbackMsg);
      const errorResponse: AgentMessage = {
        id: 'err_' + Date.now(),
        role: "assistant",
        content: fallbackMsg,
        createdAt: new Date()
      };
      setMessages((items) => [...items, errorResponse]);
    } finally {
      setIsThinking(false);
      abortControllerRef.current = null;
    }
  }, [context, activeSessionId, messages, tokenStatus, isGuest, user, currentUserId, privacyMode]);

  const updateActionStatus = useCallback((messageId: string, actionId: string, status: ActionStatus, updates?: Partial<ActionRequest>) => {
    setMessages((prev) => prev.map((msg) => {
      if (msg.id !== messageId || !msg.actions) return msg;
      return {
        ...msg,
        actions: msg.actions.map((act) => act.id === actionId ? { ...act, status, ...updates } : act)
      };
    }));
  }, []);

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
    gloryPhase,
    gloryErrorCode,
    thoughtSummary,
    toolSteps,
    activeToolsCount,
    requestStartedAt,
    usedFeatures,
    lastUndo,
    undoLastBatch,
    refreshTokenStatus,
    isThinking,
    isTyping,
    streamingText,
    thoughtText,
    stopGeneration,
    error, 
    send, 
    setMessages,
    createNewSession,
    selectSession,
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
