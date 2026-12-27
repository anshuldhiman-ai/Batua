import {
  AlertTriangle,
  Sparkles,
  Eye,
  EyeOff,
  Copy,
  Check,
  RotateCcw,
  Zap,
  Loader2,
  KeyRound,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Pill, Panel } from "./primitives";

export default function GeminiCard({
  health,
  geminiKey,
  setGeminiKey,
  showKey,
  setShowKey,
  savingKey,
  testingKey,
  removingKey,
  keyMsg,
  copied,
  models,
  activeModel,
  savingModel,
  onSelectModel,
  onSave,
  onTest,
  onCopy,
  onReplace,
  onRemove,
}: any) {
  const aiEnabled = Boolean(health?.ai);
  const currentModel = activeModel || health?.ai_model || "gemini-3.8-flash";
  const modelList =
    Array.isArray(models) && models.length > 0
      ? models
      : [
          { id: "gemini-3.8-flash", label: "3.8 Flash", desc: "Best quality" },
          { id: "gemini-3.5-flash-lite", label: "3.5 Flash-Lite", desc: "Fastest" },
        ];

  return (
    <Panel className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-primary ring-1 ring-inset ring-border/40">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold leading-tight text-foreground">Gemini API</h3>
              <span className="font-mono text-xs text-muted-foreground">
                {health?.ai_model || "Optional · rules active"}
              </span>
            </div>
          </div>
        </div>
        <Pill
          tone={aiEnabled ? "emerald" : "neutral"}
          dot={aiEnabled}
          pulse={aiEnabled}
          label={aiEnabled ? "Connected" : "Not configured"}
        />
      </div>

      {/* Single compact inline bar: input + Save + Test */}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <KeyRound
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            id="gemini-key-input"
            aria-label="Gemini API key"
            type={showKey ? "text" : "password"}
            autoComplete="off"
            placeholder={
              aiEnabled
                ? "Paste a new key to replace the saved key"
                : "Paste your Google Gemini API key"
            }
            value={geminiKey}
            onChange={(e) => setGeminiKey(e.target.value)}
            data-testid="gemini-key-input"
            className="h-9 rounded-lg bg-background pl-9 pr-16 font-mono text-sm"
          />
          <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
            <button
              type="button"
              onClick={() => setShowKey((s: boolean) => !s)}
              aria-label={showKey ? "Hide API key" : "Show API key"}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={onCopy}
              disabled={!geminiKey.trim()}
              aria-label="Copy API key"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            onClick={onSave}
            disabled={savingKey || !geminiKey.trim()}
            data-testid="gemini-key-save"
            size="sm"
            className="h-9 gap-1.5 px-3 active:scale-[0.98]"
          >
            {savingKey ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {savingKey ? "Saving…" : "Save"}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={onTest}
            disabled={testingKey}
            className="h-9 gap-1.5 px-3 active:scale-[0.98]"
          >
            <Zap className={cn("h-3.5 w-3.5", testingKey && "animate-pulse")} aria-hidden="true" />
            {testingKey ? "Testing…" : "Test"}
          </Button>
          {aiEnabled && (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={onReplace}
                aria-label="Replace Gemini key"
                title="Replace key"
                className="h-9 w-9 p-0 text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={onRemove}
                disabled={removingKey}
                aria-label="Remove Gemini key"
                title="Remove saved key"
                className="h-9 w-9 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive active:scale-[0.98]"
              >
                {removingKey ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Compact model picker */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">Model</span>
        <div
          role="group"
          aria-label="Gemini model"
          className="inline-flex rounded-lg bg-muted/60 p-0.5 ring-1 ring-inset ring-border/40"
        >
          {modelList.map((m: { id: string; label: string; desc?: string }) => {
            const active = currentModel === m.id;
            return (
              <button
                key={m.id}
                type="button"
                disabled={savingModel}
                onClick={() => onSelectModel?.(m.id)}
                title={m.desc || m.id}
                aria-pressed={active}
                className={cn(
                  "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 ease-decel active:scale-[0.98] disabled:opacity-50",
                  active
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline feedback replaces the single-line caption to stay compact */}
      {keyMsg ? (
        <p
          role="status"
          className={cn(
            "mt-2 flex items-center gap-1.5 text-xs",
            keyMsg.type === "ok"
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-rose-600 dark:text-rose-400"
          )}
        >
          {keyMsg.type === "ok" ? (
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{keyMsg.text}</span>
        </p>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">
          Stored server-side. Sends eligible text and receipts to Google only when enabled.
        </p>
      )}
    </Panel>
  );
}
