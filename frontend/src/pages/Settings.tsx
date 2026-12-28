import React from "react";
import {
  AlertTriangle,
  Trash2,
  Database,
  Download,
  UploadCloud,
  Bot,
  Plus,
  Edit,
  X,
  Check,
  RotateCcw,
  Cpu,
  MemoryStick,
  Gauge,
  Timer,
  Activity,
  Zap,
  FileCode2,
  Github,
  BookOpen,
  Globe,
  Landmark,
  HardDrive,
  Tags,
  Settings2,
  Server,
  HelpCircle,
  Mic,
  Square,
} from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ThemeContext } from "@/App";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { CUSTOM_ACCENT } from "@/lib/themes";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  api,
  getActiveCurrency,
  setActiveCurrency,
  type CurrencyCode,
  type CurrencyConfig,
} from "@/lib/utils-finance";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import UserGuide from "@/components/UserGuide";
import { parseBackupFile } from "@/lib/backupValidation";
import { Pill, Panel, PanelHeader, PanelContent, PanelFooter, MetricRow, metricValue, metricPct, formatUptime, MetricBar, useFade, ActionRow, EndpointRow } from "./settings/primitives";
import { TABS, ENDPOINTS, REPO_URL } from "./settings/constants";
import ShortcutsTab from "./settings/ShortcutsTab";
import AppearanceTab from "./settings/AppearanceTab";
import AssistantTab from "./settings/AssistantTab";
import DataTab from "./settings/DataTab";

/* ────────────────────────────────────────────────────────────────
   Settings — premium, enterprise-grade preferences page.

   Information architecture
   ────────────────────────
   Header  →  segmented tabs  →  tab content  →  (System tab adds a
   full-width security panel + help footer below the three system cards).

   The whole page reuses the app's semantic colour tokens (bg-card,
   border, primary, …) so it stays theme-aware (light/dark + accent),
   while the layered surfaces give it the "elevated card" depth of a
   modern SaaS settings screen.
   ──────────────────────────────────────────────────────────────── */

/* ── Main page ─────────────────────────────────────────────────── */

