import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AtSign,
  ChevronRight,
  History,
  KeyRound,
  LogOut,
  Shield,
  ShieldCheck,
  UserCircle2,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/components/Auth";
import { api } from "@/lib/utils-finance";
import { cn } from "@/lib/utils";
import { validateUsername } from "@/lib/validation";
import {
  HistoryPanel,
  OverviewPanel,
  PASSWORD_MIN,
  PasswordPanel,
  type ProfileTab,
  RecoveryPanel,
  UsernamePanel,
} from "@/components/profile/ProfilePanels";

const PROFILE_TABS: readonly {
  id: ProfileTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "overview", label: "Overview", icon: UserRound },
  { id: "username", label: "Username", icon: AtSign },
  { id: "password", label: "Password", icon: KeyRound },
  { id: "recovery", label: "Recovery", icon: Shield },
  { id: "history", label: "Sign in log", icon: History },
];

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function ManageProfileMenu({
  className,
  onSignOut,
  variant = "top-right",
}: {
  className?: string;
  onSignOut?: () => void;
  variant?: "top-right" | "bottom-left";
}) {
  const { user, logout, changePassword, changeUsername, loginHistory } = useAuth();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<ProfileTab>("overview");
  const [hovering, setHovering] = useState(false);
  const reduce = useReducedMotion();
  const uid = useId();
  const titleId = `${uid}-title`;
  const descId = `${uid}-desc`;

  // Password form state
  const [pwCurrent, setPwCurrent] = useState("");
  const [pwNew, setPwNew] = useState("");
  const [pwConfirm, setPwConfirm] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  // Username form state
  const [newUsername, setNewUsername] = useState("");
  const [unPassword, setUnPassword] = useState("");
  const [unError, setUnError] = useState<string | null>(null);
  const [unSaving, setUnSaving] = useState(false);
  const [unDone, setUnDone] = useState(false);

  // Account recovery code (in memory only)
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryMessage, setRecoveryMessage] = useState<string | null>(null);
  const [recoveryCopied, setRecoveryCopied] = useState(false);

  // Sign in history
  const [history, setHistory] = useState<string[] | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [historyNonce, setHistoryNonce] = useState(0);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const tabRefs = useRef<Record<ProfileTab, HTMLButtonElement | null>>({
    overview: null,
    username: null,
    password: null,
    recovery: null,
    history: null,
  });
  const wasOpenRef = useRef(false);

  const close = useCallback(() => {
    setOpen(false);
    setPwCurrent("");
    setPwNew("");
    setPwConfirm("");
    setPwError(null);
    setUnError(null);
    setUnDone(false);
    setRecoveryPassword("");
    setRecoveryCode("");
    setRecoveryError(null);
    setRecoveryMessage(null);
    setRecoveryCopied(false);
  }, []);

  // Move focus into the dialog when opened and return it to the trigger when closed.
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      const raf = window.requestAnimationFrame(() => {
        (tabRefs.current[tab] ?? closeBtnRef.current)?.focus();
      });
      return () => {
        window.cancelAnimationFrame(raf);
        document.body.style.overflow = prevOverflow;
      };
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Escape dismissal and keyboard focus trap inside the modal dialog.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, close]);

  // Load fresh sign-in log whenever the history tab is active or refreshed.
  useEffect(() => {
    if (!open || tab !== "history") return;
    let cancelled = false;
    setHistory(null);
    setHistoryError(false);
    (async () => {
      try {
        const rows = await loginHistory();
        if (!cancelled) setHistory(rows);
      } catch {
        if (!cancelled) setHistoryError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, tab, historyNonce, loginHistory]);

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      nextIdx = (idx + 1) % PROFILE_TABS.length;
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      nextIdx = (idx - 1 + PROFILE_TABS.length) % PROFILE_TABS.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = PROFILE_TABS.length - 1;
    }
    if (nextIdx === null) return;
    e.preventDefault();
    const target = PROFILE_TABS[nextIdx].id;
    setTab(target);
    tabRefs.current[target]?.focus();
  };

  const getErrorMessage = (err: unknown, fallback: string): string => {
    if (err && typeof err === "object") {
      const maybeResp = (err as { response?: { data?: { detail?: unknown } } }).response;
      const detail = maybeResp?.data?.detail;
      if (typeof detail === "string" && detail) return detail;
      const msg = (err as { message?: unknown }).message;
      if (typeof msg === "string" && msg) return msg;
    }
    return fallback;
  };

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwNew.length < PASSWORD_MIN) {
      setPwError(`Password must be at least ${PASSWORD_MIN} characters.`);
      return;
    }
    if (pwNew !== pwConfirm) {
      setPwError("Passwords do not match.");
      return;
    }
    if (pwNew === pwCurrent) {
      setPwError("New password must be different from your current password.");
      return;
    }
    setPwSaving(true);
    setPwError(null);
    try {
      await changePassword(pwCurrent, pwNew);
      await logout();
      onSignOut?.();
    } catch (err: unknown) {
      setPwError(getErrorMessage(err, "Could not update the password."));
    } finally {
      setPwSaving(false);
    }
  };

  const submitUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateUsername(newUsername);
    if (!check.valid) {
      setUnError(check.error || "Enter a valid username.");
      return;
    }
    setUnSaving(true);
    setUnError(null);
    setUnDone(false);
    try {
      await changeUsername(unPassword, newUsername.trim());
      setUnDone(true);
      setNewUsername("");
      setUnPassword("");
    } catch (err: unknown) {
      setUnError(getErrorMessage(err, "Could not change the username."));
    } finally {
      setUnSaving(false);
    }
  };

  const createRecoveryCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryPassword || recoveryBusy) return;
    setRecoveryBusy(true);
    setRecoveryError(null);
    setRecoveryMessage(null);
    setRecoveryCode("");
    setRecoveryCopied(false);
    try {
      const { data: account } = await api.get("/auth/me");
      const { data } = await api.post("/auth/recovery-token", {
        username: account.username,
        password: recoveryPassword,
      });
      setRecoveryCode(data.token);
      setRecoveryPassword("");
      setRecoveryMessage("Save this code somewhere private. It works once and expires in one year.");
    } catch (err: unknown) {
      setRecoveryError(getErrorMessage(err, "Could not create a recovery code."));
    } finally {
      setRecoveryBusy(false);
    }
  };

  const copyRecoveryCode = async () => {
    if (!recoveryCode) return;
    try {
      await navigator.clipboard.writeText(recoveryCode);
      setRecoveryCopied(true);
      toast.success("Recovery code copied.");
      window.setTimeout(() => setRecoveryCopied(false), 1600);
    } catch {
      toast.error("Could not copy the code. Select it and copy it manually.");
    }
  };

  const initials = (user?.username || "?").slice(0, 2).toUpperCase();
  const samePassword = pwCurrent !== "" && pwNew === pwCurrent;

  return (
    <div className={cn("relative", className)}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        onMouseEnter={() => setHovering(true)}
        onMouseLeave={() => setHovering(false)}
        onFocus={() => setHovering(true)}
        onBlur={() => setHovering(false)}
        aria-label="Manage profile"
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="manage-profile"
        title="Manage profile"
        className="group relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors duration-150 ease-decel hover:bg-accent/50 hover:text-foreground active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <UserCircle2 className="h-5 w-5" aria-hidden="true" />
      </button>

      <AnimatePresence>
        {!open && hovering && (
          <motion.div
            initial={reduce ? false : { opacity: 0, y: variant === "bottom-left" ? 4 : -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: variant === "bottom-left" ? 4 : -4 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              "pointer-events-none absolute z-40 w-56 rounded-xl border border-border/70 bg-card p-3 shadow-xl shadow-black/15",
              variant === "bottom-left"
                ? "bottom-12 left-0 origin-bottom-left"
                : "right-0 top-12 origin-top-right"
            )}
            data-testid="profile-hover-card"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                {initials}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">
                  {user?.username ?? "Account"}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {user?.email || "Local account"}
                </p>
              </div>
            </div>
            <p className="mt-2.5 flex items-center gap-1.5 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              Click to manage account
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && (
              <>
                <motion.div
                key="profile-backdrop"
                initial={reduce ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduce ? undefined : { opacity: 0 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="fixed inset-0 z-50 bg-background/65 backdrop-blur-sm"
                onClick={close}
                aria-hidden="true"
              />
              <div
                key="profile-stage"
                className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-4"
              >
                <motion.div
                  ref={dialogRef}
                  key="profile-window"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={titleId}
                  aria-describedby={descId}
                  data-testid="manage-profile-panel"
                  initial={reduce ? false : { opacity: 0, y: 14, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduce ? undefined : { opacity: 0, y: 10, scale: 0.98 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="pointer-events-auto flex max-h-[88dvh] w-[min(680px,100%)] flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xl shadow-black/25"
                >
                  {/* Header */}
                  <div className="flex items-center gap-3.5 border-b border-border/50 px-5 py-4 sm:px-6">
                    <span
                      aria-hidden="true"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/12 text-sm font-semibold text-primary"
                    >
                      {initials}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h1
                        id={titleId}
                        className="truncate text-base font-semibold tracking-tight text-foreground [text-wrap:balance]"
                      >
                        {user?.username ?? "Manage profile"}
                      </h1>
                      <p id={descId} className="mt-0.5 truncate text-xs text-muted-foreground">
                        {user?.email || "Local account settings and sign in history"}
                      </p>
                    </div>
                    <span className="hidden shrink-0 items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 sm:inline-flex">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      Local
                    </span>
                    <button
                      ref={closeBtnRef}
                      type="button"
                      onClick={close}
                      aria-label="Close profile manager"
                      className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors duration-150 ease-decel hover:bg-accent hover:text-foreground active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Body: horizontal tab bar on mobile, vertical rail on sm+ */}
                  <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
                    <div className="flex shrink-0 flex-col border-b border-border/50 bg-muted/20 sm:w-52 sm:border-b-0 sm:border-r">
                      <div
                        role="tablist"
                        aria-label="Profile sections"
                        aria-orientation="vertical"
                        className="flex gap-1 overflow-x-auto p-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-1 sm:flex-col sm:p-3"
                      >
                        {PROFILE_TABS.map(({ id, label, icon: Icon }, idx) => {
                          const active = tab === id;
                          return (
                            <button
                              key={id}
                              ref={(el) => {
                                tabRefs.current[id] = el;
                              }}
                              id={`${uid}-tab-${id}`}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              aria-controls={`${uid}-panel-${id}`}
                              tabIndex={active ? 0 : -1}
                              data-testid={`profile-tab-${id}`}
                              onClick={() => setTab(id)}
                              onKeyDown={(e) => handleTabKeyDown(e, idx)}
                              className={cn(
                                "flex shrink-0 cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors duration-150 ease-decel active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                active
                                  ? "bg-primary/10 text-primary"
                                  : "text-muted-foreground hover:bg-accent/55 hover:text-foreground"
                              )}
                            >
                              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span className="whitespace-nowrap">{label}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="hidden border-t border-border/50 p-3 sm:block">
                        <button
                          type="button"
                          onClick={() => void logout()}
                          className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-destructive transition-colors duration-150 ease-decel hover:bg-destructive/10 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Sign out</span>
                        </button>
                      </div>
                    </div>

                    <div
                      id={`${uid}-panel-${tab}`}
                      role="tabpanel"
                      aria-labelledby={`${uid}-tab-${tab}`}
                      tabIndex={0}
                      className="min-h-0 flex-1 overflow-y-auto p-5 focus-visible:outline-none sm:p-6"
                    >
                      {tab === "overview" && (
                        <OverviewPanel
                          user={user}
                          onNavigate={setTab}
                          onLogout={logout}
                        />
                      )}

                      {tab === "username" && (
                        <UsernamePanel
                          currentUsername={user?.username}
                          newUsername={newUsername}
                          unPassword={unPassword}
                          unError={unError}
                          unSaving={unSaving}
                          unDone={unDone}
                          setNewUsername={setNewUsername}
                          setUnPassword={setUnPassword}
                          onSubmit={submitUsername}
                        />
                      )}

                      {tab === "password" && (
                        <PasswordPanel
                          pwCurrent={pwCurrent}
                          pwNew={pwNew}
                          pwConfirm={pwConfirm}
                          pwError={pwError}
                          pwSaving={pwSaving}
                          samePassword={samePassword}
                          setPwCurrent={setPwCurrent}
                          setPwNew={setPwNew}
                          setPwConfirm={setPwConfirm}
                          onSubmit={submitPassword}
                        />
                      )}

                      {tab === "recovery" && (
                        <RecoveryPanel
                          recoveryPassword={recoveryPassword}
                          recoveryCode={recoveryCode}
                          recoveryBusy={recoveryBusy}
                          recoveryError={recoveryError}
                          recoveryMessage={recoveryMessage}
                          recoveryCopied={recoveryCopied}
                          setRecoveryPassword={setRecoveryPassword}
                          onCreate={createRecoveryCode}
                          onCopy={copyRecoveryCode}
                        />
                      )}

                      {tab === "history" && (
                        <HistoryPanel
                          history={history}
                          historyError={historyError}
                          onRefresh={() => setHistoryNonce((n) => n + 1)}
                        />
                      )}
                    </div>
                  </div>
                </motion.div>
              </div>
              </>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
