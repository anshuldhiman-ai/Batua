import React from "react";
import {
  AlertTriangle,
  Sparkles,
  Eye,
  EyeOff,
  Check,
  RotateCcw,
  Zap,
  Loader2,
  KeyRound,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/utils-finance";
import { cn } from "@/lib/utils";
import { Pill, Panel } from "./primitives";

interface ModelOption {
  id: string;
  label: string;
  desc?: string;
}

const DEFAULT_MODELS: ModelOption[] = [
  { id: "gemini-3.8-flash", label: "3.8 Flash", desc: "Best quality for chat & receipts" },
  { id: "gemini-3.5-flash-lite", label: "3.5 Flash-Lite", desc: "Fastest for voice & quick replies" },
];

export default function GeminiCard({
  health,
  onHealthChange,
}: {
  health: any;
  onHealthChange?: (updater: (prev: any) => any) => void;
}) {
  const [geminiKey, setGeminiKey] = React.useState("");
  const [showKey, setShowKey] = React.useState(false);
  const [savingKey, setSavingKey] = React.useState(false);
  const [testingKey, setTestingKey] = React.useState(false);
  const [removingKey, setRemovingKey] = React.useState(false);
  const [keyMsg, setKeyMsg] = React.useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [models, setModels] = React.useState<ModelOption[]>(DEFAULT_MODELS);
  const [activeModel, setActiveModel] = React.useState("");
  const [savingModel, setSavingModel] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    api
      .get("/settings/gemini-key")
      .then((r) => {
        if (!active) return;
        if (r.data?.model) setActiveModel(r.data.model);
        if (Array.isArray(r.data?.models) && r.data.models.length > 0) {
          setModels(r.data.models);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const aiEnabled = Boolean(health?.ai);
  const currentModel = activeModel || health?.ai_model || "gemini-3.8-flash";

  const refreshHealth = () => {
    api
      .get("/")
      .then((r) => onHealthChange?.(() => r.data))
      .catch(() => {});
  };

  const saveGeminiKey = async () => {
    const key = geminiKey.trim();
    if (!key) {
      setKeyMsg({ type: "error", text: "Enter a Gemini API key first." });
      return false;
    }
    setSavingKey(true);
    setKeyMsg(null);
    try {
      await api.put("/settings/gemini-key", { api_key: key });
      setGeminiKey("");
      setKeyMsg({ type: "ok", text: "Saved. Gemini is now enabled." });
      return true;
    } catch (e: any) {
      const detail = e?.response?.data?.detail;
      const reason = detail?.reason;
      const message = detail?.message || detail || e?.message || "Failed to save key";
      if (reason === "invalid_key") {
        onHealthChange?.((h: any) => (h ? { ...h, ai: false } : h));
      }
      setKeyMsg({ type: "error", text: String(message) });
      toast.error(String(message));
      return false;
    } finally {
      refreshHealth();
      setSavingKey(false);
    }
  };

  const testConnection = async () => {
    if (geminiKey.trim()) {
      const ok = await saveGeminiKey();
      if (!ok) return;
    }
    setTestingKey(true);
    setKeyMsg(null);
    try {
      const { data } = await api.post("/settings/gemini-key/test", null, { timeout: 20000 });
      onHealthChange?.((h: any) => ({ ...(h || {}), ai: Boolean(data.valid) }));
      if (data.valid) {
        setKeyMsg({ type: "ok", text: data.message || "Gemini connection verified." });
        toast.success("Gemini connection verified.");
      } else {
        setKeyMsg({ type: "error", text: data.message || "Key rejected." });
        toast.error(data.message || "Gemini rejected this key.");
      }
    } catch {
      let backendUp = false;
      try {
        await api.get("/", { timeout: 5000 });
        backendUp = true;
      } catch {
        /* backend unreachable */
      }
      const msg = backendUp
        ? "Gemini could not verify the key. Check the key or retry in a moment."
        : "Backend not reachable. Cannot test the connection.";
      setKeyMsg({ type: "error", text: msg });
      toast.error(msg);
    } finally {
      setTestingKey(false);
    }
  };

  const selectModel = async (modelId: string) => {
    if (!modelId || modelId === currentModel) return;
    setSavingModel(true);
    try {
      const { data } = await api.put("/settings/gemini-model", { model: modelId });
      const chosen = data?.model || modelId;
      setActiveModel(chosen);
      onHealthChange?.((h: any) => (h ? { ...h, ai_model: chosen } : h));
      toast.success(`Switched Gemini model to ${chosen}`);
    } catch {
      toast.error("Could not switch Gemini model");
    } finally {
      setSavingModel(false);
    }
  };

  const removeKey = async () => {
    setRemovingKey(true);
    setKeyMsg(null);
    try {
      await api.delete("/settings/gemini-key");
      setGeminiKey("");
      onHealthChange?.((h: any) => (h ? { ...h, ai: false } : h));
      setKeyMsg({ type: "ok", text: "Key removed. Batua is back in local rules mode." });
      toast.success("Gemini API key removed");
    } catch {
      setKeyMsg({ type: "error", text: "Could not remove the saved key." });
      toast.error("Could not remove the saved key.");
    } finally {
      setRemovingKey(false);
    }
  };

  const replaceKey = () => {
    setGeminiKey("");
    setKeyMsg(null);
    requestAnimationFrame(() => document.getElementById("gemini-key-input")?.focus());
    toast.info("Paste your new Gemini API key above.");
  };

  return (
    <Panel className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-primary">
            <Sparkles className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-tight text-foreground">Gemini API</h3>
            <p className="mt-0.5 font-mono text-xs text-muted-foreground">
              {currentModel}
            </p>
          </div>
        </div>
        <Pill
          tone={aiEnabled ? "emerald" : "neutral"}
          dot={aiEnabled}
          pulse={aiEnabled}
          label={aiEnabled ? "Connected" : "Not configured"}
        />
      </div>

      {/* Inline key entry + actions */}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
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
            className="h-9 rounded-lg bg-background pl-9 pr-10 font-mono text-sm"
          />
          <button
            type="button"
            onClick={() => setShowKey((s) => !s)}
            aria-label={showKey ? "Hide API key" : "Show API key"}
            className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 ease-decel hover:bg-muted hover:text-foreground active:scale-[0.96]"
          >
            {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            onClick={() => void saveGeminiKey()}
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
            onClick={() => void testConnection()}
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
                onClick={replaceKey}
                aria-label="Replace Gemini key"
                title="Replace key"
                className="h-9 w-9 p-0 text-muted-foreground hover:text-foreground active:scale-[0.98]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void removeKey()}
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

      {/* Model picker */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/35 px-3.5 py-2.5">
        <span className="text-xs font-medium text-muted-foreground">Active model</span>
        <div
          role="group"
          aria-label="Gemini model"
          className="inline-flex rounded-lg bg-muted/70 p-0.5"
        >
          {models.map((m) => {
            const active = currentModel === m.id;
            return (
              <button
                key={m.id}
                type="button"
                disabled={savingModel}
                onClick={() => void selectModel(m.id)}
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

      {keyMsg ? (
        <p
          role="status"
          className={cn(
            "mt-3 flex items-center gap-1.5 text-xs",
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
        <p className="mt-3 text-xs text-muted-foreground [text-wrap:pretty]">
          Stored server side in .env. Powers chat replies, voice fallback, and receipt parsing only when enabled.
        </p>
      )}
    </Panel>
  );
}
