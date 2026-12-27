'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  ChevronRight,
  Info,
  MessageSquare,
  MoreVertical,
  Pin,
  PinOff,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import { backNavigationStack } from '@/lib/backNavigationStack';
import { loadMessagesLocal } from '@/lib/ai/gloryChatHistory';
import { fetchGloryQuota, type GloryQuotaClientStatus } from '@/services/gloryClient';
import type { ChatSession } from '@/hooks/useAIAgent';
import GlassSearch, { type GlassSearchSuggestion } from '@/components/ui/GlassSearch';
import Toggle from '@/components/ui/Toggle';
import { AIOrbFace } from './AIOrbFace';
import { FIGI_CIRCLE_BG_COLOR, FIGI_CIRCLE_RING_COLOR, FIGI_POSTER_PATH } from './figiConfig';

export type AssistantCharacter = 'glory' | 'figi';

export interface GloryMenuPanelProps {
  isOpen: boolean;
  onClose: () => void;
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (sessionId: string) => void;
  onNewChat: () => void;
  onTogglePinSession: (sessionId: string) => void;
  onRequestDeleteSession: (session: { id: string; title: string }) => void;
  onRequestClearAll: () => void;
  assistantCharacter: AssistantCharacter;
  onSelectAssistant: (next: AssistantCharacter) => void;
  assistantEnabled: boolean;
  onToggleAssistantEnabled: (next: boolean) => void;
  notificationsEnabled: boolean;
  onToggleNotifications: (next: boolean) => void;
  userId: string | null;
  isLight: boolean;
  isBn: boolean;
}

interface SessionDetailsData {
  id: string;
  title: string;
  createdAt: string;
  lastMessageAt: string;
  messageCount: number;
  topic: string;
}

