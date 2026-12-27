import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  LayoutDashboard,
  ReceiptText,
  ChartColumnBig,
  Wallet,
  Target,
  Users,
  Settings as SettingsIcon,
  Moon,
  Sun,
  Brain,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  LogOut,
  Search,
  ArrowLeft,
  ArrowRight,
  AlertCircle,
} from "lucide-react";

import { api, formatINR, formatDate, categoryColor } from "@/lib/utils-finance";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

// Lazy-load Tour & its steps so initial dashboard paint is not blocked by tour bundle
const Tour = React.lazy(() => import("@/components/Tour"));

import { ThemeContext } from "@/App";
import Logo from "@/components/Logo";
import ManageProfileMenu from "@/components/ManageProfileMenu";
import { useAuth } from "@/components/Auth";
import { cn } from "@/lib/utils";
import { spring } from "@/lib/motion";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { useDebounce } from "@/hooks/useDebounce";
import UserGuide from "@/components/UserGuide";
import CommandPalette from "@/components/CommandPalette";
import MonthlyStatementModal from "@/components/MonthlyStatementModal";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { useScrollDirection } from "@/hooks/useScrollDirection";

/**
 * Cross-page transaction search, shared by the top navbar and any page
 * that wants to consume it (Transactions reads it today). Kept in one
 * module-level store so every Layout instance — and the tests — agree.
 */
type SearchListener = (value: string) => void;
type OpenListener = (open: boolean) => void;
export interface HighlightTxnTarget {
  id: string;
  date?: string;
  description?: string;
}

const searchListeners = new Set<SearchListener>();
const searchOpenListeners = new Set<OpenListener>();
const overlayClearListeners = new Set<() => void>();
let sharedSearchValue = "";
let sharedSearchOpen = false;
let pendingHighlightTxn: HighlightTxnTarget | null = null;

export function getNavSearch(): string {
  return sharedSearchValue;
}

export function setNavSearch(value: string): void {
  sharedSearchValue = value;
  searchListeners.forEach((listener) => listener(value));
}

export function isNavSearchOpen(): boolean {
  return sharedSearchOpen;
}

export function openNavSearch(): void {
  if (sharedSearchOpen) return;
  sharedSearchOpen = true;
  searchOpenListeners.forEach((listener) => listener(true));
}

export function closeNavSearch(): void {
  if (!sharedSearchOpen) return;
  sharedSearchOpen = false;
  searchOpenListeners.forEach((listener) => listener(false));
}

export function clearAllNavSearch(): void {
  setNavSearch("");
  overlayClearListeners.forEach((listener) => listener());
}

export function requestTransactionHighlight(txn: HighlightTxnTarget): void {
  pendingHighlightTxn = txn;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("transaction:highlight", { detail: txn }));
  }
}

export function consumeTransactionHighlight(): HighlightTxnTarget | null {
  const target = pendingHighlightTxn;
  pendingHighlightTxn = null;
  return target;
}

export function useNavSearch(): [string, (value: string) => void] {
  const [value, setValue] = useState(sharedSearchValue);
  useEffect(() => {
    const listener: SearchListener = setValue;
    searchListeners.add(listener);
    return () => {
      searchListeners.delete(listener);
    };
  }, []);
  return [value, setNavSearch];
}

export function useNavSearchOpen(): boolean {
  const [open, setOpen] = useState(sharedSearchOpen);
  useEffect(() => {
    const listener: OpenListener = setOpen;
    searchOpenListeners.add(listener);
    return () => {
      searchOpenListeners.delete(listener);
    };
  }, []);
  return open;
}

/** Routes that show the navbar search box — Dashboard and Transactions only. */
const SEARCH_ROUTES = ["/dashboard", "/transactions"] as const;

function routeHasSearch(pathname: string): boolean {
  return SEARCH_ROUTES.some((r) => pathname.startsWith(r));
}

/** Shared deceleration curve matching the visual system. */
const SEARCH_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

interface SearchTxnItem {
  id: string;
  description: string;
  amount: number | string;
  date: string;
  category?: string;
  payment_method?: string;
  quantity?: number;
  price?: number;
  price_text?: string;
  notes?: string;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable ||
    target.contentEditable === "true" ||
    Boolean(target.closest("[contenteditable='true']"))
  );
}

/**
 * Refined resting navbar search trigger — rendered on Dashboard and Transactions.
 * Clicking, focusing, or typing opens the single shared ExpandedSearchOverlay
 * (larger, slightly lower) so desktop and mobile never fire duplicate requests.
 */