export default function Settings() {
  const { theme, toggle, accent, setAccent, customColor, setCustomColor } =
    React.useContext(ThemeContext);
  const queryClient = useQueryClient();
  const customActive = accent === CUSTOM_ACCENT;
  const [activeTab, setActiveTab] = React.useState("appearance");
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [confirmText, setConfirmText] = React.useState("");
  const [health, setHealth] = React.useState(null);
  const [lastSync, setLastSync] = React.useState(null);
  const [metrics, setMetrics] = React.useState(null);
  const [chatSessionId] = useLocalStorage("batua-chat-session-id", null);

  // User guide state
  const [userGuideOpen, setUserGuideOpen] = React.useState(false);

  // Currency selection state
  const [currentCurrency, setCurrentCurrency] = React.useState<CurrencyConfig>(() => getActiveCurrency());

  const handleCurrencyChange = (code: CurrencyCode) => {
    setActiveCurrency(code);
    const updated = getActiveCurrency();
    setCurrentCurrency(updated);
    toast.success(`Currency changed to ${updated.label} (${updated.symbol})`);
  };

  // Database storage maintenance
  const [dbHealth, setDbHealth] = React.useState<any>(null);
  const [vacuuming, setVacuuming] = React.useState(false);

  const fetchDbHealth = React.useCallback(async () => {
    try {
      const { data } = await api.get("/settings/db-health");
      setDbHealth(data);
    } catch {
      // ignore
    }
  }, []);

  const handleVacuum = async () => {
    setVacuuming(true);
    try {
      const { data } = await api.post("/settings/db-vacuum");
      toast.success(data?.message || "Database defragmented and vacuumed successfully!");
      await fetchDbHealth();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || "Failed to optimize database");
    } finally {
      setVacuuming(false);
    }
  };

  // API endpoint checks — bump to re-run every check ("Test all APIs").
  const [runNonce, setRunNonce] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    // A single failed poll shouldn't flip the whole page to "not reachable" —
    // only declare the backend down after consecutive failures.
    const failRef = { n: 0 };
    const check = () => {
      api
        .get("/")
        .then((r) => {
          if (!active) return;
          failRef.n = 0;
          setHealth(r.data);
          setLastSync(Date.now());
        })
        .catch(() => {
          if (!active) return;
          failRef.n += 1;
          if (failRef.n >= 2) setHealth({ error: true });
        });
    };
    check();
    // Re-ping every few seconds so the Server status always reflects whether
    // the backend is actually reachable — EXCEPT while the System tab is open,
    // where the 3s metrics poll below already covers connectivity. Pausing here
    // avoids two concurrent pollers hitting the backend at once.
    if (activeTab === "system") return () => { active = false; };
    const id = setInterval(check, 10000);
    return () => {
      active = false;
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // Poll live system metrics while the System tab is open. Uses exponential
  // backoff: on repeated failures the interval doubles (3s → 30s cap) and after
  // 5 consecutive failures it pauses with a visible "reconnecting" state so we
  // don't hammer an unreachable backend. Any success resets the schedule.
  const [metricsState, setMetricsState] = React.useState<"live" | "reconnecting" | "paused">("live");
  const [metricsRetry, setMetricsRetry] = React.useState(0);
  React.useEffect(() => {
    if (activeTab !== "system") return;
    let active = true;
    let timer = null;
    let fails = 0;
    let delay = 3000;

    const schedule = (ms) => {
      if (!active) return;
      timer = setTimeout(load, ms);
    };

    const load = async () => {
      if (!active) return;
      try {
        const { data } = await api.get("/settings/system-metrics");
        if (!active) return;
        setMetrics(data);
        // Keep the header status pill accurate while the root health poller is
        // paused on this tab — never drop existing ai/storage fields if loaded.
        setHealth((h) => (h && !h.error ? h : { app: "Batua", status: "live" }));
        setLastSync(Date.now());
        fails = 0;
        delay = 3000;
        setMetricsState("live");
        schedule(delay);
      } catch {
        if (!active) return;
        fails += 1;
        if (fails >= 2) setHealth({ error: true });
        if (fails >= 5) {
          setMetricsState("paused");
          return; // stop polling; a retry button resumes it
        }
        delay = Math.min(delay * 2, 30000);
        setMetricsState("reconnecting");
        schedule(delay);
      }
    };

    load();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
    // metricsRetry lets a "Retry" button resume a paused poller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, metricsRetry]);

  React.useEffect(() => {
    if (activeTab === "system") {
      fetchDbHealth();
    }
  }, [activeTab, fetchDbHealth]);

  /* ── Data ── */

  const clearAll = async () => {
    try {
      await api.delete("/transactions/", { params: { confirm: "CONFIRM_DELETE_ALL" } });
      setConfirmOpen(false);
      setConfirmText("");
      queryClient.invalidateQueries();
      toast.success("All transactions cleared");
    } catch (e) {
      toast.error(e.response?.data?.detail || "Failed to clear transactions");
    }
  };

  const [chatClearOpen, setChatClearOpen] = React.useState(false);
  const [chatClearing, setChatClearing] = React.useState(false);

  const performClearChatMemory = async () => {
    setChatClearing(true);
    try {
      if (chatSessionId) {
        await api.delete(`/ml/chat/${chatSessionId}`);
        toast.success("Conversation memory cleared");
      } else {
        // No session known — clear every stored session so the action is a
        // real operation, not a silent no-op that pretends to succeed.
        const { data } = await api.delete("/ml/chat");
        const n = Number(data?.deleted) || 0;
        toast.success(n > 0 ? `Cleared ${n} conversation${n === 1 ? "" : "s"}` : "No conversation memory to clear");
      }
      setChatClearOpen(false);
    } catch {
      toast.error("Could not clear conversation memory — backend unreachable.");
    } finally {
      setChatClearing(false);
    }
  };

  /* ── Derived status ── */

  const connected = health && !health.error;
  const storageLabel =
    health?.storage === "json-file"
      ? "Local JSON file"
      : health?.storage === "sqlite"
      ? "SQLite · embedded"
      : health?.storage === "mongodb"
      ? "MongoDB"
      : (health?.storage || "—");

  const storageDetail =
    health?.storage === "json-file"
      ? "Persists between restarts"
      : health?.storage === "sqlite"
      ? "Persists between restarts"
      : health?.storage === "mongodb"
      ? "Remote database"
      : "Checking…";

  const serverHost = (() => {
    const raw = String((import.meta as any).env?.VITE_BACKEND_URL || "").trim();
    if (raw) {
      try {
        return new URL(raw).host;
      } catch {
        return raw.replace(/^https?:\/\//, "").replace(/\/+$/, "");
      }
    }
    return typeof window !== "undefined" ? window.location.host : "—";
  })();

  // Open the in-app, theme-matched API reference (not the stock Swagger UI).
  const navigate = useNavigate();
  const openDocs = () => navigate("/api-docs");

  /* ── Render ── */

  return (
    <div className="page-enter space-y-6">
      {/* ══ Header — title, subtitle + live status pill ══ */}
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary shadow-[inset_0_0_0_1px_hsl(var(--primary)/0.15)]">
            <Settings2 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold tracking-wide uppercase md:text-2xl [text-wrap:balance]">
              Settings
            </h1>
            <p className="mt-0.5 max-w-md text-sm leading-relaxed text-muted-foreground [text-wrap:pretty]">
              Manage preferences, AI integrations, data, and backend services.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {health === null ? (
            <Pill tone="amber" dot pulse label="Checking…" data-testid="settings-health-checking" />
          ) : connected ? (
            <Pill
              tone="emerald"
              dot
              pulse
              label="Connected"
              data-testid="settings-health-ok"
            />
          ) : (
            <Pill tone="rose" dot label="Backend offline" data-testid="settings-health-error" />
          )}
        </div>
      </header>

      {/* ══ Segmented tabs — shared-element pill slides between sections ══ */}
      <div
        role="tablist"
        aria-label="Settings sections"
        className="no-scrollbar inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-border/60 bg-card/60 p-1.5 backdrop-blur-sm"
      >
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              data-testid={tab.testid}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "relative flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {active && (
                <motion.span
                  layoutId="settings-tab-pill"
                  transition={{ type: "spring", stiffness: 380, damping: 30, mass: 0.8 }}
                  className="absolute inset-0 rounded-xl bg-primary/10 shadow-[inset_0_0_0_1px_hsl(var(--primary)/0.15)]"
                />
              )}
              <Icon className="relative h-4 w-4" strokeWidth={active ? 2.2 : 1.8} />
              <span className="relative whitespace-nowrap">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ══ Tab content ══ */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          {...useFade(0)}
          className="space-y-6"
          role="tabpanel"
          tabIndex={0}
        >
          {activeTab === "appearance" && (
            <AppearanceTab
              theme={theme}
              toggle={toggle}
              accent={accent}
              setAccent={setAccent}
              customColor={customColor}
              setCustomColor={setCustomColor}
              customActive={customActive}
              currentCurrency={currentCurrency}
              onCurrencyChange={handleCurrencyChange}
            />
          )}

          {activeTab === "ai" && (
            <AssistantTab
              health={health}
              onHealthChange={setHealth}
              onClearChat={() => setChatClearOpen(true)}
            />
          )}

          {activeTab === "shortcuts" && <ShortcutsTab />}

          {activeTab === "system" && (
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-12">
                {/* ── Backend Connection — system health panel ── */}
                <Panel className="lg:col-span-5">
                  <PanelHeader
                    icon={Server}
                    title="Backend Connection"
                    desc="Server status and live connectivity."
                    right={
                      health === null ? (
                        <Pill tone="amber" dot pulse label="Checking…" />
                      ) : connected ? (
                        <Pill tone="emerald" dot pulse label="Live" />
                      ) : (
                        <Pill tone="rose" dot label="Offline" />
                      )
                    }
                  />
                  <PanelContent className="space-y-1">
                    <MetricRow
                      icon={Database}
                      label="Storage engine"
                      value={storageLabel}
                      pill={connected ? "emerald" : "neutral"}
                      pillDot
                      pillPulse={connected}
                    />
                    <MetricRow
                      icon={HardDrive}
                      label="Database"
                      value={storageDetail}
                      pill={connected ? "blue" : "neutral"}
                      pillDot
                    />
                    <MetricRow
                      icon={Bot}
                      label="Gemini AI"
                      value={health ? (health.ai ? "Enabled" : "Rule-based") : "…"}
                      pill={health?.ai ? "violet" : connected ? "neutral" : "neutral"}
                      pillDot
                    />
                    <MetricRow icon={Timer} label="Server uptime" value={formatUptime(metrics?.uptime_seconds)} />
                    <MetricRow icon={FileCode2} label="Version" value={`${health?.app || "Batua"} v1.0.0`} />
                    <MetricRow icon={Globe} label="Server host" value={serverHost} />

                    {/* Live system metrics — real host + backend usage. */}
                    <div className="mt-5 rounded-xl bg-muted/40 px-3 py-3 ring-1 ring-inset ring-border/40">
                      <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        <Activity className="h-3.5 w-3.5" /> System metrics
                        {metricsState !== "paused" && metrics && (
                          <span className="ml-auto inline-flex items-center gap-1 normal-case tracking-normal text-muted-foreground/70">
                            <span
                              className={cn(
                                "h-1.5 w-1.5 rounded-full",
                                metricsState === "live"
                                  ? "animate-pulse bg-emerald-500"
                                  : "animate-pulse bg-amber-500"
                              )}
                            />{" "}
                            {metricsState === "live" ? "live" : "reconnecting"}
                          </span>
                        )}
                        {metricsState === "paused" && (
                          <button
                            type="button"
                            onClick={() => setMetricsRetry((n) => n + 1)}
                            className="ml-auto inline-flex cursor-pointer items-center gap-1 normal-case tracking-normal text-rose-500 hover:text-rose-400"
                          >
                            <RotateCcw className="h-3 w-3" /> retry
                          </button>
                        )}
                      </div>
                      <div className="space-y-2.5">
                        <MetricBar
                          icon={Cpu}
                          label="CPU"
                          value={metricValue(metrics, "cpu", "%")}
                          pct={metricPct(metrics?.cpu)}
                        />
                        <MetricBar
                          icon={MemoryStick}
                          label="Memory"
                          value={metricValue(metrics, "memory", "%")}
                          pct={metricPct(metrics?.memory)}
                        />
                        <MetricBar
                          icon={Gauge}
                          label="Latency"
                          value={metricValue(metrics, "latency_ms", " ms")}
                          pct={metricPct(metrics?.latency_ms, 50)}
                          tone="blue"
                        />
                      </div>
                    </div>
                  </PanelContent>
                </Panel>

                {/* ── API Endpoints — enterprise API management ── */}
                <Panel className="lg:col-span-7">
                  <PanelHeader
                    icon={FileCode2}
                    title="API Endpoints"
                    desc="Each route is pinged to confirm the backend answers."
                    right={
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {ENDPOINTS.length} routes
                      </span>
                    }
                  />
                  <PanelContent className="pt-0">
                    <div className="divide-y divide-border/50 rounded-xl ring-1 ring-inset ring-border/40">
                      {ENDPOINTS.map((e) => (
                        <EndpointRow key={`${e.path}-${e.method}`} {...e} runNonce={runNonce} />
                      ))}
                    </div>
                  </PanelContent>
                  <PanelFooter className="justify-between">
                    <p className="hidden text-xs text-muted-foreground sm:block">
                      Auto-checks every route against the running backend.
                    </p>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" onClick={openDocs}>
                        <BookOpen className="h-4 w-4" /> API docs
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setRunNonce((n) => n + 1)}
                        data-testid="settings-test-apis"
                      >
                        <Zap className="h-4 w-4" /> Test all APIs
                      </Button>
                    </div>
                  </PanelFooter>
                </Panel>
              </div>

              {/* ── Database Storage & Maintenance ── */}
              <Panel>
                <PanelHeader
                  icon={HardDrive}
                  title="Database Storage & Engine"
                  desc="SQLite WAL journaling status, page defragmentation, and integrity verification."
                  right={
                    dbHealth ? (
                      <Pill
                        tone={dbHealth.integrity === "ok" ? "emerald" : "rose"}
                        dot
                        label={dbHealth.integrity === "ok" ? "Integrity OK" : "Needs Repair"}
                      />
                    ) : null
                  }
                />
                <PanelContent className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-border/50 bg-muted/20 p-3.5">
                      <div className="text-xs text-muted-foreground">Storage Engine</div>
                      <div className="mt-1 text-sm font-semibold uppercase">{dbHealth?.storage || storageLabel}</div>
                    </div>
                    <div className="rounded-xl border border-border/50 bg-muted/20 p-3.5">
                      <div className="text-xs text-muted-foreground">Journal Mode</div>
                      <div className="mt-1 text-sm font-semibold">{dbHealth?.journal_mode || "WAL (Write-Ahead)"}</div>
                    </div>
                    <div className="rounded-xl border border-border/50 bg-muted/20 p-3.5">
                      <div className="text-xs text-muted-foreground">Database Disk Size</div>
                      <div className="mt-1 text-sm font-semibold">{dbHealth?.file_size_formatted || "—"}</div>
                    </div>
                    <div className="rounded-xl border border-border/50 bg-muted/20 p-3.5">
                      <div className="text-xs text-muted-foreground">Page Count</div>
                      <div className="mt-1 text-sm font-semibold">{dbHealth?.page_count ?? "—"} pages</div>
                    </div>
                  </div>

                  <ActionRow
                    icon={Zap}
                    title="Optimize Database (VACUUM)"
                    desc="Rebuilds database file, reclaims unallocated pages, defragments tables, and updates internal query planner statistics."
                    buttonLabel={vacuuming ? "Optimizing…" : "Optimize DB"}
                    buttonTestid="vacuum-db-btn"
                    onAction={handleVacuum}
                    buttonDisabled={vacuuming}
                  />
                </PanelContent>
              </Panel>
            </div>
          )}

          {activeTab === "data" && (
            <DataTab
              onOpenGuide={() => setUserGuideOpen(true)}
              onClearAll={() => setConfirmOpen(true)}
            />
          )}
        </motion.div>
      </AnimatePresence>

      {/* ══ Dialogs ══ */}
      <Dialog open={confirmOpen} onOpenChange={(o) => { setConfirmOpen(o); if (!o) setConfirmText(""); }}>
        <DialogContent onClose={() => { setConfirmOpen(false); setConfirmText(""); }}>
          <DialogHeader>
            <DialogTitle>Are you absolutely sure?</DialogTitle>
            <DialogDescription>
              This will permanently delete all your transactions. This action cannot be undone.
              Type <strong>DELETE</strong> below to confirm.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder='Type "DELETE" to confirm'
            data-testid="confirm-clear-input"
            autoFocus
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => { setConfirmOpen(false); setConfirmText(""); }}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={clearAll}
              disabled={confirmText.trim().toUpperCase() !== "DELETE"}
              data-testid="confirm-clear-btn"
            >
              Yes, delete everything
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={chatClearOpen}
        onOpenChange={setChatClearOpen}
        title="Clear conversation memory?"
        description="This resets the finance assistant's chat history and follow-up context. Your transactions are not affected."
        confirmLabel="Clear chat"
        busy={chatClearing}
        onConfirm={performClearChatMemory}
        testId="clear-chat-dialog"
      />

      <UserGuide open={userGuideOpen} onClose={() => setUserGuideOpen(false)} />
    </div>
  );
}
