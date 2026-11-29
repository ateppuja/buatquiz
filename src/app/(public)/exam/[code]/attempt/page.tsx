"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  Timer,
  CheckCircle2,
  AlertCircle,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Send,
  Loader2,
  Grid,
  User,
  AlertTriangle,
  HelpCircle,
  Volume2,
  VolumeX,
  Headphones,
  Square,
  Sparkles,
  Award,
  Layers,
  Check,
  X,
  Flag,
  BookOpen,
  ShieldAlert,
  Camera,
  CameraOff,
  Minimize2,
  Maximize2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { sounds } from "@/lib/sound-effects";
import { narrator } from "@/lib/tts-narrator";
import { ConfettiCanvas } from "@/components/ui/confetti";
import { MathRenderer } from "@/components/ui/math-renderer";

interface Option {
  id: string;
  key: string;
  text: string;
  image?: string | null;
}

interface Question {
  id: string;
  number: number;
  type: "MULTIPLE_CHOICE" | "COMPLEX_MULTIPLE_CHOICE" | "TRUE_FALSE" | "MATCHING" | "ESSAY";
  questionText: string;
  questionImage?: string | null;
  points: number;
  passageId?: string | null;
  passage?: {
    id: string;
    title?: string | null;
    content: string;
    image?: string | null;
  } | null;
  leftItems?: Array<{ id: string; key: string; text: string }>;
  options: Option[];
}

