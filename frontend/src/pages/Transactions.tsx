import React from "react";
import { useDropzone } from "react-dropzone";
import {
  UploadCloud,
  Search,
  Plus,
  Pencil,
  Trash2,
  Download,
  Loader2,
  ChevronLeft,
  ChevronRight,
  X,
  Camera,
} from "lucide-react";
import { toast } from "sonner";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { api, formatINR, formatDate, categoryColor, priceBreakdown } from "@/lib/utils-finance";
import { DateInput } from "@/components/ui/date-input";
import SearchableSelect from "@/components/ui/SearchableSelect";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { useDebounce } from "@/hooks/useDebounce";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import NLInputBar from "@/components/NLInputBar";
import PageHeader from "@/components/PageHeader";
import UploadProgress from "@/components/UploadProgress";
const ReceiptScanner = React.lazy(() => import("@/components/ReceiptScanner"));
const ExportDialog = React.lazy(() => import("@/components/ExportDialog"));
import {
  useNavSearch,
  consumeTransactionHighlight,
  type HighlightTxnTarget,
} from "@/components/Layout";
import { parseReceiptText, type ParsedReceipt } from "@/lib/parse-receipt";

const PAGE_SIZE = 15;
const EMPTY = { date: "", description: "", amount: 0, category: "Other", payment_method: "", notes: "", quantity: 1, price: 0, price_text: "" };

// Per-item price of a transaction — falls back to |amount| ÷ quantity for
// rows saved before the price column existed.
const unitPrice = (t) =>
  t.price && t.price > 0 ? t.price : Math.abs(t.amount || 0) / (t.quantity > 0 ? t.quantity : 1);

// Verbatim price breakdown (e.g. "10+20+25"), prefixed with ₹ unless it
// already carries a currency marker; otherwise the formatted per-item price.
const priceDisplay = (t) => {
  if (!t.price_text) return null;
  const raw = String(t.price_text).trim();
  return /^(₹|rs\.?|inr)/i.test(raw) ? raw : `₹${raw}`;
};

const round2 = (n) => Math.round(n * 100) / 100;

