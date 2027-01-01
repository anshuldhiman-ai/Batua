import React, { useState, useEffect, useMemo, useContext } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Printer,
  X,
  FileSpreadsheet,
  Download,
  Copy,
  Check,
  TrendingUp,
  TrendingDown,
  Wallet,
  PiggyBank,
  Calendar,
  Sun,
  Moon,
  ShieldCheck,
  Search,
  ArrowUpDown,
  Filter,
  CheckCircle2,
  ReceiptText,
  CalendarRange,
  CreditCard,
  Building2,
  Hash,
  PieChart as PieChartIcon,
} from "lucide-react";
import { api, formatINR } from "@/lib/utils-finance";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { ThemeContext } from "@/App";
import { useOptionalAuth } from "@/components/Auth";
import Logo from "@/components/Logo";
import ExportDialog from "@/components/ExportDialog";

const DONUT_COLORS = [
  "#10b981", // emerald
  "#0ea5e9", // sky
  "#f59e0b", // amber
  "#f43f5e", // rose
  "#8b5cf6", // violet
  "#14b8a6", // teal
];

function useSafeUser() {
  return useOptionalAuth()?.user || null;
}

interface MonthlyStatementModalProps {
  open: boolean;
  onClose: () => void;
  initialMonth?: string;
}

type TimelineMode = "month" | "custom";
type TxnFilter = "all" | "expenses" | "income";
type SortOrder = "date-asc" | "date-desc" | "amount-desc" | "amount-asc";

