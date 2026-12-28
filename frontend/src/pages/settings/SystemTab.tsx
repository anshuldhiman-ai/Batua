import React from "react";
import {
  Activity,
  BookOpen,
  Bot,
  Cpu,
  Database,
  FileCode2,
  Gauge,
  Globe,
  HardDrive,
  MemoryStick,
  RotateCcw,
  Server,
  Timer,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/utils-finance";
import { cn } from "@/lib/utils";
import { ENDPOINTS } from "./constants";
import {
  ActionRow,
  EndpointRow,
  MetricBar,
  MetricRow,
  Panel,
  PanelContent,
  PanelFooter,
  PanelHeader,
  Pill,
  formatUptime,
  metricPct,
  metricValue,
} from "./primitives";

export default function SystemTab({
  health,
  onHealthChange,
  onOpenDocs,
}: {
  health: any;
  onHealthChange: (updater: (prev: any) => any) => void;
  onOpenDocs: () => void;
}) {
  const [metrics, setMetrics] = React.useState<any>(null);
  const [metricsState, setMetricsState] = React.useState<"live" | "reconnecting" | "paused">("live");
  const [metricsRetry, setMetricsRetry] = React.useState(0);
  const [dbHealth, setDbHealth] = React.useState<any>(null);
  const [vacuuming, setVacuuming] = React.useState(false);
  const [runNonce, setRunNonce] = React.useState(0);

  const fetchDbHealth = React.useCallback(async () => {
    try {
      const { data } = await api.get("/settings/db-health");
      setDbHealth(data);
    } catch {
      /* non-fatal */
    }
  }, []);

  React.useEffect(() => {
    void fetchDbHealth();
  }, [fetchDbHealth]);

  React.useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let fails = 0;
    let delay = 3000;

    const schedule = (ms: number) => {
      if (!active) return;
      timer = setTimeout(load, ms);
    };

    const load = async () => {
      if (!active) return;
      try {
        const { data } = await api.get("/settings/system-metrics");
        if (!active) return;
        setMetrics(data);
        onHealthChange((h: any) => (h && !h.error ? h : { ...(h || {}), app: "Batua", status: "live" }));
        fails = 0;
        delay = 3000;
        setMetricsState("live");
        schedule(delay);
      } catch {
        if (!active) return;
        fails += 1;
        if (fails >= 2) onHealthChange(() => ({ error: true }));
        if (fails >= 5) {
          setMetricsState("paused");
          return;
        }
        delay = Math.min(delay * 2, 30000);
        setMetricsState("reconnecting");
        schedule(delay);
      }
    };

    void load();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metricsRetry]);

  const handleVacuum = async () => {
    setVacuuming(true);
    try {
      const { data } = await api.post("/settings/db-vacuum");
      toast.success(data?.message || "Database defragmented and vacuumed successfully.");
      await fetchDbHealth();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || "Failed to optimize database");
    } finally {
      setVacuuming(false);
    }
  };

  const connected = health && !health.error;
  const storageLabel =
    health?.storage === "json-file"
      ? "Local JSON file"
      : health?.storage === "sqlite"
      ? "SQLite · embedded"
      : health?.storage === "mongodb"
      ? "MongoDB"
      : health?.storage || "—";

  const storageDetail =
    health?.storage === "json-file" || health?.storage === "sqlite"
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

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-12">
        <Panel className="lg:col-span-5">
          <PanelHeader
            icon={Server}
            title="Backend Connection"
            desc="Server status and live host metrics."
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
              pill={health?.ai ? "violet" : "neutral"}
              pillDot
            />
            <MetricRow icon={Timer} label="Server uptime" value={formatUptime(metrics?.uptime_seconds)} />
            <MetricRow icon={FileCode2} label="Version" value={`${health?.app || "Batua"} v1.0.0`} />
            <MetricRow icon={Globe} label="Server host" value={serverHost} />

            <div className="mt-5 rounded-xl bg-muted/35 px-3.5 py-3">
              <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Activity className="h-3.5 w-3.5" aria-hidden="true" /> System metrics
                {metricsState !== "paused" && metrics && (
                  <span className="ml-auto inline-flex items-center gap-1 normal-case tracking-normal text-muted-foreground/70">
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full animate-pulse",
                        metricsState === "live" ? "bg-emerald-500" : "bg-amber-500"
                      )}
                      aria-hidden="true"
                    />
                    {metricsState === "live" ? "live" : "reconnecting"}
                  </span>
                )}
                {metricsState === "paused" && (
                  <button
                    type="button"
                    onClick={() => setMetricsRetry((n) => n + 1)}
                    className="ml-auto inline-flex cursor-pointer items-center gap-1 normal-case tracking-normal text-rose-500 hover:text-rose-400"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" /> retry
                  </button>
                )}
              </div>
              <div className="space-y-2.5">
                <MetricBar icon={Cpu} label="CPU" value={metricValue(metrics, "cpu", "%")} pct={metricPct(metrics?.cpu)} />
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
            <div className="divide-y divide-border/50 rounded-xl bg-muted/20">
              {ENDPOINTS.map((e) => (
                <EndpointRow key={`${e.path}-${e.method}`} {...e} runNonce={runNonce} />
              ))}
            </div>
          </PanelContent>
          <PanelFooter className="justify-between">
            <p className="hidden text-xs text-muted-foreground sm:block">
              Auto checks every route against the active backend.
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={onOpenDocs} className="h-9 gap-1.5 active:scale-[0.98]">
                <BookOpen className="h-4 w-4" aria-hidden="true" /> API docs
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRunNonce((n) => n + 1)}
                data-testid="settings-test-apis"
                className="h-9 gap-1.5 active:scale-[0.98]"
              >
                <Zap className="h-4 w-4" aria-hidden="true" /> Test all APIs
              </Button>
            </div>
          </PanelFooter>
        </Panel>
      </div>

      <Panel>
        <PanelHeader
          icon={HardDrive}
          title="Database Storage & Maintenance"
          desc="SQLite WAL journaling status, disk footprint, and integrity check."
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
            <div className="rounded-xl bg-muted/35 p-3.5">
              <div className="text-xs text-muted-foreground">Storage Engine</div>
              <div className="mt-1 text-sm font-semibold uppercase">{dbHealth?.storage || storageLabel}</div>
            </div>
            <div className="rounded-xl bg-muted/35 p-3.5">
              <div className="text-xs text-muted-foreground">Journal Mode</div>
              <div className="mt-1 text-sm font-semibold">{dbHealth?.journal_mode || "WAL"}</div>
            </div>
            <div className="rounded-xl bg-muted/35 p-3.5">
              <div className="text-xs text-muted-foreground">Disk Size</div>
              <div className="mt-1 text-sm font-semibold tabular-nums">{dbHealth?.file_size_formatted || "—"}</div>
            </div>
            <div className="rounded-xl bg-muted/35 p-3.5">
              <div className="text-xs text-muted-foreground">Page Count</div>
              <div className="mt-1 text-sm font-semibold tabular-nums">{dbHealth?.page_count ?? "—"} pages</div>
            </div>
          </div>

          <ActionRow
            icon={Zap}
            title="Optimize Database (VACUUM)"
            desc="Reclaims unused pages and updates query planner statistics."
            buttonLabel={vacuuming ? "Optimizing…" : "Optimize DB"}
            buttonTestid="vacuum-db-btn"
            onAction={() => void handleVacuum()}
            buttonDisabled={vacuuming}
          />
        </PanelContent>
      </Panel>
    </div>
  );
}
