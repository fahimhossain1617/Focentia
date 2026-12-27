'use client';

import React, {
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import {
  Camera01Icon,
  Cancel01Icon,
  File02Icon,
  GoogleDriveIcon,
  HeadphonesIcon,
  Image01Icon,
  Mic01Icon,
  Pdf01Icon,
  Pdf02Icon,
  PlusSignIcon,
  Tick02Icon,
  YoutubeIcon,
} from '@hugeicons/core-free-icons';
import { backNavigationStack } from '@/lib/backNavigationStack';
import { formatRealFileSize } from '@/lib/ai/attachmentStorage';
import { extractSupportedUrlsFromPaste } from '@/lib/ai/composerLinkUtils';
import type { GloryComposerAttachment, GloryMode } from '@/types/glory';
import { AttachmentPreviewModal } from './AttachmentPreviewModal';
import { ComposerInlineLinkRow } from './ComposerInlineLinkRow';
import { GloryDotWave } from './GloryDotWave';
import Spinner from '@/components/ui/Spinner';
import {
  GloryMaxGlow,
  MAX_GLOW_GRADIENT_DARK,
  MAX_GLOW_GRADIENT_LIGHT,
  useGloryMaxGlowState,
} from './GloryMaxGlow';
import './PromptBar.css';

export interface PromptBarSource {
  key: string;
  name: string;
  description?: string;
  icon?: ReactNode | IconSvgElement;
  onSelect?: () => void;
}

export interface PromptBarCommand {
  key: string;
  name: string;
  description?: string;
}

export interface PromptBarModel {
  key: string;
  name: string;
  tag?: string;
}

export interface PromptBarSendDetail {
  attachments: GloryComposerAttachment[];
  model?: PromptBarModel;
  effort: string;
  mode: GloryMode;
}

export interface PromptBarProps {
  placeholder?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  sources?: PromptBarSource[];
  commands?: PromptBarCommand[];
  models?: PromptBarModel[];
  defaultModel?: string;
  efforts?: string[];
  effort?: string;
  defaultEffort?: string;
  onEffortChange?: (effort: string) => void;
  attachments?: GloryComposerAttachment[];
  onAttachmentsChange?: (attachments: GloryComposerAttachment[]) => void;
  onRemoveAttachment?: (attachment: GloryComposerAttachment) => void;
  onPreviewAttachment?: (attachment: GloryComposerAttachment) => void;
  onAutoChip?: (chip: GloryComposerAttachment) => void;
  ownerId?: string | null;
  lang?: 'en' | 'bn';
  busy?: boolean;
  onSend?: (text: string, detail: PromptBarSendDetail) => void;
  onStop?: () => void;
  // Plus (+) menu configurable callbacks (6 items ONLY — NO Talk with Glory!)
  onPickCamera?: () => void;
  onPickPhotos?: () => void;
  onPickPdf?: () => void;
  onPickAudio?: () => void;
  onPickDriveLink?: () => void;
  onPickYouTubeLink?: () => void;
  onCreatePdf?: () => void;
  // Inline link row
  activeLinkKind?: 'drive' | 'youtube' | null;
  linkDraftUrl?: string;
  onLinkDraftUrlChange?: (value: string) => void;
  onLinkSubmit?: (url: string) => void;
  onLinkClose?: () => void;
  onHydrateDriveChips?: (chips: GloryComposerAttachment[]) => void;
  // Voice & Voice Call
  onVoiceCall?: () => void;
  isVoiceActive?: boolean;
  voiceAnalyser?: AnalyserNode | null;
  voiceElapsedSec?: number;
  voiceMaxSec?: number;
  isVoiceTranscribing?: boolean;
  voiceError?: string | null;
  canRetryVoice?: boolean;
  onVoiceStart?: () => void;
  onVoiceStop?: () => void;
  onVoiceCancel?: () => void;
  onVoiceRetry?: () => void;
  onDismissVoiceError?: () => void;
  // Optional layout tuning
  radius?: number;
  maxRows?: number;
  pressScale?: number;
  className?: string;
}

type Row = {
  key: string;
  name: string;
  description?: string;
  tag?: string;
  icon?: ReactNode | IconSvgElement;
  onSelect?: () => void;
};

type Token = { kind: 'slash'; query: string; start: number };

interface PortalPosition {
  left: number;
  top?: number;
  bottom?: number;
  placement: 'above' | 'below';
}

const DEFAULT_EFFORTS = ['Default', 'Max'];
const LINE_HEIGHT_PX = 24;
const AUTO_CHIP_WORD_LIMIT = 500;
const PLUS_MENU_WIDTH = 228;
const ANCHOR_GAP = 8;
const VIEWPORT_MARGIN = 12;

const getResponsiveEffortPopoverWidth = () => {
  if (typeof window === 'undefined') return 320;
  const w = window.innerWidth;
  if (w >= 1024) return 320;
  if (w >= 600) return 300;
  return 264;
};

const getResponsiveTrackHeight = () => {
  if (typeof window === 'undefined') return 32;
  const w = window.innerWidth;
  if (w >= 1024) return 32;
  if (w >= 600) return 30;
  return 28;
};

const countWords = (text: string): number => {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
};

const parseSlashToken = (draft: string): Token | null => {
  const m = /(^|\s)(\/)([\w-]*)$/.exec(draft);
  if (!m) return null;
  return { kind: 'slash', query: m[3].toLowerCase(), start: m.index + m[1].length };
};

const renderIcon = (icon: ReactNode | IconSvgElement, size: number) =>
  isValidElement(icon) ? (
    icon
  ) : (
    <HugeiconsIcon icon={icon as IconSvgElement} size={size} strokeWidth={1.8} />
  );

const getAttachmentIcon = (kind: GloryComposerAttachment['kind']): IconSvgElement => {
  switch (kind) {
    case 'pdf':
      return Pdf01Icon;
    case 'audio':
      return HeadphonesIcon;
    case 'drive':
      return GoogleDriveIcon;
    case 'youtube':
      return YoutubeIcon;
    case 'image':
      return Image01Icon;
    case 'text':
    default:
      return File02Icon;
  }
};

function detectIsDarkTheme(): boolean {
  if (typeof document === 'undefined') return true;
  const html = document.documentElement;
  const body = document.body;

  const htmlAttr = html.getAttribute('data-theme');
  if (htmlAttr === 'dark') return true;
  if (htmlAttr === 'light') return false;

  const bodyAttr = body?.getAttribute('data-theme');
  if (bodyAttr === 'dark') return true;
  if (bodyAttr === 'light') return false;

  if (html.classList.contains('dark') || body?.classList.contains('dark')) return true;
  if (html.classList.contains('light') || body?.classList.contains('light')) return false;

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return true;
}

function isEffortMax(efforts: string[], value: string): boolean {
  if (efforts.length < 2) return false;
  const lower = value.trim().toLowerCase();
  return lower === 'max' || efforts.indexOf(value) === efforts.length - 1;
}

function computeAnchorPos(
  anchorRect: DOMRect,
  popoverWidth: number,
  estimatedHeight: number
): PortalPosition {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = Math.max(
    VIEWPORT_MARGIN,
    Math.min(anchorRect.left, vw - popoverWidth - VIEWPORT_MARGIN)
  );
  const spaceAbove = anchorRect.top - ANCHOR_GAP;
  if (spaceAbove >= estimatedHeight || spaceAbove >= vh - anchorRect.bottom - ANCHOR_GAP) {
    return {
      left,
      bottom: Math.max(VIEWPORT_MARGIN, vh - anchorRect.top + ANCHOR_GAP),
      placement: 'above',
    };
  }
  return {
    left,
    top: Math.max(VIEWPORT_MARGIN, anchorRect.bottom + ANCHOR_GAP),
    placement: 'below',
  };
}

export const PromptBar: React.FC<PromptBarProps> = ({
  placeholder,
  value,
  onValueChange,
  sources,
  commands = [],
  models = [],
  defaultModel = '',
  efforts = DEFAULT_EFFORTS,
  effort,
  defaultEffort = 'Default',
  onEffortChange,
  attachments: controlledAttachments,
  onAttachmentsChange,
  onRemoveAttachment,
  onPreviewAttachment,
  onAutoChip,
  ownerId,
  lang = 'en',
  busy = false,
  onSend,
  onStop,
  onPickCamera,
  onPickPhotos,
  onPickPdf,
  onPickAudio,
  onPickDriveLink,
  onPickYouTubeLink,
  onCreatePdf,
  activeLinkKind = null,
  linkDraftUrl = '',
  onLinkDraftUrlChange,
  onLinkSubmit,
  onLinkClose,
  onHydrateDriveChips,
  onVoiceCall,
  isVoiceActive = false,
  voiceAnalyser = null,
  voiceElapsedSec = 0,
  voiceMaxSec = 180,
  isVoiceTranscribing = false,
  voiceError = null,
  canRetryVoice = false,
  onVoiceStart,
  onVoiceStop,
  onVoiceCancel,
  onVoiceRetry,
  onDismissVoiceError,
  radius = 22,
  maxRows = 5,
  pressScale = 0.96,
  className = '',
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const plusBtnRef = useRef<HTMLButtonElement>(null);
  const modeBtnRef = useRef<HTMLButtonElement>(null);
  const menuPortalRef = useRef<HTMLDivElement>(null);
  const effortPortalRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const isComposingRef = useRef(false);
  const textChipSeqRef = useRef(1);
  const prevControlledEffortRef = useRef<string | undefined>(effort);
  const isDraggingSliderRef = useRef(false);

  const [mounted, setMounted] = useState(false);
  const [isDark, setIsDark] = useState(true);
  const [internalDraft, setInternalDraft] = useState('');
  const [internalAttachments, setInternalAttachments] = useState<GloryComposerAttachment[]>([]);
  const [internalEffort, setInternalEffort] = useState<string>(() => {
    if (efforts.includes(defaultEffort)) return defaultEffort;
    return efforts[0] ?? 'Default';
  });
  const [plusOpen, setPlusOpen] = useState(false);
  const [effortOpen, setEffortOpen] = useState(false);
  const [draftEffortIndex, setDraftEffortIndex] = useState(0);
  const [dragFraction, setDragFraction] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [activeRow, setActiveRow] = useState(0);
  const [pressed, setPressed] = useState(false);
  const [previewItem, setPreviewItem] = useState<GloryComposerAttachment | null>(null);
  const [plusMenuPos, setPlusMenuPos] = useState<PortalPosition | null>(null);
  const [effortPos, setEffortPos] = useState<PortalPosition | null>(null);

  const {
    glowVisible,
    onMaxChosen,
    onDefaultChosen,
    onUserTyping,
    onSend: onSendGlow,
    onVoiceListening,
    onResetChat,
  } = useGloryMaxGlowState();

  const isControlledDraft = value !== undefined;
  const draft = isControlledDraft ? value : internalDraft;
  const setDraft = useCallback(
    (next: string) => {
      if (!isControlledDraft) setInternalDraft(next);
      onValueChange?.(next);
    },
    [isControlledDraft, onValueChange]
  );

  const isControlledAttachments = controlledAttachments !== undefined;
  const attachments = isControlledAttachments ? controlledAttachments : internalAttachments;
  const setAttachments = useCallback(
    (next: GloryComposerAttachment[]) => {
      if (!isControlledAttachments) setInternalAttachments(next);
      onAttachmentsChange?.(next);
    },
    [isControlledAttachments, onAttachmentsChange]
  );

  const currentEffort = effort !== undefined ? effort : internalEffort;
  const currentEffortIndex = useMemo(() => {
    const idx = efforts.indexOf(currentEffort);
    if (idx !== -1) return idx;
    return isEffortMax(efforts, currentEffort) ? Math.max(0, efforts.length - 1) : 0;
  }, [efforts, currentEffort]);

  const setCurrentEffort = useCallback(
    (next: string) => {
      prevControlledEffortRef.current = next;
      if (effort === undefined) setInternalEffort(next);
      onEffortChange?.(next);
    },
    [effort, onEffortChange]
  );

  const model = useMemo(
    () => models.find((m) => m.key === defaultModel) ?? models[0],
    [models, defaultModel]
  );

  const maxed = isEffortMax(efforts, currentEffort);
  const maxEffortIndex = Math.max(1, efforts.length - 1);

  useEffect(() => {
    setMounted(true);
    setIsDark(detectIsDarkTheme());

    const updateTheme = () => setIsDark(detectIsDarkTheme());
    const observer =
      typeof MutationObserver !== 'undefined' ? new MutationObserver(updateTheme) : null;
    if (observer && typeof document !== 'undefined') {
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'class'],
      });
      if (document.body) {
        observer.observe(document.body, {
          attributes: true,
          attributeFilter: ['data-theme', 'class'],
        });
      }
    }
    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    mq?.addEventListener?.('change', updateTheme);

    return () => {
      observer?.disconnect();
      mq?.removeEventListener?.('change', updateTheme);
    };
  }, []);

  // Sync voice listening state into Max glow state machine
  useEffect(() => {
    onVoiceListening(Boolean(isVoiceActive));
    if (isVoiceActive) {
      setPlusOpen(false);
      setEffortOpen(false);
    }
  }, [isVoiceActive, onVoiceListening]);

  // Reset glow when effort prop changes externally to Default (e.g., New Chat)
  useEffect(() => {
    if (effort === undefined) return;
    const prev = prevControlledEffortRef.current;
    prevControlledEffortRef.current = effort;
    if (prev !== undefined && prev !== effort && !isEffortMax(efforts, effort)) {
      onResetChat();
    }
  }, [effort, efforts, onResetChat]);

  // Build Plus (+) menu items strictly WITHOUT "Talk with Glory"
  const menuSources = useMemo<PromptBarSource[]>(() => {
    if (sources && sources.length > 0) {
      return sources.filter((item) => item.key !== 'talk_with_glory');
    }
    const items: PromptBarSource[] = [];
    if (onPickCamera) {
      items.push({
        key: 'camera',
        name: lang === 'bn' ? 'ক্যামেরা' : 'Camera',
        icon: Camera01Icon,
        onSelect: onPickCamera,
      });
    }
    if (onPickPhotos) {
      items.push({
        key: 'photos',
        name: lang === 'bn' ? 'ছবি / গ্যালারি' : 'Photos',
        icon: Image01Icon,
        onSelect: onPickPhotos,
      });
    }
    if (onPickPdf) {
      items.push({
        key: 'pdf',
        name: lang === 'bn' ? 'PDF ফাইল' : 'PDF file',
        icon: Pdf01Icon,
        onSelect: onPickPdf,
      });
    }
    if (onPickAudio) {
      items.push({
        key: 'audio',
        name: lang === 'bn' ? 'অডিও ফাইল' : 'Audio file',
        icon: HeadphonesIcon,
        onSelect: onPickAudio,
      });
    }
    if (onPickDriveLink) {
      items.push({
        key: 'drive',
        name: lang === 'bn' ? 'Google Drive লিংক' : 'Google Drive link',
        icon: GoogleDriveIcon,
        onSelect: onPickDriveLink,
      });
    }
    if (onPickYouTubeLink) {
      items.push({
        key: 'youtube',
        name: lang === 'bn' ? 'YouTube লিংক' : 'YouTube link',
        icon: YoutubeIcon,
        onSelect: onPickYouTubeLink,
      });
    }
    return items;
  }, [
    sources,
    lang,
    onPickCamera,
    onPickPhotos,
    onPickPdf,
    onPickAudio,
    onPickDriveLink,
    onPickYouTubeLink,
  ]);

  const menuId = useId();
  const slashToken = dismissed || effortOpen || isVoiceActive ? null : parseSlashToken(draft);
  const openMenuKind: 'at' | 'slash' | null =
    plusOpen && menuSources.length > 0
      ? 'at'
      : slashToken && commands.length > 0
        ? 'slash'
        : null;
  const slashQuery = openMenuKind === 'slash' ? (slashToken?.query ?? '') : '';

  const menuList = useMemo<Row[]>(() => {
    if (openMenuKind === 'at') return menuSources;
    if (openMenuKind === 'slash') {
      return commands.filter((c) => c.name.replace(/^\//, '').toLowerCase().startsWith(slashQuery));
    }
    return [];
  }, [openMenuKind, slashQuery, menuSources, commands]);

  const cursor = Math.min(activeRow, Math.max(0, menuList.length - 1));
  const hasReadyAttachment = attachments.some((a) => !a.loading && !a.error);
  const canSend = draft.trim().length > 0 || hasReadyAttachment;

  const actionState: 'stop-voice' | 'processing' | 'stop' | 'send' | 'call' = isVoiceActive
    ? 'stop-voice'
    : isVoiceTranscribing
      ? 'processing'
      : busy
        ? 'stop'
        : canSend
          ? 'send'
          : 'call';
  const sendIconKey: 'stop' | 'processing' | 'send' | 'call' =
    actionState === 'stop' || actionState === 'stop-voice' ? 'stop' : actionState;
  const actionDisabled = actionState === 'processing' || (actionState === 'call' && !onVoiceCall);

  const focusInput = useCallback(() => {
    if (!isVoiceActive) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [isVoiceActive]);

  const closeMenus = useCallback(() => {
    setPlusOpen(false);
    setEffortOpen(false);
    setDragFraction(null);
    isDraggingSliderRef.current = false;
  }, []);

  // Recompute anchored portal positions on open, resize, or scroll
  const updatePlusPosition = useCallback(() => {
    const anchor = plusBtnRef.current;
    if (!anchor) return;
    const estHeight = Math.min(360, Math.max(1, menuList.length) * 38 + 14);
    setPlusMenuPos(computeAnchorPos(anchor.getBoundingClientRect(), PLUS_MENU_WIDTH, estHeight));
  }, [menuList.length]);

  const updateEffortPosition = useCallback(() => {
    const anchor = modeBtnRef.current;
    if (!anchor) return;
    setEffortPos(
      computeAnchorPos(anchor.getBoundingClientRect(), getResponsiveEffortPopoverWidth(), 84)
    );
  }, []);

  useLayoutEffect(() => {
    if (!openMenuKind) {
      setPlusMenuPos(null);
      return;
    }
    updatePlusPosition();
    const onReflow = () => updatePlusPosition();
    window.addEventListener('resize', onReflow);
    window.addEventListener('scroll', onReflow, true);
    return () => {
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('scroll', onReflow, true);
    };
  }, [openMenuKind, updatePlusPosition]);

  useLayoutEffect(() => {
    if (!effortOpen) {
      setEffortPos(null);
      return;
    }
    updateEffortPosition();
    const onReflow = () => updateEffortPosition();
    window.addEventListener('resize', onReflow);
    window.addEventListener('scroll', onReflow, true);
    return () => {
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('scroll', onReflow, true);
    };
  }, [effortOpen, updateEffortPosition]);

  // Register Android Back button for open portal menus / popovers
  useEffect(() => {
    const anyOpen = Boolean(openMenuKind || effortOpen);
    if (!anyOpen) return undefined;
    let closedByBack = false;
    const token = backNavigationStack.push({
      subViewName: effortOpen ? 'glory_effort_popover' : 'glory_plus_menu',
      onBack: () => {
        closedByBack = true;
        closeMenus();
        setDismissed(true);
      },
    });
    return () => {
      if (!closedByBack) {
        backNavigationStack.remove(token);
      }
    };
  }, [openMenuKind, effortOpen, closeMenus]);

  // Close menus on outside pointerdown or Escape
  useEffect(() => {
    if (!openMenuKind && !effortOpen) return undefined;
    const onPointerDown = (e: globalThis.PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        rootRef.current?.contains(target) ||
        menuPortalRef.current?.contains(target) ||
        effortPortalRef.current?.contains(target)
      ) {
        return;
      }
      closeMenus();
      setDismissed(true);
    };
    const onWindowKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenus();
        setDismissed(true);
        focusInput();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onWindowKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onWindowKeyDown);
    };
  }, [openMenuKind, effortOpen, closeMenus, focusInput]);

  // Auto-grow textarea up to maxRows (5 lines at 24px = 120px), then scroll
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el || isVoiceActive) return;
    el.style.height = '0px';
    const maxHeight = LINE_HEIGHT_PX * maxRows;
    const nextHeight = Math.max(LINE_HEIGHT_PX, Math.min(el.scrollHeight, maxHeight));
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [draft, maxRows, isVoiceActive]);

  // Commit effort choice from 2-stop slider & drive Max glow state machine
  const commitEffortIndex = useCallback(
    (idx: number) => {
      const safeIdx = Math.max(0, Math.min(efforts.length - 1, idx));
      const chosenEffort = efforts[safeIdx] ?? 'Default';
      const chosenIsMax = isEffortMax(efforts, chosenEffort);
      setCurrentEffort(chosenEffort);
      setDraftEffortIndex(safeIdx);
      setDragFraction(null);
      isDraggingSliderRef.current = false;
      setEffortOpen(false);

      if (chosenIsMax) {
        onMaxChosen(draft.trim().length > 0);
      } else {
        onDefaultChosen();
      }
      focusInput();
    },
    [efforts, setCurrentEffort, onMaxChosen, onDefaultChosen, draft, focusInput]
  );

  // Convert >500-word text into a lossless .txt chip attachment
  const convertTextToChip = useCallback(
    (fullText: string, remainingDraft: string) => {
      const existingCount = attachments.filter((a) => a.kind === 'text').length;
      const nextNum = Math.max(textChipSeqRef.current, existingCount + 1);
      textChipSeqRef.current = nextNum + 1;
      const id = `txt_${Date.now()}`;
      const name = `pasted-text-${nextNum}.txt`;
      const sizeBytes = new Blob([fullText]).size;
      const chip: GloryComposerAttachment = {
        id,
        kind: 'text',
        name,
        size: sizeBytes,
        mime: 'text/plain',
        textContent: fullText,
        payload: {
          id,
          kind: 'text',
          mimeType: 'text/plain',
          name,
          textContent: fullText,
          sizeBytes,
        },
      };
      setAttachments([...attachments, chip]);
      setDraft(remainingDraft);
      onAutoChip?.(chip);
    },
    [attachments, setAttachments, setDraft, onAutoChip]
  );

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData?.getData('text/plain') || '';
    if (!pasted) return;

    const el = e.currentTarget;
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;

    const extracted = extractSupportedUrlsFromPaste(pasted, attachments, lang);
    const hasExtractedUrls = extracted.addedChips.length > 0;
    const urlWasRemovedFromPaste =
      extracted.remainingText.trim() !== pasted.trim() &&
      extracted.remainingText.length < pasted.length;

    if (hasExtractedUrls || urlWasRemovedFromPaste) {
      e.preventDefault();
      if (hasExtractedUrls) {
        setAttachments([...attachments, ...extracted.addedChips]);
        if (extracted.driveChipsToHydrate.length > 0) {
          onHydrateDriveChips?.(extracted.driveChipsToHydrate);
        }
      }

      const rem = extracted.remainingText;
      if (rem.length > 0) {
        onUserTyping();
        if (countWords(rem) > AUTO_CHIP_WORD_LIMIT) {
          const surrounding = (draft.slice(0, start) + draft.slice(end)).trim();
          convertTextToChip(rem, surrounding);
        } else {
          const before = draft.slice(0, start);
          const after = draft.slice(end);
          const sepBefore = before && !/\s$/.test(before) ? ' ' : '';
          const sepAfter = after && !/^\s/.test(after) ? ' ' : '';
          const merged = `${before}${sepBefore}${rem}${sepAfter}${after}`;
          if (countWords(merged) > AUTO_CHIP_WORD_LIMIT) {
            convertTextToChip(merged, '');
          } else {
            setDraft(merged);
            const caret = (before + sepBefore + rem).length;
            requestAnimationFrame(() => {
              if (inputRef.current) {
                inputRef.current.selectionStart = caret;
                inputRef.current.selectionEnd = caret;
              }
            });
          }
        }
      }
      setDismissed(false);
      closeMenus();
      return;
    }

    if (countWords(pasted) > AUTO_CHIP_WORD_LIMIT) {
      e.preventDefault();
      onUserTyping();
      const remaining = (draft.slice(0, start) + draft.slice(end)).trim();
      convertTextToChip(pasted, remaining);
      setDismissed(false);
      closeMenus();
      return;
    }

    // Normal text paste will also fire onChange -> onUserTyping()
    onUserTyping();
  };

  const handleTextChange = (nextVal: string) => {
    onUserTyping();
    if (!isComposingRef.current && countWords(nextVal) > AUTO_CHIP_WORD_LIMIT) {
      convertTextToChip(nextVal, '');
      setDismissed(false);
      closeMenus();
      setActiveRow(0);
      return;
    }
    setDraft(nextVal);
    setDismissed(false);
    closeMenus();
    setActiveRow(0);
  };

  const handleCompositionEnd = (e: React.CompositionEvent<HTMLTextAreaElement>) => {
    isComposingRef.current = false;
    onUserTyping();
    const nextVal = e.currentTarget.value;
    if (countWords(nextVal) > AUTO_CHIP_WORD_LIMIT) {
      convertTextToChip(nextVal, '');
    }
  };

  const handleRemove = (att: GloryComposerAttachment) => {
    if (onRemoveAttachment) {
      onRemoveAttachment(att);
    } else {
      setAttachments(attachments.filter((a) => a.id !== att.id));
    }
    focusInput();
  };

  const handlePreview = (att: GloryComposerAttachment) => {
    if (onPreviewAttachment) {
      onPreviewAttachment(att);
    } else {
      setPreviewItem(att);
    }
  };

  const pickMenuRow = (row: Row) => {
    if (openMenuKind === 'at') {
      setPlusOpen(false);
      setDismissed(false);
      row.onSelect?.();
      focusInput();
      return;
    }
    const head = slashToken ? draft.slice(0, slashToken.start) : draft;
    setDraft(`${head}${row.name} `);
    setPlusOpen(false);
    setDismissed(false);
    onUserTyping();
    focusInput();
  };

  const send = () => {
    if (!canSend || busy || isVoiceActive) return;
    const mode: GloryMode = maxed ? 'max' : 'default';
    onSendGlow();
    onSend?.(draft.trim(), {
      attachments,
      model,
      effort: currentEffort,
      mode,
    });
    setDraft('');
    if (!isControlledAttachments) {
      setInternalAttachments([]);
    }
    setDismissed(false);
    closeMenus();
    focusInput();
  };

  const onTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || isComposingRef.current) return;
    if (openMenuKind && menuList.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveRow(
          (cursor + (e.key === 'ArrowDown' ? 1 : menuList.length - 1)) % menuList.length
        );
        return;
      }
      if ((e.key === 'Enter' && !e.shiftKey) || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault();
        pickMenuRow(menuList[cursor]);
        return;
      }
    }
    if (e.key === 'Escape') {
      if (openMenuKind || effortOpen) {
        e.preventDefault();
        setDismissed(true);
        closeMenus();
      }
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  // Slider pointer math: circle sits 3px inside the track, so end-stop center = trackHeight / 2
  const fractionFromClientX = (clientX: number): number => {
    const track = sliderRef.current;
    if (!track) return 0;
    const rect = track.getBoundingClientRect();
    const halfTrack = getResponsiveTrackHeight() / 2;
    const usable = Math.max(1, rect.width - halfTrack * 2);
    return Math.max(0, Math.min(1, (clientX - (rect.left + halfTrack)) / usable));
  };

  const handleSliderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    isDraggingSliderRef.current = true;
    const frac = fractionFromClientX(e.clientX);
    setDragFraction(frac);
    setDraftEffortIndex(frac >= 0.5 ? maxEffortIndex : 0);
  };

  const handleSliderPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingSliderRef.current) return;
    const frac = fractionFromClientX(e.clientX);
    setDragFraction(frac);
    setDraftEffortIndex(frac >= 0.5 ? maxEffortIndex : 0);
  };

  const handleSliderPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingSliderRef.current) return;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const frac = fractionFromClientX(e.clientX);
    const chosenIdx = frac >= 0.5 ? maxEffortIndex : 0;
    commitEffortIndex(chosenIdx);
  };

  const handleSliderKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'End') {
      e.preventDefault();
      setDraftEffortIndex(maxEffortIndex);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'Home') {
      e.preventDefault();
      setDraftEffortIndex(0);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      commitEffortIndex(draftEffortIndex);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeMenus();
      focusInput();
    }
  };

  const imageAttachments = attachments.filter((a) => a.kind === 'image');
  const fileAttachments = attachments.filter((a) => a.kind !== 'image');

  const resolvedPlaceholder = isVoiceTranscribing
    ? lang === 'bn'
      ? 'প্রসেস হচ্ছে…'
      : 'Processing…'
    : placeholder ?? (lang === 'bn' ? 'গ্লোরিকে যেকোনো কিছু জিজ্ঞাসা করো...' : 'Ask Glory anything...');
  const listeningLabel = lang === 'bn' ? 'শুনছি…' : 'Listening…';
  const clampedVoiceElapsed = Math.max(0, Math.min(voiceMaxSec, Math.floor(voiceElapsedSec)));
  const voiceMins = Math.floor(clampedVoiceElapsed / 60);
  const voiceSecs = clampedVoiceElapsed % 60;
  const voiceTimerText = `${voiceMins}:${voiceSecs < 10 ? `0${voiceSecs}` : voiceSecs}`;
  const voiceRemainingSec = Math.max(0, voiceMaxSec - clampedVoiceElapsed);
  const showVoiceCountdown =
    clampedVoiceElapsed >= Math.max(0, voiceMaxSec - 30) && clampedVoiceElapsed < voiceMaxSec;
  const voiceCountdownText = showVoiceCountdown
    ? lang === 'bn'
      ? `${String(voiceRemainingSec).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)])} সেকেন্ড বাকি`
      : voiceRemainingSec === 1
        ? '1 second left'
        : `${voiceRemainingSec} seconds left`
    : null;

  const actionAriaLabel =
    actionState === 'stop-voice'
      ? lang === 'bn'
        ? 'রেকর্ডিং থামাও'
        : 'Stop recording'
      : actionState === 'processing'
        ? lang === 'bn'
          ? 'প্রসেস হচ্ছে'
          : 'Processing'
        : actionState === 'stop'
          ? lang === 'bn'
            ? 'থামাও'
            : 'Stop'
          : actionState === 'send'
            ? lang === 'bn'
              ? 'পাঠাও'
              : 'Send'
            : lang === 'bn'
              ? 'Glory-র সাথে কথা বলো'
              : 'Talk with Glory';

  const handleActionClick = () => {
    if (actionState === 'processing') {
      return;
    } else if (actionState === 'stop-voice') {
      onVoiceStop?.();
    } else if (actionState === 'stop') {
      onStop?.();
    } else if (actionState === 'send') {
      send();
    } else {
      closeMenus();
      onVoiceCall?.();
    }
  };

  const sliderFraction =
    dragFraction !== null ? dragFraction : maxEffortIndex > 0 ? draftEffortIndex / maxEffortIndex : 0;
  const draftEffortLabel = efforts[draftEffortIndex] ?? (draftEffortIndex >= maxEffortIndex ? 'Max' : 'Default');
  const draftIsMax = draftEffortIndex >= maxEffortIndex && efforts.length > 1;
  const sliderAtMax = draftIsMax || sliderFraction >= 0.5;
  const maxGradient = isDark ? MAX_GLOW_GRADIENT_DARK : MAX_GLOW_GRADIENT_LIGHT;
  const thumbLeftStyle = `calc((var(--pb-track-h) / 2) + ${sliderFraction} * (100% - var(--pb-track-h)))`;

  return (
    <div
      ref={rootRef}
      className={`prompt-bar${className ? ` ${className}` : ''}`}
      data-busy={busy ? '' : undefined}
      style={
        {
          '--pb-radius': `${radius}px`,
          '--pb-press': pressScale,
        } as CSSProperties
      }
    >
      {/* Inline Voice Error Bar */}
      {voiceError && !isVoiceActive ? (
        <div className="prompt-bar__voice-error" role="alert">
          <span className="prompt-bar__voice-error-text">{voiceError}</span>
          {canRetryVoice && onVoiceRetry ? (
            <button
              type="button"
              className="prompt-bar__voice-error-retry"
              onClick={onVoiceRetry}
            >
              {lang === 'bn' ? 'আবার চেষ্টা' : 'Retry'}
            </button>
          ) : null}
          {onDismissVoiceError ? (
            <button
              type="button"
              className="prompt-bar__voice-error-close"
              aria-label={lang === 'bn' ? 'বন্ধ করো' : 'Dismiss error'}
              onClick={onDismissVoiceError}
            >
              <HugeiconsIcon icon={Cancel01Icon} size={13} strokeWidth={2.2} />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Single Composer Container */}
      <div
        className="prompt-bar__field"
        role="presentation"
        onPointerDown={(e) => {
          if (e.target === e.currentTarget || e.target === inputRef.current) {
            closeMenus();
          }
        }}
        onClick={(e) => {
          const target = e.target as Element;
          if (!target.closest('button') && !target.closest('input')) {
            focusInput();
          }
        }}
      >
        {/* Fluted-glass Max glow behind everything (z-index: -1) */}
        <GloryMaxGlow visible={glowVisible} />

        {/* Dot wave along bottom edge during voice typing (always mounted, clears after fade) */}
        <GloryDotWave
          analyser={voiceAnalyser ?? null}
          active={Boolean(isVoiceActive)}
          height={64}
          className="prompt-bar__dot-wave"
        />

        {/* Inline Google Drive / YouTube Link Row */}
        {activeLinkKind && !isVoiceActive ? (
          <div className="prompt-bar__inline-link">
            <ComposerInlineLinkRow
              kind={activeLinkKind}
              draftUrl={linkDraftUrl}
              onDraftUrlChange={(val) => onLinkDraftUrlChange?.(val)}
              onSubmit={(url) => onLinkSubmit?.(url)}
              onClose={() => onLinkClose?.()}
              lang={lang}
            />
          </div>
        ) : null}

        {/* Compact Attachment Chips */}
        {attachments.length > 0 ? (
          <div className="prompt-bar__attachments">
            {imageAttachments.map((att) => {
              const thumbSrc =
                att.thumbnail ||
                (att.payload?.inlineBase64
                  ? att.payload.inlineBase64.startsWith('data:')
                    ? att.payload.inlineBase64
                    : `data:${att.payload.mimeType || att.mime || 'image/jpeg'};base64,${att.payload.inlineBase64}`
                  : att.url || '');
              return (
                <div key={att.id} className="prompt-bar__thumb">
                  <button
                    type="button"
                    className="prompt-bar__thumb-btn"
                    aria-label={lang === 'bn' ? `${att.name} প্রিভিউ` : `Preview ${att.name}`}
                    onClick={() => handlePreview(att)}
                  >
                    {thumbSrc ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={thumbSrc} alt={att.name} />
                    ) : (
                      <HugeiconsIcon icon={Image01Icon} size={18} strokeWidth={1.8} />
                    )}
                  </button>
                  {att.loading ? (
                    <span className="prompt-bar__thumb-loading" aria-hidden="true">
                      <span className="prompt-bar__spinner" />
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className="prompt-bar__thumb-x"
                    aria-label={lang === 'bn' ? `${att.name} সরাও` : `Remove ${att.name}`}
                    onClick={() => handleRemove(att)}
                  >
                    <HugeiconsIcon icon={Cancel01Icon} size={10} strokeWidth={2.5} />
                  </button>
                </div>
              );
            })}

            {fileAttachments.map((att) => {
              const isUploading =
                att.loading ||
                (typeof att.uploadProgress === 'number' &&
                  att.uploadProgress >= 0 &&
                  att.uploadProgress < 100);
              const subLabel = att.error
                ? att.error
                : isUploading
                  ? typeof att.uploadProgress === 'number'
                    ? `${Math.round(att.uploadProgress)}%`
                    : ''
                  : att.size > 0
                    ? formatRealFileSize(att.size)
                    : '';

              return (
                <div
                  key={att.id}
                  className="prompt-bar__chip"
                  data-error={att.error ? '' : undefined}
                >
                  <button
                    type="button"
                    className="prompt-bar__chip-main"
                    aria-label={lang === 'bn' ? `${att.name} প্রিভিউ` : `Preview ${att.name}`}
                    onClick={() => handlePreview(att)}
                  >
                    <span className="prompt-bar__chip-icon" aria-hidden="true">
                      {isUploading && typeof att.uploadProgress !== 'number' ? (
                        <span className="prompt-bar__spinner" />
                      ) : (
                        <HugeiconsIcon
                          icon={getAttachmentIcon(att.kind)}
                          size={15}
                          strokeWidth={1.8}
                        />
                      )}
                    </span>
                    <span className="prompt-bar__chip-name" title={att.name}>
                      {att.name}
                    </span>
                    {isUploading && typeof att.uploadProgress === 'number' ? (
                      <span className="prompt-bar__chip-progress" aria-hidden="true">
                        <span
                          className="prompt-bar__chip-progress-fill"
                          style={{
                            width: `${Math.max(4, Math.min(100, att.uploadProgress))}%`,
                          }}
                        />
                      </span>
                    ) : subLabel ? (
                      <span className="prompt-bar__chip-sub">{subLabel}</span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    className="prompt-bar__chip-x"
                    aria-label={lang === 'bn' ? `${att.name} সরাও` : `Remove ${att.name}`}
                    onClick={() => handleRemove(att)}
                  >
                    <HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={2.3} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : null}

        {/* Top Slot: Read-only "Listening…" with live timer & 30s warning OR transparent borderless textarea */}
        <div className="prompt-bar__input-slot">
          {isVoiceActive ? (
            <div className="prompt-bar__listening-label" role="status" aria-live="polite">
              <span>{listeningLabel}</span>
              {' '}
              <span className="prompt-bar__listening-timer">{voiceTimerText}</span>
              {voiceCountdownText ? (
                <>
                  {' '}
                  <span className="prompt-bar__listening-warn">{voiceCountdownText}</span>
                </>
              ) : null}
            </div>
          ) : (
            <textarea
              ref={inputRef}
              className="prompt-bar__input"
              rows={1}
              value={draft}
              readOnly={isVoiceTranscribing}
              placeholder={resolvedPlaceholder}
              aria-label={lang === 'bn' ? 'প্রম্পট' : 'Prompt'}
              aria-autocomplete="list"
              aria-controls={openMenuKind ? menuId : undefined}
              aria-activedescendant={
                openMenuKind && menuList.length ? `${menuId}-${cursor}` : undefined
              }
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={handleCompositionEnd}
              onPaste={handlePaste}
              onChange={(e) => handleTextChange(e.target.value)}
              onKeyDown={onTextareaKeyDown}
            />
          )}
        </div>

        {/* Bottom Single Row Toolbar */}
        <div className="prompt-bar__bar">
          {/* + / × button (exact same element, rotates 45deg in place) */}
          {menuSources.length > 0 || isVoiceActive ? (
            <button
              ref={plusBtnRef}
              type="button"
              className="prompt-bar__icon-btn prompt-bar__plus"
              aria-label={
                isVoiceActive
                  ? lang === 'bn'
                    ? 'ভয়েস রেকর্ডিং বাতিল করো'
                    : 'Cancel voice recording'
                  : lang === 'bn'
                    ? 'ফাইল ও অপশন যোগ করো'
                    : 'Add files and options'
              }
              aria-haspopup={isVoiceActive ? undefined : 'listbox'}
              aria-expanded={isVoiceActive ? undefined : plusOpen}
              data-rotated={plusOpen || isVoiceActive ? '' : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (isVoiceActive) {
                  onVoiceCancel?.();
                  return;
                }
                setDismissed(true);
                setEffortOpen(false);
                setActiveRow(0);
                setPlusOpen((prev) => !prev);
              }}
            >
              <HugeiconsIcon icon={PlusSignIcon} size={18} strokeWidth={2} />
            </button>
          ) : null}

          {/* Plain unboxed mode label button (Default / Max) */}
          {efforts.length > 0 ? (
            <button
              ref={modeBtnRef}
              type="button"
              className="prompt-bar__mode-btn"
              aria-label={
                lang === 'bn'
                  ? `মোড: ${currentEffort}`
                  : `Mode: ${currentEffort}`
              }
              aria-haspopup="dialog"
              aria-expanded={effortOpen}
              data-hidden={isVoiceActive ? '' : undefined}
              tabIndex={isVoiceActive ? -1 : 0}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (isVoiceActive) return;
                setDismissed(true);
                setPlusOpen(false);
                setDraftEffortIndex(currentEffortIndex);
                setDragFraction(null);
                setEffortOpen((prev) => !prev);
              }}
            >
              {currentEffort}
            </button>
          ) : null}

          <span className="prompt-bar__spacer" />

          {/* Mic button (fades out cleanly during voice typing & processing) */}
          {onVoiceStart ? (
            <button
              type="button"
              className="prompt-bar__icon-btn prompt-bar__mic"
              aria-label={lang === 'bn' ? 'ভয়েস ইনপুট' : 'Voice input'}
              data-hidden={isVoiceActive || isVoiceTranscribing ? '' : undefined}
              tabIndex={isVoiceActive || isVoiceTranscribing ? -1 : 0}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (isVoiceActive || isVoiceTranscribing) return;
                closeMenus();
                setDismissed(true);
                onVoiceStart();
              }}
            >
              <HugeiconsIcon icon={Mic01Icon} size={18} strokeWidth={1.9} />
            </button>
          ) : null}

          {/* Filled 32px circle primary button with cross-fading states */}
          <button
            type="button"
            className="prompt-bar__send"
            disabled={actionDisabled}
            aria-label={actionAriaLabel}
            data-pressed={pressed ? '' : undefined}
            data-processing={actionState === 'processing' ? '' : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              if (e.button !== 0 || actionDisabled) return;
              setPressed(true);
            }}
            onPointerUp={() => setPressed(false)}
            onPointerCancel={() => setPressed(false)}
            onPointerLeave={() => setPressed(false)}
            onClick={handleActionClick}
          >
            <span className="prompt-bar__send-stack" aria-hidden="true">
              <span key={sendIconKey} className="prompt-bar__send-layer" data-active="">
                {sendIconKey === 'processing' ? (
                  <Spinner
                    size={18}
                    tone="current"
                    label={lang === 'bn' ? 'প্রসেস হচ্ছে' : 'Processing'}
                  />
                ) : sendIconKey === 'stop' ? (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                    <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor" />
                  </svg>
                ) : sendIconKey === 'send' ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M12 19V5M12 5L6 11M12 5L18 11"
                      stroke="currentColor"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none">
                    <line x1="5" y1="9" x2="5" y2="15" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                    <line x1="8.5" y1="6" x2="8.5" y2="18" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                    <line x1="12" y1="4" x2="12" y2="20" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                    <line x1="15.5" y1="7" x2="15.5" y2="17" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                    <line x1="19" y1="9.5" x2="19" y2="14.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                  </svg>
                )}
              </span>
            </span>
          </button>
        </div>
      </div>

      {/* Portal: + Menu (or slash commands menu) anchored 8px above + button */}
      {mounted && openMenuKind && plusMenuPos
        ? createPortal(
            <div
              ref={menuPortalRef}
              id={menuId}
              className="prompt-bar__portal-menu"
              role="listbox"
              data-placement={plusMenuPos.placement}
              aria-label={
                openMenuKind === 'at'
                  ? lang === 'bn'
                    ? 'সংযুক্ত করার অপশন'
                    : 'Add attachment'
                  : lang === 'bn'
                    ? 'কমান্ড'
                    : 'Commands'
              }
              style={{
                left: plusMenuPos.left,
                top: plusMenuPos.top,
                bottom: plusMenuPos.bottom,
              }}
            >
              {menuList.map((row, i) => (
                <button
                  key={row.key}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  id={`${menuId}-${i}`}
                  aria-selected={i === cursor}
                  data-active={i === cursor ? '' : undefined}
                  className="prompt-bar__row"
                  onMouseDown={(e) => e.preventDefault()}
                  onPointerMove={(e) => {
                    if (e.pointerType === 'mouse') setActiveRow(i);
                  }}
                  onClick={() => pickMenuRow(row)}
                >
                  {openMenuKind === 'at' && row.icon ? (
                    <span className="prompt-bar__row-icon">{renderIcon(row.icon, 16)}</span>
                  ) : null}
                  <span className="prompt-bar__row-name">{row.name}</span>
                  {row.description ? (
                    <span className="prompt-bar__row-desc">{row.description}</span>
                  ) : null}
                  {row.key === model?.key ? (
                    <span className="prompt-bar__row-check" data-on="">
                      <HugeiconsIcon icon={Tick02Icon} size={13} strokeWidth={2.5} />
                    </span>
                  ) : null}
                </button>
              ))}
              {menuList.length === 0 ? (
                <div className="prompt-bar__empty">
                  {lang === 'bn'
                    ? `“${slashQuery}” এর জন্য কিছু পাওয়া যায়নি`
                    : `No matches for “${slashQuery}”`}
                </div>
              ) : null}
            </div>,
            document.body
          )
        : null}

      {/* Portal: 2-Stop Effort Slider Popover anchored 8px above mode button */}
      {mounted && effortOpen && effortPos
        ? createPortal(
            <div
              ref={effortPortalRef}
              className="prompt-bar__effort-popover"
              role="dialog"
              data-kind="effort"
              data-placement={effortPos.placement}
              aria-label={lang === 'bn' ? 'মোড নির্বাচন করো' : 'Choose mode'}
              style={{
                left: effortPos.left,
                top: effortPos.top,
                bottom: effortPos.bottom,
              }}
            >
              <div
                className="prompt-bar__effort-title"
                data-max={sliderAtMax ? '' : undefined}
                style={sliderAtMax ? { backgroundImage: maxGradient } : undefined}
              >
                {draftEffortLabel}
              </div>

              <div
                ref={sliderRef}
                className="prompt-bar__slider"
                role="slider"
                tabIndex={0}
                aria-label={lang === 'bn' ? 'গ্লোরি মোড' : 'Glory mode'}
                aria-valuemin={0}
                aria-valuemax={maxEffortIndex}
                aria-valuenow={draftEffortIndex}
                aria-valuetext={draftEffortLabel}
                onPointerDown={handleSliderPointerDown}
                onPointerMove={handleSliderPointerMove}
                onPointerUp={handleSliderPointerUp}
                onPointerCancel={() => {
                  isDraggingSliderRef.current = false;
                  setDragFraction(null);
                  setDraftEffortIndex(currentEffortIndex);
                }}
                onKeyDown={handleSliderKeyDown}
              >
                <span className="prompt-bar__rail-bg" aria-hidden="true" />
                <span
                  className="prompt-bar__rail-fill"
                  data-max={sliderAtMax ? '' : undefined}
                  aria-hidden="true"
                  style={{ backgroundImage: maxGradient }}
                />
                <span
                  className="prompt-bar__stop-dot"
                  data-max={sliderAtMax ? '' : undefined}
                  aria-hidden="true"
                  style={{ left: 'calc(var(--pb-track-h) / 2)' }}
                />
                <span
                  className="prompt-bar__stop-dot"
                  data-max={sliderAtMax ? '' : undefined}
                  aria-hidden="true"
                  style={{ left: 'calc(100% - (var(--pb-track-h) / 2))' }}
                />
                <span
                  className="prompt-bar__thumb-knob"
                  data-dragging={dragFraction !== null ? '' : undefined}
                  aria-hidden="true"
                  style={{ left: thumbLeftStyle }}
                />
              </div>
            </div>,
            document.body
          )
        : null}

      {/* Built-in attachment preview modal when parent doesn't override onPreviewAttachment */}
      <AttachmentPreviewModal
        attachment={previewItem}
        open={Boolean(previewItem)}
        onClose={() => setPreviewItem(null)}
        ownerId={ownerId}
        lang={lang}
      />
    </div>
  );
};

export default PromptBar;
