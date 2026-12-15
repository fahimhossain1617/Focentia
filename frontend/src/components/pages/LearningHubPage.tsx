"use client";

import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { useAppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { useTranslation } from "../../hooks/useTranslation";
import {
  Plus,
  Trash2,
  CheckCircle2,
  Trophy,
  Star,
  ArrowLeft,
  X,
  Search,
  Clock,
  Flame,
  Layers,
  Camera,
  Paperclip,
  Image as ImageIcon,
  FileText
} from "lucide-react";
import StudyPagesTab from "../../features/study-pages/StudyPagesTab";
import {
  topicAttachmentService,
  openAttachmentWithSystemApp,
  type DraftTopicAttachment,
  type SavedTopicAttachment,
  type TopicAttachmentField,
} from "../../features/study-pages/topicAttachmentService";
import TopicAttachmentViewer from "../../features/study-pages/TopicAttachmentViewer";
import {
  captureCameraPhotoNative,
  pickGalleryPhotosNative,
} from "../../features/study-pages/studyPagesCapture";
import { isNativePlatform } from "../../lib/backendUrl";
import { useAnimateExit } from "../../hooks/useAnimateExit";
import confetti from "canvas-confetti";
import ConfirmDeleteModal from "../ui/ConfirmDeleteModal";
import AIRoadmapCard from "../ai-agent/AIRoadmapCard";
import { roadmapService } from "../../services/roadmapService";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import type { LearningRoadmap } from "../../types/roadmap";
import { calculateRoadmapProgress } from "../../types/roadmap";

function formatHoursMins(totalMins: number): string {
  const h = Math.floor(totalMins / 60);
  const m = Math.round(totalMins % 60);
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function getStreak(logs: { date: string }[]): number {
  if (logs.length === 0) return 0;

  const sorted = [...logs].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  let streak = 0;
  const currentDate = new Date();
  currentDate.setHours(0, 0, 0, 0);

  const lastLogDate = new Date(sorted[0].date);
  lastLogDate.setHours(0, 0, 0, 0);

  const diffDays = Math.floor((currentDate.getTime() - lastLogDate.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays > 1) {
    return 0; // Streak broken
  }

  const checkDate = new Date(lastLogDate);
  for (const log of sorted) {
    const logDate = new Date(log.date);
    logDate.setHours(0, 0, 0, 0);

    if (logDate.getTime() === checkDate.getTime()) {
      streak++;
      checkDate.setDate(checkDate.getDate() - 1);
    } else if (logDate.getTime() < checkDate.getTime()) {
      break;
    }
  }

  return streak;
}

function getGapDays(logs: { date: string }[]): number {
  if (logs.length === 0) return 0;
  const sorted = [...logs].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const lastLogDate = new Date(sorted[0].date);
  lastLogDate.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.floor((today.getTime() - lastLogDate.getTime()) / (1000 * 60 * 60 * 24));
}

export default function LearningHubPage() {
  const {
    state,
    addLearningFolder,
    addLearningLog,
    deleteLearningFolder,
    deleteLearningLog,
    toggleLearningFolderCompletion,
    showToast,
    setSubViewActive,
  } = useAppContext();
  const { requireAuth, user } = useAuth();
  const { t } = useTranslation();

  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [folderTab, setFolderTab] = useState<"logs" | "pages">("logs");

  const getSavedFolderTab = useCallback((folderId: string): "logs" | "pages" => {
    if (typeof window === "undefined") return "logs";
    try {
      const raw = localStorage.getItem("focentia_learning_folder_tabs");
      if (!raw) return "logs";
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return parsed?.[folderId] === "pages" ? "pages" : "logs";
    } catch {
      return "logs";
    }
  }, []);

  const handleSelectFolderTab = useCallback(
    (nextTab: "logs" | "pages") => {
      setFolderTab(nextTab);
      if (!selectedFolderId || typeof window === "undefined") return;
      try {
        const raw = localStorage.getItem("focentia_learning_folder_tabs");
        const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
        parsed[selectedFolderId] = nextTab;
        localStorage.setItem("focentia_learning_folder_tabs", JSON.stringify(parsed));
      } catch {}
    },
    [selectedFolderId]
  );

  useEffect(() => {
    if (selectedFolderId) {
      setFolderTab(getSavedFolderTab(selectedFolderId));
    }
  }, [selectedFolderId, getSavedFolderTab]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const modalInputRef = useRef<HTMLInputElement>(null);

  // Form state for daily log
  const [watchHours, setWatchHours] = useState<number | "">("");
  const [watchMins, setWatchMins] = useState<number | "">("");
  const [practiceHours, setPracticeHours] = useState<number | "">("");
  const [practiceMins, setPracticeMins] = useState<number | "">("");
  const [topics, setTopics] = useState("");
  const [practiceDetails, setPracticeDetails] = useState("");
  const [blockers, setBlockers] = useState("");
  const [importantTopics, setImportantTopics] = useState("");

  // Part 10: Local-only attachments for Weak & Important Topics
  const [weakDraftAttachments, setWeakDraftAttachments] = useState<DraftTopicAttachment[]>([]);
  const [importantDraftAttachments, setImportantDraftAttachments] = useState<DraftTopicAttachment[]>([]);
  const [attachSheetField, setAttachSheetField] = useState<TopicAttachmentField | null>(null);
  const [logAttachmentsMap, setLogAttachmentsMap] = useState<
    Record<string, { weak: SavedTopicAttachment[]; important: SavedTopicAttachment[] }>
  >({});
  const [viewerImages, setViewerImages] = useState<{
    images: SavedTopicAttachment[];
    index: number;
  } | null>(null);
  const attachCameraInputRef = useRef<HTMLInputElement>(null);
  const attachGalleryInputRef = useRef<HTMLInputElement>(null);
  const attachFileInputRef = useRef<HTMLInputElement>(null);
  const pendingAttachFieldRef = useRef<TopicAttachmentField>("weak");

  const [isViewAllLogsOpen, setIsViewAllLogsOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ type: 'folder' | 'log'; id: string } | null>(null);

  // Roadmaps associated with topics
  const [roadmaps, setRoadmaps] = useState<LearningRoadmap[]>([]);
  const [activeRoadmapModal, setActiveRoadmapModal] = useState<LearningRoadmap | null>(null);

  useEffect(() => {
    const list = roadmapService.getSavedRoadmaps(user?.id);
    setRoadmaps(list);
  }, [user?.id]);

  const getRoadmapForFolder = useCallback(
    (folder: { id: string; name: string }) => {
      return roadmaps.find((r) => r.folderId === folder.id) || null;
    },
    [roadmaps]
  );

  const [mounted, setMounted] = useState(false);

  const handleBackToSkills = useCallback(() => {
    setSelectedFolderId(null);
  }, []);

  // Synchronize folder detail view with browser history and phone back gestures
  const { triggerBack: handleFolderBack } = useSubViewBack({
    active: Boolean(selectedFolderId),
    subViewName: 'learning-folder',
    page: 'learning',
    hash: selectedFolderId ? `#learning/folder/${selectedFolderId}` : '#learning',
    onBack: handleBackToSkills,
  });

  // Synchronize roadmap modal with phone back gestures
  useSubViewBack({
    active: Boolean(activeRoadmapModal),
    subViewName: 'learning-roadmap',
    page: 'learning',
    onBack: () => setActiveRoadmapModal(null),
  });

  // Synchronize create modal with phone back gestures
  useSubViewBack({
    active: isCreateModalOpen,
    subViewName: 'learning-create',
    page: 'learning',
    onBack: () => setIsCreateModalOpen(false),
  });

  // Synchronize View All Logs modal, Delete dialog, and Completion modal with back stack
  useSubViewBack({
    active: isViewAllLogsOpen,
    subViewName: 'learning-all-logs',
    page: 'learning',
    onBack: () => setIsViewAllLogsOpen(false),
  });

  useSubViewBack({
    active: Boolean(deleteTarget),
    subViewName: 'learning-delete',
    page: 'learning',
    onBack: () => setDeleteTarget(null),
  });

  useSubViewBack({
    active: Boolean(attachSheetField),
    subViewName: 'learning-attach-sheet',
    page: 'learning',
    onBack: () => setAttachSheetField(null),
  });

  const loadFolderLogAttachments = useCallback(async () => {
    if (!selectedFolderId) {
      setLogAttachmentsMap({});
      return;
    }
    const grouped = await topicAttachmentService.listByFolder(selectedFolderId, user?.id);
    setLogAttachmentsMap(grouped);
  }, [selectedFolderId, user?.id]);

  useEffect(() => {
    void loadFolderLogAttachments();
  }, [loadFolderLogAttachments]);

  const savedAttachmentUrlMap = useMemo(() => {
    const map = new Map<string, string>();
    Object.values(logAttachmentsMap).forEach((entry) => {
      for (const att of [...entry.weak, ...entry.important]) {
        if (att.isImage) {
          map.set(att.id, URL.createObjectURL(att.blob));
        }
      }
    });
    return map;
  }, [logAttachmentsMap]);

  useEffect(() => {
    return () => {
      savedAttachmentUrlMap.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [savedAttachmentUrlMap]);

  const appendDraftAttachments = useCallback((field: TopicAttachmentField, files: Array<{ blob: Blob; name: string; type: string }>) => {
    const nextItems: DraftTopicAttachment[] = files.map((f, idx) => {
      const mime = f.type || f.blob.type || "application/octet-stream";
      const isImage = mime.startsWith("image/");
      return {
        tempId: `draft_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        file: f.blob,
        fileName: f.name || (isImage ? `photo_${idx + 1}.jpg` : `file_${idx + 1}`),
        mimeType: mime,
        isImage,
        previewUrl: isImage ? URL.createObjectURL(f.blob) : undefined,
      };
    });
    if (field === "weak") {
      setWeakDraftAttachments((prev) => [...prev, ...nextItems]);
    } else {
      setImportantDraftAttachments((prev) => [...prev, ...nextItems]);
    }
  }, []);

  const removeDraftAttachment = useCallback((field: TopicAttachmentField, tempId: string) => {
    const updater = (prev: DraftTopicAttachment[]) => {
      const target = prev.find((i) => i.tempId === tempId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.tempId !== tempId);
    };
    if (field === "weak") setWeakDraftAttachments(updater);
    else setImportantDraftAttachments(updater);
  }, []);

  const handleAttachCamera = async () => {
    const field = attachSheetField || "weak";
    pendingAttachFieldRef.current = field;
    setAttachSheetField(null);
    if (isNativePlatform()) {
      const outcome = await captureCameraPhotoNative();
      if (outcome.status === "ok") {
        appendDraftAttachments(
          field,
          outcome.blobs.map((b, i) => ({ blob: b, name: `photo_${i + 1}.jpg`, type: "image/jpeg" }))
        );
      }
      return;
    }
    attachCameraInputRef.current?.click();
  };

  const handleAttachGallery = async () => {
    const field = attachSheetField || "weak";
    pendingAttachFieldRef.current = field;
    setAttachSheetField(null);
    if (isNativePlatform()) {
      const outcome = await pickGalleryPhotosNative();
      if (outcome.status === "ok") {
        appendDraftAttachments(
          field,
          outcome.blobs.map((b, i) => ({ blob: b, name: `image_${i + 1}.jpg`, type: "image/jpeg" }))
        );
      }
      return;
    }
    attachGalleryInputRef.current?.click();
  };

  const handleAttachFile = () => {
    const field = attachSheetField || "weak";
    pendingAttachFieldRef.current = field;
    setAttachSheetField(null);
    attachFileInputRef.current?.click();
  };

  useEffect(() => {
    setSubViewActive(Boolean(selectedFolderId));
    return () => setSubViewActive(false);
  }, [selectedFolderId, setSubViewActive]);

  useEffect(() => {
    setMounted(true);

    if (typeof window !== "undefined") {
      const storedFolderId = sessionStorage.getItem("focusforge_learning_open_folder");
      if (storedFolderId) {
        setSelectedFolderId(storedFolderId);
        sessionStorage.removeItem("focusforge_learning_open_folder");
      }

      const handleOpenFolder = (e: any) => {
        if (e.detail?.folderId) {
          setSelectedFolderId(e.detail.folderId);
        }
      };

      window.addEventListener("focusforge:open_learning_folder", handleOpenFolder);
      return () => window.removeEventListener("focusforge:open_learning_folder", handleOpenFolder);
    }
  }, []);

  useEffect(() => {
    if (isCreateModalOpen) {
      setTimeout(() => {
        modalInputRef.current?.focus();
      }, 50);
    }
  }, [isCreateModalOpen]);

  const triggerCelebrationConfetti = () => {
    try {
      confetti({
        particleCount: 90,
        angle: 60,
        spread: 60,
        origin: { x: 0, y: 0.65 },
        colors: ["#3B82F6", "#60A5FA", "#38BDF8", "#FFD700", "#10B981", "#EC4899", "#8B5CF6"],
        zIndex: 10001,
      });

      confetti({
        particleCount: 90,
        angle: 120,
        spread: 60,
        origin: { x: 1, y: 0.65 },
        colors: ["#3B82F6", "#60A5FA", "#38BDF8", "#FFD700", "#10B981", "#EC4899", "#8B5CF6"],
        zIndex: 10001,
      });

      setTimeout(() => {
        confetti({
          particleCount: 70,
          spread: 100,
          origin: { x: 0.5, y: 0.5 },
          colors: ["#3B82F6", "#60A5FA", "#FFD700", "#FFFFFF", "#38BDF8"],
          zIndex: 10001,
        });
      }, 180);
    } catch {
      // Ignore if confetti fails
    }
  };

  const [completedModalData, setCompletedModalData] = useState<{
    id: string;
    name: string;
    totalMins: number;
    streak: number;
  } | null>(null);
  const [lastCompletedModalData, setLastCompletedModalData] = useState<typeof completedModalData>(null);

  useSubViewBack({
    active: Boolean(completedModalData),
    subViewName: 'learning-completed',
    page: 'learning',
    onBack: () => setCompletedModalData(null),
  });

  useEffect(() => {
    if (completedModalData) {
      setLastCompletedModalData(completedModalData);
      triggerCelebrationConfetti();
    }
  }, [completedModalData]);

  const activeCompletedData = completedModalData || lastCompletedModalData;
  const completionModalAnim = useAnimateExit({ isOpen: Boolean(completedModalData), durationMs: 200 });

  const handleCreateFolder = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) {
      modalInputRef.current?.focus();
      return;
    }

    requireAuth(() => {
      addLearningFolder(trimmed);
      setNewFolderName("");
      setIsCreateModalOpen(false);
      showToast(t.learningHub.toastFolderCreated);
    }, "learning");
  };

  const handleAddLog = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFolderId) return;

    const watchTotal = (Number(watchHours) || 0) * 60 + (Number(watchMins) || 0);
    const practiceTotal = (Number(practiceHours) || 0) * 60 + (Number(practiceMins) || 0);

    if (watchTotal === 0 && practiceTotal === 0) {
      showToast(t.learningHub.toastEnterTime, "error");
      return;
    }

    requireAuth(() => {
      const createdLog = addLearningLog({
        folderId: selectedFolderId,
        date: new Date().toISOString().split("T")[0],
        watchMinutes: watchTotal,
        practiceMinutes: practiceTotal,
        practiceDetails: practiceDetails.trim(),
        topics: topics.trim(),
        blockers: blockers.trim(),
        importantTopics: importantTopics.trim(),
      });

      const weakCopy = [...weakDraftAttachments];
      const impCopy = [...importantDraftAttachments];
      weakCopy.forEach((d) => {
        if (d.previewUrl) URL.revokeObjectURL(d.previewUrl);
      });
      impCopy.forEach((d) => {
        if (d.previewUrl) URL.revokeObjectURL(d.previewUrl);
      });
      setWeakDraftAttachments([]);
      setImportantDraftAttachments([]);

      if (createdLog?.id && (weakCopy.length > 0 || impCopy.length > 0)) {
        void Promise.all([
          topicAttachmentService.saveDraftsForLog({
            folderId: selectedFolderId,
            logId: createdLog.id,
            field: "weak",
            drafts: weakCopy,
            userId: user?.id,
          }),
          topicAttachmentService.saveDraftsForLog({
            folderId: selectedFolderId,
            logId: createdLog.id,
            field: "important",
            drafts: impCopy,
            userId: user?.id,
          }),
        ]).then(() => loadFolderLogAttachments());
      }

      setWatchHours("");
      setWatchMins("");
      setPracticeHours("");
      setPracticeMins("");
      setTopics("");
      setPracticeDetails("");
      setBlockers("");
      setImportantTopics("");
      showToast(t.learningHub.toastLogAdded);
    }, "learning");
  };

  const handleDeleteLog = (logId: string) => {
    setDeleteTarget({ type: 'log', id: logId });
  };

  const handleConfirmDeleteTarget = () => {
    if (!deleteTarget) return;
    if (deleteTarget.type === 'folder') {
      deleteLearningFolder(deleteTarget.id);
      if (selectedFolderId === deleteTarget.id) {
        setSelectedFolderId(null);
      }
      showToast(t.learningHub.toastFolderDeleted);
    } else if (deleteTarget.type === 'log') {
      deleteLearningLog(deleteTarget.id);
      void topicAttachmentService.deleteForLog(deleteTarget.id, user?.id).then(() => loadFolderLogAttachments());
      showToast(state.lang === "bn" ? "লগ সফলভাবে মুছে ফেলা হয়েছে" : "Log deleted successfully");
    }
    setDeleteTarget(null);
  };

  // Active folder details
  const activeFolder = state.learningFolders.find((f) => f.id === selectedFolderId);
  const activeFolderLogs = useMemo(() => {
    if (!selectedFolderId) return [];
    return state.learningLogs
      .filter((l) => l.folderId === selectedFolderId)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [state.learningLogs, selectedFolderId]);

  // Analytics for active folder
  const activeTotalWatchMins = activeFolderLogs.reduce((acc, log) => acc + log.watchMinutes, 0);
  const activeTotalPracticeMins = activeFolderLogs.reduce((acc, log) => acc + log.practiceMinutes, 0);
  const activeTotalMins = activeTotalWatchMins + activeTotalPracticeMins;
  const activeStreak = getStreak(activeFolderLogs);
  const activeGapDays = getGapDays(activeFolderLogs);

  // Filter folders by search query
  const filteredFolders = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return state.learningFolders || [];

    return (state.learningFolders || []).filter((folder) => {
      if ((folder?.name || "").toLowerCase().includes(q)) return true;
      const folderLogs = (state.learningLogs || []).filter((l) => l?.folderId === folder?.id);
      return folderLogs.some(
        (log) =>
          (typeof log?.topics === "string" && log.topics.toLowerCase().includes(q)) ||
          (typeof log?.practiceDetails === "string" && log.practiceDetails.toLowerCase().includes(q))
      );
    });
  }, [state.learningFolders, state.learningLogs, searchQuery]);

  // Map each folder to its topics & stats for cards
  const folderStatsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        totalMins: number;
        watchMins: number;
        practiceMins: number;
        streak: number;
        gapDays: number;
        topicsList: string[];
      }
    >();

    (state.learningFolders || []).forEach((folder) => {
      const logs = (state.learningLogs || []).filter((l) => l.folderId === folder.id);
      const watch = logs.reduce((sum, l) => sum + (l.watchMinutes || 0), 0);
      const practice = logs.reduce((sum, l) => sum + (l.practiceMinutes || 0), 0);
      const streak = getStreak(logs);

      // Collect unique topics
      const topicSet = new Set<string>();
      logs.forEach((l) => {
        if (l.topics) {
          l.topics
            .split(/[,;\n]+/)
            .map((t) => t.trim())
            .filter(Boolean)
            .forEach((t) => topicSet.add(t));
        }
      });

      const gapDays = getGapDays(logs);

      map.set(folder.id, {
        totalMins: watch + practice,
        watchMins: watch,
        practiceMins: practice,
        streak,
        gapDays,
        topicsList: Array.from(topicSet),
      });
    });

    return map;
  }, [state.learningFolders, state.learningLogs]);

  return (
    <div className="motion-page max-w-6xl mx-auto w-full pb-14">
      {/* ───────────────────────────────────────────────────────────── */}
      {/* VIEW 1: MAIN INTERFACE (SIMPLIFIED CLEAN NAVY CARD GRID)      */}
      {/* ───────────────────────────────────────────────────────────── */}
      {!selectedFolderId && (
        <div className="flex flex-col gap-5">
          {/* Header Row: Title + Search Bar + New Skill Button */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-1">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
                <span>{t.learningHub.title}</span>
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 font-normal">
                {t.learningHub.subtitle}
              </p>
            </div>

            {/* Actions: Search bar & New Skill Button */}
            <div className="flex items-center gap-3 w-full sm:w-auto">
              {/* Standardized Search Bar */}
              <div className="relative flex-1 sm:w-60 md:w-64 flex items-center h-9 sm:h-10">
                <Search className="w-4 h-4 text-muted-foreground/70 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.learningHub.searchPlaceholder}
                  style={{ paddingLeft: "2.25rem", paddingRight: searchQuery ? "2rem" : "0.85rem" }}
                  className="w-full h-full text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-white/10 bg-black/5 dark:bg-white/5 text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:border-blue-500 transition-colors shadow-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground cursor-pointer transition-colors flex items-center justify-center"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* AI Roadmaps Access Button */}
              {roadmaps.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveRoadmapModal(roadmaps[0]);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/25 shadow-none transition-all active:scale-[0.98] cursor-pointer shrink-0"
                  title={state.lang === "bn" ? "AI রোডম্যাপ দেখুন" : "View AI Roadmaps"}
                >
                  <Layers className="w-4 h-4 shrink-0" />
                  <span>{state.lang === "bn" ? "রোডম্যাপ" : "Roadmap"}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-blue-500/15">
                    {roadmaps.length}
                  </span>
                </button>
              )}

              {/* New Skill Button */}
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-4 sm:px-4.5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 shadow-none transition-all active:scale-[0.98] cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" strokeWidth={2.4} />
                <span>{t.learningHub.newSkillBtn}</span>
              </button>
            </div>
          </div>

          {/* Cards Grid or Empty State */}
          {state.learningFolders.length === 0 ? (
            <div className="py-16 sm:py-20 px-4 min-h-[320px] flex flex-col items-center justify-center text-center">
              <div className="w-16 h-16 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-500 flex items-center justify-center mb-4">
                <Clock className="w-8 h-8" />
              </div>
              <h2 className="text-base sm:text-lg font-semibold text-foreground mb-1">
                {t.learningHub.noFolders}
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground max-w-sm mb-5">
                {t.learningHub.noFoldersDesc}
              </p>
              <button
                onClick={() => setIsCreateModalOpen(true)}
                className="btn-primary py-2 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t.learningHub.createFolder}</span>
              </button>
            </div>
          ) : filteredFolders.length === 0 ? (
            <div className="py-14 px-4 text-center flex flex-col items-center justify-center min-h-[240px]">
              <Search className="w-8 h-8 text-muted-foreground mb-2" />
              <p className="text-sm font-medium text-foreground">
                {t.learningHub.noSearchMatches}
              </p>
              <button
                onClick={() => setSearchQuery("")}
                className="text-xs text-blue-500 hover:underline mt-2 cursor-pointer"
              >
                {state.lang === "bn" ? "সার্চ ফিল্টার মুছুন" : "Clear search"}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredFolders.map((folder) => {
                const stats = folderStatsMap.get(folder.id) || {
                  totalMins: 0,
                  watchMins: 0,
                  practiceMins: 0,
                  streak: 0,
                  gapDays: 0,
                  topicsList: [],
                };
                // Up to 6 topics (even number as requested)
                const displayTopics = stats.topicsList.slice(0, 6);

                return (
                  <div
                    key={folder.id}
                    onClick={() => setSelectedFolderId(folder.id)}
                    className="relative rounded-2xl p-5 border transition-all duration-200 cursor-pointer flex flex-col justify-between shadow-none bg-white dark:bg-[#111827] border-slate-200 dark:border-white/[0.08] hover:border-slate-300/80 dark:hover:border-white/15"
                  >
                    {/* Top Row: Topic Name & Creation Date (Left) | Delete & Streak (Right) */}
                    <div>
                      <div className="flex items-start justify-between gap-3 mb-2.5">
                        {/* Title & Created Date */}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <h3
                              className="text-base font-bold text-foreground truncate"
                              title={folder.name}
                            >
                              {folder.name}
                            </h3>
                            {folder.completed && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 shrink-0">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>{t.learningHub.completed}</span>
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5 flex-wrap">
                            <span>{new Date(folder.createdAt).toLocaleDateString()}</span>
                            {stats.gapDays >= 2 && (
                              <span className="text-amber-500/90 dark:text-amber-400/90 font-normal text-[11px]">
                                • {stats.gapDays} {t.learningHub.days} {t.learningHub.inactivityGap}
                              </span>
                            )}
                          </p>
                        </div>

                        {/* Right Side: Delete Button & Streak (No Box on Streak) */}
                        <div
                          className="flex items-center gap-2 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {stats.streak > 0 && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-500">
                              <Flame className="w-3.5 h-3.5" />
                              <span>
                                {stats.streak} {t.learningHub.days}
                              </span>
                            </span>
                          )}

                          {/* Delete Button */}
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteTarget({ type: 'folder', id: folder.id });
                            }}
                            title={t.learningHub.deleteFolder}
                            className="p-1.5 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Direct Time Metrics: Left and Right aligned without inner box */}
                      <div className="my-3 flex items-center justify-between text-xs">
                        <div>
                          <span className="text-muted-foreground text-[11px] block">
                            {state.lang === "bn"
                              ? "টিউশন / অনলাইন ক্লাস"
                              : "Tuition / Online Classes"}
                          </span>
                          <span className="text-sm font-bold text-foreground mt-0.5 block">
                            {formatHoursMins(stats.watchMins)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-muted-foreground text-[11px] block">
                            {state.lang === "bn" ? "সেলফ লার্নিং" : "Self Learning"}
                          </span>
                          <span className="text-sm font-bold text-blue-400 mt-0.5 block">
                            {formatHoursMins(stats.practiceMins)}
                          </span>
                        </div>
                      </div>

                      {/* AI Roadmap Badge & Quick Access (If Roadmap Exists) */}
                      {(() => {
                        const folderRoadmap = getRoadmapForFolder(folder);
                        if (!folderRoadmap) return null;
                        const prog = calculateRoadmapProgress(folderRoadmap);
                        return (
                          <div
                            className="mb-2.5 pt-2 flex items-center justify-between border-t border-slate-100 dark:border-white/[0.06]"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => setActiveRoadmapModal(folderRoadmap)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 hover:bg-blue-500/15 border border-blue-500/20 transition-colors cursor-pointer"
                              title={state.lang === "bn" ? "AI রোডম্যাপ দেখুন" : "View AI Roadmap"}
                            >
                              <span>{state.lang === "bn" ? "রোডম্যাপ" : "Roadmap"}</span>
                              {folderRoadmap.targetLevel && (
                                <span className="text-[10px] opacity-80 uppercase">
                                  • {folderRoadmap.targetLevel}
                                </span>
                              )}
                            </button>

                            <span className="text-[11px] font-mono text-muted-foreground">
                              {prog.percentage}% {state.lang === "bn" ? "সম্পন্ন" : "done"}
                            </span>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Bottom: 6 Topics Grid without dividing line */}
                    <div className="pt-1 mt-0.5">
                      {displayTopics.length > 0 ? (
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                          {displayTopics.map((topic, i) => (
                            <div
                              key={i}
                              className="flex items-center gap-1.5 text-xs text-muted-foreground truncate"
                              title={topic}
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                              <span className="truncate">{topic}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground/60 italic">
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-400/50 shrink-0" />
                          <span>
                            {state.lang === "bn"
                              ? "লগ যুক্ত করলে টপিক দেখা যাবে"
                              : "Click to add your first daily log"}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────── */}
      {/* VIEW 2: SKILL DETAIL INTERFACE                                */}
      {/* ───────────────────────────────────────────────────────────── */}
      {selectedFolderId && activeFolder && (
        <div className="ff-page-safe-top flex flex-col gap-5">
          {/* Row 1: Back Arrow (Left) | Mark Complete, Current Streak, Delete (Right) */}
          <div className="flex items-center justify-between gap-3">
            {/* Left: Back Button */}
            <button
              type="button"
              onClick={handleFolderBack}
              className="inline-flex items-center justify-center w-9 h-9 -ml-1.5 rounded-full text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-black/5 dark:hover:bg-white/5 active:scale-95 transition-colors cursor-pointer shrink-0"
              aria-label={t.learningHub.backToSkills}
              title={t.learningHub.backToSkills}
            >
              <ArrowLeft className="w-5 h-5" strokeWidth={2} />
            </button>

            {/* Right: Actions in requested order -> 1. Mark Complete, 2. Current Streak, 3. Delete */}
            <div className="flex items-center gap-2.5 shrink-0">
              {/* 1. Mark Complete Button */}
              <button
                type="button"
                onClick={() => {
                  toggleLearningFolderCompletion(activeFolder.id);
                  if (!activeFolder.completed) {
                    setCompletedModalData({
                      id: activeFolder.id,
                      name: activeFolder.name,
                      totalMins: activeTotalMins,
                      streak: activeStreak,
                    });
                  }
                }}
                className={`text-xs px-3 py-1.5 rounded-xl border font-semibold transition-all flex items-center gap-1.5 cursor-pointer shadow-none ${
                  activeFolder.completed
                    ? "border-slate-300 dark:border-white/10 text-muted-foreground hover:bg-slate-100 dark:hover:bg-white/5"
                    : "border-emerald-500 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20"
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {activeFolder.completed
                    ? t.learningHub.markIncomplete
                    : t.learningHub.markComplete}
                </span>
              </button>

              {/* 2. Current Streak (Clean inline text, no box) */}
              <div className="inline-flex items-center gap-1.5 text-amber-500 text-xs sm:text-sm font-semibold">
                <Flame className="w-3.5 h-3.5" />
                <span>
                  {activeStreak} {t.learningHub.days}
                </span>
              </div>

              {/* 3. Delete Skill Button */}
              <button
                type="button"
                onClick={() => {
                  setDeleteTarget({ type: 'folder', id: activeFolder.id });
                }}
                title={t.learningHub.deleteFolder}
                className="p-1.5 rounded-xl text-muted-foreground hover:text-red-500 hover:bg-red-500/10 border border-transparent hover:border-red-500/20 transition-all cursor-pointer shadow-none"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Row 2 + Created Date (Fixed & Identical on both tabs — zero jump on switch) */}
          <div>
            <div className="flex items-center justify-between gap-3">
              {/* Left: Topic Title */}
              <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground truncate">
                  {activeFolder.name}
                </h1>
                {(() => {
                  const folderRoadmap = getRoadmapForFolder(activeFolder);
                  if (!folderRoadmap) return null;
                  const prog = calculateRoadmapProgress(folderRoadmap);
                  return (
                    <button
                      type="button"
                      onClick={() => setActiveRoadmapModal(folderRoadmap)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/25 transition-all cursor-pointer shadow-none shrink-0"
                      title={state.lang === "bn" ? "AI রোডম্যাপ দেখুন" : "View AI Roadmap"}
                    >
                      <span>{state.lang === "bn" ? "রোডম্যাপ" : "Roadmap"}</span>
                      <span className="text-[11px] font-mono opacity-85">
                        • {prog.percentage}%
                      </span>
                    </button>
                  );
                })()}
                {activeFolder.completed && (
                  <span className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 font-medium shrink-0">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>{t.learningHub.completed}</span>
                  </span>
                )}
              </div>

              {/* Right: Compact Text-Only Toggle ("Time Log" | "PDF"), 36px height, 18px radius */}
              <div
                role="tablist"
                aria-label={state.lang === "bn" ? "টপিক ভিউ" : "Topic view"}
                className="inline-flex items-center shrink-0 h-[36px] rounded-[18px] p-[3px] bg-slate-200/80 dark:bg-white/[0.08] border border-slate-300/60 dark:border-white/[0.08]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={folderTab === "logs"}
                  onClick={() => handleSelectFolderTab("logs")}
                  className={`h-[30px] px-3 rounded-[15px] text-xs font-semibold leading-none whitespace-nowrap transition-colors cursor-pointer ${
                    folderTab === "logs"
                      ? "bg-[#223A5E] text-white dark:bg-blue-600 dark:text-white"
                      : "bg-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {state.lang === "bn" ? "সময় লগ" : "Time Log"}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={folderTab === "pages"}
                  onClick={() => handleSelectFolderTab("pages")}
                  className={`h-[30px] px-3 rounded-[15px] text-xs font-semibold leading-none whitespace-nowrap transition-colors cursor-pointer ${
                    folderTab === "pages"
                      ? "bg-[#223A5E] text-white dark:bg-blue-600 dark:text-white"
                      : "bg-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  PDF
                </button>
              </div>
            </div>

            {/* Under Row 2: Created date in small muted text */}
            <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1.5 flex-wrap">
              <span>{t.learningHub.created} {new Date(activeFolder.createdAt).toLocaleDateString()}</span>
              {activeGapDays >= 2 && (
                <span className="text-amber-500/90 dark:text-amber-400/90 font-normal text-xs">
                  • {activeGapDays} {t.learningHub.days} {t.learningHub.inactivityGap}
                </span>
              )}
            </p>
          </div>

          {folderTab === "pages" ? (
            <StudyPagesTab
              folderId={activeFolder.id}
              folderName={activeFolder.name}
              userId={user?.id}
              lang={state.lang === "bn" ? "bn" : "en"}
              onShowToast={showToast}
            />
          ) : (
            <>
              {/* Time Log Stats (Shown ONLY on Time Log tab) */}
              <div className="flex items-center gap-5 sm:gap-7 flex-wrap">
                <div>
                  <span className="text-[11px] font-medium text-muted-foreground block">
                    {t.learningHub.timeSpent}
                  </span>
                  <span className="text-xl sm:text-2xl font-black text-foreground tracking-tight block">
                    {formatHoursMins(activeTotalMins)}
                  </span>
                </div>
                <div className="h-7 w-px bg-slate-200 dark:bg-white/10 hidden sm:block" />
                <div>
                  <span className="text-[11px] font-medium text-muted-foreground block">
                    {t.learningHub.selfLearning}
                  </span>
                  <span className="text-sm sm:text-base font-bold text-blue-500 dark:text-blue-400 block">
                    {formatHoursMins(activeTotalPracticeMins)}
                  </span>
                </div>
                <div className="h-7 w-px bg-slate-200 dark:bg-white/10 hidden sm:block" />
                <div>
                  <span className="text-[11px] font-medium text-muted-foreground block">
                    {t.learningHub.tuition}
                  </span>
                  <span className="text-sm sm:text-base font-bold text-indigo-400 block">
                    {formatHoursMins(activeTotalWatchMins)}
                  </span>
                </div>
              </div>

              {/* Side-by-Side: Add Daily Log (Left) & Log History (Right) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {/* Left: Add Daily Log Form */}
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 p-4 sm:p-5 bg-white dark:bg-[#111827] shadow-none">
              <h2 className="text-xs sm:text-sm font-bold text-foreground mb-3.5 whitespace-nowrap">
                {t.learningHub.addDailyLog}
              </h2>

              <form onSubmit={handleAddLog} className="flex flex-col gap-3.5">
                {/* Row 1: Time Inputs (Tuition/Lectures and Self Learning) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {/* Lectures / Online Classes */}
                  <div>
                    <label className="block text-xs font-medium mb-1.5 text-muted-foreground">
                      {t.learningHub.tuitionTime}
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input
                          type="number"
                          min="0"
                          value={watchHours}
                          onChange={(e) =>
                            setWatchHours(e.target.value === "" ? "" : Number(e.target.value))
                          }
                          placeholder="0"
                          className="input-field w-full text-sm py-2 pl-3 pr-9 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none shadow-none"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">
                          {t.learningHub.hrs}
                        </span>
                      </div>
                      <div className="relative flex-1">
                        <input
                          type="number"
                          min="0"
                          max="59"
                          value={watchMins}
                          onChange={(e) =>
                            setWatchMins(e.target.value === "" ? "" : Number(e.target.value))
                          }
                          placeholder="0"
                          className="input-field w-full text-sm py-2 pl-3 pr-10 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none shadow-none"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">
                          {t.learningHub.mins}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Self Learning / Self Practice */}
                  <div>
                    <label className="block text-xs font-medium mb-1.5 text-muted-foreground">
                      {t.learningHub.selfPractice}
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input
                          type="number"
                          min="0"
                          value={practiceHours}
                          onChange={(e) =>
                            setPracticeHours(e.target.value === "" ? "" : Number(e.target.value))
                          }
                          placeholder="0"
                          className="input-field w-full text-sm py-2 pl-3 pr-9 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none shadow-none"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">
                          {t.learningHub.hrs}
                        </span>
                      </div>
                      <div className="relative flex-1">
                        <input
                          type="number"
                          min="0"
                          max="59"
                          value={practiceMins}
                          onChange={(e) =>
                            setPracticeMins(e.target.value === "" ? "" : Number(e.target.value))
                          }
                          placeholder="0"
                          className="input-field w-full text-sm py-2 pl-3 pr-10 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none shadow-none"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">
                          {t.learningHub.mins}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Field 1: Topics Covered */}
                <div>
                  <label className="block text-xs font-medium mb-1.5 text-muted-foreground">
                    {t.learningHub.topicsCovered}
                  </label>
                  <input
                    type="text"
                    value={topics}
                    onChange={(e) => setTopics(e.target.value)}
                    placeholder={t.learningHub.topicsPlaceholder}
                    className="input-field w-full text-sm py-2 px-3 shadow-none"
                    required
                  />
                </div>

                {/* Field 2: Practice Details */}
                <div>
                  <label className="block text-xs font-medium mb-1.5 text-muted-foreground">
                    {t.learningHub.practiceDetails}
                  </label>
                  <input
                    type="text"
                    value={practiceDetails}
                    onChange={(e) => setPracticeDetails(e.target.value)}
                    placeholder={t.learningHub.practiceDetailsPlaceholder}
                    className="input-field w-full text-sm py-2 px-3 shadow-none"
                  />
                </div>

                {/* Field 3 & 4: Weak Topics & Important Topics (with Part 10 local attachments) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Weak Topics + Camera attach button */}
                  <div>
                    <label className="block text-xs font-medium mb-1.5 text-muted-foreground">
                      {t.learningHub.weakTopics}
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        value={blockers}
                        onChange={(e) => setBlockers(e.target.value)}
                        placeholder={t.learningHub.weakTopicsPlaceholder}
                        className="input-field w-full text-sm py-2 pl-3 pr-11 shadow-none"
                      />
                      <button
                        type="button"
                        onClick={() => setAttachSheetField("weak")}
                        aria-label={state.lang === "bn" ? "দুর্বল টপিকে ফাইল যোগ করুন" : "Attach to Weak Topics"}
                        className="absolute right-0 inline-flex items-center justify-center w-11 h-11 rounded-xl text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                      </button>
                    </div>
                    {weakDraftAttachments.length > 0 && (
                      <div className="flex items-center gap-2 flex-wrap mt-2">
                        {weakDraftAttachments.map((item) => (
                          <div key={item.tempId} className="relative">
                            {item.isImage && item.previewUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.previewUrl}
                                alt={item.fileName}
                                className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-white/10"
                              />
                            ) : (
                              <div className="h-12 max-w-[140px] px-2.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/[0.06] flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                                <FileText className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                                <span className="truncate">{item.fileName}</span>
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => removeDraftAttachment("weak", item.tempId)}
                              aria-label="Remove attachment"
                              className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-900 text-white text-[11px] flex items-center justify-center cursor-pointer"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Important Topics + Paperclip attach button */}
                  <div>
                    <label className="block text-xs font-medium mb-1.5 text-muted-foreground">
                      {t.learningHub.importantTopics}
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        value={importantTopics}
                        onChange={(e) => setImportantTopics(e.target.value)}
                        placeholder={t.learningHub.importantTopicsPlaceholder}
                        className="input-field w-full text-sm py-2 pl-3 pr-11 shadow-none"
                      />
                      <button
                        type="button"
                        onClick={() => setAttachSheetField("important")}
                        aria-label={state.lang === "bn" ? "গুরুত্বপূর্ণ টপিকে ফাইল যোগ করুন" : "Attach to Important Topics"}
                        className="absolute right-0 inline-flex items-center justify-center w-11 h-11 rounded-xl text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <Paperclip className="w-4 h-4" />
                      </button>
                    </div>
                    {importantDraftAttachments.length > 0 && (
                      <div className="flex items-center gap-2 flex-wrap mt-2">
                        {importantDraftAttachments.map((item) => (
                          <div key={item.tempId} className="relative">
                            {item.isImage && item.previewUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.previewUrl}
                                alt={item.fileName}
                                className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-white/10"
                              />
                            ) : (
                              <div className="h-12 max-w-[140px] px-2.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/[0.06] flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                                <FileText className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                                <span className="truncate">{item.fileName}</span>
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => removeDraftAttachment("important", item.tempId)}
                              aria-label="Remove attachment"
                              className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-900 text-white text-[11px] flex items-center justify-center cursor-pointer"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Submit Button */}
                <div className="pt-1 flex items-center justify-end">
                  <button
                    type="submit"
                    className="btn-primary py-2.5 px-6 rounded-xl text-sm font-semibold shadow-none cursor-pointer"
                  >
                    {t.learningHub.saveLog}
                  </button>
                </div>
              </form>
            </div>

            {/* Right: Learning History & Records (Log History) - Unboxed clean layout */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-xs sm:text-sm font-bold text-foreground whitespace-nowrap">
                    {t.learningHub.logHistory}
                  </h2>
                  {activeFolderLogs.length > 0 && (
                    <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-muted-foreground shrink-0">
                      {activeFolderLogs.length}
                    </span>
                  )}
                </div>

                {activeFolderLogs.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setIsViewAllLogsOpen(true)}
                    className="text-xs font-semibold text-[#1E3E7B] hover:text-[#28539E] dark:text-blue-400 dark:hover:text-blue-300 transition-colors cursor-pointer shrink-0"
                  >
                    {state.lang === "bn" ? "সবগুলো দেখুন" : "View All"}
                  </button>
                )}
              </div>

              {activeFolderLogs.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground text-xs sm:text-sm rounded-xl border border-dashed border-slate-200 dark:border-white/10 bg-white/50 dark:bg-[#111827]/40">
                  {t.learningHub.noLogs}
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {/* Show latest 5 logs (newest first) */}
                  {activeFolderLogs.slice(0, 5).map((log) => (
                    <div
                      key={log.id}
                      className="p-3 sm:p-3.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] flex flex-col gap-2.5 shadow-none"
                    >
                      {/* Top Row: Clean single-line header with subtle divider line */}
                      <div className="flex items-center justify-between gap-1 w-full pb-2 border-b border-slate-100 dark:border-white/5">
                        <div className="flex items-center gap-2 flex-wrap min-w-0 text-xs">
                          <span className="font-semibold text-foreground text-[11px] sm:text-xs">
                            {new Date(log.date).toLocaleDateString(undefined, {
                              weekday: "short",
                              year: "numeric",
                              month: "short",
                              day: "numeric",
                            })}
                          </span>

                          {(log.practiceMinutes > 0 || log.watchMinutes > 0) && (
                            <span className="text-slate-300 dark:text-zinc-600 select-none">|</span>
                          )}

                          {log.practiceMinutes > 0 && (
                            <span className="text-[11px] sm:text-xs font-medium text-blue-600 dark:text-blue-400">
                              {t.learningHub.selfLearning}: {formatHoursMins(log.practiceMinutes)}
                            </span>
                          )}

                          {log.practiceMinutes > 0 && log.watchMinutes > 0 && (
                            <span className="text-slate-300 dark:text-zinc-600 select-none">•</span>
                          )}

                          {log.watchMinutes > 0 && (
                            <span className="text-[11px] sm:text-xs font-medium text-indigo-600 dark:text-indigo-300">
                              {t.learningHub.tuition}: {formatHoursMins(log.watchMinutes)}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDeleteLog(log.id)}
                          title={t.learningHub.deleteLog}
                          aria-label={t.learningHub.deleteLog}
                          className="p-1 rounded-lg text-muted-foreground hover:text-red-400 transition-colors cursor-pointer shrink-0 ml-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Topics & Practice Details */}
                      <div>
                        <p className="text-xs sm:text-sm font-semibold text-foreground">
                          {log.topics}
                        </p>
                        {log.practiceDetails && (
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {log.practiceDetails}
                          </p>
                        )}
                      </div>

                      {/* Weak Topics & Important Topics (with Part 10 compact thumbnails max 3 + "+N" & file chips) */}
                      {(() => {
                        const attGroup = logAttachmentsMap[log.id];
                        const weakAtts = attGroup?.weak || [];
                        const impAtts = attGroup?.important || [];
                        const showWeak = Boolean(log.blockers) || weakAtts.length > 0;
                        const showImp = Boolean(log.importantTopics) || impAtts.length > 0;
                        if (!showWeak && !showImp) return null;

                        const renderAttStrip = (atts: SavedTopicAttachment[]) => {
                          if (atts.length === 0) return null;
                          const imgs = atts.filter((a) => a.isImage);
                          const files = atts.filter((a) => !a.isImage);
                          const visibleImgs = imgs.slice(0, 3);
                          const extraImgCount = imgs.length - visibleImgs.length;

                          return (
                            <div className="mt-2 space-y-1.5">
                              {imgs.length > 0 && (
                                <div className="flex items-center gap-1.5">
                                  {visibleImgs.map((img, i) => {
                                    const url = savedAttachmentUrlMap.get(img.id);
                                    return (
                                      <button
                                        key={img.id}
                                        type="button"
                                        onClick={() => setViewerImages({ images: imgs, index: i })}
                                        className="w-12 h-12 rounded-lg overflow-hidden border border-black/10 dark:border-white/15 shrink-0 cursor-pointer active:scale-95 transition-transform"
                                      >
                                        {url && (
                                          // eslint-disable-next-line @next/next/no-img-element
                                          <img
                                            src={url}
                                            alt={img.fileName}
                                            className="w-full h-full object-cover"
                                          />
                                        )}
                                      </button>
                                    );
                                  })}
                                  {extraImgCount > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => setViewerImages({ images: imgs, index: 3 })}
                                      className="w-12 h-12 rounded-lg bg-black/10 dark:bg-white/10 text-xs font-bold text-foreground flex items-center justify-center shrink-0 cursor-pointer"
                                    >
                                      +{extraImgCount}
                                    </button>
                                  )}
                                </div>
                              )}
                              {files.length > 0 && (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {files.map((f) => {
                                    const ext =
                                      f.fileName.split(".").pop()?.toUpperCase().slice(0, 5) ||
                                      "FILE";
                                    return (
                                      <button
                                        key={f.id}
                                        type="button"
                                        onClick={() => void openAttachmentWithSystemApp(f)}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/80 dark:bg-white/10 border border-black/10 dark:border-white/10 text-[11px] font-medium text-foreground max-w-[180px] cursor-pointer"
                                      >
                                        <FileText className="w-3 h-3 shrink-0 text-muted-foreground" />
                                        <span className="truncate">{f.fileName}</span>
                                        <span className="text-[9px] font-bold text-muted-foreground shrink-0">
                                          {ext}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        };

                        return (
                          <div className="flex flex-col sm:flex-row gap-2">
                            {showWeak && (
                              <div className="flex-1 border-l-2 border-rose-500/70 pl-2.5 py-1 bg-rose-500/[0.08] dark:bg-rose-500/[0.12] rounded-r-lg">
                                <p className="text-[10.5px] font-bold text-rose-600 dark:text-rose-300 mb-0.5 flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                                  {t.learningHub.weakTopicsLabel}
                                </p>
                                {log.blockers && (
                                  <ul className="text-xs text-slate-800 dark:text-slate-100 list-disc list-inside space-y-0.5 pl-0.5 font-normal">
                                    {log.blockers.split(/[,;\n]+/).map((b, i) => (
                                      <li key={i} className="leading-relaxed">{b.trim()}</li>
                                    ))}
                                  </ul>
                                )}
                                {renderAttStrip(weakAtts)}
                              </div>
                            )}
                            {showImp && (
                              <div className="flex-1 border-l-2 border-amber-500/70 pl-2.5 py-1 bg-amber-500/[0.08] dark:bg-amber-500/[0.12] rounded-r-lg">
                                <p className="text-[10.5px] font-bold text-amber-600 dark:text-amber-300 mb-0.5 flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                                  {t.learningHub.importantTopicsLabel}
                                </p>
                                {log.importantTopics && (
                                  <ul className="text-xs text-slate-800 dark:text-slate-100 list-disc list-inside space-y-0.5 pl-0.5 font-normal">
                                    {log.importantTopics.split(/[,;\n]+/).map((it, i) => (
                                      <li key={i} className="leading-relaxed">{it.trim()}</li>
                                    ))}
                                  </ul>
                                )}
                                {renderAttStrip(impAtts)}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  ))}

                  {/* If more than 5 logs, show View All button at bottom */}
                  {activeFolderLogs.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setIsViewAllLogsOpen(true)}
                      className="w-full py-2.5 mt-1 rounded-xl text-xs font-semibold text-[#1E3E7B] dark:text-blue-400 bg-[#EBF3FE] dark:bg-blue-500/10 border border-[#D0E1FD] dark:border-blue-500/20 hover:bg-[#DBEAFE] dark:hover:bg-blue-500/15 transition-all text-center cursor-pointer shadow-none"
                    >
                      {state.lang === "bn"
                        ? `আরও ${activeFolderLogs.length - 5}টি লগ দেখুন (সবগুলো দেখুন)`
                        : `View remaining ${activeFolderLogs.length - 5} logs (View All)`}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
          </>
          )}
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────── */}
      {/* MODAL 1: CREATE NEW SKILL MODAL                               */}
      {/* ───────────────────────────────────────────────────────────── */}
      {/* Hidden Web File Inputs for Part 10 Topic Attachments */}
      <input
        ref={attachCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          if (files.length > 0) {
            appendDraftAttachments(
              pendingAttachFieldRef.current,
              files.map((f) => ({ blob: f, name: f.name, type: f.type }))
            );
          }
        }}
      />
      <input
        ref={attachGalleryInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          if (files.length > 0) {
            appendDraftAttachments(
              pendingAttachFieldRef.current,
              files.map((f) => ({ blob: f, name: f.name, type: f.type }))
            );
          }
        }}
      />
      <input
        ref={attachFileInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.txt,.csv,.ppt,.pptx,.xls,.xlsx,image/*,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          if (files.length > 0) {
            appendDraftAttachments(
              pendingAttachFieldRef.current,
              files.map((f) => ({ blob: f, name: f.name, type: f.type }))
            );
          }
        }}
      />

      {/* Part 10 Shared Attach Sheet: Camera / Gallery / File */}
      {mounted &&
        attachSheetField &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => setAttachSheetField(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-2.5"
            >
              <button
                type="button"
                onClick={handleAttachCamera}
                className="w-full h-14 px-4 rounded-2xl bg-slate-100/90 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.1] flex items-center gap-4 text-left cursor-pointer"
              >
                <Camera className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-base font-semibold text-foreground">
                  {state.lang === "bn" ? "ক্যামেরা" : "Camera"}
                </span>
              </button>
              <button
                type="button"
                onClick={handleAttachGallery}
                className="w-full h-14 px-4 rounded-2xl bg-slate-100/90 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.1] flex items-center gap-4 text-left cursor-pointer"
              >
                <ImageIcon className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="text-base font-semibold text-foreground">
                  {state.lang === "bn" ? "গ্যালারি" : "Gallery"}
                </span>
              </button>
              <button
                type="button"
                onClick={handleAttachFile}
                className="w-full h-14 px-4 rounded-2xl bg-slate-100/90 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.1] flex items-center gap-4 text-left cursor-pointer"
              >
                <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="text-base font-semibold text-foreground">
                  {state.lang === "bn" ? "ফাইল" : "File"}
                </span>
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* Part 10 Fullscreen Swipe Viewer for Saved Weak/Important Image Attachments */}
      {viewerImages && (
        <TopicAttachmentViewer
          images={viewerImages.images}
          initialIndex={viewerImages.index}
          lang={state.lang === "bn" ? "bn" : "en"}
          onClose={() => setViewerImages(null)}
        />
      )}
      {mounted &&
        isCreateModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs motion-overlay"
            style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0 }}
          >
            <div
              className="absolute inset-0"
              onClick={() => setIsCreateModalOpen(false)}
            />

            <div
              className="relative w-full max-w-md rounded-3xl border p-6 shadow-none text-foreground motion-reveal"
              style={{
                background: "var(--color-bg-elevated)",
                borderColor: "var(--color-border-subtle)",
              }}
            >
              <button
                onClick={() => setIsCreateModalOpen(false)}
                className="absolute top-4 right-4 p-1.5 rounded-xl text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-8 h-8 flex items-center justify-center shrink-0 text-blue-500">
                  <Plus className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold" style={{ color: "var(--color-text-primary)" }}>
                    {t.learningHub.createFolder}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {state.lang === "bn"
                      ? "একটি নতুন বিষয় বা টপিক ফোল্ডার তৈরি করুন"
                      : "Create a new topic folder to organize your study hours"}
                  </p>
                </div>
              </div>

              <form onSubmit={handleCreateFolder} className="flex flex-col gap-4">
                <div>
                  <label
                    className="block text-xs font-semibold mb-1.5"
                    style={{ color: "var(--color-text-primary)" }}
                  >
                    {state.lang === "bn" ? "বিষয় বা টপিকের নাম" : "Topic or Subject Name"}
                  </label>
                  <input
                    ref={modalInputRef}
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder={t.learningHub.newFolderPlaceholder}
                    className="w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:border-blue-500 transition-colors"
                    style={{
                      background: "var(--color-bg-base)",
                      borderColor: "var(--color-border-subtle)",
                      color: "var(--color-text-primary)",
                    }}
                    required
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsCreateModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs sm:text-sm font-medium text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                  >
                    {state.lang === "bn" ? "বাতিল" : "Cancel"}
                  </button>
                  <button
                    type="submit"
                    className="btn-primary px-5 py-2 rounded-xl text-xs sm:text-sm font-semibold shadow-none cursor-pointer"
                  >
                    {t.learningHub.saveFolder}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* ───────────────────────────────────────────────────────────── */}
      {/* MODAL 2: COMPLETION CELEBRATION MODAL                         */}
      {/* ───────────────────────────────────────────────────────────── */}
      {mounted &&
        completionModalAnim.shouldRender &&
        activeCompletedData &&
        createPortal(
          <div
            className={`fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs ${
              completionModalAnim.isExiting ? "motion-exit-fade" : "motion-overlay"
            }`}
            style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0 }}
          >
            <div
              className="absolute inset-0"
              onClick={() => setCompletedModalData(null)}
            />

            <div
              className={`completion-modal relative w-full max-w-sm rounded-2xl border border-slate-200 dark:border-white/10 p-5 shadow-lg dark:shadow-none overflow-hidden flex flex-col items-center text-center bg-white/95 dark:bg-[#111319]/95 backdrop-blur-md -translate-y-6 sm:-translate-y-8 ${
                completionModalAnim.isExiting ? "motion-exit-reveal" : "motion-reveal"
              }`}
            >
              <button
                onClick={() => setCompletedModalData(null)}
                className="absolute top-3.5 right-3.5 p-1 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-black/5 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X size={16} />
              </button>

              <div className="relative mb-2.5">
                <div className="w-12 h-12 rounded-2xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-600 dark:text-blue-400 shadow-none">
                  <Trophy className="w-6 h-6" />
                </div>
                <Star className="w-4 h-4 text-amber-500 dark:text-amber-400 absolute -top-1 -right-1.5 animate-pulse" />
              </div>

              <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-0.5">
                {t.learningHub.destinationReached}
              </h2>
              <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 mb-2">
                {t.learningHub.milestoneUnlocked}
              </h3>

              <p className="text-xs text-slate-600 dark:text-zinc-300 mb-3.5 leading-relaxed max-w-xs">
                {t.learningHub.congratsOnCompleting}{" "}
                <strong className="text-slate-900 dark:text-white">{activeCompletedData.name}</strong>
                {t.learningHub.consistencyPayingOff}
              </p>

              <div className="w-full bg-slate-100/90 dark:bg-black/30 border border-slate-200 dark:border-white/5 rounded-xl py-2 px-3 flex justify-around mb-4 shadow-none">
                <div className="flex flex-col items-center">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-zinc-400 font-medium">
                    {t.learningHub.timeInvested}
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                    {formatHoursMins(activeCompletedData.totalMins)}
                  </span>
                </div>
                <div className="w-px bg-slate-200 dark:bg-white/10" />
                <div className="flex flex-col items-center">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-zinc-400 font-medium">
                    {t.learningHub.activeStreak}
                  </span>
                  <span className="text-sm font-bold text-blue-400 mt-0.5">
                    {activeCompletedData.streak} {t.learningHub.days}
                  </span>
                </div>
              </div>

              <div className="w-full flex flex-col gap-2">
                <button
                  onClick={() => {
                    setCompletedModalData(null);
                    setSelectedFolderId(null);
                    setIsCreateModalOpen(true);
                  }}
                  className="w-full py-2.5 rounded-xl font-semibold text-xs text-white bg-blue-600 hover:bg-blue-500 transition-all shadow-none shadow-blue-600/30 cursor-pointer"
                >
                  {t.learningHub.startNewSkill}
                </button>

                <button
                  onClick={() => setCompletedModalData(null)}
                  className="w-full py-1.5 rounded-xl text-xs font-medium text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                >
                  {t.learningHub.keepInArchive}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ───────────────────────────────────────────────────────────── */}
      {/* MODAL 3: VIEW ALL LOGS MODAL                                  */}
      {/* ───────────────────────────────────────────────────────────── */}
      {mounted &&
        isViewAllLogsOpen &&
        activeFolder &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs motion-overlay"
            style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0 }}
          >
            <div
              className="absolute inset-0"
              onClick={() => setIsViewAllLogsOpen(false)}
            />

            <div
              className="relative w-full max-w-2xl max-h-[85vh] rounded-3xl border p-5 sm:p-6 shadow-none text-foreground flex flex-col motion-reveal"
              style={{
                background: "var(--color-bg-elevated)",
                borderColor: "var(--color-border-subtle)",
              }}
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-3 border-b border-black/5 dark:border-white/5 shrink-0">
                <div>
                  <h3 className="text-base sm:text-lg font-bold" style={{ color: "var(--color-text-primary)" }}>
                    {t.learningHub.logHistory}
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {activeFolder.name} • {activeFolderLogs.length} {state.lang === "bn" ? "টি মোট লগ" : "total logs"}
                  </p>
                </div>
                <button
                  onClick={() => setIsViewAllLogsOpen(false)}
                  className="p-1.5 rounded-xl text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Logs List */}
              <div className="overflow-y-auto pr-1 flex flex-col gap-2.5 my-3">
                {activeFolderLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3 sm:p-3.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] flex flex-col gap-2.5 shadow-none"
                  >
                    {/* Top Row: Clean single-line header with subtle divider line */}
                    <div className="flex items-center justify-between gap-1 w-full pb-2 border-b border-slate-100 dark:border-white/5">
                      <div className="flex items-center gap-2 flex-wrap min-w-0 text-xs">
                        <span className="font-semibold text-foreground text-[11px] sm:text-xs">
                          {new Date(log.date).toLocaleDateString(undefined, {
                            weekday: "short",
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })}
                        </span>

                        {(log.practiceMinutes > 0 || log.watchMinutes > 0) && (
                          <span className="text-slate-300 dark:text-zinc-600 select-none">|</span>
                        )}

                        {log.practiceMinutes > 0 && (
                          <span className="text-[11px] sm:text-xs font-medium text-blue-600 dark:text-blue-400">
                            {t.learningHub.selfLearning}: {formatHoursMins(log.practiceMinutes)}
                          </span>
                        )}

                        {log.practiceMinutes > 0 && log.watchMinutes > 0 && (
                          <span className="text-slate-300 dark:text-zinc-600 select-none">•</span>
                        )}

                        {log.watchMinutes > 0 && (
                          <span className="text-[11px] sm:text-xs font-medium text-indigo-600 dark:text-indigo-300">
                            {t.learningHub.tuition}: {formatHoursMins(log.watchMinutes)}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteLog(log.id)}
                        title={t.learningHub.deleteLog}
                        aria-label={t.learningHub.deleteLog}
                        className="p-1 rounded-lg text-muted-foreground hover:text-red-400 transition-colors cursor-pointer shrink-0 ml-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Topics & Practice Details */}
                    <div>
                      <p className="text-xs sm:text-sm font-semibold text-foreground">
                        {log.topics}
                      </p>
                      {log.practiceDetails && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {log.practiceDetails}
                        </p>
                      )}
                    </div>

                    {/* Weak Topics & Important Topics in View All Modal */}
                    {(log.blockers || log.importantTopics) && (
                      <div className="flex flex-col sm:flex-row gap-2">
                        {log.blockers && (
                          <div className="flex-1 border-l-2 border-rose-500/70 pl-2.5 py-1 bg-rose-500/[0.08] dark:bg-rose-500/[0.12] rounded-r-lg">
                            <p className="text-[10.5px] font-bold text-rose-600 dark:text-rose-300 mb-0.5 flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                              {t.learningHub.weakTopicsLabel}
                            </p>
                            <ul className="text-xs text-slate-800 dark:text-slate-100 list-disc list-inside space-y-0.5 pl-0.5 font-normal">
                              {log.blockers.split(/[,;\n]+/).map((b, i) => (
                                <li key={i} className="leading-relaxed">{b.trim()}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {log.importantTopics && (
                          <div className="flex-1 border-l-2 border-amber-500/70 pl-2.5 py-1 bg-amber-500/[0.08] dark:bg-amber-500/[0.12] rounded-r-lg">
                            <p className="text-[10.5px] font-bold text-amber-600 dark:text-amber-300 mb-0.5 flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                              {t.learningHub.importantTopicsLabel}
                            </p>
                            <ul className="text-xs text-slate-800 dark:text-slate-100 list-disc list-inside space-y-0.5 pl-0.5 font-normal">
                              {log.importantTopics.split(/[,;\n]+/).map((it, i) => (
                                <li key={i} className="leading-relaxed">{it.trim()}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Footer */}
              <div className="pt-2 flex justify-end shrink-0 border-t border-black/5 dark:border-white/5">
                <button
                  type="button"
                  onClick={() => setIsViewAllLogsOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs sm:text-sm font-medium text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                >
                  {state.lang === "bn" ? "বন্ধ করুন" : "Close"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Custom Delete Confirmation Modal */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteTarget}
        title={
          deleteTarget?.type === 'folder'
            ? (state.lang === "bn" ? "স্কিল ফোল্ডার মুছে ফেলতে চান?" : "Delete Skill Folder?")
            : (state.lang === "bn" ? "লগ মুছে ফেলতে চান?" : "Delete Log?")
        }
        message={
          deleteTarget?.type === 'folder'
            ? t.learningHub.deleteFolderConfirm ||
              (state.lang === "bn"
                ? "আপনি কি নিশ্চিত যে এই ফোল্ডার এবং এর সমস্ত লগ মুছে ফেলতে চান? এটি আর ফিরিয়ে আনা যাবে না।"
                : "Are you sure you want to delete this folder and all its logs? This action cannot be undone.")
            : (state.lang === "bn"
                ? "আপনি কি নিশ্চিত যে এই লগটি মুছতে চান? এটি আর ফিরিয়ে আনা যাবে না।"
                : "Are you sure you want to delete this log? This action cannot be undone.")
        }
        confirmLabel={state.lang === "bn" ? "মুছুন" : "Delete"}
        cancelLabel={state.lang === "bn" ? "বাতিল" : "Cancel"}
      />

      {/* AI Roadmap Interactive Modal in Time Log */}
      {mounted &&
        activeRoadmapModal &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={() => setActiveRoadmapModal(null)}
          >
            <div
              className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-card border border-border text-foreground shadow-2xl p-3.5 sm:p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-3 mb-2 border-b border-border">
                <div className="flex items-center min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-foreground truncate">
                    {activeRoadmapModal.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveRoadmapModal(null)}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <AIRoadmapCard
                roadmap={activeRoadmapModal}
                isBn={state.lang === "bn"}
                onSave={(updated) => {
                  setActiveRoadmapModal(updated);
                  setRoadmaps(roadmapService.getSavedRoadmaps(user?.id));
                }}
              />
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
