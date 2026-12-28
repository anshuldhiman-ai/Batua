import React from "react";
import { Bot, Loader2, Mic, RotateCcw, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/utils-finance";
import { audioExtensionForMime, useVoiceCapture } from "@/hooks/useVoiceCapture";
import { Pill, Panel, PanelHeader, PanelContent, ActionRow } from "./primitives";
import GeminiCard from "./GeminiCard";

export default function AssistantTab({
  health,
  onHealthChange,
  onClearChat,
}: {
  health: any;
  onHealthChange: (updater: (prev: any) => any) => void;
  onClearChat: () => void;
}) {
  const [micTranscript, setMicTranscript] = React.useState("");
  const [micEngine, setMicEngine] = React.useState<"browser" | "gemini" | null>(null);
  const [transcribing, setTranscribing] = React.useState(false);

  const transcribeTestBlob = async (blob: Blob) => {
    if (!blob || blob.size < 300) {
      toast.error("No audio captured. Speak a short phrase and try again.");
      return;
    }
    const formData = new FormData();
    formData.append("file", blob, `voice-test.${audioExtensionForMime(blob.type || "")}`);
    setTranscribing(true);
    try {
      const { data } = await api.post("/transcribe", formData);
      const text = String(data?.text || "").trim();
      if (!text) {
        toast.error("Could not hear any speech. Try speaking a little closer to the mic.");
        return;
      }
      setMicEngine("gemini");
      setMicTranscript(text);
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      toast.error(
        typeof detail === "string" && detail
          ? detail
          : "Voice transcription failed. Check your Gemini API key above."
      );
    } finally {
      setTranscribing(false);
    }
  };

  const {
    supported,
    recording,
    recordingMode,
    geminiAvailable,
    interim,
    elapsedLabel,
    toggleRecording,
  } = useVoiceCapture({
    onTranscript: (text) => {
      setMicEngine("browser");
      setMicTranscript(text);
    },
    onAudioBlob: (blob) => {
      void transcribeTestBlob(blob);
    },
    onFinalSegment: (text) => {
      setMicEngine("browser");
      setMicTranscript(text);
    },
  });

  const displayText = recording && interim ? interim : micTranscript;

  return (
    <div className="space-y-6">
      <GeminiCard health={health} onHealthChange={onHealthChange} />

      <Panel>
        <PanelHeader
          icon={Bot}
          title="Finance Assistant"
          desc="Uses Gemini grounded in your ledger when a key is saved above, with deterministic rules fallback."
          right={
            <Pill
              tone={health?.ai ? "emerald" : "neutral"}
              dot
              label={health?.ai ? `Gemini · ${health?.ai_model || "live"}` : "Rules engine"}
            />
          }
        />
        <PanelContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-muted/35 p-4">
              <p className="text-xs text-muted-foreground">Response engine</p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                {health?.ai
                  ? `Gemini (${health?.ai_model || "Flash"}) + rules`
                  : "Built-in analytics & rules"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground [text-wrap:pretty]">
                Grounded directly in your verified ledger totals. No local LLM setup required.
              </p>
            </div>
            <div className="rounded-xl bg-muted/35 p-4">
              <p className="text-xs text-muted-foreground">Data privacy</p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                {health?.ai ? "Compact summary via Gemini" : "Processed locally"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground [text-wrap:pretty]">
                {health?.ai
                  ? "When Gemini is enabled, your question and a compact ledger summary are sent to Google."
                  : "Without a Gemini key, chatbot questions stay on your device."}
              </p>
            </div>
          </div>
          <ActionRow
            icon={RotateCcw}
            title="Clear conversation memory"
            desc="Reset chat history and follow-up context for the finance assistant."
            buttonLabel="Clear chat"
            buttonTestid="clear-chat-memory-btn"
            onAction={onClearChat}
          />
        </PanelContent>
      </Panel>

      <Panel>
        <PanelHeader
          icon={Mic}
          title="Voice input test"
          desc="Tests your browser microphone and falls back automatically to Gemini audio transcription when blocked."
          right={
            <Pill
              tone={supported ? "emerald" : "amber"}
              dot
              label={
                supported
                  ? geminiAvailable
                    ? "Web Speech + Gemini"
                    : "Web Speech"
                  : "Unavailable"
              }
            />
          }
        />
        <PanelContent className="space-y-4">
          {supported ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  onClick={toggleRecording}
                  disabled={transcribing}
                  variant={recording ? "destructive" : "default"}
                  size="sm"
                  className="h-9 gap-2 active:scale-[0.98]"
                >
                  {transcribing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Transcribing…
                    </>
                  ) : recording ? (
                    <>
                      <Square className="h-3.5 w-3.5" aria-hidden="true" />
                      Stop test
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                      Test microphone
                    </>
                  )}
                </Button>
                {recording && (
                  <span className="rounded bg-destructive/10 px-2 py-0.5 font-mono text-xs font-medium text-destructive tabular-nums">
                    {elapsedLabel}
                  </span>
                )}
                <span className="text-xs text-muted-foreground">
                  {recording
                    ? recordingMode === "gemini"
                      ? "Recording with Gemini. Tap stop to transcribe."
                      : "Listening. Try saying “chai 20 upi”."
                    : "Verify microphone permission and live transcript quality."}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/35 p-3.5 text-sm text-foreground">
                <span className="min-w-0 truncate">
                  {displayText ? (
                    `“${displayText}”`
                  ) : (
                    <span className="text-muted-foreground">
                      Live transcript will appear here while speaking.
                    </span>
                  )}
                </span>
                {micEngine && micTranscript && !recording && (
                  <Pill
                    tone={micEngine === "gemini" ? "violet" : "emerald"}
                    label={micEngine === "gemini" ? "Gemini" : "Browser"}
                  />
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground [text-wrap:pretty]">
              Voice input requires Chrome or Edge, or a Gemini API key saved above for browser fallback.
            </p>
          )}
        </PanelContent>
      </Panel>
    </div>
  );
}