function formatShortDate(iso: string | undefined, isBn: boolean): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((todayStart - targetStart) / 86_400_000);
  if (diffDays === 0) return isBn ? 'আজ' : 'Today';
  if (diffDays === 1) return isBn ? 'গতকাল' : 'Yesterday';
  return d.toLocaleDateString(isBn ? 'bn-BD' : 'en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function formatDateTime(iso: string | undefined, isBn: boolean): string {
  if (!iso) return isBn ? 'অজানা' : 'Unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return isBn ? 'অজানা' : 'Unknown';
  return d.toLocaleString(isBn ? 'bn-BD' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function GloryMenuButton({
  onClick,
  ariaLabel,
  ariaExpanded,
}: {
  onClick: () => void;
  ariaLabel: string;
  ariaExpanded: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-haspopup="dialog"
      aria-expanded={ariaExpanded}
      title={ariaLabel}
      className="w-9 h-9 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--text)] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
    >
      <svg
        width="17"
        height="17"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
      >
        <line
          x1="4.5"
          y1="7.5"
          x2="15.5"
          y2="7.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <line
          x1="4.5"
          y1="12.5"
          x2="12"
          y2="12.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

export function GloryMenuPanel({
  isOpen,
  onClose,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewChat,
  onTogglePinSession,
  onRequestDeleteSession,
  onRequestClearAll,
  assistantCharacter,
  onSelectAssistant,
  assistantEnabled,
  onToggleAssistantEnabled,
  notificationsEnabled,
  onToggleNotifications,
  userId,
  isLight,
  isBn,
}: GloryMenuPanelProps) {
  const prefersReducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  const [viewAllOpen, setViewAllOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [allSearchOpen, setAllSearchOpen] = useState(false);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const [detailsModal, setDetailsModal] = useState<SessionDetailsData | null>(null);
  const [usageOpen, setUsageOpen] = useState(false);
  const [quota, setQuota] = useState<(GloryQuotaClientStatus & { used?: number; limit?: number }) | null>(null);
  const [quotaLoading, setQuotaLoading] = useState(false);

  const touchStartXRef = useRef<number | null>(null);
  const touchDeltaXRef = useRef<number>(0);
  const backStateRef = useRef({
    onClose,
    viewAllOpen,
    detailsModal,
  });
  backStateRef.current = { onClose, viewAllOpen, detailsModal };

  useEffect(() => {
    setMounted(true);
  }, []);

  // Reset sub-states when panel closes
  useEffect(() => {
    if (!isOpen) {
      setViewAllOpen(false);
      setSearchQuery('');
      setAllSearchOpen(false);
      setOpenRowMenuId(null);
    }
  }, [isOpen]);

  // Register Android/browser Back gesture ONLY on open/close (and only when Next.js __NA history state is active so popstate never triggers reload)
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    if (!(window.history.state as { __NA?: boolean } | null)?.__NA) return;
    let closedByBack = false;
    const token = backNavigationStack.push({
      subViewName: 'glory-menu-panel',
      onBack: () => {
        closedByBack = true;
        const latest = backStateRef.current;
        if (latest.detailsModal) {
          setDetailsModal(null);
        } else if (latest.viewAllOpen) {
          setViewAllOpen(false);
        } else {
          latest.onClose();
        }
      },
    });
    return () => {
      if (!closedByBack) {
        backNavigationStack.remove(token);
      }
    };
  }, [isOpen]);

  // Escape key close
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (detailsModal) setDetailsModal(null);
        else if (openRowMenuId) setOpenRowMenuId(null);
        else if (viewAllOpen) setViewAllOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, detailsModal, openRowMenuId, viewAllOpen, onClose]);

  // Close row action menu when clicking elsewhere inside panel
  useEffect(() => {
    if (!openRowMenuId) return;
    const closeRow = () => setOpenRowMenuId(null);
    document.addEventListener('pointerdown', closeRow);
    return () => document.removeEventListener('pointerdown', closeRow);
  }, [openRowMenuId]);

  // Fetch real usage data when Usage modal/section opens
  const handleOpenUsage = useCallback(async () => {
    setUsageOpen((prev) => !prev);
    if (!usageOpen) {
      setQuotaLoading(true);
      try {
        const res = await fetchGloryQuota(isBn ? 'bn' : 'en');
        if (res) setQuota(res as any);
      } finally {
        setQuotaLoading(false);
      }
    }
  }, [usageOpen, isBn]);

  const pinnedSessions = useMemo(
    () => sessions.filter((s) => Boolean(s.isPinned)),
    [sessions]
  );

  const recentSessions = useMemo(
    () => sessions.filter((s) => !s.isPinned).slice(0, 6),
    [sessions]
  );

  const filteredAllSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => (s.title || '').toLowerCase().includes(q));
  }, [sessions, searchQuery]);

  const allChatSuggestions = useMemo<GlassSearchSuggestion<ChatSession>[]>(() => {
    const q = searchQuery.trim();
    if (!q) return [];
    return filteredAllSessions.slice(0, 6).map((s) => ({
      id: s.id,
      title: s.title || (isBn ? 'নতুন আলাপ' : 'New Chat'),
      subtitle: formatShortDate(s.updated_at, isBn) || undefined,
      icon: <MessageSquare size={14} />,
      data: s,
    }));
  }, [filteredAllSessions, searchQuery, isBn]);

  const handleViewDetails = useCallback(
    async (session: ChatSession) => {
      setOpenRowMenuId(null);
      let msgCount = typeof session.messageCount === 'number' ? session.messageCount : 0;
      let topic = session.topicSummary || session.title || (isBn ? 'নতুন আলাপ' : 'New Chat');
      let createdAt = session.created_at || session.updated_at;
      let lastMessageAt = session.updated_at;

      try {
        const msgs = await loadMessagesLocal(userId, session.id);
        if (msgs.length > 0) {
          msgCount = msgs.length;
          const firstCreated = msgs[0]?.createdAt;
          const lastCreated = msgs[msgs.length - 1]?.createdAt;
          if (firstCreated) createdAt = new Date(firstCreated).toISOString();
          if (lastCreated) lastMessageAt = new Date(lastCreated).toISOString();
          if (!session.topicSummary && (!session.title || session.title === 'New Chat' || session.title === 'নতুন চ্যাট')) {
            const firstUser = msgs.find((m) => m.role === 'user' && m.content?.trim());
            if (firstUser?.content) {
              topic = firstUser.content.trim().slice(0, 80);
            }
          }
        }
      } catch {}

      setDetailsModal({
        id: session.id,
        title: session.title || (isBn ? 'নতুন আলাপ' : 'New Chat'),
        createdAt,
        lastMessageAt,
        messageCount: msgCount,
        topic,
      });
    },
    [userId, isBn]
  );

  const renderChatRow = (session: ChatSession) => {
    const isActive = session.id === activeSessionId;
    const isRowMenuOpen = openRowMenuId === session.id;
    const dateLabel = formatShortDate(session.updated_at, isBn);

    return (
      <div
        key={session.id}
        className="relative flex items-center gap-2 px-2 py-2 rounded-xl bg-transparent transition-colors hover:bg-[color-mix(in_srgb,var(--text)_5%,transparent)] active:bg-[color-mix(in_srgb,var(--text)_8%,transparent)]"
      >
        <button
          type="button"
          onClick={() => {
            onSelectSession(session.id);
            onClose();
          }}
          className="flex-1 min-w-0 flex items-center gap-2.5 text-left bg-transparent border-0 p-0 cursor-pointer"
        >
          <MessageSquare
            size={15}
            className="shrink-0 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <div
              className={`text-[13.5px] truncate leading-snug ${
                isActive ? 'font-semibold text-[var(--primary)] dark:text-[var(--secondary)]' : 'font-medium text-[var(--text)]'
              }`}
            >
              {session.title || (isBn ? 'নতুন আলাপ' : 'New Chat')}
            </div>
            {dateLabel ? (
              <div className="text-[11px] text-[var(--text-muted)] leading-tight mt-0.5">
                {dateLabel}
              </div>
            ) : null}
          </div>
        </button>

        <button
          type="button"
          aria-label={isBn ? 'চ্যাট অপশন' : 'Chat options'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setOpenRowMenuId((prev) => (prev === session.id ? null : session.id));
          }}
          className="w-8 h-8 rounded-full inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer shrink-0"
        >
          <MoreVertical size={15} />
        </button>

        {isRowMenuOpen && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute right-2 top-full mt-1 z-30 w-40 rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1 shadow-lg"
            role="menu"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenRowMenuId(null);
                onTogglePinSession(session.id);
              }}
              className="w-full px-3 py-2 text-left text-[12.5px] font-medium text-[var(--text)] hover:bg-[var(--surface-muted)] flex items-center gap-2 cursor-pointer"
            >
              {session.isPinned ? <PinOff size={14} /> : <Pin size={14} />}
              <span>
                {session.isPinned
                  ? isBn
                    ? 'আনপিন করুন'
                    : 'Unpin'
                  : isBn
                    ? 'পিন করুন'
                    : 'Pin'}
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => void handleViewDetails(session)}
              className="w-full px-3 py-2 text-left text-[12.5px] font-medium text-[var(--text)] hover:bg-[var(--surface-muted)] flex items-center gap-2 cursor-pointer"
            >
              <Info size={14} />
              <span>{isBn ? 'বিস্তারিত দেখুন' : 'View details'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenRowMenuId(null);
                onClose();
                onRequestDeleteSession({
                  id: session.id,
                  title: session.title || (isBn ? 'নতুন আলাপ' : 'New Chat'),
                });
              }}
              className="w-full px-3 py-2 text-left text-[12.5px] font-medium text-[var(--danger)] hover:bg-[var(--surface-muted)] flex items-center gap-2 cursor-pointer"
            >
              <Trash2 size={14} />
              <span>{isBn ? 'মুছুন' : 'Delete'}</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[120] flex justify-end" role="dialog" aria-modal="true" aria-label={isBn ? 'গ্লোরি এআই মেনু' : 'Glory AI menu'}>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.05 : 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/40"
            aria-hidden="true"
          />

          {/* Sliding Panel */}
          <motion.aside
            initial={prefersReducedMotion ? { opacity: 0 } : { x: '100%' }}
            animate={prefersReducedMotion ? { opacity: 1 } : { x: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { x: '100%' }}
            transition={
              prefersReducedMotion
                ? { duration: 0.1 }
                : { type: 'spring', stiffness: 360, damping: 36, mass: 0.85 }
            }
            onTouchStart={(e) => {
              touchStartXRef.current = e.touches[0]?.clientX ?? null;
              touchDeltaXRef.current = 0;
            }}
            onTouchMove={(e) => {
              if (touchStartXRef.current === null) return;
              touchDeltaXRef.current = (e.touches[0]?.clientX ?? 0) - touchStartXRef.current;
            }}
            onTouchEnd={() => {
              if (touchDeltaXRef.current > 72) {
                onClose();
              }
              touchStartXRef.current = null;
              touchDeltaXRef.current = 0;
            }}
            className="relative z-10 h-full w-[min(340px,88vw)] bg-[var(--background)] border-l border-[var(--border)] flex flex-col overflow-hidden"
            style={{
              paddingTop: 'var(--safe-area-top, env(safe-area-inset-top, 0px))',
              paddingBottom: 'var(--safe-area-bottom, env(safe-area-inset-bottom, 0px))',
            }}
          >
            {/* Panel Header */}
            {viewAllOpen ? (
              <div className="flex items-center justify-between px-2.5 h-12 min-h-[48px] shrink-0">
                <div className="flex items-center gap-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setViewAllOpen(false)}
                    aria-label={isBn ? 'পিছনে যান' : 'Back'}
                    className="w-10 h-10 min-w-[40px] min-h-[40px] rounded-full inline-flex items-center justify-center text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer shrink-0"
                  >
                    <ArrowLeft size={17} />
                  </button>
                  <span className="text-[14.5px] font-semibold text-[var(--text)] truncate">
                    {isBn ? 'সব চ্যাট' : 'All chats'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                  className="w-10 h-10 min-w-[40px] min-h-[40px] rounded-full inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer shrink-0"
                >
                  <X size={18} />
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between px-4 h-12 min-h-[48px] shrink-0">
                <span className="text-[16px] font-semibold text-[var(--text)]">
                  {isBn ? 'গ্লোরি এআই' : 'Glory AI'}
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                  className="w-10 h-10 min-w-[40px] min-h-[40px] -mr-1.5 rounded-full inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer shrink-0"
                >
                  <X size={18} />
                </button>
              </div>
            )}

            {/* Panel Body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-2 space-y-4">
              {viewAllOpen ? (
                /* VIEW ALL HISTORY WITH GLASS SEARCH & TOP CLEAR ALL */
                <div className="space-y-3">
                  <div className="relative flex items-center justify-between gap-2 min-h-[44px]">
                    <div
                      className={`transition-opacity duration-150 ${
                        allSearchOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'
                      }`}
                    >
                      {sessions.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onRequestClearAll();
                          }}
                          className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-transparent text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--danger)] transition-colors cursor-pointer"
                        >
                          <Trash2 size={13} />
                          <span>{isBn ? 'সব চ্যাট মুছুন' : 'Clear all chats'}</span>
                        </button>
                      )}
                    </div>
                    <GlassSearch
                      value={searchQuery}
                      onChange={setSearchQuery}
                      placeholder={isBn ? 'চ্যাট খুঁজুন…' : 'Search chats…'}
                      ariaLabel={isBn ? 'চ্যাট খুঁজুন' : 'Search chats'}
                      lang={isBn ? 'bn' : 'en'}
                      suggestions={allChatSuggestions}
                      onSelect={(item) => {
                        onSelectSession(item.data.id);
                        onClose();
                      }}
                      onOpenChange={setAllSearchOpen}
                      expandDirection="left"
                      openWidth="min(308px, calc(100vw - 72px))"
                    />
                  </div>

                  {filteredAllSessions.length === 0 ? (
                    <p className="text-center text-[13px] text-[var(--text-muted)] py-8">
                      {isBn ? 'কোনো চ্যাট পাওয়া যায়নি' : 'No matching chats'}
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {filteredAllSessions.map((s) => renderChatRow(s))}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* 5.1 CHAT HISTORY AT THE VERY TOP */}
                  <div className="space-y-3">
                    {/* Pinned Group (only if something is pinned) */}
                    {pinnedSessions.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="px-2 text-[11.5px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">
                          {isBn ? 'পিন করা' : 'Pinned'}
                        </div>
                        <div className="space-y-1.5">
                          {pinnedSessions.map((s) => renderChatRow(s))}
                        </div>
                      </div>
                    )}

                    {/* Recents Group (latest 5-6 unpinned chats) + quiet Clear all chats at top right */}
                    <div className="space-y-1.5">
                      <div className="px-2 flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">
                          {isBn ? 'সাম্প্রতিক' : 'Recents'}
                        </span>
                        {sessions.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onRequestClearAll();
                            }}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-transparent text-[11.5px] font-medium text-[var(--text-muted)] hover:text-[var(--danger)] transition-colors cursor-pointer"
                          >
                            <Trash2 size={12} />
                            <span>{isBn ? 'সব চ্যাট মুছুন' : 'Clear all chats'}</span>
                          </button>
                        )}
                      </div>
                      {recentSessions.length === 0 && pinnedSessions.length === 0 ? (
                        <div className="px-2.5 py-4 text-[12.5px] text-[var(--text-muted)]">
                          {isBn ? 'এখনো কোনো চ্যাট নেই' : 'No chats yet'}
                        </div>
                      ) : recentSessions.length === 0 ? (
                        <div className="px-2.5 py-2 text-[12px] text-[var(--text-muted)]">
                          {isBn ? 'আর কোনো সাম্প্রতিক চ্যাট নেই' : 'No other recent chats'}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {recentSessions.map((s) => renderChatRow(s))}
                        </div>
                      )}
                    </div>

                    {/* View all button (no extra horizontal line) */}
                    {sessions.length > 0 && (
                      <div className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => setViewAllOpen(true)}
                          className="w-full px-2 py-2 rounded-xl text-left text-[13px] font-medium text-[var(--secondary-ink)] hover:bg-[var(--surface-muted)] flex items-center justify-between transition-colors cursor-pointer"
                        >
                          <span>{isBn ? 'সব দেখুন' : 'View all'}</span>
                          <ChevronRight size={15} />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 5.2 SETTINGS ROWS */}
                  <div className="space-y-3 pt-1">
                    {/* Group 1: AI Assistants (Glory or Figi) + existing Toggle switch */}
                    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-[var(--text)]">
                          {isBn ? 'AI অ্যাসিস্ট্যান্টস' : 'AI Assistants'}
                        </span>
                        <Toggle
                          checked={assistantEnabled}
                          onChange={onToggleAssistantEnabled}
                          ariaLabel={
                            isBn
                              ? 'AI অ্যাসিস্ট্যান্ট চালু বা বন্ধ করুন'
                              : 'Toggle AI Assistants'
                          }
                        />
                      </div>
                      <div
                        className={`grid grid-cols-2 gap-2 transition-opacity duration-200 ${
                          assistantEnabled ? 'opacity-100' : 'opacity-45 pointer-events-none'
                        }`}
                      >
                        <button
                          type="button"
                          disabled={!assistantEnabled}
                          aria-disabled={!assistantEnabled}
                          onClick={() => {
                            if (assistantEnabled) onSelectAssistant('glory');
                          }}
                          className={`flex items-center gap-2.5 p-2 rounded-xl border text-left transition-colors ${
                            !assistantEnabled ? 'cursor-not-allowed' : 'cursor-pointer'
                          } ${
                            assistantEnabled && assistantCharacter === 'glory'
                              ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                              : 'border-[var(--border)] bg-[var(--surface-muted)] hover:bg-[var(--secondary-soft)]'
                          }`}
                        >
                          <div className="w-8 h-8 rounded-full overflow-hidden flex items-center justify-center shrink-0 bg-[var(--background)] border border-[var(--border)]">
                            <AIOrbFace
                              mood="idle"
                              isLight={isLight}
                              sizePx={28}
                              interactive={false}
                              cursorTrackingEnabled={false}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-[var(--text)] leading-tight">
                              Glory
                            </div>
                            <div className="text-[10.5px] text-[var(--text-muted)] leading-tight">
                              {isBn ? 'ক্লাসিক অর্ব' : 'Classic Orb'}
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          disabled={!assistantEnabled}
                          aria-disabled={!assistantEnabled}
                          onClick={() => {
                            if (assistantEnabled) onSelectAssistant('figi');
                          }}
                          className={`flex items-center gap-2.5 p-2 rounded-xl border text-left transition-colors ${
                            !assistantEnabled ? 'cursor-not-allowed' : 'cursor-pointer'
                          } ${
                            assistantEnabled && assistantCharacter === 'figi'
                              ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                              : 'border-[var(--border)] bg-[var(--surface-muted)] hover:bg-[var(--secondary-soft)]'
                          }`}
                        >
                          <div
                            className="w-8 h-8 rounded-full overflow-hidden shrink-0"
                            style={{
                              border: `1.5px solid ${FIGI_CIRCLE_RING_COLOR}`,
                              backgroundColor: FIGI_CIRCLE_BG_COLOR,
                            }}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={FIGI_POSTER_PATH}
                              alt="Figi"
                              className="w-full h-full object-cover pointer-events-none"
                              style={{ objectPosition: '50% 61.7%' }}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-[var(--text)] leading-tight">
                              Figi
                            </div>
                            <div className="text-[10.5px] text-[var(--text-muted)] leading-tight">
                              {isBn ? 'স্টাডি বাডি' : 'Study Buddy'}
                            </div>
                          </div>
                        </button>
                      </div>
                    </div>

                    {/* Group 2: Notifications & View usage (no horizontal divider line between items) */}
                    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden py-1">
                      {/* Notifications */}
                      <div
                        onClick={() => onToggleNotifications(!notificationsEnabled)}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Bell size={17} className="text-[var(--text-muted)] shrink-0" />
                          <span className="text-[13.5px] font-medium text-[var(--text)]">
                            {isBn ? 'নোটিফিকেশন' : 'Notifications'}
                          </span>
                        </div>
                        <div onClick={(e) => e.stopPropagation()} className="shrink-0 flex items-center">
                          <Toggle
                            checked={notificationsEnabled}
                            onChange={(next) => onToggleNotifications(next)}
                            ariaLabel={
                              isBn
                                ? 'নোটিফিকেশন চালু বা বন্ধ করুন'
                                : 'Toggle notifications'
                            }
                          />
                        </div>
                      </div>

                      {/* View usage */}
                      <div>
                        <button
                          type="button"
                          onClick={() => void handleOpenUsage()}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <BarChart3 size={17} className="text-[var(--text-muted)] shrink-0" />
                            <span className="text-[13.5px] font-medium text-[var(--text)]">
                              {isBn ? 'ব্যবহার দেখুন' : 'View usage'}
                            </span>
                          </div>
                          <ChevronRight
                            size={15}
                            className={`text-[var(--text-muted)] transition-transform ${
                              usageOpen ? 'rotate-90' : ''
                            }`}
                          />
                        </button>

                        {usageOpen && (
                          <div className="px-3.5 pb-3 pt-1.5 text-[12px] text-[var(--text-muted)] space-y-1 bg-[var(--surface-muted)]">
                            {quotaLoading ? (
                              <div>{isBn ? 'লোড হচ্ছে…' : 'Loading…'}</div>
                            ) : quota ? (
                              <>
                                <div className="flex justify-between">
                                  <span>{isBn ? 'আজ ব্যবহৃত টোকেন:' : 'Tokens used today:'}</span>
                                  <span className="font-semibold text-[var(--text)]">
                                    {typeof quota.used === 'number'
                                      ? quota.used.toLocaleString()
                                      : `${100 - Math.round(quota.limitLeftPercent)}%`}
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span>{isBn ? 'দৈনিক সীমা:' : 'Daily limit:'}</span>
                                  <span className="font-semibold text-[var(--text)]">
                                    {quota.isUnlimited || quota.limit === 0
                                      ? isBn
                                        ? 'সীমাহীন'
                                        : 'Unlimited'
                                      : typeof quota.limit === 'number'
                                        ? quota.limit.toLocaleString()
                                        : `${Math.round(quota.limitLeftPercent)}% left`}
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span>{isBn ? 'রিসেট সময়:' : 'Resets at:'}</span>
                                  <span className="font-medium text-[var(--text)]">
                                    {formatDateTime(quota.resetAtIso, isBn)}
                                  </span>
                                </div>
                              </>
                            ) : (
                              <div>
                                {isBn
                                  ? 'ব্যবহারের তথ্য পাওয়া যায়নি।'
                                  : 'Usage details unavailable.'}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Bottom Action: ONLY New chat fixed at the very bottom */}
            <div className="p-3.5 shrink-0 bg-[var(--background)]">
              <button
                type="button"
                onClick={() => {
                  onNewChat();
                  onClose();
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-on-primary text-[13.5px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                style={isLight ? { color: '#FFFFFF' } : undefined}
              >
                <SquarePen size={16} />
                <span>{isBn ? 'নতুন চ্যাট' : 'New chat'}</span>
              </button>
            </div>
          </motion.aside>

          {/* View Details Modal */}
          {detailsModal && (
            <div
              className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/45"
              onClick={() => setDetailsModal(null)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[15px] font-semibold text-[var(--text)]">
                    {isBn ? 'চ্যাটের বিস্তারিত' : 'Chat details'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setDetailsModal(null)}
                    aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                    className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="space-y-2 text-[13px]">
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {isBn ? 'শিরোনাম' : 'Title'}
                    </div>
                    <div className="font-medium text-[var(--text)]">{detailsModal.title}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {isBn ? 'তৈরির সময়' : 'Created'}
                    </div>
                    <div className="text-[var(--text)]">
                      {formatDateTime(detailsModal.createdAt, isBn)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {isBn ? 'শেষ মেসেজ' : 'Last message'}
                    </div>
                    <div className="text-[var(--text)]">
                      {formatDateTime(detailsModal.lastMessageAt, isBn)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {isBn ? 'মেসেজ সংখ্যা' : 'Messages'}
                    </div>
                    <div className="text-[var(--text)]">{detailsModal.messageCount}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {isBn ? 'বিষয়' : 'Topic'}
                    </div>
                    <div className="text-[var(--text)] line-clamp-2">{detailsModal.topic}</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export default GloryMenuPanel;
