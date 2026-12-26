import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Brain,
  Calendar,
  Lightbulb,
  AlertCircle,
  ChevronRight,
  Coins,
  Activity,
  RefreshCw,
  ShieldAlert,
  BarChart3,
  Repeat,
  ArrowUpRight,
  ArrowDownRight,
  Layers,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  AreaChart,
  Area,
  Cell,
} from "recharts";

import PageHeader from "@/components/PageHeader";
import QAChatWidget from "@/components/QAChatWidget";
import KPICard from "@/components/KPICard";
import { ChartTooltip, CHART_AXIS, CHART_GRID } from "@/components/Charts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { api, formatINR, formatMonth, formatDate, categoryColor } from "@/lib/utils-finance";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";

// Persist fetched analytics across page switches within a short TTL.
const globalCache: {
  patterns: any;
  forecast: any;
  recs: any;
  anomalies: any;
  loaded: boolean;
  updatedAt: number;
} = {
  patterns: null,
  forecast: null,
  recs: null,
  anomalies: null,
  loaded: false,
  updatedAt: 0,
};

const ML_CACHE_TTL_MS = 5 * 60 * 1000;
const CHART_HEIGHT = 240;

const FORECAST_METHOD_LABEL: Record<string, string> = {
  linear_trend: "Linear trend",
  robust_trend: "Robust trend (median slope)",
  damped_holt: "Damped trend (Holt)",
  seasonal_naive: "Seasonal (same month last year)",
  median_level: "Typical month (median)",
  moving_average: "3 month average",
  combined: "Income and spending models",
  average: "Average of available months",
};

const ANOMALY_TYPE_LABEL: Record<string, string> = {
  outlier_txn: "Unusual transaction",
  category_spike: "Category spike",
  new_category: "New category",
};

const WEEKDAY_SHORT: Record<string, string> = {
  Monday: "Mon",
  Tuesday: "Tue",
  Wednesday: "Wed",
  Thursday: "Thu",
  Friday: "Fri",
  Saturday: "Sat",
  Sunday: "Sun",
};

function hasMeaningfulData(value: any): boolean {
  return Boolean(value && !value.empty && Object.keys(value).length > 0);
}

