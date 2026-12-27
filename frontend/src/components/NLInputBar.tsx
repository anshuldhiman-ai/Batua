import React from "react";
import { createPortal } from "react-dom";
import { Wand2, Check, X, Loader2, Mic, Split } from "lucide-react";
import { toast } from "sonner";

import { Card } from "@/components/ui/card";
import AnimatedGlowBorder from "@/components/AnimatedGlowBorder";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import MonthPicker from "@/components/MonthPicker";
import { DateInput, DayInput } from "@/components/ui/date-input";
import { api, formatINR, priceBreakdown } from "@/lib/utils-finance";
import SearchableSelect from "@/components/ui/SearchableSelect";
import { cn } from "@/lib/utils";

// Type declarations for browser APIs not in standard TypeScript lib
interface SpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: ((this: SpeechRecognition, ev: Event) => any) | null;
  onend: ((this: SpeechRecognition, ev: Event) => any) | null;
  onresult: ((this: SpeechRecognition, ev: SpeechRecognitionEvent) => any) | null;
  onerror: ((this: SpeechRecognition, ev: SpeechRecognitionErrorEvent) => any) | null;
}

interface SpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

interface SpeechRecognitionErrorEvent extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionResultList {
  length: number;
  item(index: number): SpeechRecognitionResult;
  [index: number]: SpeechRecognitionResult;
}

interface SpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  item(index: number): SpeechRecognitionAlternative;
  [index: number]: SpeechRecognitionAlternative;
}

interface SpeechRecognitionAlternative {
  transcript: string;
  confidence: number;
}

declare global {
  interface Window {
    SpeechRecognition?: {
      new (): SpeechRecognition;
    };
    webkitSpeechRecognition?: {
      new (): SpeechRecognition;
    };
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  }
}

// Shown while the backend lists are loading (or offline) so the pickers in the
// preview always have something to offer.
const FALLBACK_CATEGORIES = [
  "Income", "Food Delivery", "Fast Food", "Food & Dining", "Groceries",
  "Transportation", "Fuel", "Shopping", "Utilities", "Subscriptions",
  "Entertainment", "Health", "Education", "Housing/Rent", "Personal Care",
  "Snacks", "Investments", "Fruits", "Refreshments", "Beverages", "Other",
];

const FALLBACK_PAYMENT_METHODS = [
  "UPI", "Cash", "Credit Card", "Debit Card", "Net Banking", "Wallet",
  "HDFC", "SBI", "ICICI", "Axis",
];

