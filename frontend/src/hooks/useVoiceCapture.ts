import React from "react";
import { toast } from "sonner";
import { api } from "@/lib/utils-finance";

export type VoiceMode = "browser" | "gemini";

export function pickAudioMimeType(): string {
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

export function audioExtensionForMime(mime: string): string {
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4")) return "m4a";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  return "webm";
}

export function canRecordAudio(): boolean {
  return (
    typeof MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

export function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export interface UseVoiceCaptureOptions {
  lang?: string;
  onTranscript: (transcript: string) => void;
  onAudioBlob: (blob: Blob) => void;
  onFinalSegment?: (text: string) => void;
}

/**
 * Shared browser SpeechRecognition hook with automatic Gemini MediaRecorder
 * fallback when the browser/network blocks Google's cloud speech endpoint.
 */
export function useVoiceCapture({
  lang = "en-IN",
  onTranscript,
  onAudioBlob,
  onFinalSegment,
}: UseVoiceCaptureOptions) {
  const [recording, setRecording] = React.useState(false);
  const [recordingMode, setRecordingMode] = React.useState<VoiceMode>("browser");
  const [supported, setSupported] = React.useState(true);
  const [geminiAvailable, setGeminiAvailable] = React.useState(false);
  const [speechBlocked, setSpeechBlocked] = React.useState(false);
  const [interim, setInterim] = React.useState("");
  const [elapsedSeconds, setElapsedSeconds] = React.useState(0);

  const recognitionRef = React.useRef<any>(null);
  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const mediaStreamRef = React.useRef<MediaStream | null>(null);
  const audioChunksRef = React.useRef<Blob[]>([]);
  const geminiAvailableRef = React.useRef(false);
  const speechBlockedRef = React.useRef(false);
  const discardRecordingRef = React.useRef(false);
  const manualStopRef = React.useRef(false);
  const restartingRef = React.useRef(false);
  const retryRef = React.useRef(0);
  const restartTimerRef = React.useRef<number | null>(null);
  const finalTranscriptRef = React.useRef("");
  const latestTranscriptRef = React.useRef("");

  const onTranscriptRef = React.useRef(onTranscript);
  const onAudioBlobRef = React.useRef(onAudioBlob);
  const onFinalSegmentRef = React.useRef(onFinalSegment);
  onTranscriptRef.current = onTranscript;
  onAudioBlobRef.current = onAudioBlob;
  onFinalSegmentRef.current = onFinalSegment;

  const releaseMediaStream = React.useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  const stopEverything = React.useCallback(() => {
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
  }, [releaseMediaStream]);

  // Live recording timer (ticks once per second while active).
  React.useEffect(() => {
    if (!recording) {
      setElapsedSeconds(0);
      return;
    }
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  // Probe Gemini fallback availability and clean up streams/recognizers on unmount.
  React.useEffect(() => {
    let active = true;
    const SpeechRecognitionClass =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const hasSpeech = Boolean(SpeechRecognitionClass);
    const hasRecorder = canRecordAudio();
    setSupported(hasSpeech);

    api
      .get("/transcribe/status")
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
    };
  }, [releaseMediaStream]);

  const flushTranscript = React.useCallback(() => {
    const transcript = (latestTranscriptRef.current || finalTranscriptRef.current).trim();
    finalTranscriptRef.current = "";
    latestTranscriptRef.current = "";
    if (!transcript) return false;
    toast.success(`Heard: "${transcript}"`, { duration: 1800 });
    onTranscriptRef.current(transcript);
    return true;
  }, []);

  const startGeminiRecording = React.useCallback(async () => {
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
        onAudioBlobRef.current(blob);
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
  }, [stopEverything]);

  const beginRecognition = React.useCallback(() => {
    const SpeechRecognitionClass =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionClass) {
      toast.error("Speech recognition not supported in this browser. Use Chrome or Edge.");
      return;
    }

    const recognition = new SpeechRecognitionClass();
    recognitionRef.current = recognition;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = lang;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setRecordingMode("browser");
      setRecording(true);
      setInterim("Listening…");
      if (!restartingRef.current) {
        finalTranscriptRef.current = "";
        latestTranscriptRef.current = "";
      }
      restartingRef.current = false;
    };

    recognition.onresult = (event: any) => {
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
        onFinalSegmentRef.current?.(finalTranscriptRef.current);
      }
      if (combined) {
        latestTranscriptRef.current = combined;
        setInterim(combined);
      }
    };

    recognition.onnomatch = () => {
      toast.error("Couldn't understand that. Try speaking a little clearer.");
    };

    const scheduleRestart = (delay: number) => {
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

    recognition.onerror = (e: any) => {
      const code = e.error || "unknown";
      if (code === "aborted") return;

      const salvaged = code === "network" && flushTranscript();
      const blockedByBrowser = code === "network" || code === "service-not-allowed";

      if (
        blockedByBrowser &&
        !salvaged &&
        !manualStopRef.current &&
        geminiAvailableRef.current &&
        canRecordAudio()
      ) {
        speechBlockedRef.current = true;
        setSpeechBlocked(true);
        recognitionRef.current = null;
        toast.message("Browser speech blocked. Recording with Gemini, tap the mic to stop.", {
          duration: 3000,
        });
        void startGeminiRecording();
        return;
      }

      if (code === "network" && !salvaged && !manualStopRef.current && retryRef.current < 1) {
        retryRef.current += 1;
        recognitionRef.current = null;
        scheduleRestart(500);
        return;
      }

      const messages: Record<string, string> = {
        "not-allowed": "Microphone permission denied. Allow it in your browser settings.",
        "service-not-allowed":
          "Speech service blocked. Add a Gemini API key in Settings → Assistant & Voice to enable voice fallback, or use Chrome or Edge.",
        "no-speech": "Didn't catch any speech. Tap the mic and speak clearly.",
        "audio-capture": "No working microphone was detected.",
        network: salvaged
          ? ""
          : "This browser blocked or could not reach its cloud speech service (common in Brave, WebViews, or behind a VPN or ad blocker). Add a Gemini API key in Settings → Assistant & Voice for automatic voice fallback, or type your entry.",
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
      // Start synchronously inside click handler with no competing getUserMedia stream.
      recognition.start();
      setRecordingMode("browser");
      setRecording(true);
      setInterim("Listening…");
    } catch (err) {
      console.error(err);
      toast.error("Could not start voice input. Please try again.");
      recognitionRef.current = null;
      stopEverything();
    }
  }, [flushTranscript, lang, startGeminiRecording, stopEverything]);

  const stopRecording = React.useCallback(() => {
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
  }, [flushTranscript, stopEverything]);

  const toggleRecording = React.useCallback(() => {
    const SpeechRecognitionClass =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const useGeminiDirect =
      (!SpeechRecognitionClass || speechBlockedRef.current) &&
      geminiAvailableRef.current &&
      canRecordAudio();

    if (!supported) {
      toast.error("Voice input requires Chrome or Edge, or a Gemini API key in Settings → Assistant & Voice.");
      return;
    }

    if (recording) {
      stopRecording();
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
    beginRecognition();
  }, [beginRecognition, recording, startGeminiRecording, stopRecording, supported]);

  return {
    supported,
    recording,
    recordingMode,
    geminiAvailable,
    speechBlocked,
    interim,
    elapsedSeconds,
    elapsedLabel: formatElapsed(elapsedSeconds),
    toggleRecording,
    stopRecording,
  };
}
