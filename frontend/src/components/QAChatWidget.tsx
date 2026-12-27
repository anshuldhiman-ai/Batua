import React from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import {
  MessageSquare,
  X,
  Send,
  Mic,
  RotateCcw,
  ChevronRight,
  Bot,
  ArrowDown,
  TrendingDown,
  PiggyBank,
  Receipt,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Progress } from "@/components/ui/progress";
import { api, formatINR } from "@/lib/utils-finance";
import { cn } from "@/lib/utils";
import { useLocalStorage } from "@/hooks/useLocalStorage";

/**
 * Floating conversational assistant — a round launcher button (bottom-right)
 * that opens a chat panel. Rendered only on the AI Insights page.
 *
 * Answers are computed directly from your stored transactions using Batua's
 * deterministic analytics and pattern-matching engine.
 */

// Icons cycled through the welcome starter-prompt cards, so each suggestion
// reads as a distinct, tappable action rather than a wall of text.
const STARTER_ICONS = [TrendingDown, PiggyBank, Receipt, AlertTriangle];

// Shown before the backend suggestions load (or if it returns none), so the
// empty state never looks broken.
const FALLBACK_STARTERS = [
  "What is my biggest expense?",
  "How much did I save this month?",
  "Show my recent transactions",
  "Any unusual spending lately?",
];