export default function NLInputBar({ onSaved }) {
  const [text, setText] = React.useState("");
  const [parsing, setParsing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [draft, setDraft] = React.useState(null);
  const [bulkDrafts, setBulkDrafts] = React.useState(null);
  const [categories, setCategories] = React.useState(FALLBACK_CATEGORIES);
  const [paymentMethods, setPaymentMethods] = React.useState(FALLBACK_PAYMENT_METHODS);
  const [descriptions, setDescriptions] = React.useState([]);
  // When checked, "+" separates multiple transactions and splits them automatically.
  const [splitPlus, setSplitPlus] = React.useState(false);
  const [split, setSplit] = React.useState(false);

  // Load the real category + payment lists once so the preview offers pickers
  // (with search) instead of forcing manual typing.
  React.useEffect(() => {
    let cancelled = false;
    api.get("/categories/")
      .then((r) => !cancelled && setCategories((r.data?.categories?.length ? r.data.categories : FALLBACK_CATEGORIES)))
      .catch(() => {});
    api.get("/categories/payment-methods")
      .then((r) => !cancelled && setPaymentMethods((r.data?.methods?.length ? r.data.methods : FALLBACK_PAYMENT_METHODS)))
      .catch(() => {});
    api.get("/transactions/descriptions")
      .then((r) => !cancelled && setDescriptions(r.data?.descriptions || []))
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const parseSingle = async (inputText = text) => {
    // `inputText` may arrive as a click event (the Parse button) or undefined
    // (Enter key). Only trust an explicit string; otherwise use `text` state.
    const source = typeof inputText === "string" ? inputText : text;
    const textToParse = source.trim();
    if (!textToParse) return;
    setParsing(true);
    try {
      // Multi-line input always parses as bulk entries
      if (textToParse.includes("\n")) {
        const { data } = await api.post("/parse-nl/bulk", { text: textToParse });
        setBulkDrafts(data.items || []);
        setDraft(null);
        return;
      }

      // When "Split + into multiple transactions" is checked, split "+"-joined items
      if (splitPlus && textToParse.includes("+")) {
        const plusParts = textToParse
          .split(/\s*\+\s*/)
          .map((p) => p.trim())
          .filter(Boolean);
        // If each part looks like its own item (has letters + digits), parse as bulk
        const allItems =
          plusParts.length >= 2 &&
          plusParts.every((p) => /[A-Za-z]/.test(p) && /\d/.test(p));
        if (allItems) {
          const { data } = await api.post("/parse-nl/bulk", {
            text: plusParts.join("\n"),
          });
          setBulkDrafts(data.items || []);
          setDraft(null);
          return;
        }
      }

      const { data } = await api.post("/parse-nl", {
        text: textToParse,
        force_recurring: false,
      });
      setDraft(data);
      setBulkDrafts(null);
      setSplit(Boolean(splitPlus && data?.fragments?.length > 1));
    } catch {
      toast.error("Could not parse that. Try rephrasing.");
    } finally {
      setParsing(false);
    }
  };

  /** Route parsed voice items into the single/bulk preview. */
  const applyVoiceItems = (items) => {
    if (items.length > 1) {
      setBulkDrafts(items);
      setDraft(null);
    } else if (items.length === 1) {
      setDraft(items[0]);
      setBulkDrafts(null);
    } else {
      toast.error("Could not find transactions in that voice note.");
    }
  };

  // Browser Web Speech path: we get a transcript string, parse it on the server.
  const parseVoiceTranscript = async (transcript) => {
    const spoken = transcript.trim();
    if (!spoken) return;
    setText(spoken);
    setParsing(true);
    try {
      const { data } = await api.post("/parse-nl/voice", { text: spoken });
      applyVoiceItems(data.items || []);
    } catch {
      toast.error("Could not parse that voice note. Try speaking a little slower.");
    } finally {
      setParsing(false);
    }
  };

  // Gemini audio fallback: upload recorded clip when browser speech is blocked/unavailable.
  const transcribeVoiceBlob = async (blob: Blob) => {
    if (!blob || blob.size < 300) {
      toast.error("Didn't catch any audio. Please speak a little longer and try again.");
      return;
    }
    const ext = audioExtensionForMime(blob.type || "");
    const formData = new FormData();
    formData.append("file", blob, `voice.${ext}`);
    setParsing(true);
    try {
      const { data } = await api.post("/transcribe", formData);
      const spoken = (data?.text || "").trim();
      if (!spoken) {
        toast.error("Didn't catch any speech. Tap the mic and speak clearly.");
        return;
      }
      setText(spoken);
      toast.success(`Heard: "${spoken}"`, { duration: 1800 });
      applyVoiceItems(data.items || []);
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      toast.error(
        typeof detail === "string" && detail
          ? detail
          : "Could not transcribe that voice note. Please try again."
      );
    } finally {
      setParsing(false);
    }
  };

  const saveSingle = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      if (draft.kind === "recurring") {
        await saveRecurring(draft);
      } else if (split && draft.fragments?.length) {
        await saveFragments(draft);
      } else {
        await api.post("/transactions", toTxnPayload(draft));
        toast.success("Transaction saved");
      }
      resetAll();
      onSaved?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const toTxnPayload = (src) => {
    const rawAmt = src.amount;
    const numAmt = typeof rawAmt === "number" ? rawAmt : Number(rawAmt) || 0;
    const rawQty = parseInt(src.quantity, 10);
    const quantity = Math.max(1, !isNaN(rawQty) ? rawQty : 1);
    const rawPrice = Number(src.price);
    const price = !isNaN(rawPrice) && rawPrice > 0 ? rawPrice : round2(Math.abs(numAmt) / quantity);
    const today = new Date().toISOString().slice(0, 10);
    const date = (src.date && typeof src.date === "string" && src.date.trim()) ? src.date.trim() : today;

    return {
      date,
      description: (src.description || "Expense").trim(),
      amount: numAmt,
      category: src.category || "Other",
      payment_method: src.payment_method || "",
      quantity,
      price,
      price_text: src.price_text || "",
      notes: src.notes || "",
    };
  };

  // "Split into N" — save each detected item as its own transaction.
  const saveFragments = async (src) => {
    const items = (src.fragments || []).map(toTxnPayload).filter((txn) => txn.date && txn.description);
    if (!items.length) {
      toast.error("Nothing to split — keep as one entry or parse again.");
      return;
    }
    for (const txn of items) {
      await api.post("/transactions", txn);
    }
    toast.success(`Saved ${items.length} transactions`);
  };

  const saveRecurring = async (rec) => {
    const months = rec.months || [];
    if (!months.length) {
      toast.error("Select at least one month");
      return;
    }
    const { data } = await api.post("/transactions/recurring", {
      description: rec.description,
      amount: rec.amount,
      category: rec.category,
      payment_method: rec.payment_method || "",
      notes: rec.notes || "",
      day: rec.day || 1,
      months,
    });
    toast.success(`Added ${data.inserted} entries across ${data.months} months`);
  };

  const saveBulk = async () => {
    if (!bulkDrafts?.length) return;
    setSaving(true);
    try {
      let singles = 0;
      let recurring = 0;
      for (const item of bulkDrafts) {
        if (item.kind === "recurring") {
          const { data } = await api.post("/transactions/recurring", {
            description: item.description,
            amount: item.amount,
            category: item.category,
            payment_method: item.payment_method || "",
            notes: item.notes || "",
            day: item.day || 1,
            months: item.months || [],
          });
          recurring += data.inserted;
        } else {
          await api.post("/transactions", toTxnPayload(item));
          singles += 1;
        }
      }
      toast.success(`Saved ${singles} one-off + ${recurring} recurring entries`);
      resetAll();
      onSaved?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to save some entries");
    } finally {
      setSaving(false);
    }
  };

  const resetAll = () => {
    setText("");
    setDraft(null);
    setBulkDrafts(null);
    setSplit(false);
    setLastPicked("");
  };

  // A suggestion pick only completes the input text (never parses). This
  // lives here, not inside InputRow, because every tab's InputRow shares the
  // same text state — each row needs to see the same "just picked" value or
  // the one that didn't handle the click would reopen its list.
  const [lastPicked, setLastPicked] = React.useState("");
  const pickSuggestion = (suggestion) => {
    setLastPicked(suggestion);
    setText(suggestion);
  };

  const updateDraft = (key, val) => setDraft((d) => ({ ...d, [key]: val }));

  const setDraftMonths = (months) => {
    setDraft((d) => ({
      ...d,
      months,
      count: months.length,
      total: round2(d.amount * months.length),
    }));
  };

  return (
    <Card
      glow={false}
      className="relative overflow-hidden rounded-2xl border-border/70 bg-card shadow-sm"
    >
      <div className="relative z-10 p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
              Quick add
            </p>
            <div className="mt-0.5 text-sm font-medium text-foreground">
              Type or speak your transaction
            </div>
          </div>

          <label className="inline-flex items-center gap-2 rounded-lg border border-border/70 bg-muted/40 px-2.5 py-1.5 text-xs font-medium text-foreground cursor-pointer select-none hover:bg-muted/70 transition-colors">
            <input
              type="checkbox"
              data-testid="nl-split-plus-checkbox"
              checked={splitPlus}
              onChange={(e) => setSplitPlus(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-border accent-primary cursor-pointer"
            />
            <span>Split &lsquo;+&rsquo; into multiple transactions</span>
          </label>
        </div>

        <InputRow
          value={text}
          onChange={(v) => { setLastPicked(""); setText(v); }}
          onPick={pickSuggestion}
          lastPicked={lastPicked}
          onParse={parseSingle}
          onVoiceResult={parseVoiceTranscript}
          onAudioResult={transcribeVoiceBlob}
          parsing={parsing}
          placeholder="Describe an expense, income, or multiple items…"
          descriptions={descriptions}
        />

        {parsing && (
          <div
            data-testid="nl-parsing-animation"
            className="mt-3 overflow-hidden rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2.5"
          >
            <div className="flex items-center gap-2.5 text-xs font-medium text-primary">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              <span>Categorizing &amp; extracting transaction details…</span>
            </div>
            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-primary/15">
              <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" />
            </div>
          </div>
        )}

        {draft && (
          <PreviewPanel
            draft={draft}
            updateDraft={updateDraft}
            setDraftMonths={setDraftMonths}
            onDiscard={() => setDraft(null)}
            onSave={saveSingle}
            saving={saving}
            categories={categories}
            paymentMethods={paymentMethods}
            split={split}
            onToggleSplit={setSplit}
          />
        )}

        {bulkDrafts && (
          <BulkPreview
            items={bulkDrafts}
            onDiscard={() => setBulkDrafts(null)}
            onSave={saveBulk}
            saving={saving}
          />
        )}
      </div>
    </Card>
  );
}

function pickAudioMimeType(): string {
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
}

function audioExtensionForMime(mime: string): string {
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4")) return "m4a";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  return "webm";
}

function canRecordAudio(): boolean {
  return (
    typeof MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

function InputRow({ value, onChange, onPick, lastPicked = "", onParse, onVoiceResult, onAudioResult, parsing, placeholder, descriptions = [], onFocus = () => {}, onBlur = () => {} }) {
  const [recording, setRecording] = React.useState(false);
  const [recordingMode, setRecordingMode] = React.useState<"browser" | "gemini">("browser");
  const [supported, setSupported] = React.useState(true);
  const [geminiAvailable, setGeminiAvailable] = React.useState(false);
  const [speechBlocked, setSpeechBlocked] = React.useState(false);
  const [interim, setInterim] = React.useState("");
  const [showSuggestions, setShowSuggestions] = React.useState(false);
  const [filteredSuggestions, setFilteredSuggestions] = React.useState([]);
  const [activeSuggestion, setActiveSuggestion] = React.useState(0);
  const [suggestionPosition, setSuggestionPosition] = React.useState({ top: 0, left: 0, width: 0 });
  const inputRef = React.useRef(null);
  const suggestionsRef = React.useRef(null);
  const recognitionRef = React.useRef(null);
  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const mediaStreamRef = React.useRef<MediaStream | null>(null);
  const audioChunksRef = React.useRef<Blob[]>([]);
  const geminiAvailableRef = React.useRef(false);
  const speechBlockedRef = React.useRef(false);
  const discardRecordingRef = React.useRef(false);
  const retryRef = React.useRef(0);
  const finalTranscriptRef = React.useRef("");
  const restartingRef = React.useRef(false); // true while auto-restarting after network error
  const manualStopRef = React.useRef(false);  // true when the user tapped stop
  const restartTimerRef = React.useRef(null);

  // Audio visualizer state
  const [micVolume, setMicVolume] = React.useState(0);
  const audioContextRef = React.useRef(null);
  const analyserRef = React.useRef(null);
  const visualAnimationFrameRef = React.useRef(null);
  const visualStreamRef = React.useRef(null);

  const startAudioAnalysis = (stream: MediaStream) => {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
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
        // Focus on speech frequencies
        for (let i = 2; i < bufferLength - 10; i++) {
          sum += dataArray[i];
          count++;
        }
        const average = count > 0 ? sum / count : 0;
        const volume = Math.min(100, Math.round((average / 140) * 100));
        setMicVolume(volume);
        visualAnimationFrameRef.current = requestAnimationFrame(checkVolume);
      };

      checkVolume();
    } catch (e) {
      console.warn("Audio analysis failed", e);
    }
  };

  const stopAudioAnalysis = () => {
    if (visualAnimationFrameRef.current) {
      cancelAnimationFrame(visualAnimationFrameRef.current);
      visualAnimationFrameRef.current = null;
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

  // Filter past descriptions. Position with viewport coords only — `fixed` +
  // scrollY was dropping the list far below the bar after any page scroll.
  React.useEffect(() => {
    const q = value.trim().toLowerCase();
    // Never resurface the list while a parse is in flight: picking a suggestion
    // or hitting Enter sets the text, which would otherwise re-open the list
    // over the result that is about to render. The parent's `lastPicked` keeps
    // the list closed right after a pick, so Enter submits instead of looping.
    if (!q || recording || parsing || (lastPicked && value.trim() === lastPicked)) {
      setShowSuggestions(false);
      setFilteredSuggestions([]);
      return;
    }
    // The history endpoint can hand back the same merchant under different
    // casings ("Zomato" / "zomato"), which would render as duplicate rows.
    const seen = new Set();
    const filtered = descriptions
      .filter((desc) => desc && desc.toLowerCase().includes(q))
      .filter((desc) => {
        const key = desc.trim().toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => {
        const as = a.toLowerCase().startsWith(q) ? 0 : 1;
        const bs = b.toLowerCase().startsWith(q) ? 0 : 1;
        return as - bs || a.length - b.length;
      })
      .slice(0, 6);
    setFilteredSuggestions(filtered);
    setShowSuggestions(filtered.length > 0);
    setActiveSuggestion(0);
    if (inputRef.current && filtered.length > 0) {
      const rect = inputRef.current.getBoundingClientRect();
      setSuggestionPosition({
        top: rect.bottom + 6,
        left: rect.left,
        width: Math.max(rect.width, 240),
      });
    }
  }, [value, descriptions, recording, parsing]);

  // A parse just finished — keep the list closed and reset the highlight so the
  // next keystroke starts from the top of a fresh list.
  React.useEffect(() => {
    if (!parsing) {
      setShowSuggestions(false);
      setFilteredSuggestions([]);
      setActiveSuggestion(0);
    }
  }, [parsing]);

  const handleSuggestionClick = (suggestion) => {
    // Picking a suggestion only completes the text — it never parses. The
    // user then reviews/edits the line and submits with Enter or the Parse
    // button. Clearing here is not enough: the suggestion effect refills the
    // list from the new `value`, so the parent's lastPicked guard (passed in
    // as a prop) keeps it closed until the text actually changes.
    onPick(suggestion);
    setShowSuggestions(false);
    setFilteredSuggestions([]);
  };

  const releaseMediaStream = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  };

  React.useEffect(() => {
    let active = true;
    const SpeechRecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition;
    const hasSpeech = Boolean(SpeechRecognitionClass);
    const hasRecorder = canRecordAudio();
    setSupported(hasSpeech);

    // Probe whether Gemini audio fallback is configured on the server so browsers
    // that block/lack Web Speech (Brave, Firefox, WebViews, VPNs) still work.
    api.get("/transcribe/status")
      .then((res) => {
        if (!active) return;
        const ok = Boolean(res?.data?.gemini_available || res?.data?.whisper_available);
        geminiAvailableRef.current = ok;
        setGeminiAvailable(ok);
        if (!hasSpeech && hasRecorder && ok) setSupported(true);
      })
      .catch(() => {
        if (!active) return;
        geminiAvailableRef.current = false;
        setGeminiAvailable(false);
      });

    return () => {
      active = false;
      manualStopRef.current = true;
      discardRecordingRef.current = true;
      if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Chrome/Edge stream mic audio to Google, so transient "network" drops are
  // common. Retry generously and, crucially, keep whatever was already heard.
  const MAX_VOICE_RETRIES = 5;

  // Keep the latest full transcript (final + interim) so stopping early never drops heard words.
  const latestTranscriptRef = React.useRef("");

  /** Send whatever was captured downstream. Returns true if anything was parsed. */
  const flushTranscript = () => {
    const transcript = (latestTranscriptRef.current || finalTranscriptRef.current).trim();
    finalTranscriptRef.current = "";
    latestTranscriptRef.current = "";
    if (!transcript) return false;
    onChange(transcript);
    toast.success(`Heard: "${transcript}"`, { duration: 1800 });
    if (onVoiceResult) onVoiceResult(transcript);
    else onParse(transcript);
    return true;
  };

  const stopEverything = () => {
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    restartingRef.current = false;
    retryRef.current = 0;
    setRecording(false);
    setRecordingMode("browser");
    setInterim("");
    releaseMediaStream();
    stopAudioAnalysis();
  };

  const startGeminiRecording = async () => {
    if (!canRecordAudio()) {
      toast.error("Audio recording is not supported in this browser.");
      stopEverything();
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
        stopEverything();
        toast.error("Could not record audio. Please try again.");
      };

      recorder.onstop = () => {
        const shouldDiscard = discardRecordingRef.current;
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        const finalType = recorder.mimeType || mimeType || "audio/webm";
        mediaRecorderRef.current = null;
        stopEverything();
        if (shouldDiscard) return;
        const blob = new Blob(chunks, { type: finalType });
        onAudioResult?.(blob);
      };

      recorder.start();
      setRecordingMode("gemini");
      setRecording(true);
      setInterim("Recording with Gemini…");
    } catch (err: any) {
      mediaRecorderRef.current = null;
      audioChunksRef.current = [];
      stopEverything();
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

  const scheduleRestart = (delay) => {
    restartingRef.current = true;
    if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
    restartTimerRef.current = window.setTimeout(() => {
      restartTimerRef.current = null;
      if (manualStopRef.current) {
        stopEverything();
        return;
      }
      try {
        beginRecognition();
      } catch {
        if (!flushTranscript()) {
          toast.error("Voice input stopped unexpectedly. Please try again.");
        }
        stopEverything();
      }
    }, delay);
  };

  const beginRecognition = () => {
    const SpeechRecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognitionClass) {
      toast.error("Speech recognition not supported in this browser. Use Chrome or Edge.");
      return;
    }
    const recognition = new SpeechRecognitionClass();
    recognitionRef.current = recognition;
    // Use continuous=false with single clean capture so browsers finalize reliably
    // instead of hanging silently on "Listening…" without emitting isFinal.
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = "en-IN";
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setRecording(true);
      setInterim("Listening…");
      if (!restartingRef.current) {
        finalTranscriptRef.current = "";
        latestTranscriptRef.current = "";
      }
      restartingRef.current = false;
    };

    recognition.onresult = (event) => {
      retryRef.current = 0;
      let finalText = "";
      let interimText = "";
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const part = res[0]?.transcript || "";
        if (res.isFinal) finalText += `${part} `;
        else interimText += `${part} `;
      }
      const combined = `${finalText}${interimText}`.trim();
      if (finalText.trim()) {
        finalTranscriptRef.current = finalText.trim();
        onChange(finalTranscriptRef.current);
      }
      if (combined) {
        latestTranscriptRef.current = combined;
        setInterim(combined);
      }
    };

    recognition.onnomatch = () => {
      toast.error("Couldn't understand that — try speaking a little clearer.");
    };

    recognition.onerror = (e) => {
      const code = e.error || "unknown";
      if (code === "aborted") return;

      const salvaged = code === "network" && flushTranscript();
      const blockedByBrowser = code === "network" || code === "service-not-allowed";

      // Automatically switch to Gemini audio transcription when browser speech
      // is blocked (common in Brave, WebViews, VPNs, and ad-blockers).
      if (blockedByBrowser && !salvaged && !manualStopRef.current && geminiAvailableRef.current && canRecordAudio()) {
        speechBlockedRef.current = true;
        setSpeechBlocked(true);
        recognitionRef.current = null;
        toast.message("Browser speech blocked. Recording with Gemini, tap the mic to stop.", { duration: 3000 });
        void startGeminiRecording();
        return;
      }

      // Retry only a single transient network blip when no Gemini fallback is configured.
      if (code === "network" && !salvaged && !manualStopRef.current && retryRef.current < 1) {
        retryRef.current += 1;
        recognitionRef.current = null;
        scheduleRestart(500);
        return;
      }

      const messages = {
        "not-allowed": "Microphone permission denied. Allow it in your browser settings.",
        "service-not-allowed": "Speech service blocked. Add a Gemini API key in Settings → System to enable voice fallback, or use Chrome or Edge.",
        "no-speech": "Didn't catch any speech — tap the mic and speak clearly.",
        "audio-capture": "No working microphone was detected.",
        "network": salvaged
          ? ""
          : "This browser blocked or could not reach its cloud speech service (common in Brave, WebViews, or behind a VPN/ad-blocker). Add a Gemini API key in Settings → System for automatic voice fallback, or type your entry.",
        "language-not-supported": "Speech recognition language is not supported in this browser.",
      };
      const msg = code in messages ? messages[code] : `Voice input error (${code})`;
      if (msg) toast.error(msg, { duration: 4500 });
      recognitionRef.current = null;
      stopEverything();
    };

    recognition.onend = () => {
      if (restartingRef.current) return;
      flushTranscript();
      recognitionRef.current = null;
      stopEverything();
    };

    try {
      // Call synchronously inside the user gesture with no competing getUserMedia stream.
      recognition.start();
      setRecording(true);
      setInterim("Listening…");
    } catch (err) {
      console.error(err);
      toast.error("Could not start voice input. Please try again.");
      recognitionRef.current = null;
      stopEverything();
    }
  };

  const toggleBrowserRecording = () => {
    const SpeechRecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition;
    const useGeminiDirect =
      (!SpeechRecognitionClass || speechBlockedRef.current) &&
      geminiAvailableRef.current &&
      canRecordAudio();

    if (!supported) {
      toast.error("Voice input requires Chrome or Edge, or a Gemini API key in Settings → System.");
      return;
    }

    if (recording) {
      manualStopRef.current = true;
      restartingRef.current = false;
      if (restartTimerRef.current) {
        window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
        return;
      }
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      } else {
        flushTranscript();
        stopEverything();
      }
      return;
    }

    manualStopRef.current = false;
    restartingRef.current = false;
    retryRef.current = 0;
    finalTranscriptRef.current = "";
    latestTranscriptRef.current = "";
    if (useGeminiDirect) {
      void startGeminiRecording();
      return;
    }
    setRecordingMode("browser");
    // Start synchronously inside click handler — opening getUserMedia first locks
    // the mic on Windows/Chromium and breaks the browser's user-gesture requirement.
    beginRecognition();
  };

  const toggleRecording = () => {
    toggleBrowserRecording();
  };

  const recordingPlaceholder = recordingMode === "gemini" ? "Recording with Gemini…" : "Listening…";

  return (
   <>
    <div
      className={cn(
        "relative overflow-hidden rounded-full p-[2px] shadow-[0_0_18px_hsl(var(--primary)/0.22)] transition-shadow",
        recording && "shadow-[0_0_22px_hsl(var(--destructive)/0.28)]"
      )}
      data-testid="nl-prompt-bar"
    >
      <AnimatedGlowBorder radius={999} speed={recording ? 9 : 6} trailLength={0.17} />
      <div className="relative z-10 flex min-h-14 items-center gap-2 rounded-full bg-background/95 px-2.5 py-2 backdrop-blur-xl">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Wand2 className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="relative min-w-0 flex-1">
          <Input
            ref={inputRef}
            data-testid="nl-input"
            value={recording && interim ? interim : value}
            onChange={(e) => onChange(e.target.value)}
            onFocus={() => { onFocus(); }}
            onBlur={() => { onBlur(); }}
            onKeyDown={(e) => {
              if (showSuggestions && filteredSuggestions.length > 0) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActiveSuggestion((i) => (i + 1) % filteredSuggestions.length);
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActiveSuggestion((i) => (i - 1 + filteredSuggestions.length) % filteredSuggestions.length);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setShowSuggestions(false);
                  return;
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleSuggestionClick(filteredSuggestions[activeSuggestion] || filteredSuggestions[0]);
                  return;
                }
              }
              if (e.key === "Enter") {
                setShowSuggestions(false);
                setFilteredSuggestions([]);
                onParse();
              }
            }}
            placeholder={recording ? recordingPlaceholder : placeholder}
            className={cn(
              "h-10 border-0 bg-transparent px-1 pr-10 text-base shadow-none focus-visible:ring-0",
              recording && "text-destructive placeholder:text-destructive/70"
            )}
          />
          {showSuggestions && filteredSuggestions.length > 0 && createPortal(
            <div
              ref={suggestionsRef}
              role="listbox"
              data-testid="nl-suggestions"
              className="fixed z-[9999] max-h-64 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-elevated"
              style={{
                top: suggestionPosition.top,
                left: suggestionPosition.left,
                width: suggestionPosition.width,
              }}
            >
              <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                From your history
              </p>
              {filteredSuggestions.map((suggestion, index) => (
                <button
                  key={suggestion}
                  type="button"
                  role="option"
                  aria-selected={index === activeSuggestion}
                  onMouseEnter={() => setActiveSuggestion(index)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleSuggestionClick(suggestion);
                  }}
                  className={cn(
                    "flex w-full items-center rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                    index === activeSuggestion ? "bg-accent text-accent-foreground" : "hover:bg-muted"
                  )}
                >
                  <span className="truncate">{suggestion}</span>
                </button>
              ))}
            </div>,
            document.body
          )}
          {supported && (
            <button
              type="button"
              onClick={toggleRecording}
              aria-pressed={recording}
              aria-label={recording ? "Stop voice input" : "Start voice input"}
              className={cn(
                "absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full transition-colors duration-150",
                recording
                  ? "animate-pulse bg-destructive text-destructive-foreground shadow-[0_0_12px_hsl(var(--destructive)/0.5)]"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
              title={recording ? "Tap to stop" : "Tap to speak using browser microphone"}
            >
              <Mic className="h-4 w-4" />
            </button>
          )}
        </div>
        <Button
          data-testid="nl-parse-btn"
          onClick={() => onParse()}
          disabled={parsing || !value.trim()}
          size="lg"
          className="h-10 shrink-0 rounded-full px-4 text-sm sm:px-5 active:scale-[0.98] transition-all duration-200"
        >
          {parsing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Categorizing…</span>
            </>
          ) : (
            <>
              <Wand2 className="h-4 w-4" />
              <span>Parse</span>
            </>
          )}
        </Button>
      </div>
    </div>
    {supported && (
      <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        {recording ? (
          <span className="font-medium text-destructive">
            {recordingMode === "gemini"
              ? "● Recording with Gemini. Tap the mic to stop."
              : "● Listening — tap the mic to stop"}
          </span>
        ) : speechBlocked && geminiAvailable ? (
          <>
            <Mic className="h-3 w-3" />
            Using Gemini audio transcription. Tap the mic, speak, then tap again to stop.
          </>
        ) : (
          <>
            <Mic className="h-3 w-3" />
            Uses your browser microphone — tap the mic, speak, then tap again to stop
          </>
        )}
      </p>
    )}
   </>
  );
}


function ExampleChips({ examples, onPick }) {
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {examples.map((ex) => (
        <button
          key={ex}
          type="button"
          onClick={() => onPick(ex)}
          className="rounded-full border border-border bg-background px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
        >
          {ex}
        </button>
      ))}
    </div>
  );
}

function PreviewPanel({ draft, updateDraft, setDraftMonths, onDiscard, onSave, saving, categories, paymentMethods, split, onToggleSplit }) {
  const isRecurring = draft.kind === "recurring";
  const qty = draft.quantity > 0 ? draft.quantity : 1;
  const isDebit = (draft.amount || 0) < 0;
  const fragments = Array.isArray(draft.fragments) ? draft.fragments : null;
  const fragmentCount = fragments?.length ?? 0;
  const [priceEditing, setPriceEditing] = React.useState(false);

  // Flip the whole draft between money-in and money-out. The parser guesses
  // direction from keywords; this makes the guess user-correctable before save.
  // Mirrors the parser's own rule: a debit never carries the Income category.
  const setSign = (debit) => {
    const mag = Math.abs(draft.amount || 0);
    const amt = debit ? -mag : mag;
    updateDraft("amount", amt);
    if (debit && draft.category === "Income") updateDraft("category", "Other");
    if (isRecurring) updateDraft("total", round2(amt * (draft.months?.length || 0)));
    if (fragmentCount >= 2) {
      updateDraft(
        "fragments",
        fragments.map((f) => ({ ...f, amount: debit ? -Math.abs(f.amount || 0) : Math.abs(f.amount || 0) }))
      );
    }
  };

  return (
    <div
      className="mt-4 animate-fade-up rounded-xl border border-border/70 bg-muted/30 p-4"
      data-testid="nl-preview"
    >
      {/* Header — quiet label, credit/debit direction toggle */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
          {isRecurring ? "Repeat monthly" : "Entry details"}
        </span>
        <div
          className="inline-flex items-center rounded-full bg-muted p-0.5"
          role="group"
          aria-label="Transaction type"
          data-testid="preview-type-toggle"
        >
          <button
            type="button"
            data-testid="preview-credit-toggle"
            aria-pressed={!isDebit}
            onClick={() => setSign(false)}
            title="Money in (income)"
            className={cn(
              "rounded-full px-3 py-1 text-xs font-medium transition-colors",
              !isDebit
                ? "bg-background text-emerald-700 shadow-sm dark:text-emerald-400"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Credit
          </button>
          <button
            type="button"
            data-testid="preview-debit-toggle"
            aria-pressed={isDebit}
            onClick={() => setSign(true)}
            title="Money out (expense)"
            className={cn(
              "rounded-full px-3 py-1 text-xs font-medium transition-colors",
              isDebit
                ? "bg-background text-rose-600 shadow-sm dark:text-rose-400"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Debit
          </button>
        </div>
      </div>

      {/* Fields — description full width, the rest compact in one row on desktop. */}
      <div
        className={cn(
          "grid grid-cols-2 gap-x-2.5 gap-y-2.5 sm:grid-cols-4",
          isRecurring ? "lg:grid-cols-4" : "lg:grid-cols-6"
        )}
      >
        <Field label="Description" className="col-span-2 sm:col-span-4 lg:col-span-full">
          <PreviewInput
            value={draft.description}
            onChange={(e) => updateDraft("description", e.target.value)}
            data-testid="preview-description"
          />
        </Field>
        <Field label="Amount (₹)">
          <PreviewInput
            type="text"
            inputMode="decimal"
            value={draft.amount}
            onChange={(e) => {
              const raw = e.target.value;
              // An explicit +/- the user types wins; otherwise keep the type
              // the transaction already has (debit shows "-").
              let sign = isDebit ? -1 : 1;
              if (/^\s*[+-]/.test(raw)) sign = raw.trim().startsWith("-") ? -1 : 1;
              const clean = raw.replace(/^[+-]/, "");
              // Amount is always the total: a bare number is the total, and an
              // expression like "120+89+70" adds up to the total too.
              const bd = priceBreakdown(clean, 1);
              if (bd === null) {
                // Mid-typing ("120+") — keep the last valid amount untouched.
                if (raw.trim() !== "") return;
                updateDraft("amount", 0);
                updateDraft("price_text", "");
                if (isRecurring) updateDraft("total", 0);
                return;
              }
              const amt = sign * bd.mag;
              updateDraft("amount", amt);
              updateDraft("price", round2(bd.mag / qty));
              updateDraft("price_text", ""); // the amount is the total — no price breakdown
              if (isRecurring) updateDraft("total", round2(amt * (draft.months?.length || 0)));
            }}
            data-testid="preview-amount"
            tone={isDebit ? "debit" : "credit"}
          />
        </Field>
        {!isRecurring && (
          <Field label="Date">
            <DateInput className="h-8 rounded-md px-2.5" value={draft.date} onChange={(v) => updateDraft("date", v)} data-testid="preview-date" />
          </Field>
        )}
        {!isRecurring && (
          <Field label="Qty">
            <PreviewInput
              type="number"
              min={1}
              value={draft.quantity ?? 1}
              onChange={(e) => {
                const qty = Math.max(1, parseInt(e.target.value, 10) || 1);
                updateDraft("quantity", qty);
                updateDraft("price", round2(Math.abs(draft.amount || 0) / qty));
              }}
              data-testid="preview-quantity"
            />
          </Field>
        )}
        {!isRecurring && (
          <Field label="Price / item (₹)">
            <PreviewInput
              type="text"
              inputMode="decimal"
              placeholder="e.g. 10, 12+15+48, 15*2"
              value={priceEditing ? (draft.price_text ?? "") : (draft.price_text || String(draft.price ?? round2(Math.abs(draft.amount || 0) / qty)))}
              onChange={(e) => {
                const raw = e.target.value;
                // A single number is a per-item price → total = price × qty.
                // An expression like "12+15+48" is the basket total → just added.
                const bd = priceBreakdown(raw, qty);
                if (bd === null) {
                  // Mid-typing / invalid — remember exactly what was typed.
                  setPriceEditing(true);
                  updateDraft("price_text", raw);
                  return;
                }
                setPriceEditing(false);
                updateDraft("price", bd.price);
                updateDraft("price_text", bd.isBare ? "" : raw);
                updateDraft("amount", (isDebit ? -1 : 1) * bd.mag);
              }}
              data-testid="preview-price"
            />
            {draft.price_text && (
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                = <span className="font-medium tabular-nums">{formatINR(Math.abs(draft.amount || 0))}</span> total
              </p>
            )}
          </Field>
        )}
        {isRecurring && (
          <Field label="Day of month (1–31)">
            <DayInput
              className="h-8 rounded-md px-2.5"
              value={draft.day || 1}
              onChange={(v) => updateDraft("day", v)}
              data-testid="preview-day"
            />
          </Field>
        )}
        <Field label="Category">
          <SearchableSelect
            size="compact"
            value={draft.category || ""}
            options={categories}
            onChange={(v) => updateDraft("category", v)}
            placeholder="Choose category…"
            search
            allowCustom
            data-testid="preview-category"
          />
        </Field>
        <Field label="Payment">
          <SearchableSelect
            size="compact"
            value={draft.payment_method || ""}
            options={paymentMethods}
            onChange={(v) => updateDraft("payment_method", v)}
            placeholder="Choose or type…"
            allowCustom
            data-testid="preview-payment"
          />
        </Field>
      </div>

      {!isRecurring && fragmentCount >= 2 && (
        <div
          className="mt-3 rounded-lg border border-border/60 bg-background/60 p-3"
          data-testid="fragment-split"
        >
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-foreground">
            <Split className="h-3.5 w-3.5 text-primary" />
            {fragmentCount} items detected in this line
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={split ? "outline" : "default"}
              onClick={() => onToggleSplit(false)}
              data-testid="fragment-keep"
            >
              Keep as one
            </Button>
            <Button
              size="sm"
              variant={split ? "default" : "outline"}
              onClick={() => onToggleSplit(true)}
              data-testid="fragment-split-btn"
            >
              Split into {fragmentCount}
            </Button>
          </div>
          {split && (
            <ul className="mt-2.5 space-y-1">
              {fragments.map((fr, i) => (
                <li
                  key={i}
                  className="flex items-center justify-between rounded-md border border-border/50 bg-background px-3 py-1.5 text-sm"
                  data-testid="fragment-item"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate">{fr.description}</span>
                    {fr.quantity > 1 && (
                      <Badge variant="outline" className="shrink-0">
                        × {fr.quantity}
                      </Badge>
                    )}
                    {fr.payment_method && (
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {fr.payment_method}
                      </span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 tabular-nums font-medium",
                      fr.amount >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                    )}
                  >
                    {formatINR(fr.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {isRecurring && (
        <MonthPicker
          className="mt-3"
          months={draft.months || []}
          amount={draft.amount}
          onChange={setDraftMonths}
        />
      )}

      {/* Footer — divider, total left, actions right. */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
        <div className="flex items-baseline gap-2">
          <span className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
            {isRecurring ? "Per month" : "Total"}
          </span>
          <span
            className={cn(
              "kpi-number text-lg font-semibold tabular-nums",
              isDebit ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"
            )}
          >
            {formatINR(isRecurring ? (draft.total || draft.amount) : draft.amount)}
          </span>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onDiscard} data-testid="nl-discard-btn">
            <X className="h-4 w-4" /> Discard
          </Button>
          <Button
            size="sm"
            onClick={onSave}
            disabled={saving || (isRecurring && !(draft.months?.length))}
            data-testid="nl-save-btn"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {isRecurring
              ? `Apply to ${draft.count || 0} months`
              : split && fragmentCount >= 2
                ? `Save ${fragmentCount} transactions`
                : "Save"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function BulkPreview({ items, onDiscard, onSave, saving }) {
  const singles = items.filter((i) => i.kind !== "recurring").length;
  const recurring = items.filter((i) => i.kind === "recurring");
  const recurringCount = recurring.reduce((n, r) => n + (r.count || r.months?.length || 0), 0);

  return (
    <div className="mt-4 animate-fade-up rounded-xl border border-border/70 bg-muted/30 p-4" data-testid="nl-bulk-preview">
      <div className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
        {items.length} lines parsed · {singles} one-off · {recurringCount} recurring entries
      </div>
      <ul className="max-h-48 space-y-1.5 overflow-y-auto text-sm">
        {items.map((item, i) => (
          <li key={i} className="flex items-center justify-between rounded-md border border-border/60 bg-background px-3 py-2">
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">
                {item.description}
                {item.quantity > 1 && (
                  <span className="ml-1 text-xs text-muted-foreground">
                    × {item.quantity}
                    {item.price > 0 && <> @ {formatINR(item.price)}</>}
                  </span>
                )}
              </span>
              {item.notes && (
                <span className="truncate text-[11px] text-muted-foreground">{item.notes}</span>
              )}
            </span>
            <span className="flex items-center gap-2">
              {item.kind === "recurring" && (
                <Badge variant="outline">{item.count || item.months?.length}×</Badge>
              )}
              <span className={cn("tabular-nums font-medium", item.amount >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                {formatINR(item.amount)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={onDiscard}>Discard</Button>
        <Button size="sm" onClick={onSave} disabled={saving} data-testid="nl-bulk-save-btn">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          Save all
        </Button>
      </div>
    </div>
  );
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("flex flex-col gap-1", className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/** Compact app input (h-8), with an optional credit/debit tone on the value. */
function PreviewInput({ className, tone, ...props }: { className?: string; tone?: string; [k: string]: any }) {
  return (
    <input
      {...props}
      className={cn(
        "flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        tone === "debit" && "text-rose-600 dark:text-rose-400",
        tone === "credit" && "text-emerald-600 dark:text-emerald-400",
        className
      )}
    />
  );
}

function round2(n) {
  return Math.round(n * 100) / 100;
}