export default function ExamAttemptPage() {
  const params = useParams();
  const router = useRouter();
  const code = (params?.code as string)?.toUpperCase();

  const [isLoading, setIsLoading] = useState(true);
  const [attemptData, setAttemptData] = useState<any>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);

  // Active filter category: 'ALL' | 'MULTIPLE_CHOICE' | 'TRUE_FALSE' | 'ESSAY' | 'FLAGGED'
  const [activeFilter, setActiveFilter] = useState<string>("ALL");

  // Answers state: { [questionId]: { selectedOptionId?: string; selectedOptionIds?: string[]; answerText?: string; revision: number } }
  const [answers, setAnswers] = useState<Record<string, { selectedOptionId: string | null; selectedOptionIds?: string[]; answerText: string | null; revision: number }>>({});
  // Flagged questions for review
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});

  // Autosave status: 'saved' | 'saving' | 'error'
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "error">("saved");

  // Timer state
  const [timeRemaining, setTimeRemaining] = useState<number>(0);

  // Sound enabled
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);

  // Audio Question Narrator (TTS)
  const [isNarrating, setIsNarrating] = useState<boolean>(false);

  // Modals
  const [showSubmitDialog, setShowSubmitDialog] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showCelebration, setShowCelebration] = useState(false);
  const [showTimeExpiredDialog, setShowTimeExpiredDialog] = useState(false);
  const [showHelpDialog, setShowHelpDialog] = useState(false);
  const [showMobileGrid, setShowMobileGrid] = useState(false);
  const [showTabWarningDialog, setShowTabWarningDialog] = useState(false);
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [activeLeftMatchId, setActiveLeftMatchId] = useState<string | null>(null);

  // Camera Proctoring states
  const [cameraStatus, setCameraStatus] = useState<"idle" | "active" | "denied" | "unsupported">("idle");
  const [cameraErrorMsg, setCameraErrorMsg] = useState("");
  const [isCameraMinimized, setIsCameraMinimized] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastViolationAtRef = useRef<number>(0);
  const answersRef = useRef(answers);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  // Initialize sound state & narrator listener
  useEffect(() => {
    setSoundEnabled(sounds.isEnabled());
    narrator.onStateChange((speaking) => {
      setIsNarrating(speaking);
    });

    return () => {
      narrator.stop();
    };
  }, []);

  const toggleSound = () => {
    const next = sounds.toggle();
    setSoundEnabled(next);
    toast.info(next ? "Suara diaktifkan 🔊" : "Suara dimatikan 🔇", { duration: 1500 });
  };

  const toggleNarrator = () => {
    if (isNarrating) {
      narrator.stop();
      toast.info("Pembacaan soal dihentikan ⏹️", { duration: 1500 });
    } else {
      narrator.speakQuestion(currentIdx + 1, currentQ.questionText, currentQ.options);
      toast.info("Membacakan soal... 🔊", { duration: 1500 });
    }
  };

  // 1. Fetch Attempt Data
  const loadAttempt = useCallback(async () => {
    try {
      const storedAttemptId = sessionStorage.getItem("exam_active_attempt_id");
      const url = storedAttemptId
        ? `/api/v1/student/attempts/${storedAttemptId}`
        : `/api/v1/student/attempts/session`;

      const res = await fetch(url);
      const data = await res.json();

      if (!res.ok || !data.success) {
        toast.error(data.error?.message || "Sesi ujian tidak valid atau telah berakhir.");
        router.push(`/exam/${code}/identity`);
        return;
      }

      const attempt = data.data;

      if (attempt.attempt.status === "SUBMITTED" || attempt.attempt.status === "EXPIRED") {
        router.push(`/exam/${code}/result`);
        return;
      }

      setAttemptData(attempt);
      setQuestions(attempt.questions);
      setAnswers(attempt.answers || {});
      answersRef.current = attempt.answers || {};
      setTimeRemaining(attempt.attempt.timeRemainingSeconds);
      setTabSwitchCount(attempt.attempt.tabSwitchCount || 0);
    } catch {
      toast.error("Gagal memuat sesi pengerjaan ujian.");
    } finally {
      setIsLoading(false);
    }
  }, [code, router]);

  useEffect(() => {
    loadAttempt();
  }, [loadAttempt]);

  // Mode Ujian: Deteksi Pindah Tab / Keluar Jendela Ujian
  useEffect(() => {
    const isExamMode = Boolean(attemptData?.attempt?.examMode);
    const attemptId = attemptData?.attempt?.id;
    const isActive = attemptData?.attempt?.status === "IN_PROGRESS";

    if (!isExamMode || !attemptId || !isActive || isSubmitting || showCelebration || showTimeExpiredDialog) {
      return;
    }

    const triggerTabWarning = () => {
      const now = Date.now();
      if (now - lastViolationAtRef.current < 1500) return;
      lastViolationAtRef.current = now;

      setTabSwitchCount((prev) => prev + 1);
      setShowTabWarningDialog(true);
      toast.warning("⚠️ Peringatan Mode Ujian: Dilarang berpindah tab saat ujian berlangsung!");

      fetch(`/api/v1/student/attempts/${attemptId}/violation`, {
        method: "POST",
      })
        .then((res) => res.json())
        .then((resData) => {
          if (resData?.success && typeof resData.data?.tabSwitchCount === "number") {
            setTabSwitchCount(resData.data.tabSwitchCount);
          }
        })
        .catch(() => {});
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        triggerTabWarning();
      }
    };

    const handleWindowBlur = () => {
      triggerTabWarning();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [attemptData, isSubmitting, showCelebration, showTimeExpiredDialog]);

  // Camera Proctoring: Nyalakan & tampilkan kamera siswa selama ujian berlangsung
  const startCamera = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraStatus("unsupported");
      setCameraErrorMsg("Browser tidak mendukung akses kamera.");
      return;
    }

    try {
      // Stop existing tracks before starting a new stream
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 320 }, height: { ideal: 240 } },
        audio: false,
      });

      cameraStreamRef.current = stream;
      setCameraStatus("active");
      setCameraErrorMsg("");

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err: any) {
      setCameraStatus("denied");
      if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError") {
        setCameraErrorMsg("Izin kamera ditolak. Mohon izinkan akses kamera di browser.");
      } else if (err?.name === "NotFoundError") {
        setCameraErrorMsg("Kamera tidak ditemukan pada perangkat ini.");
      } else {
        setCameraErrorMsg("Kamera tidak dapat diakses.");
      }
    }
  }, []);

  useEffect(() => {
    const isCameraEnabled = Boolean(attemptData?.attempt?.cameraProctoring);
    const isActive = attemptData?.attempt?.status === "IN_PROGRESS";

    if (!isCameraEnabled || !isActive || isSubmitting || showCelebration || showTimeExpiredDialog) {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((t) => t.stop());
        cameraStreamRef.current = null;
      }
      return;
    }

    startCamera();

    return () => {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((t) => t.stop());
        cameraStreamRef.current = null;
      }
    };
  }, [attemptData, isSubmitting, showCelebration, showTimeExpiredDialog, startCamera]);

  // Re-attach stream when expanding from minimized state
  useEffect(() => {
    if (!isCameraMinimized && cameraStatus === "active" && videoRef.current && cameraStreamRef.current) {
      videoRef.current.srcObject = cameraStreamRef.current;
    }
  }, [isCameraMinimized, cameraStatus]);

  // 2. Server-Synced Countdown Timer
  useEffect(() => {
    if (timeRemaining <= 0 || isLoading) return;

    const interval = setInterval(() => {
      setTimeRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setShowTimeExpiredDialog(true);
          handleAutoSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [timeRemaining, isLoading]);

  // Keyboard navigation shortcuts (ArrowLeft / ArrowRight)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't navigate if user is actively typing in a textarea or input
      if (
        document.activeElement?.tagName === "TEXTAREA" ||
        document.activeElement?.tagName === "INPUT"
      ) {
        return;
      }

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goToPrevQuestion();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goToNextQuestion();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [currentIdx, questions.length]);

  // 3. Save Answer to Server
  const saveAnswerToServer = async (
    questionId: string,
    payload: { selectedOptionId?: string | null; selectedOptionIds?: string[]; answerText?: string | null; revision: number }
  ) => {
    if (!attemptData?.attempt?.id) return;
    setSaveStatus("saving");

    try {
      const res = await fetch(
        `/api/v1/student/attempts/${attemptData.attempt.id}/answers/${questionId}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      const data = await res.json();
      if (!res.ok || !data.success) {
        setSaveStatus("error");
      } else {
        setSaveStatus("saved");
      }
    } catch {
      setSaveStatus("error");
    }
  };

  // Flush any pending essay save immediately (e.g. before submit, navigate, or blur)
  const flushPendingEssaySave = async (targetQuestionId?: string) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const qId = targetQuestionId || questions[currentIdx]?.id;
    if (!qId) return;

    const currentAnswer = answersRef.current[qId];
    if (currentAnswer && currentAnswer.answerText !== undefined) {
      await saveAnswerToServer(qId, {
        answerText: currentAnswer.answerText,
        revision: currentAnswer.revision || 1,
      });
    }
  };

  // 4. Handle Option Select (MCQ / TF)
  const handleSelectOption = (optionId: string) => {
    const q = questions[currentIdx];
    if (!q) return;

    sounds.playSelect();

    const currentAnswer = answers[q.id] || { selectedOptionId: null, answerText: null, revision: 0 };
    const nextRevision = (currentAnswer.revision || 0) + 1;

    const updated = {
      ...answers,
      [q.id]: {
        selectedOptionId: optionId,
        answerText: null,
        revision: nextRevision,
      },
    };

    setAnswers(updated);
    answersRef.current = updated;
    saveAnswerToServer(q.id, { selectedOptionId: optionId, revision: nextRevision });
  };

  // 4b. Handle Multi-Select Option Toggle (COMPLEX_MULTIPLE_CHOICE)
  const handleToggleComplexOption = (optionId: string) => {
    const q = questions[currentIdx];
    if (!q) return;

    sounds.playSelect();

    const currentAnswer = answers[q.id] || { selectedOptionId: null, selectedOptionIds: [], answerText: null, revision: 0 };
    const currentIds = currentAnswer.selectedOptionIds || [];
    const nextIds = currentIds.includes(optionId)
      ? currentIds.filter((id) => id !== optionId)
      : [...currentIds, optionId];
    const nextRevision = (currentAnswer.revision || 0) + 1;

    const updated = {
      ...answers,
      [q.id]: {
        selectedOptionId: null,
        selectedOptionIds: nextIds,
        answerText: null,
        revision: nextRevision,
      },
    };

    setAnswers(updated);
    answersRef.current = updated;
    saveAnswerToServer(q.id, { selectedOptionIds: nextIds, revision: nextRevision });
  };

  // 4c. Handle Matching Pair (MATCHING)
  const parseMatchMap = (raw?: string | null): Record<string, string> => {
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  };

  const handleMatchPair = (leftId: string, rightId: string | null) => {
    const q = questions[currentIdx];
    if (!q) return;

    sounds.playSelect();

    const currentAnswer = answers[q.id] || { selectedOptionId: null, answerText: null, revision: 0 };
    const nextMap = { ...parseMatchMap(currentAnswer.answerText) };
    if (rightId) {
      nextMap[leftId] = rightId;
    } else {
      delete nextMap[leftId];
    }

    const serialized = Object.keys(nextMap).length > 0 ? JSON.stringify(nextMap) : null;
    const nextRevision = (currentAnswer.revision || 0) + 1;

    const updated = {
      ...answers,
      [q.id]: {
        selectedOptionId: null,
        answerText: serialized,
        revision: nextRevision,
      },
    };

    setAnswers(updated);
    answersRef.current = updated;
    setActiveLeftMatchId(null);
    saveAnswerToServer(q.id, { answerText: serialized, revision: nextRevision });
  };

  // 5. Handle Essay Text Change (Debounced 500ms for fast instant persistence)
  const handleEssayChange = (text: string) => {
    const q = questions[currentIdx];
    if (!q) return;

    const currentAnswer = answers[q.id] || { selectedOptionId: null, answerText: null, revision: 0 };
    const nextRevision = (currentAnswer.revision || 0) + 1;

    const updated = {
      ...answers,
      [q.id]: {
        selectedOptionId: null,
        answerText: text,
        revision: nextRevision,
      },
    };

    setAnswers(updated);
    answersRef.current = updated;
    setSaveStatus("saving");

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      saveAnswerToServer(q.id, { answerText: text, revision: nextRevision });
      debounceTimerRef.current = null;
    }, 500);
  };

  // 6. Toggle Flag
  const toggleFlag = (questionId: string) => {
    sounds.playFlag();
    setFlagged((prev) => ({
      ...prev,
      [questionId]: !prev[questionId],
    }));
  };

  // Question navigation with audio & autosave flush
  const goToQuestion = (idx: number) => {
    if (idx < 0 || idx >= questions.length || idx === currentIdx) return;
    flushPendingEssaySave(questions[currentIdx]?.id);
    narrator.stop();
    sounds.playNavigate();
    setCurrentIdx(idx);
  };

  const goToPrevQuestion = () => {
    if (currentIdx > 0) {
      goToQuestion(currentIdx - 1);
    }
  };

  const goToNextQuestion = () => {
    if (currentIdx < questions.length - 1) {
      goToQuestion(currentIdx + 1);
    }
  };

  // 7. Submit Handlers
  const handleAutoSubmit = async () => {
    narrator.stop();
    if (!attemptData?.attempt?.id) return;
    await flushPendingEssaySave();
    setIsSubmitting(true);
    try {
      await fetch(`/api/v1/student/attempts/${attemptData.attempt.id}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: answersRef.current }),
      });
      router.push(`/exam/${code}/result`);
    } catch {
      router.push(`/exam/${code}/result`);
    }
  };

  const handleManualSubmit = async () => {
    narrator.stop();
    if (!attemptData?.attempt?.id) return;
    await flushPendingEssaySave();
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/v1/student/attempts/${attemptData.attempt.id}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: answersRef.current }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error?.message || "Gagal mengumpulkan ujian.");
        setIsSubmitting(false);
        return;
      }
      sounds.playCelebrate();
      setShowCelebration(true);
      toast.success("Ujian berhasil dikumpulkan!");
      setTimeout(() => {
        router.push(`/exam/${code}/result`);
      }, 1800);
    } catch {
      toast.error("Terjadi kesalahan saat mengumpulkan ujian.");
      setIsSubmitting(false);
    }
  };

  if (isLoading || !attemptData || questions.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-[#EBF7D9] via-[#F4FBEB] to-[#EFFDF4]">
        <div className="text-center space-y-4 bg-white/90 backdrop-blur-md p-8 rounded-3xl shadow-xl border border-white">
          <div className="relative flex items-center justify-center">
            <div className="h-16 w-16 rounded-2xl overflow-hidden bg-white p-1 shadow-md border border-[#E0F2C2] mx-auto">
              <img
                src="/whitebee-logo.png"
                alt="White Bee Logo"
                className="h-full w-full object-contain"
              />
            </div>
          </div>
          <div>
            <h3 className="text-lg font-black text-slate-800">Menyiapkan Ruang Ujian Ceria</h3>
            <p className="text-xs font-bold text-[#578A1A] mt-1">White Bee School of Life</p>
          </div>
        </div>
      </div>
    );
  }

  const currentQ = questions[currentIdx];
  const currentAns = answers[currentQ.id];
  const isFlagged = Boolean(flagged[currentQ.id]);

  // Answered questions count
  const answeredCount = Object.values(answers).filter(
    (a) =>
      Boolean(a.selectedOptionId) ||
      (Array.isArray(a.selectedOptionIds) && a.selectedOptionIds.length > 0) ||
      (Boolean(a.answerText) && a.answerText!.trim().length > 0)
  ).length;
  const unansweredCount = questions.length - answeredCount;
  const flaggedCount = Object.values(flagged).filter(Boolean).length;

  // Breakdown for timer flip boxes
  const hours = Math.floor(timeRemaining / 3600);
  const totalMins = Math.floor((timeRemaining % 3600) / 60);
  const secs = timeRemaining % 60;

  const minStr = String(totalMins).padStart(2, "0");
  const secStr = String(secs).padStart(2, "0");

  // Category counts
  const mcqCount = questions.filter((q) => q.type === "MULTIPLE_CHOICE").length;
  const pgComplexCount = questions.filter((q) => q.type === "COMPLEX_MULTIPLE_CHOICE").length;
  const tfCount = questions.filter((q) => q.type === "TRUE_FALSE").length;
  const essayCount = questions.filter((q) => q.type === "ESSAY").length;

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#DDF3FD] via-[#E5F7FD] to-[#EAF9EC] text-slate-800 select-none relative overflow-x-hidden font-sans pb-8">
      {showCelebration && <ConfettiCanvas duration={3500} />}

      {/* Decorative Cloud & Bubble Background Accents */}
      <div className="absolute top-4 left-8 w-32 h-14 bg-white/40 rounded-full blur-sm pointer-events-none" />
      <div className="absolute top-12 right-12 w-44 h-16 bg-white/35 rounded-full blur-sm pointer-events-none" />
      <div className="absolute bottom-16 left-1/4 w-56 h-20 bg-[#7AB82A]/15 rounded-full blur-xl pointer-events-none" />

      {/* TOP FLOATING APP BAR */}
      <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 pt-3 sm:pt-5 pb-2">
        <div className="flex items-center justify-between gap-2">
          {/* Brand & Mascot Badge */}
          <div className="flex items-center gap-2.5 bg-white/95 backdrop-blur-md px-3.5 py-1.5 rounded-2xl shadow-sm border border-white">
            <div className="relative h-8 w-8 shrink-0 rounded-xl overflow-hidden bg-white p-0.5 border border-[#E0F2C2] shadow-xs">
              <img
                src="/whitebee-logo.png"
                alt="White Bee Logo"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="leading-tight hidden sm:block">
              <span className="font-black text-xs tracking-tight text-slate-900 block">
                White<span className="text-[#7AB82A]">Bee</span>
              </span>
              <span className="text-[10px] font-bold text-[#578A1A] block">
                {attemptData.exam.title}
              </span>
            </div>
          </div>

          {/* Student Info & Audio Toggle */}
          <div className="flex items-center gap-2">
            <button
              onClick={toggleSound}
              title={soundEnabled ? "Matikan Suara" : "Nyalakan Suara"}
              className="flex h-9 w-9 items-center justify-center rounded-2xl bg-white/90 backdrop-blur-md text-slate-700 hover:text-primary hover:bg-white shadow-sm border border-white/80 transition-all active:scale-90"
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-400" />
              )}
            </button>

            <button
              onClick={() => setShowHelpDialog(true)}
              title="Petunjuk & Bantuan Ujian"
              className="flex h-9 w-9 items-center justify-center rounded-2xl bg-white/90 backdrop-blur-md text-slate-700 hover:text-primary hover:bg-white shadow-sm border border-white/80 transition-all active:scale-90"
            >
              <HelpCircle className="h-4 w-4 text-[#00C0FA]" />
            </button>

            <div className="flex items-center gap-2 bg-white/90 backdrop-blur-md px-3 py-1.5 rounded-2xl shadow-sm border border-white/80">
              <div className="h-6 w-6 rounded-lg bg-[#00C0FA]/15 flex items-center justify-center text-[#0093BE]">
                <User className="h-3.5 w-3.5" />
              </div>
              <div className="text-left hidden md:block">
                <span className="text-xs font-bold text-slate-800 leading-none block">
                  {attemptData.student.name}
                </span>
                <span className="text-[10px] font-semibold text-slate-500">
                  Kelas {attemptData.student.className}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* MAIN GAMIFIED CONSOLE CARD (Inspired by Reference Design) */}
      <div className="flex-1 flex flex-col max-w-7xl w-full mx-auto px-2 sm:px-6 pt-1 sm:pt-3">
        <div className="rounded-[28px] sm:rounded-[40px] md:rounded-[48px] bg-gradient-to-r from-[#00C0FA] via-[#00B4D8] to-[#80D235] p-2.5 sm:p-5 shadow-2xl border-4 border-white/70 relative flex flex-col flex-1">
          
          {/* FLOATING TOP CONSOLE HEADER: [Question Progress] | [DIGITAL FLIP TIMER & SUBMIT] | [AUTOSAVE STATUS] */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3 sm:mb-5 px-1 sm:px-2">
            
            {/* Left Pill: Question Number & Progress Badge */}
            <div className="flex items-center gap-2 bg-white/95 backdrop-blur-md px-4 py-2 rounded-2xl shadow-md border border-white">
              <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-gradient-to-tr from-[#00C0FA] to-[#0093BE] text-white font-black text-xs shadow-sm">
                {currentIdx + 1}
              </div>
              <div className="text-xs font-bold text-slate-800">
                <span>Soal {currentIdx + 1}</span>
                <span className="text-slate-400 font-normal"> / {questions.length}</span>
              </div>
              <div className="hidden sm:flex items-center gap-1 ml-2 pl-2 border-l border-slate-200 text-[11px] font-bold text-emerald-600">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{answeredCount} Terjawab</span>
              </div>
            </div>

            {/* Center: Digital Flip-Card Timer & Submit Pill */}
            <div className="flex items-center gap-2 sm:gap-3 mx-auto sm:mx-0">
              {/* Digit Flip Boxes */}
              <div
                className={cn(
                  "flex items-center gap-1 sm:gap-1.5 px-3 sm:px-4 py-1.5 rounded-2xl bg-white/95 backdrop-blur-md shadow-md border border-white transition-all",
                  timeRemaining <= 300 && "ring-2 ring-red-400 animate-pulse bg-red-50/95"
                )}
              >
                <Timer
                  className={cn(
                    "h-4 w-4 mr-0.5 sm:mr-1",
                    timeRemaining <= 300 ? "text-red-500 animate-spin" : "text-[#00B4D8]"
                  )}
                />
                {hours > 0 && (
                  <>
                    <div className="flex items-center justify-center h-8 w-6 sm:h-9 sm:w-7 rounded-lg bg-slate-100 text-slate-800 font-mono font-black text-base sm:text-lg shadow-inner border border-slate-200/80">
                      {hours}
                    </div>
                    <span className="font-mono font-black text-slate-500 text-sm">:</span>
                  </>
                )}
                {/* Min digits */}
                <div className="flex items-center justify-center h-8 w-6 sm:h-9 sm:w-7 rounded-lg bg-slate-100 text-slate-800 font-mono font-black text-base sm:text-lg shadow-inner border border-slate-200/80">
                  {minStr[0]}
                </div>
                <div className="flex items-center justify-center h-8 w-6 sm:h-9 sm:w-7 rounded-lg bg-slate-100 text-slate-800 font-mono font-black text-base sm:text-lg shadow-inner border border-slate-200/80">
                  {minStr[1]}
                </div>

                <span className="font-mono font-black text-slate-400 text-base animate-pulse">:</span>

                {/* Sec digits */}
                <div className="flex items-center justify-center h-8 w-6 sm:h-9 sm:w-7 rounded-lg bg-slate-100 text-slate-800 font-mono font-black text-base sm:text-lg shadow-inner border border-slate-200/80">
                  {secStr[0]}
                </div>
                <div className="flex items-center justify-center h-8 w-6 sm:h-9 sm:w-7 rounded-lg bg-slate-100 text-slate-800 font-mono font-black text-base sm:text-lg shadow-inner border border-slate-200/80">
                  {secStr[1]}
                </div>
              </div>

              {/* Submit / Selesai Button */}
              <button
                type="button"
                onClick={() => setShowSubmitDialog(true)}
                className="flex items-center gap-1.5 px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-2xl bg-[#80D235] hover:bg-[#72BE2E] active:scale-95 text-white font-black text-xs sm:text-sm shadow-lg border-2 border-white/80 transition-all"
              >
                <Send className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span>Kumpulkan</span>
              </button>
            </div>

            {/* Right: Autosave Status & Mobile Grid Trigger */}
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 bg-white/95 backdrop-blur-md px-3.5 py-2 rounded-2xl shadow-md border border-white text-xs font-semibold">
                {saveStatus === "saving" && (
                  <span className="flex items-center gap-1.5 text-amber-600">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span className="hidden sm:inline">Menyimpan...</span>
                  </span>
                )}
                {saveStatus === "saved" && (
                  <span className="flex items-center gap-1.5 text-emerald-600">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Tersimpan</span>
                  </span>
                )}
                {saveStatus === "error" && (
                  <span className="flex items-center gap-1.5 text-red-500">
                    <AlertCircle className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Gagal Simpan</span>
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowMobileGrid(true)}
                className="lg:hidden flex items-center justify-center h-9 w-9 rounded-2xl bg-white/95 text-slate-700 shadow-md border border-white active:scale-90"
                title="Buka Nomor Soal"
              >
                <Grid className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* INNER WORKSPACE: Category Pills + Center Card + Floating Arrows */}
          <div className="flex-1 flex flex-col justify-between relative">
            
            {/* Left/Top Filter Category Pills */}
            <div className="flex items-center justify-between gap-2 pb-2 mb-2 px-1">
              <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
              <button
                type="button"
                onClick={() => setActiveFilter("ALL")}
                className={cn(
                  "px-3.5 py-1.5 rounded-xl font-bold text-xs shadow-sm transition-all whitespace-nowrap",
                  activeFilter === "ALL"
                    ? "bg-white text-slate-800 shadow-md scale-105"
                    : "bg-white/40 hover:bg-white/60 text-white font-medium"
                )}
              >
                Semua Soal ({questions.length})
              </button>

              {mcqCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveFilter("MULTIPLE_CHOICE")}
                  className={cn(
                    "px-3.5 py-1.5 rounded-xl font-bold text-xs shadow-sm transition-all whitespace-nowrap",
                    activeFilter === "MULTIPLE_CHOICE"
                      ? "bg-white text-slate-800 shadow-md scale-105"
                      : "bg-white/40 hover:bg-white/60 text-white font-medium"
                  )}
                >
                  Pilihan Ganda ({mcqCount})
                </button>
              )}

              {pgComplexCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveFilter("COMPLEX_MULTIPLE_CHOICE")}
                  className={cn(
                    "px-3.5 py-1.5 rounded-xl font-bold text-xs shadow-sm transition-all whitespace-nowrap",
                    activeFilter === "COMPLEX_MULTIPLE_CHOICE"
                      ? "bg-white text-slate-800 shadow-md scale-105"
                      : "bg-white/40 hover:bg-white/60 text-white font-medium"
                  )}
                >
                  PG Kompleks ({pgComplexCount})
                </button>
              )}

              {tfCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveFilter("TRUE_FALSE")}
                  className={cn(
                    "px-3.5 py-1.5 rounded-xl font-bold text-xs shadow-sm transition-all whitespace-nowrap",
                    activeFilter === "TRUE_FALSE"
                      ? "bg-white text-slate-800 shadow-md scale-105"
                      : "bg-white/40 hover:bg-white/60 text-white font-medium"
                  )}
                >
                  Benar / Salah ({tfCount})
                </button>
              )}

              {essayCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveFilter("ESSAY")}
                  className={cn(
                    "px-3.5 py-1.5 rounded-xl font-bold text-xs shadow-sm transition-all whitespace-nowrap",
                    activeFilter === "ESSAY"
                      ? "bg-white text-slate-800 shadow-md scale-105"
                      : "bg-white/40 hover:bg-white/60 text-white font-medium"
                  )}
                >
                  Uraian ({essayCount})
                </button>
              )}

              {/* RAGU-RAGU PILL (Special Orange Accent) */}
              <button
                type="button"
                onClick={() => toggleFlag(currentQ.id)}
                className={cn(
                  "ml-auto flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-bold text-xs shadow-md transition-all whitespace-nowrap active:scale-95",
                  isFlagged
                    ? "bg-[#F97316] text-white ring-2 ring-white"
                    : "bg-[#FB923C]/80 hover:bg-[#F97316] text-white"
                )}
              >
                <Flag className="h-3.5 w-3.5" />
                <span>{isFlagged ? "🚩 Ditandai Ragu" : "Ragu-ragu"}</span>
                {flaggedCount > 0 && (
                  <span className="ml-1 px-1.5 py-0.2 rounded-full bg-white/30 text-[10px]">
                    {flaggedCount}
                  </span>
                )}
              </button>
              </div>

              {attemptData?.attempt?.examMode && (
                <div
                  className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/95 text-white font-black text-[11px] shadow-sm border border-amber-300"
                  title="Mode Ujian Aktif: Sistem memantau perpindahan tab selama ujian berlangsung"
                >
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">Mode Ujian Aktif</span>
                  {tabSwitchCount > 0 && (
                    <span className="bg-rose-600 text-white px-1.5 py-0.2 rounded-md text-[10px]">
                      {tabSwitchCount}x
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* QUESTION CARD WITH LEFT & RIGHT ARROWS */}
            <div className="relative flex items-center w-full my-auto py-1">
              {/* Left Arrow Button */}
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={goToPrevQuestion}
                aria-label="Soal Sebelumnya"
                className={cn(
                  "hidden sm:flex absolute -left-4 md:-left-6 z-20 h-12 w-12 md:h-14 md:w-14 items-center justify-center rounded-full bg-white shadow-2xl border-2 border-slate-100 text-[#0093BE] hover:text-[#80D235] hover:scale-110 active:scale-95 transition-all",
                  currentIdx === 0 && "opacity-40 cursor-not-allowed hover:scale-100"
                )}
              >
                <ChevronLeft className="h-7 w-7 stroke-[3]" />
              </button>

              {/* Main Crisp White Question Card */}
              <div className="w-full bg-white rounded-[24px] sm:rounded-[36px] p-5 sm:p-8 md:p-10 shadow-xl border border-slate-100 flex flex-col justify-between min-h-[360px] sm:min-h-[420px]">
                
                <div>
                  {/* Top Question Info Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5 mb-5">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-tr from-[#00C0FA] to-[#80D235] text-white font-black text-sm shadow-sm">
                        {currentIdx + 1}
                      </span>
                      <span className="font-extrabold text-sm text-slate-800 tracking-tight">
                        Soal Nomor {currentIdx + 1}
                      </span>
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {currentQ.type === "MULTIPLE_CHOICE"
                          ? "Pilihan Ganda"
                          : currentQ.type === "COMPLEX_MULTIPLE_CHOICE"
                          ? "Pilihan Ganda Kompleks (>1 Benar)"
                          : currentQ.type === "MATCHING"
                          ? "Menjodohkan"
                          : currentQ.type === "TRUE_FALSE"
                          ? "Benar / Salah"
                          : "Uraian / Esai"}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={toggleNarrator}
                        className={cn(
                          "flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-xs shadow-sm transition-all active:scale-95 cursor-pointer",
                          isNarrating
                            ? "bg-amber-500 text-white animate-pulse ring-2 ring-amber-300"
                            : "bg-[#EBF7D9] text-[#4B7914] hover:bg-[#D5EFA9] border border-[#D5EFA9]"
                        )}
                        title={isNarrating ? "Hentikan pembacaan audio" : "Bacakan soal dan pilihan jawaban"}
                      >
                        {isNarrating ? (
                          <>
                            <Square className="h-3.5 w-3.5 fill-current" />
                            <span>Hentikan Suara</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3.5 w-3.5" />
                            <span>Bacakan Soal</span>
                          </>
                        )}
                      </button>

                      <span className="text-xs font-bold px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                        💎 {currentQ.points} Poin
                      </span>
                    </div>
                  </div>

                  {/* Shared Reading Passage / Teks Bacaan Bersama */}
                  {currentQ.passage && (
                    <div className="mb-6 rounded-2xl border-2 border-sky-200 bg-sky-50/70 p-4 sm:p-5 shadow-xs space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-sky-800">
                        <BookOpen className="h-4 w-4 text-sky-600 shrink-0" />
                        <span>{currentQ.passage.title || "Teks Bacaan / Wacana"}</span>
                      </div>
                      <div className="max-h-64 overflow-y-auto pr-2 text-sm sm:text-base text-slate-800 leading-relaxed whitespace-pre-line font-medium bg-white/80 rounded-xl p-3.5 border border-sky-100">
                        <MathRenderer content={currentQ.passage.content} />
                      </div>
                      {currentQ.passage.image && (
                        <div className="max-w-md mx-auto rounded-xl overflow-hidden border border-sky-200 bg-white p-1.5">
                          <img
                            src={currentQ.passage.image}
                            alt="Gambar Teks Bacaan"
                            className="w-full h-auto object-contain max-h-60 rounded-lg"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Question Text Prompt */}
                  <div className="text-base sm:text-lg md:text-xl font-bold text-slate-800 mb-6 leading-relaxed whitespace-pre-line">
                    <MathRenderer content={currentQ.questionText} />
                  </div>

                  {/* Question Image */}
                  {currentQ.questionImage && (
                    <div className="mb-6 max-w-lg mx-auto rounded-2xl overflow-hidden border-2 border-slate-100 shadow-md bg-slate-50">
                      <img
                        src={currentQ.questionImage}
                        alt="Ilustrasi Soal"
                        className="w-full h-auto object-contain max-h-72"
                      />
                    </div>
                  )}

                  {/* MATCHING: Interactive Left-Right Pairing */}
                  {currentQ.type === "MATCHING" && (() => {
                    const matchMap = parseMatchMap(currentAns?.answerText);
                    const leftList = currentQ.leftItems || [];
                    const rightList = currentQ.options || [];

                    return (
                      <div className="space-y-3 mt-4">
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 text-xs font-bold">
                          <span>🔗 Klik pernyataan di kiri lalu klik pasangannya di kanan (atau pilih lewat menu)</span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {/* Left Column: Premises */}
                          <div className="space-y-2.5">
                            <div className="text-[11px] font-black uppercase tracking-wider text-slate-500 px-1">
                              Pernyataan / Soal (Kiri)
                            </div>
                            {leftList.map((left) => {
                              const chosenRightId = matchMap[left.id] || "";
                              const chosenRight = rightList.find((r) => r.id === chosenRightId);
                              const isActive = activeLeftMatchId === left.id;

                              return (
                                <div
                                  key={left.id}
                                  onClick={() => setActiveLeftMatchId(isActive ? null : left.id)}
                                  className={cn(
                                    "p-3 rounded-2xl border-2 transition-all cursor-pointer space-y-2",
                                    isActive
                                      ? "border-teal-500 bg-teal-50 ring-4 ring-teal-500/20"
                                      : chosenRight
                                      ? "border-emerald-400 bg-emerald-50/70"
                                      : "border-slate-200 bg-slate-50/80 hover:border-teal-300"
                                  )}
                                >
                                  <div className="flex items-start gap-2.5">
                                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white font-black text-xs">
                                      {left.key}
                                    </span>
                                    <div className="flex-1 text-sm font-semibold text-slate-800 leading-snug">
                                      <MathRenderer content={left.text} />
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 pl-9" onClick={(e) => e.stopPropagation()}>
                                    <select
                                      value={chosenRightId}
                                      onChange={(e) => handleMatchPair(left.id, e.target.value || null)}
                                      className="flex-1 h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-400"
                                    >
                                      <option value="">-- Pilih Pasangan --</option>
                                      {rightList.map((r) => (
                                        <option key={r.id} value={r.id}>
                                          {r.key}. {r.text}
                                        </option>
                                      ))}
                                    </select>
                                    {chosenRight && (
                                      <button
                                        type="button"
                                        onClick={() => handleMatchPair(left.id, null)}
                                        className="px-2 py-1 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 text-[10px] font-bold"
                                        title="Hapus pasangan"
                                      >
                                        Hapus
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Right Column: Answer Choices */}
                          <div className="space-y-2.5">
                            <div className="text-[11px] font-black uppercase tracking-wider text-slate-500 px-1">
                              Pilihan Pasangan (Kanan)
                            </div>
                            {rightList.map((right) => {
                              const pairedLeftIds = Object.keys(matchMap).filter((lid) => matchMap[lid] === right.id);
                              const pairedNumbers = leftList
                                .filter((l) => pairedLeftIds.includes(l.id))
                                .map((l) => l.key);

                              return (
                                <button
                                  key={right.id}
                                  type="button"
                                  onClick={() => {
                                    if (activeLeftMatchId) {
                                      handleMatchPair(activeLeftMatchId, right.id);
                                    } else {
                                      toast.info("Klik dulu pernyataan di sebelah kiri, lalu klik pasangan ini.");
                                    }
                                  }}
                                  className={cn(
                                    "w-full flex items-center justify-between gap-2.5 p-3 rounded-2xl border-2 text-left transition-all cursor-pointer",
                                    activeLeftMatchId
                                      ? "border-teal-300 bg-white hover:bg-teal-50 hover:border-teal-500 shadow-sm"
                                      : pairedNumbers.length > 0
                                      ? "border-emerald-300 bg-emerald-50/50"
                                      : "border-slate-200 bg-white hover:bg-slate-50"
                                  )}
                                >
                                  <div className="flex items-center gap-2.5 flex-1">
                                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-white font-black text-xs">
                                      {right.key}
                                    </span>
                                    <span className="text-sm font-semibold text-slate-800 flex-1">
                                      <MathRenderer content={right.text} />
                                    </span>
                                  </div>
                                  {pairedNumbers.length > 0 && (
                                    <span className="px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[10px] font-black shrink-0">
                                      Cocok: #{pairedNumbers.join(", #")}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* COMPLEX MULTIPLE CHOICE: Multi-Select Checkboxes */}
                  {currentQ.type === "COMPLEX_MULTIPLE_CHOICE" && (
                    <div className="space-y-3 mt-4">
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-violet-50 border border-violet-200 text-violet-800 text-xs font-bold">
                        <span>☑️ Pilih lebih dari satu jawaban yang benar</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
                        {currentQ.options.map((opt) => {
                          const isSelected = (currentAns?.selectedOptionIds || []).includes(opt.id);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handleToggleComplexOption(opt.id)}
                              className={cn(
                                "w-full flex items-center gap-3.5 p-3.5 sm:p-4 rounded-2xl border-2 text-left transition-all duration-200 active:scale-98 cursor-pointer shadow-sm group",
                                isSelected
                                  ? "bg-violet-600 hover:bg-violet-700 border-violet-700 text-white shadow-lg scale-[1.01] ring-4 ring-violet-500/25"
                                  : "bg-violet-50/70 hover:bg-violet-100/80 border-violet-200 text-slate-800"
                              )}
                            >
                              <div
                                className={cn(
                                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-black text-sm uppercase shadow-sm transition-all border-2",
                                  isSelected
                                    ? "bg-white text-violet-700 border-white"
                                    : "bg-white text-violet-700 border-violet-200 group-hover:scale-105"
                                )}
                              >
                                {isSelected ? "✓" : opt.key}
                              </div>
                              <div className="flex-1 flex flex-col gap-2 text-left">
                                {opt.text && (
                                  <span
                                    className={cn(
                                      "text-sm sm:text-base font-semibold leading-relaxed",
                                      isSelected ? "text-white" : "text-slate-800"
                                    )}
                                  >
                                    <MathRenderer content={opt.text} />
                                  </span>
                                )}
                                {opt.image && (
                                  <div className="rounded-xl overflow-hidden bg-white p-1.5 border border-slate-200/80 inline-block max-w-[220px]">
                                    <img
                                      src={opt.image}
                                      alt={`Pilihan ${opt.key}`}
                                      className="max-h-36 w-auto object-contain rounded-lg"
                                    />
                                  </div>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* MULTIPLE CHOICE: 2x2 Joyful Grid Option Buttons */}
                  {currentQ.type === "MULTIPLE_CHOICE" && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4 mt-4">
                      {currentQ.options.map((opt) => {
                        const isSelected = currentAns?.selectedOptionId === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleSelectOption(opt.id)}
                            className={cn(
                              "w-full flex items-center gap-3.5 p-3.5 sm:p-4 rounded-2xl border-2 text-left transition-all duration-200 active:scale-98 cursor-pointer shadow-sm group",
                              isSelected
                                ? "bg-[#80D235] hover:bg-[#77C630] border-[#6EBB2C] text-white shadow-lg scale-[1.01] ring-4 ring-[#80D235]/25"
                                : "bg-[#EEFADC] hover:bg-[#E3F8C5] border-[#D4F1A5] text-slate-800"
                            )}
                          >
                            <div
                              className={cn(
                                "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-black text-sm uppercase shadow-sm transition-all",
                                isSelected
                                  ? "bg-white text-[#569818]"
                                  : "bg-white text-[#569818] group-hover:scale-105"
                              )}
                            >
                              {opt.key}
                            </div>
                            <div className="flex-1 flex flex-col gap-2 text-left">
                              {opt.text && (
                                <span
                                  className={cn(
                                    "text-sm sm:text-base font-semibold leading-relaxed",
                                    isSelected ? "text-white" : "text-slate-800"
                                  )}
                                >
                                  <MathRenderer content={opt.text} />
                                </span>
                              )}
                              {opt.image && (
                                <div className="rounded-xl overflow-hidden bg-white p-1.5 border border-slate-200/80 inline-block max-w-[220px]">
                                  <img
                                    src={opt.image}
                                    alt={`Pilihan ${opt.key}`}
                                    className="max-h-36 w-auto object-contain rounded-lg"
                                  />
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* TRUE / FALSE: 2 Large Joyful Cards */}
                  {currentQ.type === "TRUE_FALSE" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 max-w-2xl mx-auto">
                      {currentQ.options.map((opt) => {
                        const isSelected = currentAns?.selectedOptionId === opt.id;
                        const isBenar = opt.text.toLowerCase().includes("benar");
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleSelectOption(opt.id)}
                            className={cn(
                              "flex items-center justify-center gap-3 p-5 sm:p-6 rounded-2xl border-2 text-base sm:text-lg font-black transition-all duration-200 active:scale-95 shadow-md",
                              isSelected
                                ? isBenar
                                  ? "bg-[#80D235] border-[#6EBB2C] text-white ring-4 ring-[#80D235]/30 shadow-lg scale-105"
                                  : "bg-[#F43F5E] border-[#E11D48] text-white ring-4 ring-rose-300 shadow-lg scale-105"
                                : isBenar
                                ? "bg-[#EEFADC] hover:bg-[#E3F8C5] border-[#D4F1A5] text-slate-800"
                                : "bg-rose-50 hover:bg-rose-100/80 border-rose-200 text-slate-800"
                            )}
                          >
                            {isBenar ? (
                              <Check className="h-6 w-6 stroke-[3]" />
                            ) : (
                              <X className="h-6 w-6 stroke-[3]" />
                            )}
                            <span>
                              <MathRenderer content={opt.text} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* ESSAY: Clean Textarea with Real-Time Autosave status */}
                  {currentQ.type === "ESSAY" && (
                    <div className="space-y-2 mt-4">
                      <Textarea
                        value={currentAns?.answerText || ""}
                        onChange={(e) => handleEssayChange(e.target.value)}
                        onBlur={() => flushPendingEssaySave(currentQ.id)}
                        placeholder="Ketik jawaban lengkap dan rapi Anda di sini..."
                        rows={7}
                        className="w-full text-base sm:text-lg p-4 leading-relaxed resize-y focus-visible:ring-[#00C0FA] border-2 border-slate-200 rounded-2xl bg-slate-50 focus:bg-white transition-all font-sans"
                      />
                      <div className="flex items-center justify-between text-xs font-semibold px-1">
                        {saveStatus === "saving" ? (
                          <span className="flex items-center gap-1.5 text-amber-600 font-bold animate-pulse">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Menyimpan jawaban ke server...
                          </span>
                        ) : saveStatus === "saved" && (currentAns?.answerText || "").trim().length > 0 ? (
                          <span className="flex items-center gap-1.5 text-emerald-600 font-bold">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Jawaban tersimpan otomatis di server ✓
                          </span>
                        ) : saveStatus === "error" ? (
                          <span className="flex items-center gap-1.5 text-rose-600 font-bold">
                            <AlertCircle className="h-3.5 w-3.5" />
                            Koneksi terganggu, sistem akan menyimpan ulang saat dikumpulkan.
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-slate-500 font-medium">
                            <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                            Jawaban tersimpan otomatis saat Anda mengetik.
                          </span>
                        )}
                        <span className="text-slate-500 font-medium">{(currentAns?.answerText || "").length} Karakter</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Mobile Prev/Next Inline Buttons */}
                <div className="flex sm:hidden items-center justify-between gap-3 pt-6 mt-6 border-t border-slate-100">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={currentIdx === 0}
                    onClick={goToPrevQuestion}
                    className="flex-1 font-bold rounded-xl"
                  >
                    <ChevronLeft className="h-4 w-4 mr-1" />
                    Sebelumnya
                  </Button>

                  {currentIdx < questions.length - 1 ? (
                    <Button
                      size="sm"
                      onClick={goToNextQuestion}
                      className="flex-1 font-bold bg-[#00C0FA] hover:bg-[#00A8DE] rounded-xl text-white"
                    >
                      Selanjutnya
                      <ChevronRight className="h-4 w-4 ml-1" />
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() => setShowSubmitDialog(true)}
                      className="flex-1 font-bold bg-[#80D235] hover:bg-[#72BE2E] rounded-xl text-white"
                    >
                      Kumpulkan
                    </Button>
                  )}
                </div>
              </div>

              {/* Right Arrow Button */}
              <button
                type="button"
                disabled={currentIdx === questions.length - 1}
                onClick={goToNextQuestion}
                aria-label="Soal Selanjutnya"
                className={cn(
                  "hidden sm:flex absolute -right-4 md:-right-6 z-20 h-12 w-12 md:h-14 md:w-14 items-center justify-center rounded-full bg-white shadow-2xl border-2 border-slate-100 text-[#0093BE] hover:text-[#80D235] hover:scale-110 active:scale-95 transition-all",
                  currentIdx === questions.length - 1 && "opacity-40 cursor-not-allowed hover:scale-100"
                )}
              >
                <ChevronRight className="h-7 w-7 stroke-[3]" />
              </button>
            </div>

            {/* BOTTOM HORIZONTAL QUESTION MATRIX / PALETTE STRIP */}
            <div className="mt-3 sm:mt-4 pt-2">
              <div className="flex items-center gap-2 overflow-x-auto py-2 px-1 scrollbar-thin scrollbar-thumb-white/40">
                {questions.map((q, idx) => {
                  const ans = answers[q.id];
                  const isAnswered =
                    Boolean(ans?.selectedOptionId) ||
                    (Array.isArray(ans?.selectedOptionIds) && ans.selectedOptionIds.length > 0) ||
                    (Boolean(ans?.answerText) && ans.answerText!.trim().length > 0);
                  const isFlag = Boolean(flagged[q.id]);
                  const isCurrent = idx === currentIdx;

                  // Filter check
                  if (activeFilter === "MULTIPLE_CHOICE" && q.type !== "MULTIPLE_CHOICE") return null;
                  if (activeFilter === "COMPLEX_MULTIPLE_CHOICE" && q.type !== "COMPLEX_MULTIPLE_CHOICE") return null;
                  if (activeFilter === "TRUE_FALSE" && q.type !== "TRUE_FALSE") return null;
                  if (activeFilter === "ESSAY" && q.type !== "ESSAY") return null;
                  if (activeFilter === "FLAGGED" && !isFlag) return null;

                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => goToQuestion(idx)}
                      className={cn(
                        "relative flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl font-black text-xs sm:text-sm shadow-md transition-all active:scale-90",
                        isCurrent
                          ? "ring-4 ring-white shadow-2xl scale-110 -translate-y-0.5 z-10"
                          : "hover:scale-105",
                        isFlag
                          ? "bg-[#F97316] text-white border-2 border-white/60"
                          : isAnswered
                          ? "bg-[#80D235] text-white border-2 border-white/60"
                          : "bg-white/90 hover:bg-white text-slate-700 border border-slate-200/60"
                      )}
                    >
                      <span>{idx + 1}</span>
                      {isFlag && (
                        <span className="absolute -top-1 -right-1 h-3 w-3 rounded-full bg-white flex items-center justify-center shadow">
                          <span className="h-2 w-2 rounded-full bg-[#F97316]" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Palette Legend */}
              <div className="flex flex-wrap items-center justify-center gap-4 text-white text-[11px] font-bold mt-1">
                <div className="flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-md bg-[#80D235] shadow" />
                  <span>Sudah Terjawab ({answeredCount})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-md bg-[#F97316] shadow" />
                  <span>Ragu-ragu ({flaggedCount})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-md bg-white shadow text-slate-700" />
                  <span>Belum Terjawab ({unansweredCount})</span>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>

      {/* MODAL: Question Matrix for Mobile Drawer */}
      <Dialog open={showMobileGrid} onOpenChange={setShowMobileGrid}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Grid className="h-5 w-5 text-[#00C0FA]" />
            <span>Daftar Nomor Soal</span>
          </DialogTitle>
          <DialogDescription>
            Pilih nomor soal yang ingin Anda tuju ({answeredCount}/{questions.length} terjawab)
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-5 gap-2.5 py-4 max-h-[50vh] overflow-y-auto">
          {questions.map((q, idx) => {
            const ans = answers[q.id];
            const isAnswered =
              Boolean(ans?.selectedOptionId) ||
              (Array.isArray(ans?.selectedOptionIds) && ans.selectedOptionIds.length > 0) ||
              (Boolean(ans?.answerText) && ans.answerText!.trim().length > 0);
            const isFlag = Boolean(flagged[q.id]);
            const isCurrent = idx === currentIdx;

            return (
              <button
                key={q.id}
                type="button"
                onClick={() => {
                  goToQuestion(idx);
                  setShowMobileGrid(false);
                }}
                className={cn(
                  "relative flex h-12 w-full items-center justify-center rounded-xl font-bold text-sm transition-all",
                  isCurrent ? "ring-2 ring-[#00C0FA] ring-offset-2 scale-105 z-10" : "",
                  isFlag
                    ? "bg-[#F97316] text-white"
                    : isAnswered
                    ? "bg-[#80D235] text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                )}
              >
                <span>{idx + 1}</span>
              </button>
            );
          })}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setShowMobileGrid(false)} className="w-full">
            Tutup
          </Button>
        </DialogFooter>
      </Dialog>

      {/* MODAL: Help / Tutorial Dialog (❓) */}
      <Dialog open={showHelpDialog} onOpenChange={setShowHelpDialog}>
        <DialogHeader>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#00C0FA]/10 text-[#00C0FA] mb-2 mx-auto">
            <HelpCircle className="h-6 w-6" />
          </div>
          <DialogTitle className="text-center text-xl font-bold">
            Petunjuk & Bantuan Ujian
          </DialogTitle>
          <DialogDescription className="text-center text-xs">
            Quiz White Bee School of Life
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-xs sm:text-sm text-slate-600">
          <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#80D235] text-white font-bold text-xs">
              ✓
            </span>
            <div>
              <p className="font-bold text-slate-800">Menjawab Soal</p>
              <p className="text-xs text-slate-500">
                Klik pada opsi jawaban (A, B, C, D, E) untuk memilih. Jawaban tersimpan otomatis ke server (Autosave).
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#F97316] text-white font-bold text-xs">
              🚩
            </span>
            <div>
              <p className="font-bold text-slate-800">Menandai Ragu-ragu</p>
              <p className="text-xs text-slate-500">
                Gunakan tombol "Ragu-ragu" di pojok kanan atas untuk menandai soal yang ingin ditinjau kembali sebelum dikumpulkan.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#00C0FA] text-white font-bold text-xs">
              ↔
            </span>
            <div>
              <p className="font-bold text-slate-800">Navigasi Soal</p>
              <p className="text-xs text-slate-500">
                Klik tombol panah di samping kiri/kanan atau gunakan tombol panah keyboard ← → untuk berpindah soal.
              </p>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button
            onClick={() => setShowHelpDialog(false)}
            className="w-full bg-[#00C0FA] hover:bg-[#0093BE] font-bold text-white rounded-xl"
          >
            Mengerti, Lanjutkan Mengerjakan
          </Button>
        </DialogFooter>
      </Dialog>

      {/* MODAL: Submit Confirmation */}
      <Dialog open={showSubmitDialog} onOpenChange={setShowSubmitDialog}>
        <DialogHeader>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600 mb-2 mx-auto">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <DialogTitle className="text-center text-xl font-bold text-slate-800">
            Kumpulkan Ujian Sekarang?
          </DialogTitle>
          <DialogDescription className="text-center text-xs">
            Pastikan Anda telah memeriksa kembali seluruh jawaban sebelum mengumpulkan.
          </DialogDescription>
        </DialogHeader>

        <div className="my-3 rounded-2xl bg-slate-50 p-4 border border-slate-100 space-y-2 text-xs">
          <div className="flex justify-between font-semibold">
            <span className="text-slate-500">Total Soal:</span>
            <span className="text-slate-800 font-bold">{questions.length} Butir</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span className="text-emerald-600">Sudah Terjawab:</span>
            <span className="text-emerald-600 font-bold">{answeredCount} Soal</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span className="text-rose-500">Belum Terjawab:</span>
            <span className="text-rose-500 font-bold">{unansweredCount} Soal</span>
          </div>
          {flaggedCount > 0 && (
            <div className="flex justify-between font-semibold">
              <span className="text-[#F97316]">Masih Ditandai Ragu:</span>
              <span className="text-[#F97316] font-bold">{flaggedCount} Soal</span>
            </div>
          )}
          {unansweredCount > 0 && (
            <p className="pt-2 text-rose-500 font-bold border-t border-slate-200">
              ⚠️ Terdapat {unansweredCount} soal yang belum Anda jawab.
            </p>
          )}
        </div>

        <DialogFooter className="sm:justify-between gap-2">
          <Button
            variant="outline"
            disabled={isSubmitting}
            onClick={() => setShowSubmitDialog(false)}
            className="w-full sm:w-auto rounded-xl font-semibold"
          >
            Periksa Lagi
          </Button>
          <Button
            onClick={handleManualSubmit}
            isLoading={isSubmitting}
            className="w-full sm:w-auto font-black bg-[#80D235] hover:bg-[#72BE2E] text-white rounded-xl shadow-md"
          >
            Ya, Kumpulkan Sekarang
          </Button>
        </DialogFooter>
      </Dialog>

      {/* MODAL: Time Expired */}
      <Dialog open={showTimeExpiredDialog} onOpenChange={() => {}}>
        <DialogHeader>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-600 mb-3 mx-auto">
            <Timer className="h-6 w-6" />
          </div>
          <DialogTitle className="text-center text-xl font-bold">Waktu Ujian Telah Habis</DialogTitle>
          <DialogDescription className="text-center text-xs">
            Waktu pengerjaan ujian Anda telah berakhir. Sistem secara otomatis mengumpulkan jawaban terakhir Anda.
          </DialogDescription>
        </DialogHeader>
        <div className="text-center py-4">
          <Loader2 className="h-6 w-6 animate-spin text-[#00C0FA] mx-auto mb-2" />
          <p className="text-xs text-slate-500 font-medium">Sedang memproses hasil ujian...</p>
        </div>
      </Dialog>

      {/* MODAL: Peringatan Mode Ujian (Berpindah Tab) */}
      <Dialog open={showTabWarningDialog} onOpenChange={setShowTabWarningDialog}>
        <DialogHeader>
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 mb-3 mx-auto border-2 border-rose-200 animate-bounce">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <DialogTitle className="text-center text-xl font-black text-rose-700">
            Peringatan Mode Ujian!
          </DialogTitle>
          <DialogDescription className="text-center text-xs sm:text-sm text-slate-700 leading-relaxed pt-1">
            Anda terdeteksi <strong>berpindah tab atau keluar dari halaman ujian</strong> saat sedang mengerjakan soal.
          </DialogDescription>
        </DialogHeader>

        <div className="my-3 rounded-2xl bg-rose-50 border border-rose-200 p-4 text-center space-y-1.5">
          <div className="text-xs font-black uppercase tracking-wider text-rose-600">
            Catatan Pelanggaran Terdeteksi
          </div>
          <div className="text-2xl font-black text-rose-800">
            {tabSwitchCount}x Pindah Tab
          </div>
          <p className="text-[11px] font-semibold text-rose-700">
            Aktivitas ini tercatat otomatis dan dapat dilihat oleh guru pengampu. Harap tetap berada di halaman ujian hingga selesai.
          </p>
        </div>

        <DialogFooter>
          <Button
            type="button"
            onClick={() => setShowTabWarningDialog(false)}
            className="w-full font-black bg-rose-600 hover:bg-rose-700 text-white rounded-xl h-11 shadow-md"
          >
            Saya Mengerti, Lanjutkan Ujian
          </Button>
        </DialogFooter>
      </Dialog>

      {/* 📷 LIVE CAMERA PROCTORING FLOATING WIDGET */}
      {attemptData?.attempt?.cameraProctoring &&
        attemptData?.attempt?.status === "IN_PROGRESS" &&
        !showCelebration &&
        !showTimeExpiredDialog && (
          <div className="fixed bottom-4 right-4 z-40">
            {isCameraMinimized ? (
              <button
                type="button"
                onClick={() => setIsCameraMinimized(false)}
                className="flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-slate-900/90 text-white text-xs font-bold shadow-xl border border-slate-700 hover:bg-slate-800 transition-all cursor-pointer backdrop-blur-md"
                title="Tampilkan pratinjau kamera"
              >
                <span
                  className={cn(
                    "h-2.5 w-2.5 rounded-full",
                    cameraStatus === "active" ? "bg-emerald-400 animate-pulse" : "bg-rose-500"
                  )}
                />
                <Camera className="h-3.5 w-3.5" />
                <span>Kamera {cameraStatus === "active" ? "Aktif" : "Mati"}</span>
                <Maximize2 className="h-3 w-3 text-slate-400" />
              </button>
            ) : (
              <div className="w-40 sm:w-48 rounded-2xl overflow-hidden bg-slate-950 text-white shadow-2xl border-2 border-white/80 ring-2 ring-slate-900/20">
                {/* Header Bar */}
                <div className="flex items-center justify-between px-2.5 py-1.5 bg-slate-900/95 border-b border-slate-800 text-[10px] font-bold">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full shrink-0",
                        cameraStatus === "active" ? "bg-rose-500 animate-pulse" : "bg-amber-500"
                      )}
                    />
                    <span className="truncate">
                      {cameraStatus === "active" ? "Kamera Aktif" : "Kamera Pengawas"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCameraMinimized(true)}
                    className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                    title="Perkecil tampilan kamera"
                  >
                    <Minimize2 className="h-3 w-3" />
                  </button>
                </div>

                {/* Video / Fallback Area */}
                <div className="relative aspect-[4/3] bg-slate-900 flex items-center justify-center">
                  {cameraStatus === "active" ? (
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover scale-x-[-1]"
                    />
                  ) : (
                    <div className="p-2.5 text-center space-y-1.5">
                      <CameraOff className="h-5 w-5 text-rose-400 mx-auto" />
                      <p className="text-[10px] text-slate-300 leading-tight">
                        {cameraErrorMsg || "Menyalakan kamera..."}
                      </p>
                      {cameraStatus === "denied" && (
                        <button
                          type="button"
                          onClick={startCamera}
                          className="px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Aktifkan Kamera
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
    </div>
  );
}