const selectClass =
  "h-10 rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export default function Transactions() {
  const queryClient = useQueryClient();
  // Bound to the top-navbar search box (Layout) — typing there filters
  // this list live.
  const [search, setSearch] = useNavSearch();
  const debouncedSearch = useDebounce(search, 300);
  const [category, setCategory] = React.useState("All");
  const [page, setPage] = React.useState(1);
  const [categories, setCategories] = React.useState([]);
  const [paymentMethods, setPaymentMethods] = React.useState([
    "UPI", "Cash", "Credit Card", "Debit Card", "Net Banking", "Wallet",
    "HDFC", "SBI", "ICICI", "Axis",
  ]);
  const [selected, setSelected] = React.useState(new Set());
  const [uploading, setUploading] = React.useState(false);
  const [uploadStage, setUploadStage] = React.useState("uploading"); // uploading | reading | categorizing | saving | complete | error
  const [uploadProgress, setUploadProgress] = React.useState(0);
  const [uploadMessage, setUploadMessage] = React.useState("");
  const [aiCategorize, setAiCategorize] = useLocalStorage("batua-import-ai", false);
  const [columnPreview, setColumnPreview] = React.useState(null);
  const [columnMapping, setColumnMapping] = React.useState({});
  const [uploadFile, setUploadFile] = React.useState(null);
  const [sortBy, setSortBy] = React.useState("date");
  const [sortOrder, setSortOrder] = React.useState("desc");
  const [paymentMethodFilter, setPaymentMethodFilter] = React.useState("All");
  const [transactionTypeFilter, setTransactionTypeFilter] = React.useState("All");
  const [dateRange, setDateRange] = React.useState({ start: "", end: "" });
  const [descriptionFocused, setDescriptionFocused] = React.useState(false);
  const [activeDescriptionSuggestion, setActiveDescriptionSuggestion] = React.useState(0);

  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState(null);
  const [form, setForm] = React.useState(EMPTY);
  const [priceEditing, setPriceEditing] = React.useState(false);
  const [receiptModalOpen, setReceiptModalOpen] = React.useState(false);
  const [scanningReceipt, setScanningReceipt] = React.useState(false);
  const receiptInputRef = React.useRef(null);
  const [pendingHighlight, setPendingHighlight] = React.useState<HighlightTxnTarget | null>(null);
  const [highlightedId, setHighlightedId] = React.useState<string | null>(null);
  const pageLookupIdRef = React.useRef<string | null>(null);
  const highlightTimerRef = React.useRef<number | null>(null);
  // Tracks whether this page is still mounted so the upload poll loop can
  // stop after navigation instead of hammering the progress endpoint and
  // setting state on a dead component.
  const aliveRef = React.useRef(true);
  React.useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const applyParsedReceipt = (parsed: ParsedReceipt) => {
    setEditing(null);
    setPriceEditing(false);
    setForm({
      ...EMPTY,
      date: parsed.date || new Date().toISOString().slice(0, 10),
      description: parsed.description || "Receipt purchase",
      amount: parsed.amount || 0,
      category: parsed.category || "Other",
      payment_method: parsed.payment_method || "",
      quantity: parsed.quantity || 1,
      price: parsed.price || Math.abs(parsed.amount || 0),
      notes: parsed.notes || "",
    });
    setReceiptModalOpen(false);
    setModalOpen(true);
  };

  const handleReceiptTextExtracted = (text: string, parsed?: ParsedReceipt) => {
    applyParsedReceipt(parsed || parseReceiptText(text || ""));
  };

  const handleReceiptUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanningReceipt(true);
    const fd = new FormData();
    fd.append("file", file);
    try {
      const { data } = await api.post("/transactions/scan-receipt", fd);
      setEditing(null);
      setForm({
        ...EMPTY,
        date: data.date || new Date().toISOString().slice(0, 10),
        description: data.description || "",
        amount: data.amount || 0,
        category: data.category || "Other",
        payment_method: data.payment_method || "",
        quantity: data.quantity || 1,
        price: data.price || Math.abs(data.amount || 0),
        notes: data.notes ? (Array.isArray(data.notes) ? data.notes.join(", ") : String(data.notes)) : "",
      });
      setReceiptModalOpen(false);
      setModalOpen(true);
      toast.success("Receipt scanned successfully! Verify and save the entry.");
    } catch (err) {
      toast.error(err.response?.data?.detail || "Failed to scan receipt. Ensure Gemini is active.");
    } finally {
      setScanningReceipt(false);
      if (receiptInputRef.current) receiptInputRef.current.value = "";
    }
  };

  // Invalidate helper to clear React Query caches when transactions list changes
  const invalidateAll = React.useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["transactions"] });
    queryClient.invalidateQueries({ queryKey: ["transaction-description-titles"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard_metrics"] });
    queryClient.invalidateQueries({ queryKey: ["analytics_timeline"] });
    queryClient.invalidateQueries({ queryKey: ["category_breakdown"] });
  }, [queryClient]);

  // useQuery hook to fetch and sort transactions
  const transactionsQuery = useQuery({
    queryKey: [
      "transactions",
      {
        search: debouncedSearch,
        category,
        paymentMethodFilter,
        transactionTypeFilter,
        dateRange,
        page,
        sortBy,
        sortOrder,
      },
    ],
    queryFn: async () => {
      const { data } = await api.get("/transactions/", {
        params: {
          search: debouncedSearch || undefined,
          category: category !== "All" ? category : undefined,
          payment_method: paymentMethodFilter !== "All" ? paymentMethodFilter : undefined,
          txn_type:
            transactionTypeFilter === "credit"
              ? "income"
              : transactionTypeFilter === "debit"
                ? "expense"
                : undefined,
          start_date: dateRange.start || undefined,
          end_date: dateRange.end || undefined,
          page,
          page_size: PAGE_SIZE,
          sort_by: sortBy,
          sort_order: sortOrder,
        },
      });
      // Sorting happens server-side across the WHOLE result set. Sorting the
      // current page here would only reorder the visible rows, so "Amount ↓"
      // would show the biggest of these 15, not the biggest overall.
      return data;
    },
  });

  const data = transactionsQuery.data || { items: [], total: 0, pages: 1 };
  const loading = transactionsQuery.isLoading;
  const titleHistoryQuery = useQuery({
    queryKey: ["transaction-description-titles"],
    queryFn: async () => {
      const { data } = await api.get("/transactions/titles");
      return data.titles || [];
    },
    enabled: modalOpen,
    staleTime: 30 * 60 * 1000,
  });

  const descriptionSuggestions = React.useMemo(() => {
    const query = form.description.trim().toLocaleLowerCase();
    if (!query) return [];
    return (titleHistoryQuery.data || [])
      .filter((title) => title.toLocaleLowerCase().includes(query) && title.toLocaleLowerCase() !== query)
      .slice(0, 6);
  }, [form.description, titleHistoryQuery.data]);

  const selectDescriptionSuggestion = React.useCallback((description) => {
    setForm((current) => ({ ...current, description }));
    setDescriptionFocused(false);
    setActiveDescriptionSuggestion(0);
  }, []);


  React.useEffect(() => {
    api.get("/categories/")
      .then((r) => setCategories(r.data.categories))
      .catch(() => {});
    api.get("/categories/payment-methods")
      .then((r) => r.data?.methods?.length && setPaymentMethods(r.data.methods))
      .catch(() => {});
  }, []);

  // Reset to page 1 when filters change (skip resetting when jumping to a highlighted txn page).
  React.useEffect(() => {
    if (pendingHighlight && pageLookupIdRef.current === pendingHighlight.id) {
      return;
    }
    setPage(1);
    setSelected(new Set());
  }, [debouncedSearch, category, paymentMethodFilter, transactionTypeFilter, dateRange, sortBy, sortOrder]);

  // Receive highlight requests from the global search summary view (both on mount and live).
  React.useEffect(() => {
    const startHighlight = (target: HighlightTxnTarget | null) => {
      if (!target?.id) return;
      pageLookupIdRef.current = null;
      setPendingHighlight(target);
      // Clear filters so the target transaction is reachable inside the full ledger.
      setSearch("");
      setCategory("All");
      setPaymentMethodFilter("All");
      setTransactionTypeFilter("All");
      setDateRange({ start: "", end: "" });
    };

    const initial = consumeTransactionHighlight();
    if (initial) startHighlight(initial);

    const onHighlight = (e: Event) => {
      const detail = (e as CustomEvent<HighlightTxnTarget>).detail;
      startHighlight(detail);
    };
    window.addEventListener("transaction:highlight", onHighlight);
    return () => {
      window.removeEventListener("transaction:highlight", onHighlight);
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    };
  }, [setSearch]);

  // Once the ledger finishes loading, locate the requested row (switching pages if needed),
  // scroll it into view, and trigger a 2.6s glow-up highlight animation.
  React.useEffect(() => {
    if (!pendingHighlight || transactionsQuery.isFetching) return;
    if (debouncedSearch || category !== "All" || paymentMethodFilter !== "All" || transactionTypeFilter !== "All" || dateRange.start || dateRange.end) {
      return;
    }

    const match = (data.items || []).find((t) => t.id === pendingHighlight.id);
    if (match) {
      setHighlightedId(pendingHighlight.id);
      setPendingHighlight(null);
      pageLookupIdRef.current = null;
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedId(null);
      }, 2800);
      window.requestAnimationFrame(() => {
        const el = document.querySelector(`[data-testid="txn-row-${match.id}"]`);
        if (el && typeof el.scrollIntoView === "function") {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
      return;
    }

    if (pageLookupIdRef.current === pendingHighlight.id) {
      setPendingHighlight(null);
      pageLookupIdRef.current = null;
      return;
    }

    let cancelled = false;
    pageLookupIdRef.current = pendingHighlight.id;
    api
      .get("/transactions/", {
        params: {
          page: 1,
          page_size: 2500,
          sort_by: sortBy,
          sort_order: sortOrder,
        },
      })
      .then((res) => {
        if (cancelled) return;
        const allItems = res.data?.items || [];
        const idx = allItems.findIndex((t) => t.id === pendingHighlight.id);
        if (idx >= 0) {
          const targetPage = Math.floor(idx / PAGE_SIZE) + 1;
          if (targetPage !== page) {
            setPage(targetPage);
          } else {
            setPendingHighlight(null);
            pageLookupIdRef.current = null;
          }
        } else {
          setPendingHighlight(null);
          pageLookupIdRef.current = null;
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPendingHighlight(null);
          pageLookupIdRef.current = null;
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pendingHighlight, transactionsQuery.isFetching, data.items, debouncedSearch, category, paymentMethodFilter, transactionTypeFilter, dateRange, sortBy, sortOrder, page]);

  const handleSort = (field) => {
    if (sortBy === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortBy(field);
      setSortOrder("desc");
    }
  };

  const onDrop = React.useCallback(async (files) => {
    if (!files.length) return;
    setUploading(true);
    setUploadStage("uploading");
    setUploadProgress(0);
    setUploadMessage("Analyzing file structure…");
    // Keep the actual File around — the preview response is just JSON metadata
    // and doesn't carry the bytes back for the confirm step.
    setUploadFile(files[0]);

    const fd = new FormData();
    fd.append("file", files[0]);
    try {
      // First, preview the file to show column mapping
      const { data: preview } = await api.post("/upload-excel/preview", fd);
      setColumnPreview(preview);
      setColumnMapping(preview.mapping || {});
      setUploadStage("preview");
      setUploadProgress(100);
      setUploadMessage("Review column mapping before import");
      return; // Wait for user to confirm
    } catch (e) {
      toast.error("Failed to preview file");
      setUploading(false);
      return;
    }
  }, []);

  const confirmUpload = React.useCallback(async (file) => {
    if (!file) {
      toast.error("No file selected. Please drop your file again.");
      return;
    }
    
    setUploadStage("uploading");
    setUploadProgress(0);
    setUploadMessage("Uploading your file…");
    
    const fd = new FormData();
    fd.append("file", file);
    fd.append("mapping", JSON.stringify(columnMapping));

    const startedAt = Date.now();
    try {
      // Replacing transactions is destructive, so create a downloadable recovery copy first.
      setUploadMessage("Creating a safety backup before replacement...");
      const { data: backup } = await api.get("/backup", { timeout: 30000 });
      const backupBlob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const backupUrl = window.URL.createObjectURL(backupBlob);
      const backupLink = document.createElement("a");
      backupLink.href = backupUrl;
      backupLink.download = `batua-backup-before-import-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(backupLink);
      backupLink.click();
      backupLink.remove();
      window.URL.revokeObjectURL(backupUrl);

      setUploadMessage("Uploading your file...");
      // Kick off the staged background job.
      const { data: start } = await api.post(
        `/upload-excel/start?replace=true&use_ai=${aiCategorize ? "true" : "false"}`,
        fd,
        {
          timeout: 300000,
          onUploadProgress: (progressEvent) => {
            if (!progressEvent.total) return;
            const pct = Math.round((progressEvent.loaded * 100) / progressEvent.total);
            const mapped = Math.round((pct / 100) * 25);
            setUploadProgress((p) => Math.max(p, mapped));
          },
        }
      );
      const taskId = start.task_id;
      // Poll backend progress every 400ms until complete or error.
      const tick = async () => {
        try {
          const { data } = await api.get(`/upload-progress/${taskId}`, { timeout: 15000 });
          setUploadStage(data.stage);
          setUploadProgress(data.progress ?? 0);
          if (data.message) setUploadMessage(data.message);
          if (data.stage === "complete") {
            return true;
          }
          if (data.stage === "error") {
            throw new Error(data.error || "Upload failed");
          }
          return false;
        } catch (err) {
          if (err?.response?.status === 404) {
            throw new Error("Upload progress lost. Please try again.");
          }
          // Transient network blip — keep polling.
          return false;
        }
      };
      // Add safety timeout to prevent infinite polling (max 5 minutes)
      const maxPollTime = 300000; // 5 minutes
      const startTime = Date.now();
      // eslint-disable-next-line no-constant-condition
      while (true) {
        // Stop polling once the page has unmounted (user navigated away).
        if (!aliveRef.current) return;
        if (Date.now() - startTime > maxPollTime) {
          throw new Error("Upload timed out after 5 minutes");
        }
        // eslint-disable-next-line no-await-in-loop
        const done = await tick();
        if (done) break;
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setTimeout(r, 400));
      }
      if (!aliveRef.current) return;
      const finalState = (await api.get(`/upload-progress/${taskId}`)).data;
      const result = finalState.result || {};
      const totalSecs = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
      toast.success(
        `Imported ${result.inserted ?? 0} transactions in ${totalSecs}s (replaced previous data)` +
          (result.skipped ? ` · skipped ${result.skipped} duplicates` : "")
      );
      invalidateAll();
      // Hold "complete" state briefly so users see the success.
      setTimeout(() => {
        if (!aliveRef.current) return;
        setUploading(false);
        setUploadProgress(0);
        setUploadStage("uploading");
        setUploadMessage("");
        setUploadFile(null);
      }, 1200);
    } catch (e) {
      const msg = e.response?.data?.detail || e.message || "Upload failed";
      setUploadStage("error");
      setUploadMessage(msg);
      toast.error(msg);
      // Keep error state visible for a bit so users can read it.
      setTimeout(() => {
        if (!aliveRef.current) return;
        setUploading(false);
        setUploadFile(null);
      }, 2500);
    }
  }, [invalidateAll, aiCategorize, columnMapping]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    // While an upload/preview panel is showing, don't let clicks on the root
    // re-open the native file picker — "Confirm & Import" would otherwise
    // bubble up and pop the dialog open again.
    noClick: uploading,
    accept: {
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
      "application/vnd.ms-excel": [".xls"],
      "text/csv": [".csv"],
    },
    multiple: false,
  });

  const toggleSelect = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const allChecked = data.items.length > 0 && data.items.every((t) => selected.has(t.id));
  const toggleAll = () => {
    if (allChecked) setSelected(new Set());
    else setSelected(new Set(data.items.map((t) => t.id)));
  };

  const openAdd = () => {
    setEditing(null);
    setPriceEditing(false);
    setForm({ ...EMPTY, date: new Date().toISOString().slice(0, 10) });
    setModalOpen(true);
  };
  const openEdit = (txn) => {
    setEditing(txn);
    setPriceEditing(false);
    setForm({ ...txn, price: Number(unitPrice(txn).toFixed(2)) });
    setModalOpen(true);
  };

  const [saving, setSaving] = React.useState(false);

  const saveForm = async () => {
    if (!form.date) return toast.error("Enter a valid date");
    if (saving) return;
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/transactions/${editing.id}`, form);
        toast.success("Transaction updated");
      } else {
        await api.post("/transactions/", form);
        toast.success("Transaction added");
      }
      setModalOpen(false);
      invalidateAll();
    } catch (e) {
      toast.error("Save failed");
    } finally {
      setSaving(false);
    }
  };

  // Re-insert deleted rows (new ids — content is what matters). Powers the
  // "Undo" action on delete toasts. Strip server-managed keys before posting.
  const restoreTxns = async (txns) => {
    try {
      const clean = txns.map((t) => ({
        date: t.date,
        description: t.description,
        amount: t.amount,
        category: t.category || "Other",
        payment_method: t.payment_method || "",
        quantity: t.quantity || 1,
        price: t.price,
        price_text: t.price_text || "",
        notes: t.notes || "",
      }));
      await api.post("/transactions/bulk", { items: clean });
      toast.success(clean.length === 1 ? "Transaction restored" : `Restored ${clean.length} transactions`);
      invalidateAll();
    } catch (e) {
      toast.error("Restore failed");
    }
  };

  // Staged deletion: a click never deletes directly — it opens the shared
  // confirmation, and only a confirmed action hits the API. Single-row and
  // bulk share the same flow.
  const [deleteRequest, setDeleteRequest] = React.useState<{ ids: string[] } | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const requestDeleteOne = (id: string) => setDeleteRequest({ ids: [id] });

  const requestBulkDelete = () => {
    if (selected.size > 0) setDeleteRequest({ ids: Array.from(selected) as string[] });
  };

  const confirmDelete = async () => {
    if (!deleteRequest) return;
    const { ids } = deleteRequest;
    const isBulk = ids.length > 1;
    // Only rows visible on this page can be captured for undo; if the
    // selection spans pages we skip the offer rather than half-restore.
    const captured = data.items.filter((t) => ids.includes(t.id));
    const canUndo = captured.length === ids.length;
    setDeleting(true);
    try {
      if (isBulk) {
        await api.post("/transactions/bulk-delete", { ids });
      } else {
        await api.delete(`/transactions/${ids[0]}`);
      }
      setSelected(new Set());
      setDeleteRequest(null);
      invalidateAll();
      toast.success(
        isBulk ? `Deleted ${ids.length} transactions` : "Transaction deleted",
        canUndo
          ? { duration: 7000, action: { label: "Undo", onClick: () => restoreTxns(captured) } }
          : undefined
      );
    } catch (e) {
      toast.error(isBulk ? "Bulk delete failed" : "Delete failed");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="page-enter space-y-6">
      <PageHeader
        title="Transactions"
        subtitle="Add, import, search and manage every entry"
      />

      <NLInputBar onSaved={invalidateAll} />

      {/* Upload zone */}
      <div
        {...getRootProps()}
        data-testid="excel-dropzone"
        className={cn(
          "rounded-xl border-2 border-dashed p-6 transition-colors",
          uploading
            ? "border-primary/50 bg-primary/5 cursor-default"
            : "border-border hover:border-primary/50 cursor-pointer",
          !uploading && isDragActive && "border-primary bg-primary/5"
        )}
      >
        <input {...getInputProps()} data-testid="excel-input" />
        {uploading ? (
          <div className="space-y-4" data-testid="upload-progress-panel">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                <span>Importing your file…</span>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={(e) => { e.stopPropagation(); setUploading(false); setUploadStage("uploading"); setUploadProgress(0); setUploadMessage(""); setColumnPreview(null); setUploadFile(null); toast.info("Upload cancelled"); }}
                className="h-7 w-7"
                title="Hide panel (upload will keep running)"
                data-testid="upload-hide-btn"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            
            {uploadStage === "preview" && columnPreview && (
              <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Column Mapping</h3>
                  <Badge variant="outline">{columnPreview.format}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  We detected these columns. Confirm the mapping before importing.
                </p>
                <div className="space-y-2">
                  {columnPreview.format === "stacked" ? (
                    <div className="space-y-2">
                      {Object.entries(columnMapping).map(([field, column]) => (
                        <div key={field} className="flex items-center justify-between text-sm">
                          <span className="font-medium capitalize">{field.replace('_', ' ')}:</span>
                          <span className="text-muted-foreground">{String(column)}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                      {["date", "description", "amount", "debit", "credit", "category", "payment_method", "quantity", "unit_price"].map((field) => (
                        <div key={field} className="flex items-center justify-between text-sm gap-2">
                          <span className="font-medium capitalize text-muted-foreground text-xs">{field.replace('_', ' ')}:</span>
                          <select
                            value={columnMapping[field] || ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setColumnMapping((prev) => ({
                                ...prev,
                                [field]: val || undefined,
                              }));
                            }}
                            className="h-8 rounded-lg border border-input bg-background px-2 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring w-40 truncate"
                          >
                            <option value="">(None)</option>
                            {(columnPreview.columns || []).map((col) => (
                              <option key={col} value={col}>{col}</option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex gap-2 pt-2">
                  <Button
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setColumnPreview(null);
                      setUploadFile(null);
                      setUploading(false);
                      setUploadStage("uploading");
                    }}
                    variant="outline"
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    onClick={(e) => { e.stopPropagation(); confirmUpload(uploadFile); }}
                    data-testid="confirm-mapping-btn"
                  >
                    Confirm & Import
                  </Button>
                </div>
              </div>
            )}
            
            {uploadStage !== "preview" && (
              <UploadProgress stage={uploadStage} progress={uploadProgress} message={uploadMessage} />
            )}
            
            {uploadStage !== "preview" && (
              <p className="text-center text-[11px] text-muted-foreground">
                You can keep using Batua — we'll refresh transactions when import finishes.
              </p>
            )}
          </div>
        ) : (
          <div className="flex cursor-pointer flex-col items-center justify-center text-center">
            <UploadCloud className="h-7 w-7 text-muted-foreground" />
            <p className="mt-2 text-sm font-medium">
              {isDragActive
                ? "Drop your file"
                : "Drag & drop an Excel or CSV file, or click to browse"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Auto-detects columns, debit/credit & dates · understands most bank statements
            </p>
          </div>
        )}
      </div>

      {/* Import options */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-border bg-card/40 px-4 py-2.5 text-sm">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Import options
        </span>
        <label className="flex cursor-pointer items-center gap-2" data-testid="opt-ai">
          <Checkbox checked={aiCategorize} onCheckedChange={setAiCategorize} />
          <span>Smart categorize with AI <span className="text-muted-foreground">(slower)</span></span>
        </label>
        <span className="text-xs text-amber-600 dark:text-amber-400">
          Each upload replaces all existing transactions with the new file — no duplicates.
        </span>
      </div>

      {/* Toolbar */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-4">
          {/* Filters */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-56">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  data-testid="txn-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search description…"
                  className="pl-9"
                />
              </div>
              <select
                data-testid="txn-category-filter"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={selectClass}
              >
                <option value="All">ALL CATEGORIES</option>
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select
                value={transactionTypeFilter}
                onChange={(e) => setTransactionTypeFilter(e.target.value)}
                className={selectClass}
              >
                <option value="All">ALL TYPES</option>
                <option value="credit">CREDIT</option>
                <option value="debit">DEBIT</option>
              </select>
              <select
                value={paymentMethodFilter}
                onChange={(e) => setPaymentMethodFilter(e.target.value)}
                className={selectClass}
              >
                <option value="All">ALL PAYMENT METHODS</option>
                <option value="UPI">UPI</option>
                <option value="Cash">CASH</option>
                <option value="Card">CARD</option>
                <option value="Bank Transfer">BANK TRANSFER</option>
                <option value="Other">OTHER</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="txn-date-from" className="text-xs font-medium text-muted-foreground">From</label>
                <DateInput
                  id="txn-date-from"
                  value={dateRange.start}
                  onChange={(v) => setDateRange({ ...dateRange, start: v })}
                  className="w-36"
                />
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="txn-date-to" className="text-xs font-medium text-muted-foreground">To</label>
                <DateInput
                  id="txn-date-to"
                  value={dateRange.end}
                  onChange={(v) => setDateRange({ ...dateRange, end: v })}
                  className="w-36"
                />
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <div>
              {selected.size > 0 && (
                <Button variant="destructive" size="sm" onClick={requestBulkDelete} data-testid="bulk-delete-btn">
                  <Trash2 className="h-4 w-4" /> Delete ({selected.size})
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <React.Suspense fallback={<Button variant="outline" size="sm" disabled><Download className="h-4 w-4" /> Export</Button>}>
                <ExportDialog
                  trigger={
                    <Button variant="outline" size="sm" data-testid="export-btn">
                      <Download className="h-4 w-4" /> Export
                    </Button>
                  }
                />
              </React.Suspense>
              <Button variant="outline" size="sm" onClick={() => setReceiptModalOpen(true)} data-testid="scan-receipt-btn">
                <Camera className="h-4 w-4" /> Scan Receipt
              </Button>
              <Button size="sm" onClick={openAdd} data-testid="add-txn-btn">
                <Plus className="h-4 w-4" /> Add
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="w-10 p-3"><Checkbox checked={allChecked} onCheckedChange={toggleAll} /></th>
                  <th className="p-3 cursor-pointer hover:text-foreground" onClick={() => handleSort("date")}>
                    Date {sortBy === "date" && (sortOrder === "asc" ? "↑" : "↓")}
                  </th>
                  <th className="p-3 cursor-pointer hover:text-foreground" onClick={() => handleSort("description")}>
                    Description {sortBy === "description" && (sortOrder === "asc" ? "↑" : "↓")}
                  </th>
                  <th className="p-3 cursor-pointer hover:text-foreground" onClick={() => handleSort("category")}>
                    Category {sortBy === "category" && (sortOrder === "asc" ? "↑" : "↓")}
                  </th>
                  <th className="p-3 cursor-pointer hover:text-foreground" onClick={() => handleSort("payment_method")}>
                    Payment {sortBy === "payment_method" && (sortOrder === "asc" ? "↑" : "↓")}
                  </th>
                  <th className="p-3 cursor-pointer hover:text-foreground" onClick={() => handleSort("quantity")}>
                    Qty {sortBy === "quantity" && (sortOrder === "asc" ? "↑" : "↓")}
                  </th>
                  <th className="p-3 text-right cursor-pointer hover:text-foreground" onClick={() => handleSort("price")}>
                    Price {sortBy === "price" && (sortOrder === "asc" ? "↑" : "↓")}
                  </th>
                  <th className="p-3 cursor-pointer hover:text-foreground" onClick={() => handleSort("amount")}>
                    Type {sortBy === "amount" && (sortOrder === "asc" ? "↑" : "↓")}
                  </th>
                  <th className="p-3 text-right cursor-pointer hover:text-foreground" onClick={() => handleSort("amount")}>
                    Amount {sortBy === "amount" && (sortOrder === "asc" ? "↑" : "↓")}
                  </th>
                  <th className="w-20 p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={10} className="p-8 text-center text-muted-foreground">Loading…</td></tr>
                ) : transactionsQuery.isError ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-destructive">
                      Couldn&apos;t load transactions.
                      <button
                        type="button"
                        onClick={() => transactionsQuery.refetch()}
                        className="ml-2 font-medium underline underline-offset-2 hover:no-underline"
                      >
                        Retry
                      </button>
                    </td>
                  </tr>
                ) : data.items.length === 0 ? (
                  <tr><td colSpan={10} className="p-8 text-center text-muted-foreground">No transactions found.</td></tr>
                ) : (
                  data.items.map((t) => (
                    <tr
                      key={t.id}
                      data-testid={`txn-row-${t.id}`}
                      className={cn(
                        "border-b border-border/60 transition-colors hover:bg-accent/40",
                        highlightedId === t.id && "txn-row-glow"
                      )}
                    >
                      <td className="p-3"><Checkbox checked={selected.has(t.id)} onCheckedChange={() => toggleSelect(t.id)} /></td>
                      <td className="whitespace-nowrap p-3 text-muted-foreground">{formatDate(t.date)}</td>
                      <td className="p-3 font-medium">{t.description}</td>
                      <td className="p-3">
                        <Badge variant="outline" className="gap-1.5 whitespace-nowrap">
                          <span className="inline-block h-2 w-2 rounded-full" style={{ background: categoryColor(t.category) }} />
                          {t.category}
                        </Badge>
                      </td>
                      <td className="p-3 text-muted-foreground">{t.payment_method || "—"}</td>
                      <td className="p-3 text-center font-medium tabular-nums text-muted-foreground">{t.quantity ?? 1}</td>
                      <td className="whitespace-nowrap p-3 text-right tabular-nums text-muted-foreground" data-testid={`price-${t.id}`}>
                        {priceDisplay(t) ?? formatINR(unitPrice(t))}
                        {!priceDisplay(t) && (t.quantity ?? 1) > 1 && <span className="text-[10px] text-muted-foreground/70"> /item</span>}
                      </td>
                      <td className="p-3">
                        <Badge variant={t.amount >= 0 ? "success" : "secondary"} data-testid={`type-${t.id}`}>
                          {t.amount >= 0 ? "Credit" : "Debit"}
                        </Badge>
                      </td>
                      <td className={cn("whitespace-nowrap p-3 text-right tabular-nums font-medium", t.amount >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500")}>
                        {formatINR(t.amount)}
                      </td>
                      <td className="p-3">
                        <div className="flex justify-end gap-1">
                          <button onClick={() => openEdit(t)} data-testid={`edit-${t.id}`} className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground">
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button onClick={() => requestDeleteOne(t.id)} data-testid={`delete-${t.id}`} aria-label="Delete transaction" className="rounded-md p-1.5 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-500">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Pagination */}
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>{data.total} transactions</span>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} data-testid="prev-page">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="tabular-nums">Page {data.page || page} of {data.pages || 1}</span>
          <Button variant="outline" size="icon" disabled={page >= (data.pages || 1)} onClick={() => setPage((p) => p + 1)} data-testid="next-page">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Add / Edit modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent onClose={() => setModalOpen(false)} data-testid="txn-modal">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Transaction" : "Add Transaction"}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Date" full>
              <DateInput value={form.date} onChange={(v) => setForm({ ...form, date: v })} data-testid="form-date" />
            </Field>
            <Field label="Description" full>
              <div className="relative">
                <Input
                  value={form.description}
                  onChange={(e) => {
                    setForm({ ...form, description: e.target.value });
                    setActiveDescriptionSuggestion(0);
                  }}
                  onFocus={() => setDescriptionFocused(true)}
                  onBlur={() => window.setTimeout(() => setDescriptionFocused(false), 100)}
                  onKeyDown={(e) => {
                    if (!descriptionSuggestions.length) return;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setActiveDescriptionSuggestion((index) => (index + 1) % descriptionSuggestions.length);
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setActiveDescriptionSuggestion((index) => (index - 1 + descriptionSuggestions.length) % descriptionSuggestions.length);
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      selectDescriptionSuggestion(descriptionSuggestions[activeDescriptionSuggestion]);
                    } else if (e.key === "Escape") {
                      setDescriptionFocused(false);
                    }
                  }}
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={descriptionFocused && descriptionSuggestions.length > 0}
                  aria-controls="transaction-description-suggestions"
                  data-testid="form-description"
                />
                {descriptionFocused && descriptionSuggestions.length > 0 && (
                  <div
                    id="transaction-description-suggestions"
                    role="listbox"
                    className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border border-border bg-popover p-1 shadow-lg"
                  >
                    {descriptionSuggestions.map((title, index) => (
                      <button
                        key={title}
                        type="button"
                        role="option"
                        aria-selected={index === activeDescriptionSuggestion}
                        className={cn(
                          "block w-full rounded-sm px-3 py-2 text-left text-sm outline-none transition-colors",
                          index === activeDescriptionSuggestion ? "bg-accent text-accent-foreground" : "hover:bg-muted"
                        )}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => selectDescriptionSuggestion(title)}
                        data-testid={`form-description-suggestion-${index}`}
                      >
                        {title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </Field>
            <Field label="Type">
              <select
                value={form.amount >= 0 ? "credit" : "debit"}
                onChange={(e) => {
                  const mag = Math.abs(form.amount) || 0;
                  setForm({ ...form, amount: e.target.value === "credit" ? mag : -mag });
                }}
                data-testid="form-type"
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="credit">Credit (income)</option>
                <option value="debit">Debit (expense)</option>
              </select>
            </Field>
            <Field label="Amount (₹)">
              <Input
                type="number"
                value={Math.abs(form.amount)}
                onChange={(e) => {
                  const mag = Math.abs(parseFloat(e.target.value) || 0);
                  const qty = form.quantity > 0 ? form.quantity : 1;
                  setForm({
                    ...form,
                    amount: form.amount < 0 ? -mag : mag,
                    price: round2(mag / qty),
                    price_text: "",
                  });
                }}
                data-testid="form-amount"
              />
            </Field>
            <Field label="Category">
              <SearchableSelect
                value={form.category}
                options={categories}
                onChange={(v) => setForm({ ...form, category: v })}
                placeholder="Choose category…"
                search
                allowCustom
                data-testid="form-category"
              />
            </Field>
            <Field label="Payment Method">
              <SearchableSelect
                value={form.payment_method}
                options={paymentMethods}
                onChange={(v) => setForm({ ...form, payment_method: v })}
                placeholder="Choose or type…"
                allowCustom
                data-testid="form-payment"
              />
            </Field>
            <Field label="Quantity">
              <Input
                type="number"
                min="1"
                value={form.quantity ?? 1}
                onChange={(e) => {
                  const val = parseInt(e.target.value) || 1;
                  const qty = val > 0 ? val : 1;
                  setForm({ ...form, quantity: qty, price: round2(Math.abs(form.amount) / qty), price_text: "" });
                }}
                data-testid="form-quantity"
              />
            </Field>
            <Field label="Price / item (₹)">
              <Input
                type="text"
                inputMode="decimal"
                placeholder="e.g. 10, 12+15+48, 15*2"
                value={priceEditing ? (form.price_text ?? "") : (form.price_text || String(form.price ?? 0))}
                onChange={(e) => {
                  const raw = e.target.value;
                  const qty = form.quantity > 0 ? form.quantity : 1;

                  // A bare number is a per-item price → total = price × qty.
                  // An expression like "12+15+48" is the basket total → just
                  // added, never multiplied by the quantity.
                  const bd = priceBreakdown(raw, qty);
                  if (bd === null) {
                    // Mid-typing an expression (e.g. "10+") won't evaluate yet
                    // — keep showing exactly what was typed.
                    setPriceEditing(true);
                    setForm({ ...form, price_text: raw });
                    return;
                  }
                  setPriceEditing(false);
                  setForm({
                    ...form,
                    price: bd.price,
                    price_text: bd.isBare ? "" : raw,
                    amount: (form.amount < 0 ? -1 : 1) * bd.mag,
                  });
                }}
                data-testid="form-price"
              />
              {form.price_text ? (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  = <span className="font-medium tabular-nums">{formatINR(Math.abs(form.amount || 0))}</span> total
                </p>
              ) : null}
            </Field>
            <Field label="Notes">
              <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} data-testid="form-notes" />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button onClick={saveForm} disabled={saving} data-testid="form-save">{saving ? "Saving…" : editing ? "Update" : "Add"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Receipt Scan Dialog */}
      <Dialog open={receiptModalOpen} onOpenChange={setReceiptModalOpen}>
        <DialogContent
          onClose={() => setReceiptModalOpen(false)}
          data-testid="receipt-modal"
          className="max-w-2xl"
        >
          <React.Suspense fallback={<div className="p-8 text-center text-sm text-muted-foreground">Loading scanner...</div>}>
            <ReceiptScanner
              onTextExtracted={handleReceiptTextExtracted}
              onClose={() => setReceiptModalOpen(false)}
            />
          </React.Suspense>
        </DialogContent>
      </Dialog>

      {/* Destructive actions require explicit confirmation */}
      <ConfirmDialog
        open={Boolean(deleteRequest)}
        onOpenChange={(o) => !o && setDeleteRequest(null)}
        title={
          deleteRequest && deleteRequest.ids.length > 1
            ? `Delete ${deleteRequest.ids.length} transactions?`
            : "Delete this transaction?"
        }
        description="This permanently removes it from your ledger. You can undo right after from the toast."
        confirmLabel={deleteRequest && deleteRequest.ids.length > 1 ? "Delete all" : "Delete"}
        busy={deleting}
        onConfirm={confirmDelete}
        testId="delete-txn-dialog"
      />
    </div>
  );
}

function Field({ label, children, full }: any) {
  return (
    <label className={cn("flex flex-col gap-1.5", full && "col-span-2")}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
