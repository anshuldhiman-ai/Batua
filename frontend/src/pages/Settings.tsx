import React from "react";
import { Settings2 } from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ThemeContext } from "@/App";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { CUSTOM_ACCENT } from "@/lib/themes";
import { Button } from "@/components/ui/button";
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
import { Pill, useFade } from "./settings/primitives";
import { TABS } from "./settings/constants";
import AppearanceTab from "./settings/AppearanceTab";
import AssistantTab from "./settings/AssistantTab";
import ShortcutsTab from "./settings/ShortcutsTab";
import SystemTab from "./settings/SystemTab";
import DataTab from "./settings/DataTab";

export default function Settings() {
  const { theme, toggle, accent, setAccent, customColor, setCustomColor } =
    React.useContext(ThemeContext);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const customActive = accent === CUSTOM_ACCENT;

  const validTabIds = React.useMemo(() => new Set(TABS.map((t) => t.id)), []);
  const urlTab = searchParams.get("tab") || "";
  const activeTab = validTabIds.has(urlTab) ? urlTab : "appearance";
  const setActiveTab = React.useCallback(
    (tabId: string) => {
      const next = new URLSearchParams(searchParams);
      if (tabId === "appearance") next.delete("tab");
      else next.set("tab", tabId);
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );
  const [health, setHealth] = React.useState<any>(null);
  const [chatSessionId] = useLocalStorage("batua-chat-session-id", null);
  const [userGuideOpen, setUserGuideOpen] = React.useState(false);

  const [currentCurrency, setCurrentCurrency] = React.useState<CurrencyConfig>(() =>
    getActiveCurrency()
  );

  const handleCurrencyChange = (code: CurrencyCode) => {
    setActiveCurrency(code);
    const updated = getActiveCurrency();
    setCurrentCurrency(updated);
    toast.success(`Currency changed to ${updated.label} (${updated.symbol})`);
  };

  // Clear-all and chat-memory confirmation dialogs
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [confirmText, setConfirmText] = React.useState("");
  const [chatClearOpen, setChatClearOpen] = React.useState(false);
  const [chatClearing, setChatClearing] = React.useState(false);

  // Poll backend health (paused on System tab where live metrics cover connectivity).
  React.useEffect(() => {
    let active = true;
    const failRef = { n: 0 };
    const check = () => {
      api
        .get("/")
        .then((r) => {
          if (!active) return;
          failRef.n = 0;
          setHealth(r.data);
        })
        .catch(() => {
          if (!active) return;
          failRef.n += 1;
          if (failRef.n >= 2) setHealth({ error: true });
        });
    };
    check();
    if (activeTab === "system") {
      return () => {
        active = false;
      };
    }
    const id = setInterval(check, 10000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [activeTab]);

  const clearAll = async () => {
    try {
      await api.delete("/transactions/", { params: { confirm: "CONFIRM_DELETE_ALL" } });
      setConfirmOpen(false);
      setConfirmText("");
      queryClient.invalidateQueries();
      toast.success("All transactions cleared");
    } catch (e: any) {
      toast.error(e.response?.data?.detail || "Failed to clear transactions");
    }
  };

  const performClearChatMemory = async () => {
    setChatClearing(true);
    try {
      if (chatSessionId) {
        await api.delete(`/ml/chat/${chatSessionId}`);
        toast.success("Conversation memory cleared");
      } else {
        const { data } = await api.delete("/ml/chat");
        const n = Number(data?.deleted) || 0;
        toast.success(
          n > 0 ? `Cleared ${n} conversation${n === 1 ? "" : "s"}` : "No conversation memory to clear"
        );
      }
      setChatClearOpen(false);
    } catch {
      toast.error("Could not clear conversation memory. Backend unreachable.");
    } finally {
      setChatClearing(false);
    }
  };

  const connected = health && !health.error;
  const tabFade = useFade(0);

  return (
    <div className="page-enter space-y-6">
      {/* Header */}
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary shadow-[inset_0_0_0_1px_hsl(var(--primary)/0.15)]">
            <Settings2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold uppercase tracking-wide md:text-2xl [text-wrap:balance]">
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
            <Pill tone="emerald" dot pulse label="Connected" data-testid="settings-health-ok" />
          ) : (
            <Pill tone="rose" dot label="Backend offline" data-testid="settings-health-error" />
          )}
        </div>
      </header>

      {/* Segmented tabs */}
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
                "relative flex shrink-0 cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors duration-150 ease-decel active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
              <Icon className="relative h-4 w-4" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
              <span className="relative whitespace-nowrap">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active tab */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          {...tabFade}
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
            <SystemTab
              health={health}
              onHealthChange={setHealth}
              onOpenDocs={() => navigate("/api-docs")}
            />
          )}

          {activeTab === "data" && (
            <DataTab
              onOpenGuide={() => setUserGuideOpen(true)}
              onClearAll={() => setConfirmOpen(true)}
            />
          )}
        </motion.div>
      </AnimatePresence>

      {/* Dialogs */}
      <Dialog
        open={confirmOpen}
        onOpenChange={(o) => {
          setConfirmOpen(o);
          if (!o) setConfirmText("");
        }}
      >
        <DialogContent
          onClose={() => {
            setConfirmOpen(false);
            setConfirmText("");
          }}
        >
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
            <Button
              variant="outline"
              onClick={() => {
                setConfirmOpen(false);
                setConfirmText("");
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void clearAll()}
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
        onConfirm={() => void performClearChatMemory()}
        testId="clear-chat-dialog"
      />

      <UserGuide open={userGuideOpen} onClose={() => setUserGuideOpen(false)} />
    </div>
  );
}