function timeLabel(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

/* ─── Assistant avatar — gradient sparkle badge ───────────────────── */
function AssistantAvatar({ className }) {
  return (
    <div
      className={cn(
        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-emerald-400 text-white shadow-sm",
        className
      )}
    >
      <Bot className="h-3.5 w-3.5" />
    </div>
  );
}

/* ─── Rich detail block rendered inside assistant answers ─────────── */
function AnswerDetails({ msg }) {
  const { type, details } = msg;
  if (!details) return null;
  return (
    <div className="mt-2.5 space-y-2 border-t border-foreground/10 pt-2">
      {type === "category_spending" && (
        <div className="space-y-1 text-xs">
          <div>Category: <strong>{details.category}</strong></div>
          <div>Total Amount: <strong>{formatINR(details.value)}</strong></div>
        </div>
      )}

      {type === "keyword_search" && details.transactions?.length > 0 && (
        <div className="space-y-1.5 text-[11px]">
          <div className="mb-1 font-semibold">Recent Matching Transactions:</div>
          <div className="space-y-1">
            {details.transactions.map((t, idx) => (
              <div key={idx} className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-background p-1.5">
                <span className="truncate">{t.description} ({t.date})</span>
                <span className="shrink-0 font-semibold">{formatINR(t.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {type === "savings_rate" && (
        <div className="w-full space-y-1">
          <Progress value={Math.max(0, Math.min(100, details.value))} className="h-1.5 bg-foreground/10" />
          <div className="text-right text-[10px] font-medium">Savings Rate: {details.value.toFixed(1)}%</div>
        </div>
      )}

      {type === "monthly_summary" && details.data && (
        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          {[
            { label: "Income", value: details.data.income, tone: "text-emerald-600 dark:text-emerald-400", bar: "bg-emerald-500" },
            { label: "Expense", value: details.data.expense, tone: "text-rose-500", bar: "bg-rose-500" },
            { label: "Net", value: details.data.net, tone: "text-foreground", bar: "bg-primary" },
          ].map((t) => (
            <div key={t.label} className="relative overflow-hidden rounded-xl border border-border/60 bg-background px-2 py-2">
              <span className={cn("absolute inset-x-0 top-0 h-0.5", t.bar)} />
              <div className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">{t.label}</div>
              <div className={cn("mt-0.5 font-bold tabular-nums", t.tone)}>{formatINR(t.value)}</div>
            </div>
          ))}
        </div>
      )}

      {type === "advice" && (
        <div className="space-y-1.5 text-[11px]">
          {details.recommendations?.map((r, idx) => (
            <div key={idx} className="rounded-lg border border-border/60 bg-background p-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{r.title}</span>
                <span className="shrink-0 text-emerald-600 dark:text-emerald-400">
                  Save ~{formatINR(r.potential_savings)}/mo
                </span>
              </div>
            </div>
          ))}
          {details.investment_nudge && (
            <div className="rounded-lg border border-border/60 bg-background p-1.5 font-medium">
              {details.investment_nudge.title}
            </div>
          )}
        </div>
      )}

      {type === "anomaly_report" && details.anomalies?.length > 0 && (
        <div className="space-y-1.5 text-[11px]">
          {details.anomalies.map((a, idx) => (
            <div key={idx} className="flex items-start justify-between gap-2 rounded-lg border border-border/60 bg-background p-1.5">
              <span className="truncate">{a.description}</span>
              <Badge variant={a.severity === "high" ? "destructive" : "warning"} className="shrink-0 capitalize">
                {a.severity}
              </Badge>
            </div>
          ))}
        </div>
      )}

      {type === "analysis" && (
        <div className="flex flex-wrap gap-1.5">
          {details.trend && <Badge variant="outline" className="capitalize">Trend: {details.trend}</Badge>}
          {details.top_growing_category && <Badge variant="outline">Growing: {details.top_growing_category}</Badge>}
          {details.peak_month && <Badge variant="outline">Peak: {details.peak_month}</Badge>}
        </div>
      )}

      {type === "comparison" && details.left && details.right && (
        <div className="grid grid-cols-2 gap-2 text-center text-xs">
          <div className="rounded-lg border border-border/60 bg-background p-1.5">
            <div className="truncate text-[9px] uppercase text-muted-foreground">{details.left.label}</div>
            <div className="mt-0.5 font-bold">{formatINR(details.left.value)}</div>
          </div>
          <div className="rounded-lg border border-border/60 bg-background p-1.5">
            <div className="truncate text-[9px] uppercase text-muted-foreground">{details.right.label}</div>
            <div className="mt-0.5 font-bold">{formatINR(details.right.value)}</div>
          </div>
        </div>
      )}

      {details.actions?.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {details.actions.map((a, idx) => (
            <Link
              key={idx}
              to={a.to}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-6 gap-1 px-2 text-[11px]")}
            >
              {a.label} <ChevronRight className="h-3 w-3" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function QAChatWidget() {
  const [open, setOpen] = React.useState(false);
  const [history, setHistory] = React.useState([]);
  const [input, setInput] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [suggestions, setSuggestions] = React.useState([]);
  const [aiStatus, setAiStatus] = React.useState<{ enabled: boolean; model: string | null }>({
    enabled: false,
    model: null,
  });
  // Persisted across reloads so the backend can restore this conversation's
  // memory; generated once per browser via crypto.randomUUID().
  const [sessionId, setSessionId] = useLocalStorage("batua-chat-session-id", null);

  // Voice input (browser Web Speech API with automatic Gemini audio fallback)
  const [recording, setRecording] = React.useState(false);
  const [recordingMode, setRecordingMode] = React.useState<"browser" | "gemini">("browser");
  const [transcribing, setTranscribing] = React.useState(false);
  const [supported, setSupported] = React.useState(true);
  const [interim, setInterim] = React.useState("");
  const recognitionRef = React.useRef(null);
  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const mediaStreamRef = React.useRef<MediaStream | null>(null);
  const audioChunksRef = React.useRef<Blob[]>([]);
  const geminiAvailableRef = React.useRef(false);
  const speechBlockedRef = React.useRef(false);
  const discardRecordingRef = React.useRef(false);

  // Audio visualizer state
  const [micVolume, setMicVolume] = React.useState(0);
  const audioContextRef = React.useRef(null);
  const analyserRef = React.useRef(null);
  const animationFrameRef = React.useRef(null);
  const visualStreamRef = React.useRef(null);

  const startAudioAnalysis = (stream) => {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const audioContext = new AudioContextClass();
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      audioContextRef.current = audioContext;
      analyserRef.current = analyser;

      const bufferLength = analyser.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      const checkVolume = () => {
        if (!analyserRef.current) return;
        analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        let count = 0;
        // Focus on lower/middle human speech frequencies
        for (let i = 2; i < bufferLength - 10; i++) {
          sum += dataArray[i];
          count++;
        }
        const average = count > 0 ? sum / count : 0;
        // Scale and amplify slightly for UI responsiveness
        const volume = Math.min(100, Math.round((average / 140) * 100));
        setMicVolume(volume);
        animationFrameRef.current = requestAnimationFrame(checkVolume);
      };

      checkVolume();
    } catch (e) {
      console.warn("Audio analysis failed", e);
    }
  };

  const stopAudioAnalysis = () => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    analyserRef.current = null;
    setMicVolume(0);
    if (visualStreamRef.current) {
      visualStreamRef.current.getTracks().forEach((t) => t.stop());
      visualStreamRef.current = null;
    }
  };

  const scrollRef = React.useRef(null);
  const inputRef = React.useRef(null);
  const [atBottom, setAtBottom] = React.useState(true);

  const releaseMediaStream = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  };

  React.useEffect(() => {
    let active = true;
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const hasSpeech = Boolean(SpeechRecognition);
    const hasRecorder =
      typeof MediaRecorder !== "undefined" &&
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia);
    if (!hasSpeech) setSupported(false);

    api.get("/transcribe/status")
      .then((res) => {
        if (!active) return;
        const ok = Boolean(res?.data?.gemini_available || res?.data?.whisper_available);
        geminiAvailableRef.current = ok;
        if (!hasSpeech && hasRecorder && ok) setSupported(true);
      })
      .catch(() => {
        if (!active) return;
        geminiAvailableRef.current = false;
      });

    api.get("/ml/qa/suggestions")
      .then((r) => setSuggestions(r.data?.suggestions || []))
      .catch(() => setSuggestions([]));

    if (!sessionId) setSessionId(crypto.randomUUID());

    return () => {
      active = false;
      discardRecordingRef.current = true;
      recognitionRef.current?.abort?.();
      recognitionRef.current = null;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          /* already stopped */
        }
      }
      mediaRecorderRef.current = null;
      releaseMediaStream();
      stopAudioAnalysis();
    };
  }, []);

  // Refresh Gemini status when the chat opens so saving a key in Settings
  // takes effect immediately without reloading the page.
  React.useEffect(() => {
    if (!open) return;
    let active = true;
    api.get("/ml/ml-status")
      .then((res) => {
        if (!active) return;
        const enabled = Boolean(res?.data?.qa_llm_enabled || res?.data?.gemini_available);
        setAiStatus({ enabled, model: res?.data?.qa_llm_model || null });
      })
      .catch(() => {
        if (!active) return;
        setAiStatus({ enabled: false, model: null });
      });
    return () => { active = false; };
  }, [open]);

  // Restore this session's conversation from the backend once we have an id.
  React.useEffect(() => {
    if (!sessionId) return;
    api.get(`/ml/chat/${sessionId}`)
      .then((r) => {
        const turns = r.data?.turns || [];
        if (!turns.length) return;
        setHistory(
          turns.map((t) => ({
            role: t.role === "assistant" ? "system" : "user",
            content: t.content,
            type: t.type,
            source: t.details?.source,
            details: t.details,
          }))
        );
      })
      .catch(() => {});
  }, [sessionId]);

  // Keep the newest message in view — but only auto-follow when the user is
  // already parked at the bottom, so scrolling up to re-read isn't yanked back.
  React.useEffect(() => {
    const el = scrollRef.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;
  }, [history, loading, open]);

  // Focus the composer when the panel opens.
  React.useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  // Auto-grow the composer up to a cap, then let it scroll.
  React.useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 116)}px`;
  }, [input, open]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    setAtBottom(true);
  };

  const submit = async (questionText = input) => {
    const text = questionText?.trim();
    if (!text || loading) return;
    setLoading(true);
    setAtBottom(true);
    setHistory((prev) => [...prev, { role: "user", content: text, at: Date.now() }]);
    setInput("");
    try {
      const { data } = await api.post("/ml/qa", { question: text, mode: "auto", session_id: sessionId });
      setHistory((prev) => [
        ...prev,
        {
          role: "system",
          content: data.answer || "No response received",
          type: data.type,
          source: data.source,
          model: data.model,
          details: data,
          at: Date.now(),
        },
      ]);
    } catch {
      setHistory((prev) => [
        ...prev,
        { role: "system", content: "Sorry, I could not answer that. Please try again.", type: "error", at: Date.now() },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const [confirmReset, setConfirmReset] = React.useState(false);

  const performResetConversation = async () => {
    if (sessionId) {
      try {
        await api.delete(`/ml/chat/${sessionId}`);
      } catch {
        // Best-effort — clear local history regardless.
      }
    }
    setHistory([]);
    setAtBottom(true);
    setConfirmReset(false);
    toast.success("Conversation cleared");
  };

  /* ── Browser Speech API recording (+ Gemini audio fallback) ────────── */
  const canRecordAudio = () =>
    typeof MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const pickAudioMimeType = () => {
    if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
      return "";
    }
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus",
      "audio/mp4",
    ];
    return candidates.find((t) => MediaRecorder.isTypeSupported(t)) || "";
  };

  const audioExtForMime = (mime: string) => {
    if (mime.includes("ogg")) return "ogg";
    if (mime.includes("mp4")) return "m4a";
    if (mime.includes("wav")) return "wav";
    if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
    return "webm";
  };

  const transcribeBlob = async (blob: Blob) => {
    if (!blob || blob.size < 300) {
      toast.error("Didn't catch any audio. Please speak a little longer and try again.");
      return;
    }
    const formData = new FormData();
    formData.append("file", blob, `voice.${audioExtForMime(blob.type || "")}`);
    setTranscribing(true);
    try {
      const { data } = await api.post("/transcribe", formData);
      const transcript = (data?.text || "").trim();
      if (!transcript) {
        toast.error("Didn't catch any speech. Tap the mic and speak clearly.");
        return;
      }
      setInput(transcript);
      toast.success(`Heard: "${transcript}"`, { duration: 1800 });
      submit(transcript);
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      toast.error(
        typeof detail === "string" && detail
          ? detail
          : "Could not transcribe that voice note. Please try again."
      );
    } finally {
      setTranscribing(false);
    }
  };

  const startGeminiRecording = async () => {
    if (!canRecordAudio()) {
      toast.error("Audio recording is not supported in this browser.");
      return;
    }
    discardRecordingRef.current = false;
    audioChunksRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      });
      if (discardRecordingRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      mediaStreamRef.current = stream;
      const mimeType = pickAudioMimeType();
      const recorderOpts: MediaRecorderOptions = mimeType
        ? { mimeType, audioBitsPerSecond: 32000 }
        : { audioBitsPerSecond: 32000 };
      const recorder = new MediaRecorder(stream, recorderOpts);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };
      recorder.onerror = () => {
        mediaRecorderRef.current = null;
        audioChunksRef.current = [];
        releaseMediaStream();
        setRecording(false);
        setRecordingMode("browser");
        setInterim("");
        toast.error("Could not record audio. Please try again.");
      };
      recorder.onstop = () => {
        const shouldDiscard = discardRecordingRef.current;
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        const finalType = recorder.mimeType || mimeType || "audio/webm";
        mediaRecorderRef.current = null;
        releaseMediaStream();
        setRecording(false);
        setRecordingMode("browser");
        setInterim("");
        stopAudioAnalysis();
        if (shouldDiscard) return;
        const blob = new Blob(chunks, { type: finalType });
        void transcribeBlob(blob);
      };

      recorder.start();
      setRecordingMode("gemini");
      setRecording(true);
      setInterim("Recording with Gemini…");
    } catch (err: any) {
      mediaRecorderRef.current = null;
      audioChunksRef.current = [];
      releaseMediaStream();
      setRecording(false);
      setRecordingMode("browser");
      setInterim("");
      const name = err?.name || "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        toast.error("Microphone permission denied. Allow it in your browser settings.");
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        toast.error("No working microphone was detected.");
      } else {
        toast.error("Could not start microphone recording. Please try again.");
      }
    }
  };

  const latestInterimRef = React.useRef("");
  const startBrowserRecording = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      toast.error("Browser speech recognition is not supported here. Use Chrome or Edge.");
      return;
    }
    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = "en-IN";
    recognition.maxAlternatives = 1;
    latestInterimRef.current = "";

    recognition.onstart = () => {
      setRecordingMode("browser");
      setRecording(true);
      setInterim("Listening…");
    };
    recognition.onresult = (event) => {
      let finalText = "";
      let interimText = "";
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const part = res[0]?.transcript || "";
        if (res.isFinal) finalText += `${part} `;
        else interimText += `${part} `;
      }
      const combined = `${finalText}${interimText}`.trim();
      if (combined) {
        latestInterimRef.current = combined;
        setInterim(combined);
      }
      if (finalText.trim()) {
        const transcript = finalText.trim();
        latestInterimRef.current = "";
        setInterim("");
        setInput(transcript);
        toast.success(`Heard: "${transcript}"`, { duration: 1800 });
        submit(transcript);
      }
    };
    recognition.onerror = (e) => {
      const code = e.error || "unknown";
      const blockedByBrowser = code === "network" || code === "service-not-allowed";
      if (blockedByBrowser && !latestInterimRef.current.trim() && geminiAvailableRef.current && canRecordAudio()) {
        speechBlockedRef.current = true;
        recognitionRef.current = null;
        toast.message("Browser speech blocked. Recording with Gemini, tap the mic to stop.", { duration: 3000 });
        void startGeminiRecording();
        return;
      }
      const messages = {
        "not-allowed": "Microphone permission denied. Allow it in your browser settings.",
        "service-not-allowed": "Speech service blocked. Add a Gemini API key in Settings → System to enable voice fallback, or use Chrome or Edge.",
        "no-speech": "Didn't catch any speech — tap the mic and speak clearly.",
        "audio-capture": "No working microphone was detected.",
        "network": "This browser blocked or could not reach its cloud speech service (common in Brave, WebViews, or behind a VPN/ad-blocker). Add a Gemini API key in Settings → System for automatic voice fallback.",
        "aborted": "",
      };
      const msg = messages[code] || `Voice input error (${code})`;
      if (msg) toast.error(msg, { duration: 4500 });
      setRecording(false);
      setRecordingMode("browser");
      setInterim("");
      latestInterimRef.current = "";
      stopAudioAnalysis();
    };
    recognition.onend = () => {
      const leftover = latestInterimRef.current.trim();
      latestInterimRef.current = "";
      if (leftover) {
        setInput(leftover);
        toast.success(`Heard: "${leftover}"`, { duration: 1800 });
        submit(leftover);
      }
      setRecording(false);
      setInterim("");
      recognitionRef.current = null;
      stopAudioAnalysis();
    };

    try {
      // Start synchronously inside click handler with no competing getUserMedia stream.
      recognition.start();
      setRecordingMode("browser");
      setRecording(true);
      setInterim("Listening…");
    } catch (err) {
      console.error(err);
      toast.error("Could not start voice input. Please try again.");
      setRecording(false);
      setInterim("");
      recognitionRef.current = null;
      stopAudioAnalysis();
    }
  };

  const stopBrowserRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
      return;
    }
    recognitionRef.current?.stop?.();
    setRecording(false);
    setInterim("");
  };

  const toggleRecording = () => {
    if (!supported) {
      toast.error("Voice input requires Chrome or Edge, or a Gemini API key in Settings → System.");
      return;
    }

    if (recording) {
      stopBrowserRecording();
      return;
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if ((!SpeechRecognition || speechBlockedRef.current) && geminiAvailableRef.current && canRecordAudio()) {
      void startGeminiRecording();
      return;
    }

    startBrowserRecording();
  };

  const starters = (suggestions.length ? suggestions : FALLBACK_STARTERS).slice(0, 4);
  const composerValue = recording && interim ? interim : input;

  return createPortal(
    <>
      {/* Chat panel */}
      {open && (
        <div
          className="fixed bottom-24 right-4 z-50 flex max-h-[min(600px,calc(100dvh-8rem))] w-[min(410px,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl border border-border/70 bg-card shadow-2xl ring-1 ring-black/5 animate-fade-up sm:right-6"
          data-testid="qa-chat-panel"
          role="dialog"
          aria-label="Finance assistant chat"
        >
          {/* Header */}
          <div className="relative flex items-center justify-between gap-2 overflow-hidden border-b border-border/70 bg-gradient-to-br from-primary/10 via-card to-card px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="relative">
                <AssistantAvatar className="h-9 w-9" />
                <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card bg-emerald-500" title="Online" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-xs font-semibold leading-tight">Batua Assistant</p>
                {aiStatus.enabled ? (
                  <p className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                    <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                    <span className="truncate">Gemini · {aiStatus.model || "connected"}</span>
                  </p>
                ) : (
                  <Link
                    to="/settings"
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-1 truncate text-[11px] text-muted-foreground transition-colors hover:text-primary"
                  >
                    <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
                    <span>Rules mode · Add Gemini key</span>
                  </Link>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  aria-label="Reset conversation"
                  title="Clear conversation"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close chat"
                title="Close"
                className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div
            ref={scrollRef}
            onScroll={onScroll}
            className="relative flex-1 space-y-3 overflow-y-auto scroll-smooth px-3.5 py-4"
          >
            {history.length === 0 ? (
              <div className="flex min-h-[260px] flex-col items-center justify-center px-1 text-center">
                <div className="relative mb-3">
                  <div className="absolute inset-0 rounded-full bg-primary/25 blur-xl" />
                  <AssistantAvatar className="relative h-12 w-12" />
                </div>
                <p className="font-display text-base font-semibold tracking-tight">Ask Batua anything</p>
                <p className="mt-1 max-w-[280px] text-xs leading-relaxed text-muted-foreground">
                  Answers come straight from your own transactions, not guesses.
                </p>
                <div className="mt-4 grid w-full grid-cols-2 gap-2">
                  {starters.map((s, i) => {
                    const Icon = STARTER_ICONS[i % STARTER_ICONS.length];
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => submit(s)}
                        disabled={loading}
                        className="group flex flex-col items-start gap-2 rounded-2xl border border-border/70 bg-background p-3 text-left text-xs transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md disabled:opacity-50"
                      >
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="font-medium leading-snug">{s}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              history.map((msg, index) => {
                const isUser = msg.role === "user";
                const isLast = index === history.length - 1;
                return (
                  <div
                    key={index}
                    className={cn("flex w-full animate-fade-up gap-2", isUser ? "justify-end" : "justify-start")}
                  >
                    {!isUser && <AssistantAvatar className="mt-0.5" />}
                    <div className={cn("flex max-w-[82%] flex-col gap-1", isUser ? "items-end" : "items-start")}>
                      <div
                        className={cn(
                          "rounded-2xl px-3.5 py-2 text-sm shadow-sm",
                          isUser
                            ? "rounded-br-md bg-gradient-to-br from-primary to-primary/85 text-primary-foreground"
                            : msg.type === "error"
                            ? "rounded-bl-md border border-destructive/30 bg-destructive/10 text-foreground"
                            : "rounded-bl-md border border-border/60 bg-background text-foreground"
                        )}
                      >
                        <span className="whitespace-pre-wrap break-words leading-relaxed">{msg.content}</span>
                        {!isUser && <AnswerDetails msg={msg} />}
                      </div>

                      {(msg.at || (!isUser && msg.source)) && (
                        <span className="flex items-center gap-1.5 px-1 text-[10px] text-muted-foreground/70">
                          {msg.at && <span>{timeLabel(msg.at)}</span>}
                          {!isUser && msg.source === "gemini" && (
                            <span className="rounded bg-primary/10 px-1 py-0.5 text-[9px] font-medium text-primary">
                              Gemini
                            </span>
                          )}
                          {!isUser && msg.source === "rules" && (
                            <span className="rounded bg-muted px-1 py-0.5 text-[9px] font-medium text-muted-foreground">
                              Rules
                            </span>
                          )}
                        </span>
                      )}

                      {!isUser && isLast && msg.details?.follow_up_suggestions?.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {msg.details.follow_up_suggestions.map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => submit(s)}
                              disabled={loading}
                              className="rounded-full border border-border/70 bg-background px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:bg-accent/60 hover:text-foreground disabled:opacity-50"
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {loading && (
              <div className="flex items-end gap-2">
                <AssistantAvatar className="mt-0.5" />
                <div className="flex items-center gap-1 rounded-2xl rounded-bl-md border border-border/60 bg-muted px-3.5 py-3" aria-label="Thinking">
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-muted-foreground" />
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-muted-foreground" />
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-muted-foreground" />
                </div>
              </div>
            )}
          </div>

          {/* Scroll-to-bottom affordance while reading history */}
          {!atBottom && history.length > 0 && (
            <button
              type="button"
              onClick={scrollToBottom}
              aria-label="Scroll to latest"
              className="absolute bottom-[76px] right-4 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-md transition-transform hover:scale-105"
            >
              <ArrowDown className="h-4 w-4" />
            </button>
          )}

          {/* Input */}
          <div className="border-t border-border/70 bg-card p-3">
            <div
              className={cn(
                "flex items-end gap-1.5 rounded-2xl border border-input bg-background px-2 py-1.5 transition-all focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/20",
                recording && interim && "border-red-500/50 ring-2 ring-red-500/20"
              )}
            >
              <textarea
                ref={inputRef}
                rows={1}
                placeholder={
                  transcribing
                    ? "Transcribing…"
                    : recording
                    ? recordingMode === "gemini"
                      ? "Recording with Gemini…"
                      : "Listening…"
                    : "Ask about your spending, savings…"
                }
                value={composerValue}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submit();
                  }
                }}
                disabled={loading || transcribing}
                data-testid="qa-chat-input"
                aria-label="Message"
                className="max-h-[116px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm leading-relaxed outline-none placeholder:text-muted-foreground disabled:opacity-60"
              />
              {supported && (
                <button
                  type="button"
                  onClick={toggleRecording}
                  disabled={loading || transcribing}
                  aria-pressed={recording}
                  aria-label={recording ? "Stop voice input" : "Start voice input"}
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
                    recording
                      ? "animate-pulse bg-red-500 text-white shadow-[0_0_12px_rgba(239,68,68,0.5)]"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                  )}
                  title={recording ? "Tap to stop" : "Tap to ask with voice"}
                >
                  <Mic className="h-4 w-4" />
                </button>
              )}
              <Button
                onClick={() => submit()}
                disabled={loading || transcribing || !input.trim()}
                size="icon"
                className="h-9 w-9 shrink-0 rounded-full"
                aria-label="Send"
              >
                <Send className="h-4 w-4" />
              </Button>
            </div>
            <p className="mt-1.5 px-1 text-center text-[10px] text-muted-foreground/70">
              Answers are computed from your own transactions
            </p>
          </div>
        </div>
      )}

      {/* Round launcher */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? "Close finance assistant" : "Open finance assistant"}
        aria-expanded={open}
        data-testid="qa-chat-fab"
        className={cn(
          "group fixed bottom-6 right-4 z-50 flex h-14 w-14 items-center justify-center rounded-full shadow-lg transition-all sm:right-6",
          "bg-gradient-to-br from-primary to-emerald-500 text-primary-foreground hover:scale-105 hover:shadow-xl",
          !open && "animate-glow-pulse",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        )}
      >
        {/* Hover tooltip label */}
        {!open && (
          <span className="pointer-events-none absolute right-16 whitespace-nowrap rounded-lg bg-foreground px-2.5 py-1 text-xs font-medium text-background opacity-0 shadow-md transition-opacity duration-200 group-hover:opacity-100">
            Ask Batua AI
          </span>
        )}
        {open ? (
          <X className="h-6 w-6" />
        ) : (
          <>
            <MessageSquare className="h-6 w-6" />
            <span className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-background bg-card text-primary shadow">
              <Bot className="h-2.5 w-2.5" />
            </span>
          </>
        )}
      </button>

      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Clear this conversation?"
        description="This resets the assistant's chat history and follow-up context. Your transactions are not affected."
        confirmLabel="Clear conversation"
        onConfirm={performResetConversation}
        testId="clear-conversation-dialog"
      />
    </>,
    document.body
  );
}