function NavSearchBar({
  className,
  placeholder = "Search transactions…",
}: {
  className?: string;
  placeholder?: string;
}) {
  const [value] = useNavSearch();
  const isExpanded = useNavSearchOpen();
  const reduce = useReducedMotion();
  const inputRef = React.useRef<HTMLInputElement>(null);

  const handleOpen = () => {
    openNavSearch();
    inputRef.current?.blur();
  };

  return (
    <motion.div
      role="search"
      aria-label="Search transactions"
      animate={
        isExpanded
          ? reduce
            ? { opacity: 0.2 }
            : { opacity: 0.16, scale: 0.97, y: 4 }
          : { opacity: 1, scale: 1, y: 0 }
      }
      transition={{ duration: reduce ? 0.15 : 0.3, ease: SEARCH_EASE }}
      className={cn("relative w-full", className)}
    >
      <div
        onClick={handleOpen}
        className={cn(
          "group relative flex w-full cursor-text items-center rounded-full border border-border/50 bg-muted/40",
          "shadow-[inset_0_1px_0_0_hsl(var(--foreground)/0.04)]",
          "transition-[background-color,border-color,box-shadow] duration-200 ease-decel",
          "hover:border-border/80 hover:bg-muted/65 hover:shadow-[0_4px_18px_-8px_hsl(var(--primary)/0.22),inset_0_1px_0_0_hsl(var(--foreground)/0.05)]"
        )}
      >
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground/75 transition-colors duration-200 group-hover:text-primary" />
        <input
          ref={inputRef}
          type="search"
          data-testid="nav-search"
          aria-label={placeholder}
          aria-expanded={isExpanded}
          aria-controls="expanded-nav-search"
          value={value}
          onChange={(e) => {
            setNavSearch(e.target.value);
            openNavSearch();
          }}
          onFocus={handleOpen}
          placeholder={placeholder}
          className={cn(
            "h-10 w-full cursor-text appearance-none overflow-hidden text-ellipsis whitespace-nowrap rounded-full bg-transparent pl-10 text-sm font-medium text-foreground",
            value ? "pr-10" : "pr-4",
            "[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden [&::-ms-clear]:hidden",
            "placeholder:font-normal placeholder:text-muted-foreground/70",
            "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          )}
        />
        {value ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              clearAllNavSearch();
            }}
            aria-label="Clear search"
            className="absolute right-2 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground active:scale-[0.96]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    </motion.div>
  );
}

/**
 * Memoized row using pure CSS :hover so moving the pointer across results
 * triggers zero React re-renders and stays locked at 60fps.
 */
const SearchResultRow = React.memo(function SearchResultRow({
  txn,
  isKeyboardActive,
  onSelect,
}: {
  txn: SearchTxnItem;
  isKeyboardActive: boolean;
  onSelect: (txn: SearchTxnItem) => void;
}) {
  const isIncome = Number(txn.amount) > 0;
  return (
    <button
      type="button"
      role="option"
      aria-selected={isKeyboardActive}
      onClick={() => onSelect(txn)}
      className={cn(
        "flex w-full cursor-pointer items-center justify-between gap-4 rounded-xl px-4 py-3 text-left",
        "transition-colors duration-150 ease-decel",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        isKeyboardActive ? "bg-accent/70" : "hover:bg-accent/50"
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">
          {txn.description}
        </p>
        <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
          <span className="shrink-0">{formatDate(txn.date)}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: categoryColor(txn.category || "Other") }}
              aria-hidden="true"
            />
            <span className="truncate">{txn.category || "General"}</span>
          </span>
          {txn.payment_method ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="shrink-0 text-xs text-muted-foreground/90">
                {txn.payment_method}
              </span>
            </>
          ) : null}
        </div>
      </div>
      <span
        className={cn(
          "kpi-number shrink-0 font-mono text-sm font-semibold tabular-nums",
          isIncome
            ? "text-emerald-600 dark:text-emerald-400"
            : "text-rose-600 dark:text-rose-400"
        )}
      >
        {isIncome ? "+" : "−"}
        {formatINR(Math.abs(Number(txn.amount) || 0))}
      </span>
    </button>
  );
});

/**
 * Single shared expanded search overlay anchored just below the top navbar.
 * Supports direct type-anywhere capture on Dashboard and Transactions, loads
 * matching transactions right inside the card, and shows a short summary on
 * selection with a "View in transactions" jump-and-glow action.
 */