/** Format local Date as YYYY-MM without UTC timezone shift. */
function toLocalYM(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Format local Date as YYYY-MM-DD without UTC timezone shift. */
function toLocalISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Format YYYY-MM-DD (or ISO timestamp) as DD-MM-YY, e.g. 28-08-26 */
function formatStatementDate(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const clean = String(dateStr).slice(0, 10);
  const parts = clean.split("-");
  if (parts.length === 3 && parts[0].length === 4) {
    const [yyyy, mm, dd] = parts;
    return `${dd}-${mm}-${yyyy.slice(2)}`;
  }
  return clean;
}

/**
 * Format the Price column for a transaction:
 * - Preserves verbatim arithmetic / quantity expressions like "15+40" -> "₹15+40"
 *   or "10*2" -> "₹10*2" when stored in `price_text`
 * - When `quantity > 1` without `price_text`, formats as "₹unitPrice*qty" (e.g. "₹10*2")
 * - Otherwise formats the single unit price with `formatINR`
 */
function formatStatementPrice(t: any): string {
  const rawText = t?.price_text ? String(t.price_text).trim() : "";
  if (rawText) {
    return rawText.includes("₹") || /^(₹|rs\.?|inr)/i.test(rawText)
      ? rawText
      : `₹${rawText}`;
  }
  const amt = typeof t?.amount === "number" ? t.amount : parseFloat(t?.amount) || 0;
  const qty = Math.max(1, Number(t?.quantity) || 1);
  const explicitPrice = typeof t?.price === "number" && t.price > 0 ? t.price : parseFloat(t?.price) || 0;
  const unitPrice = explicitPrice > 0 ? explicitPrice : Math.round((Math.abs(amt) / qty) * 100) / 100;
  if (qty > 1) {
    return `${formatINR(unitPrice)}*${qty}`;
  }
  return formatINR(unitPrice);
}

export default function MonthlyStatementModal({
  open,
  onClose,
  initialMonth,
}: MonthlyStatementModalProps) {
  const currentMonth = useMemo(() => {
    return initialMonth || toLocalYM(new Date());
  }, [initialMonth]);

  const { theme: appTheme } = useContext(ThemeContext);
  const user = useSafeUser();

  // Timeline mode: "month" (single month) or "custom" (range of dates)
  const [timelineMode, setTimelineMode] = useState<TimelineMode>("month");
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);

  // Custom range dates
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  });
  const [customEnd, setCustomEnd] = useState(() => {
    return toLocalISO(new Date());
  });

  // Document theme: Paper White (light) vs Executive Dark (dark)
  const [docTheme, setDocTheme] = useState<"light" | "dark">(
    appTheme === "dark" ? "dark" : "light"
  );

  // Document viewing controls
  const [txnFilter, setTxnFilter] = useState<TxnFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("date-asc");
  const [viewMode, setViewMode] = useState<"full" | "summary">("full");

  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [activePreset, setActivePreset] = useState<string>("this_month");
  const [copied, setCopied] = useState(false);
  const [txns, setTxns] = useState<any[]>([]);

  // Sync docTheme when appTheme changes
  useEffect(() => {
    setDocTheme(appTheme === "dark" ? "dark" : "light");
  }, [appTheme]);

  // Derive start and end dates based on timeline mode
  const { startDate, endDate, periodLabel, monthTitle } = useMemo(() => {
    if (timelineMode === "month") {
      const fallbackDate = new Date();
      const [yStr, mStr] = (selectedMonth || "").split("-");
      const y = parseInt(yStr, 10) || fallbackDate.getFullYear();
      const m = parseInt(mStr, 10) || fallbackDate.getMonth() + 1;
      const lastDay = new Date(y, m, 0).getDate();
      const dateObj = new Date(y, m - 1, 1);
      const mName = dateObj.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      });
      return {
        startDate: `${y}-${String(m).padStart(2, "0")}-01`,
        endDate: `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
        periodLabel: mName,
        monthTitle: mName,
      };
    } else {
      const today = toLocalISO(new Date());
      const s = customStart || today;
      const e = customEnd || today;
      return {
        startDate: s,
        endDate: e,
        periodLabel: `${s} → ${e}`,
        monthTitle: `Custom Period (${s} to ${e})`,
      };
    }
  }, [timelineMode, selectedMonth, customStart, customEnd]);

  // Quick preset jump using local calendar dates so timezones ahead of UTC
  // (e.g. IST on the 1st of a month) never shift a month backward.
  const applyPreset = (preset: "this_month" | "last_month" | "last_30" | "last_90" | "ytd") => {
    const now = new Date();
    setActivePreset(preset);
    if (preset === "this_month") {
      setTimelineMode("month");
      setSelectedMonth(toLocalYM(now));
    } else if (preset === "last_month") {
      const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      setTimelineMode("month");
      setSelectedMonth(toLocalYM(prev));
    } else if (preset === "last_30") {
      const d30 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30);
      setTimelineMode("custom");
      setCustomStart(toLocalISO(d30));
      setCustomEnd(toLocalISO(now));
    } else if (preset === "last_90") {
      const d90 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90);
      setTimelineMode("custom");
      setCustomStart(toLocalISO(d90));
      setCustomEnd(toLocalISO(now));
    } else if (preset === "ytd") {
      setTimelineMode("custom");
      setCustomStart(`${now.getFullYear()}-01-01`);
      setCustomEnd(toLocalISO(now));
    }
  };

  // Fetch transactions for the selected timeline
  useEffect(() => {
    if (!open) {
      setHasLoaded(false);
      return;
    }
    let active = true;
    setLoading(true);

    api
      .get("/transactions/", {
        params: {
          start_date: startDate,
          end_date: endDate,
          page_size: 2500, // retrieve full ledger up to 2500 items
        },
      })
      .then((res) => {
        if (!active) return;
        const items = Array.isArray(res.data?.items)
          ? res.data.items
          : Array.isArray(res.data)
          ? res.data
          : [];
        setTxns(items);
        setHasLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        console.error("Failed to load timeline transactions:", err);
        setTxns([]);
        toast.error("Could not load transactions for this timeline");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, startDate, endDate]);

  // Aggregate totals and metrics
  const {
    income,
    expense,
    net,
    savingsRate,
    incomeCount,
    expenseCount,
    categoryTotals,
    paymentTotals,
    topExpenses,
    avgDailySpend,
    docSerial,
    checksum,
  } = useMemo(() => {
    let inc = 0;
    let exp = 0;
    let incCt = 0;
    let expCt = 0;
    const catMap: Record<string, { amount: number; count: number }> = {};
    const methodMap: Record<string, { amount: number; count: number }> = {};

    txns.forEach((t) => {
      const amt = typeof t.amount === "number" ? t.amount : parseFloat(t.amount) || 0;
      const cat = (t.category || "Other").trim() || "Other";
      const method = (t.payment_method || "Other").trim() || "Other";

      if (amt > 0) {
        inc += amt;
        incCt++;
      } else if (amt < 0) {
        const absVal = Math.abs(amt);
        exp += absVal;
        expCt++;

        if (!catMap[cat]) catMap[cat] = { amount: 0, count: 0 };
        catMap[cat].amount += absVal;
        catMap[cat].count++;

        if (!methodMap[method]) methodMap[method] = { amount: 0, count: 0 };
        methodMap[method].amount += absVal;
        methodMap[method].count++;
      }
    });

    const netVal = inc - exp;
    const rawRate = inc > 0 ? (netVal / inc) * 100 : 0;
    const safeRate = Number.isFinite(rawRate) ? Math.max(-100, Math.min(100, rawRate)) : 0;

    const cats = Object.entries(catMap)
      .map(([name, stat]) => ({
        name,
        amount: Math.round(stat.amount * 100) / 100,
        count: stat.count,
        pct: exp > 0 ? (stat.amount / exp) * 100 : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    const methods = Object.entries(methodMap)
      .map(([name, stat]) => ({
        name,
        amount: Math.round(stat.amount * 100) / 100,
        count: stat.count,
        pct: exp > 0 ? (stat.amount / exp) * 100 : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    const tops = [...txns]
      .filter((t) => {
        const a = typeof t.amount === "number" ? t.amount : parseFloat(t.amount) || 0;
        return a < 0;
      })
      .sort((a, b) => {
        const aAmt = typeof a.amount === "number" ? a.amount : parseFloat(a.amount) || 0;
        const bAmt = typeof b.amount === "number" ? b.amount : parseFloat(b.amount) || 0;
        return aAmt - bAmt;
      })
      .slice(0, 5);

    // Calculate days in period
    const startObj = new Date(startDate);
    const endObj = new Date(endDate);
    const daySpan = Math.max(1, Math.round((endObj.getTime() - startObj.getTime()) / 86400000) + 1);
    const dailyAvg = Math.round((exp / daySpan) * 100) / 100;

    // Deterministic serial & verification checksum
    const seed = Math.abs(Math.round(netVal * 100 + inc * 10 + exp + txns.length));
    const serial = `DOC-BTU-${startDate.replace(/-/g, "").slice(0, 6)}-${seed
      .toString(16)
      .toUpperCase()
      .padStart(4, "0")}`;
    const hash = `CHK-${((seed * 31 + txns.length * 7) % 0xffffff).toString(16).toUpperCase()}`;

    return {
      income: Math.round(inc * 100) / 100,
      expense: Math.round(exp * 100) / 100,
      net: Math.round(netVal * 100) / 100,
      savingsRate: safeRate,
      incomeCount: incCt,
      expenseCount: expCt,
      categoryTotals: cats,
      paymentTotals: methods,
      topExpenses: tops,
      avgDailySpend: dailyAvg,
      docSerial: serial,
      checksum: hash,
    };
  }, [txns, startDate, endDate]);

  // Filtered & sorted ledger items
  const ledgerItems = useMemo(() => {
    let result = [...txns];

    // Filter by type
    if (txnFilter === "expenses") {
      result = result.filter((t) => (typeof t.amount === "number" ? t.amount : parseFloat(t.amount) || 0) < 0);
    } else if (txnFilter === "income") {
      result = result.filter((t) => (typeof t.amount === "number" ? t.amount : parseFloat(t.amount) || 0) > 0);
    }

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter((t) => {
        const desc = (t.description || "").toLowerCase();
        const cat = (t.category || "").toLowerCase();
        const method = (t.payment_method || "").toLowerCase();
        const date = (t.date || "").toLowerCase();
        const notes = (t.notes || "").toLowerCase();
        return (
          desc.includes(q) ||
          cat.includes(q) ||
          method.includes(q) ||
          date.includes(q) ||
          notes.includes(q)
        );
      });
    }

    // Sorting
    result.sort((a, b) => {
      const aAmt = typeof a.amount === "number" ? a.amount : parseFloat(a.amount) || 0;
      const bAmt = typeof b.amount === "number" ? b.amount : parseFloat(b.amount) || 0;
      const aDate = a.date || "";
      const bDate = b.date || "";

      if (sortOrder === "date-desc") {
        return bDate.localeCompare(aDate);
      } else if (sortOrder === "date-asc") {
        return aDate.localeCompare(bDate);
      } else if (sortOrder === "amount-desc") {
        return Math.abs(bAmt) - Math.abs(aAmt);
      } else {
        return Math.abs(aAmt) - Math.abs(bAmt);
      }
    });

    return result;
  }, [txns, txnFilter, searchQuery, sortOrder]);

  // Totals for the visible ledger rows (used for the Final Total Spent footer)
  const ledgerTotals = useMemo(() => {
    let totalSpent = 0;
    let totalCredited = 0;
    ledgerItems.forEach((t) => {
      const amt = typeof t.amount === "number" ? t.amount : parseFloat(t.amount) || 0;
      if (amt < 0) totalSpent += Math.abs(amt);
      else if (amt > 0) totalCredited += amt;
    });
    return {
      totalSpent: Math.round(totalSpent * 100) / 100,
      totalCredited: Math.round(totalCredited * 100) / 100,
      net: Math.round((totalCredited - totalSpent) * 100) / 100,
    };
  }, [ledgerItems]);

  const handlePrint = () => {
    const prevTitle = document.title;
    document.title = "Batua Statement";
    document.body.classList.add("batua-printing");

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove("batua-printing");
      document.title = prevTitle;
      window.removeEventListener("afterprint", cleanup);
    };

    window.addEventListener("afterprint", cleanup, { once: true });
    window.print();
    // Fallback cleanup in case afterprint does not fire in headless/mocked browsers
    setTimeout(cleanup, 1500);
  };

  const handleCopySummary = () => {
    const text = `📊 **Batua Official Financial Statement**
--------------------------------------------------
Document Ref:    ${docSerial}
Statement Period: ${periodLabel}
Issued To:        ${user?.username || user?.email || "Personal Account"}

FINANCIAL OVERVIEW:
• Total Inflow (Income):   ${formatINR(income)} (${incomeCount} credits)
• Total Outflow (Expenses): ${formatINR(expense)} (${expenseCount} debits)
• Net Cash Flow:           ${formatINR(net)} (${savingsRate.toFixed(1)}% savings rate)
• Average Daily Spend:     ${formatINR(avgDailySpend)}
• Recorded Transactions:   ${txns.length} total entries

TOP SPENDING CATEGORIES:
${
  categoryTotals.length > 0
    ? categoryTotals
        .slice(0, 5)
        .map((c) => `  - ${c.name}: ${formatINR(c.amount)} (${c.pct.toFixed(1)}%, ${c.count} txns)`)
        .join("\n")
    : "  - No expenditures logged"
}
--------------------------------------------------
Certified by Batua Core Financial Engine • Checksum: ${checksum}`;

    navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success("Statement summary copied to clipboard!");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadCSV = () => {
    if (!txns.length) {
      toast.error("No transactions to export for this timeline");
      return;
    }
    const headers = [
      "S.No.",
      "Item / Particulars",
      "Price",
      "Quantity",
      "Total Price",
      "Type",
      "Date",
      "Category",
      "Payment Method",
      "Notes",
    ];
    const rows = ledgerItems.map((t, idx) => {
      const amt = typeof t.amount === "number" ? t.amount : parseFloat(t.amount) || 0;
      const qty = Math.max(1, Number(t.quantity) || 1);
      return [
        idx + 1,
        `"${String(t.description || "").replace(/"/g, '""')}"`,
        `"${formatStatementPrice(t).replace(/"/g, '""')}"`,
        qty,
        amt,
        amt >= 0 ? "Credit" : "Debit",
        formatStatementDate(t.date),
        `"${String(t.category || "").replace(/"/g, '""')}"`,
        `"${String(t.payment_method || "").replace(/"/g, '""')}"`,
        `"${String(t.notes || "").replace(/"/g, '""')}"`,
      ];
    });
    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `batua-statement-${startDate}_to_${endDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${ledgerItems.length} transactions as CSV`);
  };

  const isDarkDoc = docTheme === "dark";

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-hidden statement-modal-root">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            onClick={onClose}
            className="fixed inset-0 bg-background/80 backdrop-blur-md print:hidden"
            aria-hidden="true"
          />

          {/* Statement Container (matches Batua app shell & tokens) */}
          <motion.div
            initial={{ opacity: 0, scale: 0.985, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.985, y: 6 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            role="dialog"
            aria-modal="true"
            aria-label="Monthly Financial Statement"
            className="statement-modal-dialog relative w-full max-w-4xl h-[min(92dvh,960px)] flex flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl z-10"
          >
            {/* Header Control Toolbar (Batua Premium UI; hidden when printing PDF) */}
            <div className="shrink-0 flex flex-col border-b border-border bg-card px-5 sm:px-7 py-4 gap-3.5 print:hidden">
              {/* Row 1: Title and Main Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 border border-primary/20">
                    <Logo className="h-6 w-6" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold tracking-tight leading-tight truncate text-balance">
                      Financial Statement Generator
                    </h2>
                    <p className="text-xs text-muted-foreground truncate hidden sm:block mt-0.5">
                      Customize statement period, preview theme, and export PDF
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Document Theme Toggle (Paper White vs Executive Dark) */}
                  <button
                    type="button"
                    onClick={() => setDocTheme(isDarkDoc ? "light" : "dark")}
                    title={`Switch document preview to ${isDarkDoc ? "Paper White" : "Executive Dark"}`}
                    className="inline-flex h-9 items-center gap-2 rounded-xl border border-border bg-muted/50 px-3 text-xs font-medium text-foreground hover:bg-accent hover:text-accent-foreground active:scale-[0.98] transition-all duration-200"
                  >
                    {isDarkDoc ? (
                      <>
                        <Sun className="h-4 w-4 text-amber-400" />
                        <span className="hidden md:inline">Paper White</span>
                      </>
                    ) : (
                      <>
                        <Moon className="h-4 w-4 text-indigo-500" />
                        <span className="hidden md:inline">Executive Dark</span>
                      </>
                    )}
                  </button>

                  {/* Copy Summary */}
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    title="Copy Summary Markdown"
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-muted/50 px-3 text-xs font-medium text-foreground hover:bg-accent hover:text-accent-foreground active:scale-[0.98] transition-all duration-200"
                  >
                    {copied ? (
                      <Check className="h-4 w-4 text-emerald-500" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    <span className="hidden sm:inline">Copy</span>
                  </button>

                  {/* Export CSV */}
                  <button
                    type="button"
                    onClick={handleDownloadCSV}
                    title="Export Visible Ledger as CSV"
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-muted/50 px-3 text-xs font-medium text-foreground hover:bg-accent hover:text-accent-foreground active:scale-[0.98] transition-all duration-200"
                  >
                    <Download className="h-4 w-4" />
                    <span className="hidden sm:inline">CSV</span>
                  </button>

                  {/* Full Export (Excel / All-time / Custom Range) */}
                  <ExportDialog
                    trigger={
                      <button
                        type="button"
                        title="Export Excel or Full Archive"
                        data-testid="statement-export-btn"
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-muted/50 px-3 text-xs font-medium text-foreground hover:bg-accent hover:text-accent-foreground active:scale-[0.98] transition-all duration-200"
                      >
                        <FileSpreadsheet className="h-4 w-4 text-primary" />
                        <span className="hidden sm:inline">Export</span>
                      </button>
                    }
                  />

                  {/* Print / Save PDF */}
                  <button
                    type="button"
                    onClick={handlePrint}
                    title="Print Document or Save as PDF"
                    className="inline-flex h-9 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 active:scale-[0.98] transition-all duration-200 shadow-sm"
                  >
                    <Printer className="h-4 w-4" />
                    <span>Print PDF</span>
                  </button>

                  {/* Close Modal */}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close statement"
                    className="rounded-xl p-2 text-muted-foreground hover:bg-muted hover:text-foreground active:scale-[0.98] transition-all duration-200"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Row 2: Timeline & Range Selectors */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-border/60 text-xs">
                {/* Timeline Mode Segmented Control */}
                <div className="inline-flex items-center gap-1 rounded-xl bg-muted/70 p-1 border border-border/60">
                  <button
                    type="button"
                    onClick={() => setTimelineMode("month")}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-medium active:scale-[0.98] transition-all duration-200",
                      timelineMode === "month"
                        ? "bg-card text-foreground shadow-sm border border-border/60"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Month View
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimelineMode("custom")}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-medium active:scale-[0.98] transition-all duration-200",
                      timelineMode === "custom"
                        ? "bg-card text-foreground shadow-sm border border-border/60"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Custom Timeline
                  </button>
                </div>

                {/* Date Inputs based on mode */}
                <div className="flex flex-wrap items-center gap-2">
                  {timelineMode === "month" ? (
                    <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-1.5">
                      <Calendar className="h-3.5 w-3.5 text-primary shrink-0" />
                      <input
                        type="month"
                        aria-label="Select month"
                        data-testid="statement-month-input"
                        value={selectedMonth}
                        onChange={(e) => {
                          setActivePreset("");
                          setSelectedMonth(e.target.value);
                        }}
                        className="bg-transparent text-xs font-medium text-foreground outline-none cursor-pointer"
                      />
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5">
                        <span className="text-xs text-muted-foreground">From</span>
                        <input
                          type="date"
                          value={customStart}
                          onChange={(e) => setCustomStart(e.target.value)}
                          className="bg-transparent text-xs font-medium text-foreground outline-none cursor-pointer"
                        />
                      </div>
                      <span className="text-muted-foreground">→</span>
                      <div className="flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5">
                        <span className="text-xs text-muted-foreground">To</span>
                        <input
                          type="date"
                          value={customEnd}
                          onChange={(e) => setCustomEnd(e.target.value)}
                          className="bg-transparent text-xs font-medium text-foreground outline-none cursor-pointer"
                        />
                      </div>
                    </div>
                  )}

                  {/* Preset Pills */}
                  <div className="hidden lg:flex items-center gap-1.5">
                    {(
                      [
                        ["this_month", "This Month"],
                        ["last_month", "Last Month"],
                        ["last_30", "Last 30d"],
                        ["last_90", "Quarter (90d)"],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={activePreset === id}
                        onClick={() => applyPreset(id)}
                        className={cn(
                          "rounded-xl border px-2.5 py-1.5 text-xs font-medium active:scale-[0.98] transition-colors duration-150 ease-decel",
                          activePreset === id
                            ? "border-primary/40 bg-primary/10 text-primary"
                            : "border-border bg-muted/40 text-foreground hover:bg-accent hover:text-accent-foreground"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Printable Statement Document (A4 Printable Area) */}
            <div
              id="printable-statement"
              data-theme={docTheme}
              className="flex-1 overflow-y-auto px-6 py-8 sm:px-10 sm:py-10 bg-background text-foreground print:py-0"
            >
              <table className="print-layout-table block w-full print:table">
                <thead className="hidden print-page-spacer-head">
                  <tr>
                    <td className="print-page-spacer-cell">{"\u00a0"}</td>
                  </tr>
                </thead>
                <tfoot className="hidden print-page-spacer-foot">
                  <tr>
                    <td className="print-page-spacer-cell">{"\u00a0"}</td>
                  </tr>
                </tfoot>
                <tbody className="block w-full print:table-row-group">
                  <tr className="block w-full print:table-row">
                    <td className="block w-full space-y-6 p-0 print:table-cell">
              {/* Official Document Header */}
              <div className="border-b border-border pb-6 space-y-5">
                {/* Brand & Document Identification */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <Logo className="h-14 w-14 sm:h-16 sm:w-16 shrink-0" />
                    <div>
                      <div className="font-brand text-xl sm:text-2xl font-bold tracking-tight leading-none">
                        Batua
                      </div>
                      <div className="text-sm text-muted-foreground mt-1 font-medium">
                        Official Account Statement
                      </div>
                    </div>
                  </div>

                  <div className="text-left sm:text-right space-y-1">
                    <div className="text-lg sm:text-xl font-semibold tracking-tight text-balance">
                      {monthTitle}
                    </div>
                    <div className="text-sm font-mono text-muted-foreground">
                      {formatStatementDate(startDate)} → {formatStatementDate(endDate)}
                    </div>
                  </div>
                </div>

                {/* Compact Account Metadata Strip */}
                <div className="grid grid-cols-3 gap-4 px-5 py-3.5 rounded-xl border border-border bg-card text-card-foreground">
                  <div>
                    <div className="text-xs font-medium text-muted-foreground">
                      Account Holder
                    </div>
                    <div className="text-sm font-semibold truncate mt-0.5">
                      {user?.username ? `@${user.username}` : "Personal Account"}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-medium text-muted-foreground">
                      Statement Ref
                    </div>
                    <div className="text-sm font-mono font-semibold truncate mt-0.5">
                      {docSerial}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-xs font-medium text-muted-foreground">
                      Issued On
                    </div>
                    <div className="text-sm font-mono font-semibold truncate mt-0.5">
                      {formatStatementDate(toLocalISO(new Date()))}
                    </div>
                  </div>
                </div>
              </div>

              {loading && !hasLoaded ? (
                <div className="space-y-6 py-2" aria-label="Loading statement">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[1, 2, 3, 4].map((i) => (
                      <div key={i} className="h-20 animate-pulse rounded-xl bg-muted/40" />
                    ))}
                  </div>
                  <div className="space-y-2">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="h-11 animate-pulse rounded-lg bg-muted/30" />
                    ))}
                  </div>
                </div>
              ) : (
                <div
                  className={cn(
                    "space-y-6 transition-opacity duration-200 ease-decel",
                    loading ? "opacity-70 pointer-events-none" : "opacity-100"
                  )}
                >
                  {/* Executive Cash-Flow KPI Summary (4 Cards in 1 Horizontal Row) */}
                  <div className="space-y-3 statement-section">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Executive Cash Flow Summary
                    </h3>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 statement-kpi-grid">
                      {/* Total Inflow */}
                      <div className="statement-kpi-card rounded-xl border border-border bg-card p-3.5 min-w-0 overflow-hidden flex flex-col justify-between">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-muted-foreground truncate">
                            Total Credits
                          </span>
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-500">
                            <TrendingUp className="h-3.5 w-3.5" />
                          </div>
                        </div>
                        <div
                          className={cn(
                            "mt-2 text-lg sm:text-xl font-bold tracking-tight truncate tabular-nums",
                            isDarkDoc ? "text-emerald-400" : "text-emerald-600"
                          )}
                        >
                          +{formatINR(income)}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {incomeCount} credit{incomeCount !== 1 ? "s" : ""}
                        </div>
                      </div>

                      {/* Total Outflow */}
                      <div className="statement-kpi-card rounded-xl border border-border bg-card p-3.5 min-w-0 overflow-hidden flex flex-col justify-between">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-muted-foreground truncate">
                            Total Spent
                          </span>
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-500/10 text-rose-500">
                            <TrendingDown className="h-3.5 w-3.5" />
                          </div>
                        </div>
                        <div
                          className={cn(
                            "mt-2 text-lg sm:text-xl font-bold tracking-tight truncate tabular-nums",
                            isDarkDoc ? "text-rose-400" : "text-rose-600"
                          )}
                        >
                          {formatINR(expense)}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {expenseCount} debit{expenseCount !== 1 ? "s" : ""}
                        </div>
                      </div>

                      {/* Net Cash Flow */}
                      <div className="statement-kpi-card rounded-xl border border-border bg-card p-3.5 min-w-0 overflow-hidden flex flex-col justify-between">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-muted-foreground truncate">
                            Net Balance
                          </span>
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                            <Wallet className="h-3.5 w-3.5" />
                          </div>
                        </div>
                        <div
                          className={cn(
                            "mt-2 text-lg sm:text-xl font-bold tracking-tight truncate tabular-nums",
                            net >= 0
                              ? isDarkDoc
                                ? "text-emerald-400"
                                : "text-emerald-600"
                              : isDarkDoc
                              ? "text-rose-400"
                              : "text-rose-600"
                          )}
                        >
                          {net >= 0 ? `+${formatINR(net)}` : `-${formatINR(Math.abs(net))}`}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {net >= 0 ? "Positive flow" : "Net deficit"}
                        </div>
                      </div>

                      {/* Savings Rate */}
                      <div className="statement-kpi-card rounded-xl border border-border bg-card p-3.5 min-w-0 overflow-hidden flex flex-col justify-between">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-muted-foreground truncate">
                            Savings Rate
                          </span>
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                            <PiggyBank className="h-3.5 w-3.5" />
                          </div>
                        </div>
                        <div className="mt-2 text-lg sm:text-xl font-bold tracking-tight truncate tabular-nums">
                          {savingsRate.toFixed(1)}%
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          Avg {formatINR(avgDailySpend)}/day
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* ITEMIZED TRANSACTION LEDGER */}
                  <div className="space-y-3.5 pt-1">
                    {/* Ledger Header & Interactive Controls */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <ReceiptText className="h-4 w-4 text-primary" />
                          <h3 className="text-sm font-semibold tracking-tight text-foreground">
                            Itemized Transaction Ledger
                          </h3>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Serial chronological record of all debits and credits
                        </p>
                      </div>

                      {/* Ledger Filters (Hidden on Print) */}
                      <div className="flex flex-wrap items-center gap-2 print:hidden">
                        {/* Type Tabs */}
                        <div className="inline-flex items-center gap-0.5 rounded-xl border border-border p-1 bg-muted/60 text-xs">
                          <button
                            type="button"
                            onClick={() => setTxnFilter("all")}
                            className={cn(
                              "rounded-lg px-2.5 py-1 font-medium active:scale-[0.98] transition-all duration-200",
                              txnFilter === "all"
                                ? "bg-card text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            All ({txns.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setTxnFilter("expenses")}
                            className={cn(
                              "rounded-lg px-2.5 py-1 font-medium active:scale-[0.98] transition-all duration-200",
                              txnFilter === "expenses"
                                ? "bg-card text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            Debits ({expenseCount})
                          </button>
                          <button
                            type="button"
                            onClick={() => setTxnFilter("income")}
                            className={cn(
                              "rounded-lg px-2.5 py-1 font-medium active:scale-[0.98] transition-all duration-200",
                              txnFilter === "income"
                                ? "bg-card text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            Credits ({incomeCount})
                          </button>
                        </div>

                        {/* Search Input */}
                        <div className="relative">
                          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                          <input
                            type="text"
                            placeholder="Filter ledger..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="h-8 w-36 sm:w-44 rounded-xl border border-border bg-background text-foreground pl-8 pr-2.5 text-xs outline-none focus:w-52 transition-all duration-200"
                          />
                        </div>

                        {/* Sort Selector */}
                        <select
                          value={sortOrder}
                          onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                          className="h-8 rounded-xl border border-border bg-background text-foreground px-2.5 text-xs font-medium outline-none cursor-pointer"
                        >
                          <option value="date-asc">Date (Ascending)</option>
                          <option value="date-desc">Date (Descending)</option>
                          <option value="amount-desc">Amount (Highest)</option>
                          <option value="amount-asc">Amount (Lowest)</option>
                        </select>
                      </div>
                    </div>

                    {/* Transaction Ledger Table */}
                    {ledgerItems.length === 0 ? (
                      <div className="py-10 text-center text-sm rounded-xl border border-border text-muted-foreground">
                        No transactions match the selected filters for this timeline.
                      </div>
                    ) : (
                      <div className="statement-table-wrap overflow-x-auto w-full rounded-xl border border-border bg-card">
                        <table
                          data-testid="statement-ledger-table"
                          className="w-full text-sm min-w-[540px] print:min-w-full"
                        >
                          <thead className="border-b border-border bg-muted text-muted-foreground sticky top-0 z-10 print:static">
                            <tr>
                              <th className="py-3 px-4 text-left text-xs font-semibold uppercase tracking-wider w-16">
                                S.No.
                              </th>
                              <th className="py-3 px-4 text-left text-xs font-semibold uppercase tracking-wider">
                                Item / Particulars
                              </th>
                              <th className="py-3 px-4 text-right text-xs font-semibold uppercase tracking-wider w-28">
                                Price
                              </th>
                              <th className="py-3 px-4 text-right text-xs font-semibold uppercase tracking-wider w-36">
                                Total Price
                              </th>
                              <th className="py-3 px-4 text-right text-xs font-semibold uppercase tracking-wider w-28">
                                Date
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border font-normal">
                            {ledgerItems.map((t, idx) => {
                              const amt =
                                typeof t.amount === "number" ? t.amount : parseFloat(t.amount) || 0;
                              const isCredit = amt > 0;
                              const qty = Math.max(1, Number(t.quantity) || 1);
                              const unitPrice = Math.round((Math.abs(amt) / qty) * 100) / 100;

                              return (
                                <tr
                                  key={t.id || `${t.date}-${t.description}-${idx}`}
                                  className={cn(
                                    "transition-colors hover:bg-primary/5",
                                    idx % 2 === 0 ? "bg-background" : "bg-muted/25"
                                  )}
                                >
                                  {/* 1. Serial Number */}
                                  <td className="py-3 px-4 text-sm text-muted-foreground tabular-nums">
                                    {idx + 1}
                                  </td>

                                  {/* 2. Name of Things Purchased (auto-scales text size so long descriptions fit cleanly without truncation) */}
                                  <td className="py-3 px-4 font-medium">
                                    {(() => {
                                      const descText = t.description || "Untitled Transaction";
                                      const sizeClass =
                                        descText.length > 55
                                          ? "text-[11px] leading-snug"
                                          : descText.length > 36
                                          ? "text-xs leading-snug"
                                          : "text-sm";
                                      return (
                                        <div className={cn("whitespace-normal break-words text-foreground", sizeClass)}>
                                          {descText}
                                          {qty > 1 && (
                                            <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">
                                              (×{qty})
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })()}
                                  </td>

                                  {/* 3. Unit Price / Verbatim Breakdown (e.g. ₹15+40 or ₹10*2) */}
                                  <td className="py-3 px-4 text-right text-sm text-muted-foreground whitespace-nowrap tabular-nums">
                                    {formatStatementPrice(t)}
                                  </td>

                                  {/* 4. Total Price (Debit = Red, Credit = Green with + sign) */}
                                  <td
                                    className={cn(
                                      "py-3 px-4 text-right text-sm font-semibold whitespace-nowrap tabular-nums",
                                      isCredit
                                        ? isDarkDoc
                                          ? "text-emerald-400"
                                          : "text-emerald-600"
                                        : isDarkDoc
                                        ? "text-rose-400"
                                        : "text-rose-600"
                                    )}
                                  >
                                    {isCredit ? `+${formatINR(amt)}` : `-${formatINR(Math.abs(amt))}`}
                                  </td>

                                  {/* 5. Date (DD-MM-YY) */}
                                  <td className="py-3 px-4 text-right text-sm text-muted-foreground whitespace-nowrap tabular-nums">
                                    {formatStatementDate(t.date)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot className="border-t-2 border-border bg-muted/60">
                            <tr>
                              <td
                                colSpan={3}
                                className="py-3.5 px-4 text-left font-semibold text-sm text-foreground"
                              >
                                Final Total Spent ({ledgerItems.length} entr{ledgerItems.length === 1 ? "y" : "ies"})
                              </td>
                              <td
                                className={cn(
                                  "py-3.5 px-4 text-right font-bold text-base whitespace-nowrap tabular-nums",
                                  isDarkDoc ? "text-rose-400" : "text-rose-600"
                                )}
                              >
                                {formatINR(ledgerTotals.totalSpent)}
                              </td>
                              <td className="py-3.5 px-4 text-right text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                                {ledgerTotals.totalCredited > 0 && (
                                  <span
                                    className={cn(
                                      "font-semibold",
                                      isDarkDoc ? "text-emerald-400" : "text-emerald-600"
                                    )}
                                  >
                                    +{formatINR(ledgerTotals.totalCredited)}
                                  </span>
                                )}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Donut Chart & Visual Spending Insights (after ledger table) */}
                  {categoryTotals.length > 0 && expense > 0 && (
                    <div
                      data-testid="statement-donut-insights"
                      className="statement-section rounded-xl border border-border bg-card p-5 space-y-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <PieChartIcon className="h-4 w-4 text-primary" />
                          <h3 className="text-sm font-semibold tracking-tight text-foreground">
                            Spending Breakdown & Insights
                          </h3>
                        </div>
                        <span className="text-xs text-muted-foreground font-mono">
                          {categoryTotals.length} categor{categoryTotals.length === 1 ? "y" : "ies"}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
                        {/* Pure SVG Donut Chart (prints crisply at any resolution) */}
                        <div className="sm:col-span-5 flex items-center justify-center">
                          <div className="relative w-44 h-44 flex items-center justify-center">
                            <svg
                              viewBox="0 0 120 120"
                              className="w-full h-full -rotate-90"
                              role="img"
                              aria-label="Category Spending Donut Chart"
                            >
                              {(() => {
                                const topCats = categoryTotals.slice(0, 5);
                                const otherSum = categoryTotals
                                  .slice(5)
                                  .reduce((acc, c) => acc + c.amount, 0);
                                const slices =
                                  otherSum > 0
                                    ? [
                                        ...topCats,
                                        {
                                          name: "Others",
                                          amount: otherSum,
                                          count: 0,
                                          pct: (otherSum / expense) * 100,
                                        },
                                      ]
                                    : topCats;

                                const radius = 44;
                                const circumference = 2 * Math.PI * radius;
                                let cumulative = 0;

                                return slices.map((slice, i) => {
                                  const dash = (slice.pct / 100) * circumference;
                                  const offset = -cumulative;
                                  cumulative += dash;
                                  return (
                                    <circle
                                      key={slice.name}
                                      cx="60"
                                      cy="60"
                                      r={radius}
                                      fill="transparent"
                                      stroke={DONUT_COLORS[i % DONUT_COLORS.length]}
                                      strokeWidth="18"
                                      strokeDasharray={`${dash} ${circumference}`}
                                      strokeDashoffset={offset}
                                    />
                                  );
                                });
                              })()}
                            </svg>
                            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                              <span className="text-xs font-medium text-muted-foreground">
                                Total Spent
                              </span>
                              <span className="text-base font-bold tracking-tight text-foreground tabular-nums">
                                {formatINR(expense)}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Category Legend & Key Insights */}
                        <div className="sm:col-span-7 space-y-3">
                          <div className="space-y-2">
                            {(() => {
                              const topCats = categoryTotals.slice(0, 5);
                              const otherSum = categoryTotals
                                .slice(5)
                                .reduce((acc, c) => acc + c.amount, 0);
                              const slices =
                                otherSum > 0
                                  ? [
                                      ...topCats,
                                      {
                                        name: "Others",
                                        amount: otherSum,
                                        count: 0,
                                        pct: (otherSum / expense) * 100,
                                      },
                                    ]
                                  : topCats;

                              return slices.map((cat, i) => (
                                <div
                                  key={cat.name}
                                  className="flex items-center justify-between gap-3 text-sm"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className="h-2.5 w-2.5 rounded-full shrink-0"
                                      style={{
                                        backgroundColor: DONUT_COLORS[i % DONUT_COLORS.length],
                                      }}
                                    />
                                    <span className="truncate font-medium text-foreground">
                                      {cat.name}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-3 shrink-0 tabular-nums">
                                    <span className="text-xs text-muted-foreground font-mono">
                                      {cat.pct.toFixed(1)}%
                                    </span>
                                    <span className="font-semibold text-foreground w-20 text-right">
                                      {formatINR(cat.amount)}
                                    </span>
                                  </div>
                                </div>
                              ));
                            })()}
                          </div>

                          {/* Highlight Insights */}
                          <div className="pt-2.5 border-t border-border grid grid-cols-2 gap-3 text-xs">
                            <div>
                              <span className="text-muted-foreground">Top Category: </span>
                              <span className="font-semibold text-foreground">
                                {categoryTotals[0].name} ({categoryTotals[0].pct.toFixed(0)}%)
                              </span>
                            </div>
                            {topExpenses[0] && (
                              <div className="text-right truncate">
                                <span className="text-muted-foreground">Highest Spend: </span>
                                <span className="font-semibold text-foreground">
                                  {topExpenses[0].description} (
                                  {formatINR(Math.abs(parseFloat(topExpenses[0].amount) || 0))})
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