function SectionHeading({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div className="flex items-center gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <h2 className="font-display text-sm font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          {subtitle ? (
            <p className="text-xs text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function EmptyPanel({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center justify-center px-6 py-12 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Brain className="h-6 w-6" aria-hidden="true" />
        </div>
        <h3 className="mt-4 text-base font-semibold text-foreground">{title}</h3>
        <p className="mt-2 max-w-md text-sm text-muted-foreground [text-wrap:pretty]">
          {description}
        </p>
        {action ? <div className="mt-4">{action}</div> : null}
      </CardContent>
    </Card>
  );
}

export default function MLInsights() {
  const queryClient = useQueryClient();

  const [patterns, setPatterns] = useState(globalCache.patterns);
  const [forecast, setForecast] = useState(globalCache.forecast);
  const [recs, setRecs] = useState(globalCache.recs);
  const [anomalies, setAnomalies] = useState(globalCache.anomalies);
  const [loading, setLoading] = useState(!globalCache.loaded);
  const [error, setError] = useState<string | null>(null);
  const [endpointErrors, setEndpointErrors] = useState<string[]>([]);

  const loadData = useCallback(async (force = false) => {
    if (!force && globalCache.loaded && Date.now() - globalCache.updatedAt < ML_CACHE_TTL_MS) {
      return;
    }

    setLoading(true);
    setError(null);
    setEndpointErrors([]);
    try {
      const [patternsRes, forecastRes, recsRes, anomaliesRes] = await Promise.allSettled([
        api.get("/ml/spending-patterns"),
        api.get("/ml/cash-flow-forecast"),
        api.get("/ml/recommendations"),
        api.get("/ml/anomalies"),
      ]);

      const warnings: string[] = [];

      if (patternsRes.status === "fulfilled") {
        setPatterns(patternsRes.value.data);
        globalCache.patterns = patternsRes.value.data;
      } else {
        setPatterns(null);
        globalCache.patterns = null;
        warnings.push("spending patterns");
      }

      if (forecastRes.status === "fulfilled") {
        setForecast(forecastRes.value.data);
        globalCache.forecast = forecastRes.value.data;
      } else {
        setForecast(null);
        globalCache.forecast = null;
        warnings.push("cash flow forecast");
      }

      if (recsRes.status === "fulfilled") {
        setRecs(recsRes.value.data);
        globalCache.recs = recsRes.value.data;
      } else {
        setRecs(null);
        globalCache.recs = null;
        warnings.push("savings recommendations");
      }

      if (anomaliesRes.status === "fulfilled") {
        setAnomalies(anomaliesRes.value.data);
        globalCache.anomalies = anomaliesRes.value.data;
      } else {
        setAnomalies(null);
        globalCache.anomalies = null;
        warnings.push("unusual activity");
      }

      setEndpointErrors(warnings);

      const anyOk =
        patternsRes.status === "fulfilled" ||
        forecastRes.status === "fulfilled" ||
        recsRes.status === "fulfilled" ||
        anomaliesRes.status === "fulfilled";
      globalCache.loaded = anyOk;
      globalCache.updatedAt = Date.now();

      if (!anyOk) {
        setError("Could not reach analytics services. Ensure the backend server is running and retry.");
      }
    } catch {
      setError("Could not reach analytics services. Ensure the backend server is running and retry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const onCacheEvent = (event: any) => {
      const key = event?.query?.queryKey?.[0];
      if (key === "transactions" || key === "dashboard_metrics" || key === "category_breakdown") {
        globalCache.loaded = false;
        globalCache.updatedAt = 0;
      }
    };
    return queryClient.getQueryCache().subscribe(onCacheEvent);
  }, [queryClient]);

  const monthly = patterns?.monthly_patterns;
  const weekday = patterns?.weekday_patterns;
  const clusters = patterns?.spending_clusters;
  const seasonal = patterns?.seasonal_patterns;
  const commitments = patterns?.recurring_commitments;
  const fixedSplit = patterns?.fixed_vs_discretionary;

  const patternsReady = hasMeaningfulData(patterns);
  const forecastReady = hasMeaningfulData(forecast);
  const recsReady = hasMeaningfulData(recs);
  const anomalyItems = useMemo(() => anomalies?.anomalies || [], [anomalies]);
  const anomaliesReady = anomalyItems.length > 0;

  const recommendationList = recs?.recommendations || [];
  const savingsMonthly = recs?.total_potential_monthly_savings || 0;
  const monthsOnRecord = monthly?.monthly_spending?.length || 0;

  const nextForecast = forecast?.forecast?.[0];
  const nextForecastLabel = nextForecast ? formatMonth(nextForecast.month) : "Not available";
  const confidenceLabel = forecast?.confidence
    ? forecast.confidence.charAt(0).toUpperCase() + forecast.confidence.slice(1)
    : "Low";
  const trendLabel = monthly?.trend
    ? monthly.trend.charAt(0).toUpperCase() + monthly.trend.slice(1)
    : "No trend";

  const forecastChartData = useMemo(
    () =>
      (forecast?.forecast || []).map((f: any) => ({
        ...f,
        bandBase: f.lower,
        bandWidth: Math.max(0, (f.upper || 0) - (f.lower || 0)),
      })),
    [forecast]
  );

  const monthlyChartData = useMemo(
    () =>
      (monthly?.monthly_spending || []).slice(-12).map((m: any) => ({
        month: m.month_str,
        spending: Math.round(Number(m.sum) || 0),
        mom: Number(m.mom_growth) || 0,
        count: Number(m.count) || 0,
      })),
    [monthly]
  );

  const weekdayChartData = useMemo(() => {
    const order = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const raw = weekday?.weekday_spending || {};
    return order.map((day) => ({
      day: WEEKDAY_SHORT[day],
      fullDay: day,
      spending: Math.round(Number(raw[day]) || 0),
    }));
  }, [weekday]);

  const weekendDays = weekday?.weekend_vs_weekday;
  const weekendTotal =
    weekendDays?.total || (weekendDays?.weekend || 0) + (weekendDays?.weekday || 0);
  const weekendPercent =
    weekendTotal > 0 ? Math.round(((weekendDays?.weekend || 0) / weekendTotal) * 100) : 0;
  const fixedPct = fixedSplit ? Math.round((fixedSplit.fixed_share || 0) * 100) : 0;
  const recurringCategories = commitments?.categories || [];
  const recurringSubs = commitments?.subscriptions || [];
  const hasCommitments = recurringCategories.length > 0 || recurringSubs.length > 0;

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <Skeleton className="h-8 w-56" />
            <Skeleton className="mt-2 h-4 w-80" />
          </div>
          <Skeleton className="h-10 w-24 rounded-lg" />
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-72 w-full rounded-xl" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Skeleton className="h-64 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page-enter space-y-6">
        <PageHeader
          title="ML Insights"
          subtitle="Spending patterns, forecasts, and anomaly checks computed from your transactions"
        />
        <Card className="border-destructive/30">
          <CardContent className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
              <AlertCircle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-foreground">Insights unavailable</h2>
            <p className="mt-2 max-w-md text-sm text-muted-foreground [text-wrap:pretty]">{error}</p>
            <Button onClick={() => loadData(true)} className="mt-4 gap-2 active:scale-[0.98]">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const anyData = patternsReady || forecastReady || recsReady || anomaliesReady;

  return (
    <div className="page-enter space-y-6 pb-12">
      <PageHeader
        title="ML Insights"
        subtitle="Spending patterns, cash flow projections, and unusual activity computed from your ledger"
        actions={
          <>
            <Badge variant="secondary" className="hidden items-center gap-1.5 px-2.5 py-1 text-xs sm:inline-flex">
              <Brain className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              On device analytics
            </Badge>
            <Button
              variant="outline"
              onClick={() => loadData(true)}
              disabled={loading}
              data-testid="ml-refresh-btn"
              className="gap-2 active:scale-[0.98]"
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} aria-hidden="true" />
              Refresh
            </Button>
          </>
        }
      />

      {endpointErrors.length > 0 && anyData && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="[text-wrap:pretty]">
            Some sections could not load right now: {endpointErrors.join(", ")}. Try refreshing.
          </span>
        </div>
      )}

      {!anyData ? (
        <EmptyPanel
          title="Not enough data for insights yet"
          description="Add transactions or import a bank statement. Batua will compute spending trends, recurring bills, forecasts, and savings tips directly from your history."
          action={
            <Link to="/transactions" className={cn(buttonVariants(), "gap-2")}>
              Add transactions
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          }
        />
      ) : (
        <>
          {/* Summary KPIs */}
          <section aria-label="Key figures" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KPICard
              label="Monthly spending"
              value={
                monthly?.avg_monthly_spending != null
                  ? formatINR(monthly.avg_monthly_spending, { compact: true })
                  : "—"
              }
              note={monthsOnRecord ? `${monthsOnRecord} month${monthsOnRecord === 1 ? "" : "s"} tracked` : "Add expenses"}
              icon={Coins}
              accent="sky"
            />
            <KPICard
              label="Spending trend"
              value={trendLabel}
              note={patternsReady ? "Across tracked months" : "Needs more history"}
              icon={Activity}
              accent={monthly?.trend === "increasing" ? "rose" : "emerald"}
            />
            <KPICard
              label="Next month net"
              value={
                nextForecast
                  ? formatINR(nextForecast.predicted_cashflow, { compact: true })
                  : "—"
              }
              note={nextForecast ? nextForecastLabel : "Needs more history"}
              icon={Calendar}
              accent="primary"
            />
            <KPICard
              label="Savings potential"
              value={savingsMonthly > 0 ? `${formatINR(savingsMonthly, { compact: true })}/mo` : "—"}
              note={
                recommendationList.length
                  ? `${recommendationList.length} action${recommendationList.length === 1 ? "" : "s"} found`
                  : "Add expenses"
              }
              icon={Lightbulb}
              accent="emerald"
            />
          </section>

          {/* Cash flow forecast */}
          {forecastReady && (
            <section className="space-y-3">
              <SectionHeading
                icon={Calendar}
                title="Cash flow forecast"
                subtitle="Walk forward model selected from your own monthly history"
              />
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <Card className="lg:col-span-8">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">
                      Projected net cash flow
                    </CardTitle>
                    <span className="text-xs text-muted-foreground">80% range</span>
                  </CardHeader>
                  <CardContent>
                    {forecastChartData.length ? (
                      <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
                        <AreaChart
                          data={forecastChartData}
                          margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} vertical={false} />
                          <XAxis
                            dataKey="month"
                            stroke={CHART_AXIS}
                            fontSize={12}
                            tickLine={false}
                            tickFormatter={formatMonth}
                          />
                          <YAxis
                            stroke={CHART_AXIS}
                            fontSize={12}
                            tickLine={false}
                            axisLine={false}
                            tickFormatter={(v) => formatINR(v, { compact: true })}
                          />
                          <Tooltip content={<ChartTooltip labelFormatter={formatMonth} />} />
                          <Area
                            type="monotone"
                            dataKey="bandBase"
                            stackId="band"
                            stroke="none"
                            fill="transparent"
                            legendType="none"
                            tooltipType="none"
                            isAnimationActive={false}
                          />
                          <Area
                            type="monotone"
                            dataKey="bandWidth"
                            stackId="band"
                            stroke="none"
                            fill="hsl(var(--primary))"
                            fillOpacity={0.14}
                            legendType="none"
                            tooltipType="none"
                            isAnimationActive={false}
                          />
                          <Area
                            type="monotone"
                            dataKey="predicted_cashflow"
                            name="Projected net"
                            stroke="hsl(var(--primary))"
                            strokeWidth={2}
                            fill="hsl(var(--primary))"
                            fillOpacity={0.08}
                            isAnimationActive={false}
                            activeDot={{
                              r: 5,
                              strokeWidth: 2,
                              stroke: "hsl(var(--primary))",
                              fill: "hsl(var(--background))",
                            }}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="flex h-56 items-center justify-center text-sm text-muted-foreground">
                        Forecast requires at least two months of data.
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card className="lg:col-span-4">
                  <CardContent className="flex h-full flex-col justify-between gap-4 p-5">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">
                        {nextForecastLabel}
                      </p>
                      <p className="kpi-number mt-1 text-2xl font-semibold tabular-nums text-foreground">
                        {formatINR(nextForecast?.predicted_cashflow || 0)}
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <Badge
                          variant={
                            forecast?.confidence === "high"
                              ? "success"
                              : forecast?.confidence === "medium"
                                ? "warning"
                                : "secondary"
                          }
                        >
                          {confidenceLabel} confidence
                        </Badge>
                      </div>
                    </div>

                    <div className="space-y-2 rounded-lg bg-muted/35 p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">3 month total</span>
                        <span className="font-semibold tabular-nums text-foreground">
                          {formatINR(forecast?.three_month_total || 0)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Model</span>
                        <span className="text-right font-medium text-foreground">
                          {FORECAST_METHOD_LABEL[forecast?.method ?? ""] || "Standard"}
                        </span>
                      </div>
                      {forecast?.backtest && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-muted-foreground">Beats 3 mo avg</span>
                          <span className="font-semibold text-foreground">
                            {forecast.backtest.beats_baseline ? "Yes" : "No"}
                          </span>
                        </div>
                      )}
                    </div>

                    {forecastChartData.length > 0 && (
                      <div className="space-y-1.5 text-xs">
                        {forecastChartData.map((row: any) => (
                          <div
                            key={row.month}
                            className="flex items-center justify-between rounded-lg bg-muted/25 px-3 py-2"
                          >
                            <span className="font-medium text-foreground">
                              {formatMonth(row.month)}
                            </span>
                            <span className="font-mono font-semibold tabular-nums text-foreground">
                              {formatINR(row.predicted_cashflow, { compact: true })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </section>
          )}

          {/* Monthly & weekday spending */}
          {patternsReady && (monthlyChartData.length > 0 || weekdayChartData.length > 0) && (
            <section className="space-y-3">
              <SectionHeading
                icon={BarChart3}
                title="Spending rhythm"
                subtitle="How expenses move across months and days of the week"
              />
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {monthlyChartData.length > 0 && (
                  <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        Monthly expenses
                      </CardTitle>
                      {seasonal?.peak_spending_month && (
                        <span className="text-xs text-muted-foreground">
                          Peak: {seasonal.peak_spending_month}
                        </span>
                      )}
                    </CardHeader>
                    <CardContent>
                      <ResponsiveContainer width="100%" height={220}>
                        <BarChart
                          data={monthlyChartData}
                          margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} vertical={false} />
                          <XAxis
                            dataKey="month"
                            stroke={CHART_AXIS}
                            fontSize={12}
                            tickLine={false}
                            tickFormatter={formatMonth}
                          />
                          <YAxis
                            stroke={CHART_AXIS}
                            fontSize={12}
                            tickLine={false}
                            axisLine={false}
                            tickFormatter={(v) => formatINR(v, { compact: true })}
                          />
                          <Tooltip content={<ChartTooltip labelFormatter={formatMonth} />} />
                          <Bar
                            dataKey="spending"
                            name="Spending"
                            fill="hsl(var(--primary))"
                            radius={[6, 6, 0, 0]}
                            isAnimationActive={false}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                      {seasonal?.peak_spending_month && seasonal?.lowest_spending_month && (
                        <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                          <div className="rounded-lg bg-muted/35 p-3">
                            <span className="flex items-center gap-1 text-muted-foreground">
                              <ArrowUpRight className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />
                              Highest month
                            </span>
                            <p className="mt-1 font-semibold text-foreground">
                              {seasonal.peak_spending_month}
                            </p>
                            <p className="font-mono tabular-nums text-muted-foreground">
                              {formatINR(seasonal.peak_spending_amount || 0)}
                            </p>
                          </div>
                          <div className="rounded-lg bg-muted/35 p-3">
                            <span className="flex items-center gap-1 text-muted-foreground">
                              <ArrowDownRight className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                              Lowest month
                            </span>
                            <p className="mt-1 font-semibold text-foreground">
                              {seasonal.lowest_spending_month}
                            </p>
                            <p className="font-mono tabular-nums text-muted-foreground">
                              {formatINR(seasonal.lowest_spending_amount || 0)}
                            </p>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}

                {weekdayChartData.length > 0 && (
                  <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        By day of week
                      </CardTitle>
                      {weekday?.highest_spending_day && (
                        <span className="text-xs text-muted-foreground">
                          Top day: {weekday.highest_spending_day}
                        </span>
                      )}
                    </CardHeader>
                    <CardContent>
                      <ResponsiveContainer width="100%" height={220}>
                        <BarChart
                          data={weekdayChartData}
                          margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} vertical={false} />
                          <XAxis dataKey="day" stroke={CHART_AXIS} fontSize={12} tickLine={false} />
                          <YAxis
                            stroke={CHART_AXIS}
                            fontSize={12}
                            tickLine={false}
                            axisLine={false}
                            tickFormatter={(v) => formatINR(v, { compact: true })}
                          />
                          <Tooltip content={<ChartTooltip />} />
                          <Bar dataKey="spending" name="Spending" radius={[6, 6, 0, 0]} isAnimationActive={false}>
                            {weekdayChartData.map((entry) => (
                              <Cell
                                key={entry.fullDay}
                                fill={
                                  entry.fullDay === weekday?.highest_spending_day
                                    ? "hsl(var(--chart-expense))"
                                    : "hsl(var(--primary))"
                                }
                                fillOpacity={entry.fullDay === weekday?.highest_spending_day ? 0.9 : 0.65}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>

                      {weekendDays && (
                        <div className="mt-3 rounded-lg bg-muted/35 p-3">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground">Weekend share</span>
                            <span className="font-semibold tabular-nums text-foreground">
                              {weekendPercent}%
                            </span>
                          </div>
                          <Progress value={weekendPercent} className="mt-2 h-2" />
                          <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                            <span className="tabular-nums">
                              Weekdays: {formatINR(weekendDays.weekday || 0, { compact: true })}
                            </span>
                            <span className="tabular-nums">
                              Weekends: {formatINR(weekendDays.weekend || 0, { compact: true })}
                            </span>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}
              </div>
            </section>
          )}

          {/* Fixed commitments & category clusters */}
          {patternsReady && (fixedSplit || clusters?.clusters?.length > 0) && (
            <section className="space-y-3">
              <SectionHeading
                icon={Layers}
                title="Commitments and category tiers"
                subtitle="Separates recurring bills from flexible spend and groups similar categories"
              />
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {fixedSplit && (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                        <Repeat className="h-4 w-4 text-primary" aria-hidden="true" />
                        Fixed vs flexible spending
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="grid grid-cols-3 gap-3 text-xs">
                        <div className="rounded-lg bg-muted/35 p-3">
                          <p className="text-muted-foreground">Fixed</p>
                          <p className="kpi-number mt-1 text-sm font-semibold tabular-nums text-foreground">
                            {formatINR(fixedSplit.fixed_monthly || 0, { compact: true })}
                          </p>
                        </div>
                        <div className="rounded-lg bg-muted/35 p-3">
                          <p className="text-muted-foreground">Flexible</p>
                          <p className="kpi-number mt-1 text-sm font-semibold tabular-nums text-foreground">
                            {formatINR(fixedSplit.discretionary_monthly || 0, { compact: true })}
                          </p>
                        </div>
                        <div className="rounded-lg bg-muted/35 p-3">
                          <p className="text-muted-foreground">Fixed share</p>
                          <p className="kpi-number mt-1 text-sm font-semibold tabular-nums text-foreground">
                            {fixedPct}%
                          </p>
                        </div>
                      </div>
                      <Progress value={fixedPct} className="h-2" />

                      {hasCommitments ? (
                        <div className="space-y-1.5">
                          <p className="text-xs font-medium text-muted-foreground">
                            Detected recurring items
                          </p>
                          {recurringCategories.slice(0, 4).map((c: any) => (
                            <div
                              key={c.category}
                              className="flex items-center justify-between rounded-lg bg-muted/25 px-3 py-2 text-xs"
                            >
                              <span className="inline-flex items-center gap-2 font-medium text-foreground">
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{ backgroundColor: categoryColor(c.category) }}
                                  aria-hidden="true"
                                />
                                {c.category}
                              </span>
                              <span className="font-mono tabular-nums text-muted-foreground">
                                {formatINR(c.monthly_amount)}/mo
                              </span>
                            </div>
                          ))}
                          {recurringSubs.slice(0, 3).map((s: any, idx: number) => (
                            <div
                              key={`${s.merchant || s.description}-${idx}`}
                              className="flex items-center justify-between rounded-lg bg-muted/25 px-3 py-2 text-xs"
                            >
                              <span className="truncate font-medium text-foreground">
                                {s.merchant || s.description}
                              </span>
                              <span className="font-mono tabular-nums text-muted-foreground">
                                {formatINR(s.monthly_amount || s.amount || 0)}/mo
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          No recurring commitments detected yet.
                        </p>
                      )}
                    </CardContent>
                  </Card>
                )}

                {clusters?.clusters?.length > 0 && (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        Category spend tiers (KMeans)
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {clusters.clusters.slice(0, 3).map((cluster: any, idx: number) => {
                        const tierLabel =
                          idx === 0 ? "High spend" : idx === 1 ? "Moderate spend" : "Low spend";
                        const badgeVariant =
                          idx === 0 ? "destructive" : idx === 1 ? "warning" : "secondary";
                        return (
                          <div
                            key={cluster.cluster_id ?? idx}
                            className="rounded-xl bg-muted/30 p-3.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <Badge variant={badgeVariant}>{tierLabel}</Badge>
                              <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                                {formatINR(cluster.total_spending || 0, { compact: true })}
                              </span>
                            </div>
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              {(cluster.categories || []).map((cat: string) => (
                                <span
                                  key={cat}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-background px-2.5 py-1 text-xs text-foreground"
                                >
                                  <span
                                    className="h-1.5 w-1.5 rounded-full"
                                    style={{ backgroundColor: categoryColor(cat) }}
                                    aria-hidden="true"
                                  />
                                  {cat}
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </CardContent>
                  </Card>
                )}
              </div>
            </section>
          )}

          {/* Actionable recommendations */}
          {recsReady && recommendationList.length > 0 && (
            <section className="space-y-3">
              <SectionHeading
                icon={Lightbulb}
                title="Ways to save"
                subtitle="Targets focus on flexible categories, excluding fixed bills"
              />
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {recommendationList.map((r: any, i: number) => {
                  const priorityVariant =
                    r.priority === "high"
                      ? "destructive"
                      : r.priority === "medium"
                        ? "warning"
                        : "success";
                  return (
                    <Card key={i}>
                      <CardContent className="flex h-full flex-col justify-between gap-3 p-4">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <Badge variant={priorityVariant} className="capitalize">
                              {r.priority}
                            </Badge>
                            <span className="font-mono text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                              Save {formatINR(r.potential_savings)}/mo
                            </span>
                          </div>
                          <h3 className="mt-3 text-sm font-semibold text-foreground">
                            {r.title}
                          </h3>
                          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground [text-wrap:pretty]">
                            {r.description}
                          </p>
                        </div>
                        <Link
                          to="/transactions"
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                        >
                          Review transactions
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </section>
          )}

          {/* Anomalies */}
          {anomaliesReady && (
            <section className="space-y-3">
              <SectionHeading
                icon={ShieldAlert}
                title="Unusual activity"
                subtitle="Charges and category spikes that stand out from your typical spend"
              />
              <Card>
                <CardContent className="divide-y divide-border/50 p-2">
                  {anomalyItems.slice(0, 6).map((a: any, i: number) => (
                    <div
                      key={i}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-3 py-3 transition-colors hover:bg-accent/40 sm:flex-nowrap"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-foreground">
                            {ANOMALY_TYPE_LABEL[a.type] || "Unusual item"}
                          </span>
                          <Badge
                            variant={a.severity === "high" ? "destructive" : "warning"}
                            className="capitalize"
                          >
                            {a.severity}
                          </Badge>
                          {a.category && <Badge variant="outline">{a.category}</Badge>}
                          {a.date && (
                            <span className="text-xs text-muted-foreground">
                              {formatDate(a.date)}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground [text-wrap:pretty]">
                          {a.description}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="kpi-number font-mono text-sm font-semibold tabular-nums text-foreground">
                          {formatINR(a.amount || 0)}
                        </span>
                        <Link
                          to="/transactions"
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          Inspect
                        </Link>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </section>
          )}
        </>
      )}

      <QAChatWidget />
    </div>
  );
}