function ExpandedSearchOverlay({ splashVisible }: { splashVisible?: boolean }) {
  const isOpen = useNavSearchOpen();
  const [overlayQuery, setOverlayQuery] = useState("");
  const [selectedTxn, setSelectedTxn] = useState<SearchTxnItem | null>(null);
  const debounced = useDebounce(overlayQuery, 180);
  const location = useLocation();
  const navigate = useNavigate();
  const reduce = useReducedMotion();

  const inputRef = React.useRef<HTMLInputElement>(null);
  const isOpenRef = React.useRef(isOpen);
  const queryRef = React.useRef(overlayQuery);
  isOpenRef.current = isOpen;
  queryRef.current = overlayQuery;

  const isSearchPage = routeHasSearch(location.pathname);
  const isTransactions = location.pathname.startsWith("/transactions");

  const [searchResults, setSearchResults] = useState<{ items: SearchTxnItem[]; total: number }>({
    items: [],
    total: 0,
  });
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [availableCategories, setAvailableCategories] = useState<string[]>([]);
  const [isSearchLoading, setIsSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  // Keyboard-only active index (-1 when using pointer so mouseover causes zero re-renders).
  const [keyboardIndex, setKeyboardIndex] = useState(-1);

  const closeOverlay = React.useCallback(() => {
    isOpenRef.current = false;
    setSelectedTxn(null);
    setSelectedCategory("");
    setAvailableCategories([]);
    setKeyboardIndex(-1);
    closeNavSearch();
  }, []);

  // Keep overlay query synchronized when the main search bar is cleared externally.
  useEffect(() => {
    const onClear = () => {
      queryRef.current = "";
      setOverlayQuery("");
      setSelectedTxn(null);
      setSelectedCategory("");
      setAvailableCategories([]);
      setSearchResults({ items: [], total: 0 });
      setSearchError(null);
      setKeyboardIndex(-1);
    };
    overlayClearListeners.add(onClear);
    return () => {
      overlayClearListeners.delete(onClear);
    };
  }, []);

  // Focus the expanded input cleanly on open, keeping the caret at the end.
  useEffect(() => {
    if (!isOpen) {
      setSelectedTxn(null);
      setKeyboardIndex(-1);
      setSearchError(null);
      setIsSearchLoading(false);
      return;
    }
    const focusInput = () => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      try {
        el.setSelectionRange(len, len);
      } catch {
        // search inputs may ignore selection range in some browsers
      }
    };
    const raf = window.requestAnimationFrame(focusInput);
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen]);

  // Direct type-anywhere listener on Dashboard and Transactions.
  useEffect(() => {
    if (!isSearchPage || splashVisible) return;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape" && isOpenRef.current) {
        e.preventDefault();
        closeOverlay();
        return;
      }
      // Keep '?' for the User Guide and Space for scrolling / button presses.
      if (e.key.length !== 1 || e.key === " " || e.key === "?") return;
      if (isEditableElement(e.target)) return;
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return;

      e.preventDefault();
      if (e.key === "/") {
        if (!isOpenRef.current) {
          isOpenRef.current = true;
          queryRef.current = "";
          setOverlayQuery("");
          setSelectedTxn(null);
          openNavSearch();
        }
        return;
      }

      if (!isOpenRef.current) {
        // Fresh direct-type session: open immediately and seed with the first key.
        isOpenRef.current = true;
        queryRef.current = e.key;
        setOverlayQuery(e.key);
        setSelectedTxn(null);
        openNavSearch();
      } else {
        // Rapid keys typed before the expanded input finishes focusing append in order.
        const next = queryRef.current + e.key;
        queryRef.current = next;
        setOverlayQuery(next);
        setSelectedTxn(null);
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [isSearchPage, splashVisible, closeOverlay]);

  // Fetch live matching transactions right inside the overlay on both Dashboard and Transactions.
  useEffect(() => {
    const q = debounced.trim();
    if (!isOpen || !isSearchPage || !q) {
      setSearchResults({ items: [], total: 0 });
      setSelectedCategory("");
      setAvailableCategories([]);
      setIsSearchLoading(false);
      setSearchError(null);
      setKeyboardIndex(-1);
      return;
    }

    let cancelled = false;
    setIsSearchLoading(true);
    setSearchError(null);
    const params: Record<string, string | number> = { search: q, page_size: 8 };
    if (selectedCategory) params.category = selectedCategory;
    api
      .get("/transactions", { params })
      .then((res) => {
        if (cancelled) return;
        const list: SearchTxnItem[] = res.data?.items || (Array.isArray(res.data) ? res.data : []);
        const tot = res.data?.total ?? list.length;
        setSearchResults({ items: list, total: tot });
        if (!selectedCategory) {
          const cats = Array.from(
            new Set(list.map((t) => (t.category || "").trim()).filter(Boolean))
          ).slice(0, 6);
          setAvailableCategories(cats);
        }
        setKeyboardIndex(-1);
      })
      .catch(() => {
        if (cancelled) return;
        setSearchResults({ items: [], total: 0 });
        setSearchError("Search failed. Check your connection and try again.");
      })
      .finally(() => {
        if (!cancelled) {
          setIsSearchLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [debounced, isOpen, isSearchPage, selectedCategory]);

  const handleOpenSummary = React.useCallback((txn: SearchTxnItem) => {
    setSelectedTxn(txn);
  }, []);

  const handleViewInTransactions = React.useCallback(
    (txn: SearchTxnItem) => {
      // Clear both search bars so the ledger displays the row in context with its glow highlight.
      queryRef.current = "";
      setOverlayQuery("");
      setNavSearch("");
      setSelectedTxn(null);
      setKeyboardIndex(-1);
      isOpenRef.current = false;
      closeNavSearch();
      requestTransactionHighlight({
        id: txn.id,
        date: txn.date,
        description: txn.description,
      });
      if (!isTransactions) {
        navigate("/transactions");
      }
    },
    [isTransactions, navigate]
  );

  const handleQueryChange = (next: string) => {
    queryRef.current = next;
    setOverlayQuery(next);
    setSelectedTxn(null);
    setSelectedCategory("");
    setKeyboardIndex(-1);
    if (!next.trim() && getNavSearch()) {
      setNavSearch("");
    }
  };

  const clearOverlaySearch = () => {
    queryRef.current = "";
    setOverlayQuery("");
    setSelectedTxn(null);
    setSelectedCategory("");
    setAvailableCategories([]);
    setSearchResults({ items: [], total: 0 });
    setSearchError(null);
    setKeyboardIndex(-1);
    if (getNavSearch()) {
      setNavSearch("");
    }
    inputRef.current?.focus();
  };

  const viewAllResults = () => {
    const q = overlayQuery.trim();
    if (!q) {
      closeOverlay();
      return;
    }
    setNavSearch(q);
    closeOverlay();
    if (!isTransactions) {
      navigate("/transactions");
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const items = searchResults.items;
    if (e.key === "Escape") {
      e.preventDefault();
      if (selectedTxn) {
        setSelectedTxn(null);
      } else {
        closeOverlay();
      }
      return;
    }
    if (selectedTxn) return;
    if (items.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setKeyboardIndex((prev) => (prev + 1) % items.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setKeyboardIndex((prev) => (prev <= 0 ? items.length - 1 : prev - 1));
        return;
      }
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (keyboardIndex >= 0 && items[keyboardIndex]) {
        handleOpenSummary(items[keyboardIndex]);
      } else {
        viewAllResults();
      }
    }
  };

  const trimmedQuery = overlayQuery.trim();
  const showBody = Boolean(selectedTxn) || trimmedQuery.length > 0 || isSearchLoading || Boolean(searchError);
  const items = searchResults.items;
  const total = searchResults.total;

  const selectedIsIncome = selectedTxn ? Number(selectedTxn.amount) > 0 : false;
  const selectedQty = selectedTxn ? Math.max(1, Number(selectedTxn.quantity) || 1) : 1;
  const selectedUnitPrice =
    selectedTxn && selectedTxn.price && selectedTxn.price > 0
      ? selectedTxn.price
      : selectedTxn
        ? Math.abs(Number(selectedTxn.amount) || 0) / selectedQty
        : 0;
  const selectedPriceText = selectedTxn?.price_text
    ? /^(₹|rs\.?|inr)/i.test(selectedTxn.price_text.trim())
      ? selectedTxn.price_text.trim()
      : `₹${selectedTxn.price_text.trim()}`
    : null;

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && isSearchPage && (
        <div
          id="expanded-nav-search"
          role="search"
          aria-label="Expanded transaction search"
          className="fixed inset-0 z-50 flex flex-col items-center px-4 pt-20 sm:px-6"
        >
          {/* Single compositor blur pass — no nested blur inside the card for steady 60fps hover */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0.15 : 0.25, ease: SEARCH_EASE }}
            onClick={closeOverlay}
            aria-hidden="true"
            className="fixed inset-0 bg-background/65 backdrop-blur-sm will-change-[opacity]"
          />

          {/* Solid elevated card (no nested backdrop-blur) so row hovers stay crisp at 60fps */}
          <motion.div
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -18, scale: 0.96 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.97 }}
            transition={{ duration: reduce ? 0.15 : 0.32, ease: SEARCH_EASE }}
            className="relative z-10 w-full max-w-2xl overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xl will-change-transform"
          >
            {/* Clean elevated search input row — no Ctrl+K or Esc chrome */}
            <div className="flex items-center gap-3 px-4 py-3">
              <Search className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />

              <input
                ref={inputRef}
                type="search"
                data-testid="nav-search-expanded"
                aria-label="Search transactions…"
                value={overlayQuery}
                onChange={(e) => handleQueryChange(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder="Search transactions by merchant, category, or method…"
                className={cn(
                  "h-10 min-w-0 flex-1 appearance-none bg-transparent text-base font-medium text-foreground",
                  "[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden [&::-ms-clear]:hidden",
                  "placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-none"
                )}
              />

              {overlayQuery ? (
                <button
                  type="button"
                  onClick={clearOverlaySearch}
                  aria-label="Clear search"
                  className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>

            {/* Body: either live results list or selected transaction summary */}
            <AnimatePresence mode="wait" initial={false}>
              {showBody && selectedTxn ? (
                <motion.div
                  key={`summary-${selectedTxn.id}`}
                  data-testid="search-txn-summary"
                  initial={reduce ? { opacity: 0 } : { opacity: 0, x: 16 }}
                  animate={reduce ? { opacity: 1 } : { opacity: 1, x: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, x: -12 }}
                  transition={{ duration: reduce ? 0.12 : 0.22, ease: SEARCH_EASE }}
                  className="p-4 pt-2"
                >
                  <div className="flex items-center justify-between gap-2 pb-3">
                    <button
                      type="button"
                      onClick={() => setSelectedTxn(null)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Back to results</span>
                    </button>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                        selectedIsIncome
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          : "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {selectedIsIncome ? "Income" : "Expense"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4">
                    <h3 className="min-w-0 flex-1 text-lg font-semibold leading-snug text-foreground [text-wrap:balance]">
                      {selectedTxn.description}
                    </h3>
                    <span
                      className={cn(
                        "kpi-number shrink-0 font-mono text-2xl font-semibold tabular-nums",
                        selectedIsIncome
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {selectedIsIncome ? "+" : "−"}
                      {formatINR(Math.abs(Number(selectedTxn.amount) || 0))}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 rounded-xl bg-muted/35 p-4 text-sm sm:grid-cols-3">
                    <div>
                      <p className="text-xs text-muted-foreground">Date</p>
                      <p className="mt-1 font-medium text-foreground">{formatDate(selectedTxn.date)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Category</p>
                      <p className="mt-1 inline-flex items-center gap-1.5 font-medium text-foreground">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: categoryColor(selectedTxn.category || "Other") }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{selectedTxn.category || "General"}</span>
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Payment method</p>
                      <p className="mt-1 font-medium text-foreground">
                        {selectedTxn.payment_method || "Not specified"}
                      </p>
                    </div>
                    {(selectedQty > 1 || selectedPriceText) && (
                      <div className="col-span-2 sm:col-span-3">
                        <p className="text-xs text-muted-foreground">Breakdown</p>
                        <p className="mt-1 font-mono text-sm font-medium text-foreground tabular-nums">
                          {selectedPriceText
                            ? selectedPriceText
                            : `${selectedQty} × ${formatINR(selectedUnitPrice)}`}
                        </p>
                      </div>
                    )}
                  </div>

                  {selectedTxn.notes?.trim() ? (
                    <div className="mt-3 rounded-xl bg-muted/25 px-4 py-3">
                      <p className="text-xs text-muted-foreground">Notes</p>
                      <p className="mt-1 text-sm text-foreground [text-wrap:pretty]">
                        {selectedTxn.notes}
                      </p>
                    </div>
                  ) : null}

                  <div className="mt-4 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedTxn(null)}
                      className="cursor-pointer rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      data-testid="search-view-in-transactions"
                      onClick={() => handleViewInTransactions(selectedTxn)}
                      className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity duration-150 hover:opacity-90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span>View in transactions</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </motion.div>
              ) : showBody ? (
                <motion.div
                  key="results-list"
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: reduce ? 0.12 : 0.2, ease: SEARCH_EASE }}
                  className="px-2 pb-2"
                >
                  {/* Clean subtle subheader + compact category filter chips */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/35 px-3 py-2 text-xs font-medium text-muted-foreground">
                    <span>
                      {total > 0
                        ? `${total} matching transaction${total === 1 ? "" : "s"}`
                        : "Matching transactions"}
                    </span>
                    {selectedCategory && (
                      <button
                        type="button"
                        onClick={() => setSelectedCategory("")}
                        className="cursor-pointer text-xs font-medium text-primary transition-opacity hover:opacity-80 active:scale-[0.98]"
                      >
                        Reset filter
                      </button>
                    )}
                  </div>

                  {availableCategories.length > 1 && (
                    <div
                      role="group"
                      aria-label="Filter search by category"
                      className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedCategory("")}
                        aria-pressed={!selectedCategory}
                        className={cn(
                          "shrink-0 cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium transition-colors duration-150 ease-decel active:scale-[0.98]",
                          !selectedCategory
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted/50 text-muted-foreground hover:bg-accent hover:text-foreground"
                        )}
                      >
                        All
                      </button>
                      {availableCategories.map((cat) => {
                        const active = selectedCategory === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setSelectedCategory(active ? "" : cat)}
                            aria-pressed={active}
                            className={cn(
                              "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors duration-150 ease-decel active:scale-[0.98]",
                              active
                                ? "bg-primary text-primary-foreground"
                                : "bg-muted/50 text-muted-foreground hover:bg-accent hover:text-foreground"
                            )}
                          >
                            <span
                              className={cn("h-1.5 w-1.5 rounded-full", active && "bg-primary-foreground")}
                              style={active ? undefined : { backgroundColor: categoryColor(cat) }}
                              aria-hidden="true"
                            />
                            <span>{cat}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Body */}
                  {isSearchLoading ? (
                    <div className="mt-2 space-y-1" aria-label="Loading search results">
                      {[1, 2, 3].map((i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between rounded-xl px-4 py-3 animate-pulse"
                        >
                          <div className="space-y-2">
                            <div className="h-3.5 w-44 rounded bg-muted" />
                            <div className="h-2.5 w-28 rounded bg-muted/70" />
                          </div>
                          <div className="h-4 w-16 rounded bg-muted" />
                        </div>
                      ))}
                    </div>
                  ) : searchError ? (
                    <div className="mt-2 flex items-center gap-3 rounded-xl bg-destructive/10 p-4 text-sm text-destructive">
                      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <p className="[text-wrap:pretty]">{searchError}</p>
                    </div>
                  ) : items.length > 0 ? (
                    <div
                      role="listbox"
                      aria-label="Matching transactions"
                      onMouseMove={() => {
                        if (keyboardIndex !== -1) setKeyboardIndex(-1);
                      }}
                      className="mt-1 max-h-96 space-y-0.5 overflow-y-auto"
                    >
                      {items.map((txn, idx) => (
                        <SearchResultRow
                          key={txn.id}
                          txn={txn}
                          isKeyboardActive={idx === keyboardIndex}
                          onSelect={handleOpenSummary}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="mt-2 rounded-xl p-6 text-center">
                      <p className="text-sm font-medium text-foreground">No matching transactions</p>
                      <p className="mt-1 text-xs text-muted-foreground [text-wrap:pretty]">
                        No records found for &ldquo;{debounced.trim() || trimmedQuery}&rdquo;. Try another merchant or category.
                      </p>
                    </div>
                  )}

                  {/* Minimal clean footer without keycap clutter */}
                  <div className="mt-2 flex items-center justify-between rounded-lg bg-muted/25 px-3 py-2 text-xs">
                    <button
                      type="button"
                      onClick={viewAllResults}
                      className="flex cursor-pointer items-center gap-1 font-semibold text-primary transition-opacity duration-150 hover:opacity-80 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span>View all in Transactions</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/transactions", label: "Transactions", icon: ReceiptText },
  { to: "/analytics", label: "Analytics", icon: ChartColumnBig },
  { to: "/budgets", label: "Budgets", icon: Wallet },
  { to: "/goals", label: "Goals", icon: Target },
  { to: "/people", label: "People", icon: Users },
  { to: "/ml-insights", label: "AI Insights", icon: Brain },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
];

const PAGE_TITLES: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/transactions": "Transactions",
  "/analytics": "Analytics",
  "/budgets": "Budgets",
  "/goals": "Goals",
  "/people": "People",
  "/ml-insights": "AI Insights",
  "/settings": "Settings",
};

function ThemeToggle({ className }) {
  const { theme, toggle, toggleAt } = React.useContext(ThemeContext);
  const reduce = useReducedMotion();
  const isDark = theme === "dark";
  const btnRef = React.useRef<HTMLButtonElement>(null);

  // Circular reveal grows from the button's centre. Falls back to the plain
  // toggle (instant change) when the View Transitions API or layout metrics
  // aren't available.
  const onToggle = () => {
    const el = btnRef.current;
    if (el && typeof toggleAt === "function") {
      const r = el.getBoundingClientRect();
      toggleAt({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    } else {
      toggle();
    }
  };

  return (
    <button
      ref={btnRef}
      onClick={onToggle}
      data-testid="dark-mode-toggle"
      aria-label="Toggle dark mode"
      className={cn(
        "relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl",
        "text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground",
        "outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={isDark ? "sun" : "moon"}
          initial={reduce ? false : { rotate: -90, scale: 0.4, opacity: 0 }}
          animate={{ rotate: 0, scale: 1, opacity: 1 }}
          exit={reduce ? undefined : { rotate: 90, scale: 0.4, opacity: 0 }}
          transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
          className="flex items-center justify-center"
        >
          {isDark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

/* ─── Desktop top navbar ─────────────────────────────────────── */
function DesktopTopNav({
  onRequestSignOut,
  collapsed,
}: {
  onRequestSignOut: () => void;
  collapsed: boolean;
}) {
  const location = useLocation();
  const showSearch = routeHasSearch(location.pathname);
  const { isVisible } = useScrollDirection({ threshold: 12, topOffset: 45 });
  const isMac = typeof navigator !== "undefined" && /Mac|iPod|iPhone|iPad/.test(navigator.platform);

  return (
    <motion.header
      aria-label="Desktop top navigation"
      initial={false}
      animate={{
        y: isVisible ? 0 : -85,
        opacity: isVisible ? 1 : 0,
      }}
      transition={{
        type: "spring",
        stiffness: 350,
        damping: 28,
        mass: 0.6,
      }}
      className={cn(
        "fixed top-0 right-0 z-30 hidden lg:flex h-14 items-center justify-between gap-4 bg-background/80 px-6 backdrop-blur-xl transition-[left] duration-300",
        collapsed ? "left-[72px]" : "left-56"
      )}
    >
      {/* Center: Live transaction search on Dashboard/Transactions, compact quick-jump trigger elsewhere */}
      <div className="flex-1 max-w-xl mx-auto">
        {showSearch ? (
          <NavSearchBar
            className="w-full"
            placeholder={
              location.pathname.startsWith("/dashboard")
                ? "Search dashboard…"
                : "Search transactions…"
            }
          />
        ) : (
          <button
            type="button"
            data-testid="nav-command-trigger"
            onClick={() => window.dispatchEvent(new CustomEvent("command-palette:open"))}
            className={cn(
              "group relative flex h-9 w-full items-center gap-2.5 rounded-full border border-border/50 bg-muted/40 px-4 text-left text-sm text-muted-foreground/75",
              "shadow-[inset_0_1px_0_0_hsl(var(--foreground)/0.04)]",
              "transition-[background-color,border-color,box-shadow] duration-200 ease-decel",
              "hover:border-border/80 hover:bg-muted/65 hover:text-foreground hover:shadow-[0_4px_18px_-8px_hsl(var(--primary)/0.22),inset_0_1px_0_0_hsl(var(--foreground)/0.05)]",
              "cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring"
            )}
          >
            <Search className="h-4 w-4 shrink-0 text-muted-foreground/70 transition-colors duration-200 group-hover:text-primary" aria-hidden="true" />
            <span className="truncate font-normal">Quick jump to a page or action…</span>
          </button>
        )}
      </div>

      {/* Right side: Action controls */}
      <div className="flex shrink-0 items-center gap-2 ml-auto">
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent("command-palette:open"))}
          aria-label="Universal Command Palette"
          title={`Universal Command Palette (${isMac ? "⌘" : "Ctrl"}+K)`}
          className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground transition-all duration-150 hover:bg-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Search className="h-[18px] w-[18px]" />
        </button>
        <ThemeToggle className="h-9 w-9" />
        <ManageProfileMenu onSignOut={onRequestSignOut} />
        <button
          type="button"
          onClick={onRequestSignOut}
          aria-label="Sign out"
          data-testid="sign-out"
          title="Sign out"
          className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground transition-all duration-150 hover:bg-rose-500/10 hover:text-rose-500 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <LogOut className="h-[18px] w-[18px]" />
        </button>
      </div>
    </motion.header>
  );
}

/* ─── Desktop sidebar ─────────────────────────────────────────────── */
function DesktopSidebar({
  collapsed,
  onToggle,
  onLaunchTour,
  onHelp,
  onRequestSignOut,
}: {
  collapsed: boolean;
  onToggle: () => void;
  onLaunchTour: () => void;
  onHelp?: () => void;
  onRequestSignOut: () => void;
}) {
  const location = useLocation();

  return (
    <aside
      className={cn(
        "fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-border/50 bg-card/80 backdrop-blur-xl lg:flex",
        collapsed ? "w-[72px]" : "w-56"
      )}
      aria-label="Sidebar navigation"
    >
      <NavLink
        to="/dashboard"
        className={cn(
          "flex items-center",
          // Expanded: match the nav icons' left padding (px-2 xl:px-3) so the
          // logo row lines up with the items below instead of being centered.
          collapsed ? "justify-center px-0 py-5" : "gap-3 px-2 py-5 xl:px-3"
        )}
      >
        <Logo className="h-11 w-11 shrink-0" />
        {!collapsed && (
          <span className="hidden font-brand text-[22px] leading-none tracking-wide lg:inline">
            Batua
          </span>
        )}
      </NavLink>

      <nav className="flex flex-1 flex-col gap-1 px-2 xl:px-3">
        {NAV.map((tab) => {
          const isActive = location.pathname.startsWith(tab.to);
          const Icon = tab.icon;
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              data-testid={`nav-${tab.label.toLowerCase().replace(/\s/g, "-")}`}
              title={tab.label}
              className={cn(
                "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors duration-200",
                "outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isActive
                  ? "text-primary"
                  : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
              )}
              aria-current={isActive ? "page" : undefined}
            >
              {/* Shared-element pill — slides between tabs on navigation. */}
              {isActive && (
                <motion.span
                  layoutId="nav-active-pill"
                  transition={spring}
                  className="absolute inset-0 rounded-xl bg-primary/10 ring-1 ring-inset ring-primary/15"
                />
              )}
              <Icon
                size={20}
                strokeWidth={isActive ? 2.2 : 1.75}
                className="relative shrink-0"
              />
              <span className={cn("relative hidden truncate", !collapsed && "lg:inline")}>{tab.label}</span>
              {isActive && (
                <span className={cn("relative ml-auto hidden h-1.5 w-1.5 rounded-full bg-primary", !collapsed && "lg:inline-block")} />
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="flex flex-col gap-2 border-t border-border/50 p-3">
        {/* Profile manager — bottom-left corner. Hover shows the
            account basics; click opens the manage-profile window. */}
        <ManageProfileMenu variant="bottom-left" onSignOut={onRequestSignOut} />
        <button
          type="button"
          onClick={() => (onHelp ? onHelp() : onLaunchTour())}
          aria-label="User Guide & Shortcuts (Press ?)"
          data-testid="sidebar-help"
          title="User Guide & Shortcuts (Press ?)"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <CircleHelp className="h-[18px] w-[18px]" />
        </button>
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          data-testid="sidebar-toggle"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-border bg-accent/40 text-xs font-medium text-foreground transition-colors hover:bg-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  );
}

/* ─── Mobile top bar + drawer ─────────────────────────────────────── */
function MobileNav({ onRequestSignOut }: { onRequestSignOut: () => void }) {
  const location = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const { isVisible } = useScrollDirection({ threshold: 12, topOffset: 45 });

  const activeIndex = Math.max(
    0,
    NAV.findIndex((item) => location.pathname.startsWith(item.to))
  );

  useEffect(() => {
    setIsOpen(false);
  }, [location.pathname]);

  const showSearch = routeHasSearch(location.pathname);

  useEffect(() => {
    document.body.style.overflow = isOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  return (
    <motion.nav
      aria-label="Mobile navigation"
      initial={false}
      animate={{
        y: isVisible || isOpen ? 0 : -85,
        opacity: isVisible || isOpen ? 1 : 0,
      }}
      transition={{
        type: "spring",
        stiffness: 350,
        damping: 28,
        mass: 0.6,
      }}
      className="fixed inset-x-0 top-0 z-50 pointer-events-none lg:hidden"
    >
      <div
        className={cn(
          "pointer-events-auto flex items-center justify-between bg-background/85 px-4 py-2.5 backdrop-blur-xl",
          "[padding-left:max(1rem,env(safe-area-inset-left))]",
          "[padding-right:max(1rem,env(safe-area-inset-right))]",
          "[padding-top:max(0.625rem,env(safe-area-inset-top))]"
        )}
      >
        <NavLink to="/dashboard" className="flex items-center gap-2" aria-label="Batua Dashboard">
          <Logo className="h-8 w-8 shrink-0" />
        </NavLink>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("command-palette:open"))}
            aria-label="Open Command Palette"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground hover:bg-accent/50"
          >
            <Search className="h-[18px] w-[18px]" />
          </button>
          <ThemeToggle className="h-9 w-9" data-testid="dark-mode-toggle-mobile" />
          <ManageProfileMenu onSignOut={onRequestSignOut} />
          <button
            onClick={onRequestSignOut}
            aria-label="Sign out"
            data-testid="sign-out-mobile"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground hover:bg-rose-500/10 hover:text-rose-500"
          >
            <LogOut className="h-5 w-5" />
          </button>
          <button
            onClick={() => setIsOpen(!isOpen)}
            aria-label={isOpen ? "Close menu" : "Open menu"}
            aria-expanded={isOpen}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground hover:bg-accent/50"
          >
            {isOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Search — below the bar on small screens, Dashboard/Transactions only */}
      {showSearch && (
        <div className="pointer-events-auto bg-background/85 px-3 py-2 backdrop-blur-xl">
          <NavSearchBar
            placeholder={
              location.pathname.startsWith("/dashboard")
                ? "Search dashboard…"
                : "Search transactions…"
            }
          />
        </div>
      )}

      <div
        className={cn(
          "fixed inset-0 bg-background/60 backdrop-blur-sm transition-opacity lg:hidden",
          isOpen ? "opacity-100 pointer-events-auto" : "pointer-events-none opacity-0"
        )}
        style={{ top: "calc(60px + env(safe-area-inset-top))" }}
        onClick={() => setIsOpen(false)}
        aria-hidden="true"
      />

      <div
        className={cn(
          "fixed inset-x-3 rounded-2xl border border-border/60 bg-card/95 shadow-2xl backdrop-blur-xl transition-all lg:hidden",
          isOpen ? "translate-y-0 opacity-100 pointer-events-auto" : "pointer-events-none -translate-y-2 opacity-0"
        )}
        style={{ top: "calc(60px + env(safe-area-inset-top))" }}
      >
        {/* Brand Header inside the drawer when expanded */}
        <div className="flex items-center gap-2.5 px-3.5 py-3 border-b border-border/40 mb-1">
          <Logo className="h-8 w-8 shrink-0" />
          <span className="font-brand text-xl font-bold tracking-wide">Batua</span>
        </div>
        <div className="space-y-0.5 p-2.5">
          {NAV.map((tab, i) => {
            const isActive = i === activeIndex;
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                data-testid={`nav-mobile-${tab.label.toLowerCase().replace(/\s/g, "-")}`}
                onClick={() => setIsOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium",
                  isActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent/40"
                )}
              >
                <Icon size={18} />
                <span>{tab.label}</span>
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              onRequestSignOut();
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-rose-500/10 hover:text-rose-500"
          >
            <LogOut size={18} />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </motion.nav>
  );
}

interface LayoutProps {
  splashVisible?: boolean;
}

export default function Layout({ splashVisible }: LayoutProps) {
  const [collapsed, setCollapsed] = useLocalStorage("batua-sidebar-collapsed", false);
  const [tourSeen, setTourSeen] = useLocalStorage("batua-tour-seen", false);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourSteps, setTourSteps] = useState<any[] | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [cmdPaletteOpen, setCmdPaletteOpen] = useState(false);
  const [statementOpen, setStatementOpen] = useState(false);
  const [confirmSignOutOpen, setConfirmSignOutOpen] = useState(false);
  const { logout } = useAuth();
  const location = useLocation();

  const handleConfirmSignOut = async () => {
    setConfirmSignOutOpen(false);
    await logout();
  };

  // Enable productivity keyboard shortcuts (defer bare single keys on search pages
  // so typing directly opens the expanded navbar search instead of navigating away).
  useKeyboardShortcuts({ disableSingleKey: routeHasSearch(location.pathname) });

  useEffect(() => {
    const handleShowHelp = () => setHelpOpen(true);
    const handleOpenCmd = () => setCmdPaletteOpen(true);
    const handleOpenStatement = () => setStatementOpen(true);

    window.addEventListener("shortcut:show-help", handleShowHelp);
    window.addEventListener("command-palette:open", handleOpenCmd);
    window.addEventListener("statement:open", handleOpenStatement);
    return () => {
      window.removeEventListener("shortcut:show-help", handleShowHelp);
      window.removeEventListener("command-palette:open", handleOpenCmd);
      window.removeEventListener("statement:open", handleOpenStatement);
    };
  }, []);

  // Lazy-load tour steps only when tour is triggered
  useEffect(() => {
    if (tourOpen && !tourSteps) {
      import("@/tour-steps").then((mod) => setTourSteps(mod.TOUR_STEPS));
    }
  }, [tourOpen, tourSteps]);

  // Update document title based on current route
  useEffect(() => {
    const path = location.pathname;
    const pageTitle = PAGE_TITLES[path] || "Batua";
    document.title = `${pageTitle} — Batua`;
  }, [location.pathname]);

  // Search is scoped to Dashboard + Transactions. Leaving those pages clears
  // the shared value and collapses the overlay so a stale query never lingers.
  useEffect(() => {
    if (!routeHasSearch(location.pathname)) {
      closeNavSearch();
      setNavSearch("");
    }
  }, [location.pathname]);

  // Removed aggressive ML preload - let React Query cache handle it on-demand
  // Preloading 3 heavy ML endpoints on every mount was adding ~2-5s of startup time
  // Users will now only load ML data when they actually visit the ML Insights page

  // First-time visitors get the onboarding tour automatically — after the page
  // has painted, so the tour never feels like it snatches the screen. (Body
  // scroll is locked/unlocked inside Tour itself, which knows whether the
  // current step blurs the page or is a full-page interactive step.)
  useEffect(() => {
    if (tourSeen) return;
    const t = window.setTimeout(() => setTourOpen(true), 600);
    return () => window.clearTimeout(t);
  }, [tourSeen]);

  const closeTour = () => {
    setTourOpen(false);
    setTourSeen(true);
  };

  return (
    <div className="min-h-screen bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground focus:shadow-lg focus:outline-none"
      >
        Skip to main content
      </a>
      {!splashVisible && (
        <DesktopTopNav
          onRequestSignOut={() => setConfirmSignOutOpen(true)}
          collapsed={collapsed}
        />
      )}
      {!splashVisible && (
        <DesktopSidebar
          collapsed={collapsed}
          onToggle={() => setCollapsed((c) => !c)}
          onLaunchTour={() => setTourOpen(true)}
          onHelp={() => setHelpOpen(true)}
          onRequestSignOut={() => setConfirmSignOutOpen(true)}
        />
      )}
      {!splashVisible && (
        <MobileNav onRequestSignOut={() => setConfirmSignOutOpen(true)} />
      )}

      <ConfirmDialog
        open={confirmSignOutOpen}
        onOpenChange={setConfirmSignOutOpen}
        title="Sign out of Batua?"
        description="Are you sure you want to sign out? Your financial vault and data remain securely stored on your device."
        confirmLabel="Sign out"
        cancelLabel="Cancel"
        destructive
        onConfirm={handleConfirmSignOut}
        testId="confirm-sign-out-dialog"
      />

      <UserGuide open={helpOpen} onClose={() => setHelpOpen(false)} />
      <ExpandedSearchOverlay splashVisible={splashVisible} />
      <CommandPalette
        open={cmdPaletteOpen}
        onClose={() => setCmdPaletteOpen(false)}
        onOpenStatement={() => setStatementOpen(true)}
      />
      <MonthlyStatementModal
        open={statementOpen}
        onClose={() => setStatementOpen(false)}
      />

      <AnimatePresence>
        {tourOpen && tourSteps && (
          <React.Suspense fallback={null}>
            <Tour steps={tourSteps} open onClose={closeTour} onFinish={closeTour} />
          </React.Suspense>
        )}
      </AnimatePresence>

      <main
        id="main-content"
        className={cn(
          "mx-auto w-full max-w-[1600px] px-4 pb-10 lg:pr-6 lg:pt-[4.5rem]",
          routeHasSearch(location.pathname) ? "pt-[5.75rem]" : "pt-[4.25rem]",
          "[padding-right:max(1rem,env(safe-area-inset-right))]",
          "[padding-bottom:max(2.5rem,env(safe-area-inset-bottom))]",
          "[padding-left:max(1rem,env(safe-area-inset-left))]",
          collapsed
            ? "lg:pl-[88px] lg:[padding-left:calc(88px+max(0px,env(safe-area-inset-left)))]"
            : "lg:pl-60 lg:[padding-left:calc(15rem+max(0px,env(safe-area-inset-left)))]"
        )}
      >
        <Outlet />
      </main>
    </div>
  );
}
