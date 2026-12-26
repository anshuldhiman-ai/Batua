import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Check,
  ChevronRight,
  Copy,
  History,
  KeyRound,
  LogOut,
  Shield,
  UserRound,
  UserCircle2,
  ShieldCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/components/Auth";
import { api } from "@/lib/utils-finance";
import { cn } from "@/lib/utils";

/**
 * "Manage profile" — the account button in the top-right corner.
 *
 * Hovering the avatar shows the account basics (name + email);
 * clicking opens the profile manager in its own centered window
 * so the account can be managed properly — sign-in log,
 * password and username changes — instead of a cramped dropdown.
 *
 * The window is rendered through a portal to document.body so
 * its fixed positioning is never clipped by the navbar's
 * stacking context (which used to make it overlap/crash the bar).
 *
 * It is a button + window rather than a route so it is
 * reachable from any page without leaving the one you are on.
 */

function Field({
  id,
  label,
  type = "text",
  value,
  onChange,
  placeholder,
  autoComplete,
}: {
  id: string;
  label: string;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  autoComplete?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
        {label}
      </span>
      <input
        id={id}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
      />
    </label>
  );
}

/** Relative-ish formatting: "today 14:32", "yesterday 09:10", else the date. */
function formatLoginTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const now = new Date();
  const time = d.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  const day = (x: Date) => x.toDateString();
  if (day(d) === day(now)) return `Today, ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (day(d) === day(yesterday)) return `Yesterday, ${time}`;
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
  }) + `, ${time}`;
}

interface ProfileWindowProps {
  reduce: boolean;
  tab: "overview" | "password" | "username" | "recovery" | "history";
  setTab: (t: "overview" | "password" | "username" | "recovery" | "history") => void;
  initials: string;
  user: { username?: string; email?: string } | null;
  history: string[] | null;
  historyError: boolean;
  pwCurrent: string;
  pwNew: string;
  pwError: string | null;
  pwSaving: boolean;
  samePassword: boolean;
  newUsername: string;
  unPassword: string;
  unError: string | null;
  unSaving: boolean;
  unDone: boolean;
  recoveryPassword: string;
  recoveryCode: string;
  recoveryBusy: boolean;
  recoveryMessage: string | null;
  recoveryCopied: boolean;
  setPwCurrent: (v: string) => void;
  setPwNew: (v: string) => void;
  setNewUsername: (v: string) => void;
  setUnPassword: (v: string) => void;
  setRecoveryPassword: (v: string) => void;
  submitPassword: (e: React.FormEvent) => void;
  submitUsername: (e: React.FormEvent) => void;
  createRecoveryCode: (e: React.FormEvent) => void;
  copyRecoveryCode: () => void;
  close: () => void;
  logout: () => Promise<void>;
}

function ProfilePortal({ children }: { children: React.ReactNode }) {
  return createPortal(children, document.body);
}

function ProfileWindow(p: ProfileWindowProps) {
  const {
    reduce,
    tab,
    setTab,
    initials,
    user,
    history,
    historyError,
    pwCurrent,
    pwNew,
    pwError,
    pwSaving,
    samePassword,
    newUsername,
    unPassword,
    unError,
    unSaving,
    unDone,
    recoveryPassword,
    recoveryCode,
    recoveryBusy,
    recoveryMessage,
    recoveryCopied,
    setPwCurrent,
    setPwNew,
    setNewUsername,
    setUnPassword,
    setRecoveryPassword,
    submitPassword,
    submitUsername,
    createRecoveryCode,
    copyRecoveryCode,
    close,
    logout,
  } = p;

  return (
    <>
      {/* Backdrop */}
      <motion.div
        key="profile-backdrop"
        initial={reduce ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={reduce ? undefined : { opacity: 0 }}
        transition={{ duration: 0.16 }}
        className="fixed inset-0 z-50 bg-background/60 backdrop-blur-sm"
        onClick={close}
        aria-hidden="true"
      />
      {/* Centering wrapper — the window's own motion transform only
          animates the inner card, so the flex centering is never
          clobbered (a transform on the fixed element itself would
          fight the Tailwind translate classes). */}
      <div
        key="profile-stage"
        className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        <motion.div
          key="profile-window"
          role="dialog"
          aria-modal="true"
          aria-label="Manage profile"
          data-testid="manage-profile-panel"
          initial={reduce ? false : { opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduce ? undefined : { opacity: 0, y: 16, scale: 0.98 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-auto flex max-h-[88vh] w-[min(620px,100%)] flex-col overflow-hidden rounded-2xl border border-border/60 bg-card/95 shadow-2xl shadow-black/20 backdrop-blur-xl"
        >
        {/* Header — spans the full window width */}
        <div className="flex items-center gap-4 border-b border-border/50 px-6 py-5 bg-gradient-to-r from-background to-muted/20">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/20 to-primary/10 text-sm font-semibold text-primary ring-1 ring-inset ring-primary/20 shadow-sm">
            {initials}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold tracking-tight">
              {user?.username ?? "Account"}
            </p>
            <p className="truncate text-xs text-muted-foreground mt-0.5">
              {user?.email || "Local account"}
            </p>
          </div>
          <span className="hidden shrink-0 items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 sm:flex shadow-sm">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Local account
          </span>
          <button
            type="button"
            onClick={close}
            aria-label="Close profile manager"
            className="ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body — nav rail (left) + content pane (right). The rail is
            icon-only on narrow screens, labelled on sm+. */}
        <div className="flex min-h-0 flex-1">
          <nav
            aria-label="Profile sections"
            className="flex w-14 shrink-0 flex-col gap-1.5 border-r border-border/50 bg-muted/10 p-2.5 sm:w-52 sm:p-3"
          >
            {(
              [
                ["overview", "Overview", UserRound],
                ["history", "Sign-in log", History],
                ["password", "Password", KeyRound],
                ["username", "Username", UserRound],
                ["recovery", "Recovery", Shield],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                data-testid={`profile-tab-${key}`}
                aria-selected={tab === key}
                title={label}
                className={cn(
                  "flex items-center justify-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all sm:justify-start",
                  tab === key
                    ? "bg-primary/10 text-primary ring-1 ring-inset ring-primary/15 shadow-sm"
                    : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="hidden truncate sm:inline">{label}</span>
              </button>
            ))}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto p-6">
        {/* Tab panels */}
        {tab === "overview" && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border/60 bg-gradient-to-br from-muted/20 to-muted/10 px-4 py-3.5 ring-1 ring-inset ring-border/40">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Account type
                </p>
                <p className="mt-1.5 text-sm font-semibold">Local single-user</p>
              </div>
              <div className="rounded-xl border border-border/60 bg-gradient-to-br from-muted/20 to-muted/10 px-4 py-3.5 ring-1 ring-inset ring-border/40">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Storage
                </p>
                <p className="mt-1.5 text-sm font-semibold">On this device</p>
              </div>
            </div>
            <div className="rounded-xl border border-border/60 bg-gradient-to-br from-muted/20 to-muted/10 px-4 py-3.5 ring-1 ring-inset ring-border/40">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Username
              </p>
              <p className="mt-1.5 truncate text-sm font-semibold">{user?.username ?? "—"}</p>
            </div>
            <div className="rounded-xl border border-border/60 bg-gradient-to-br from-muted/20 to-muted/10 px-4 py-3.5 ring-1 ring-inset ring-border/40">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Email
              </p>
              <p className="mt-1.5 truncate text-sm font-semibold">{user?.email || "—"}</p>
            </div>
            <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 ring-1 ring-inset ring-primary/15">
              <p className="text-xs leading-relaxed text-muted-foreground">
                Manage your password, username, recovery code, and sign-in history from the sidebar.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10 ring-1 ring-inset ring-destructive/20"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        )}

        {tab === "history" && (
          <div>
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <History className="h-3.5 w-3.5" />
              Sign-in history
            </h3>
            {history === null && !historyError && (
              <p className="py-4 text-center text-xs text-muted-foreground">
                Loading…
              </p>
            )}
            {historyError && (
              <p className="py-4 text-center text-xs text-destructive">
                Could not load the sign-in log.
              </p>
            )}
            {history !== null && history.length === 0 && (
              <p className="py-4 text-center text-xs text-muted-foreground">
                No sign-ins recorded yet.
              </p>
            )}
            {history && history.length > 0 && (
              <ul className="max-h-56 space-y-1 overflow-y-auto pr-1">
                {history.map((at, i) => (
                  <li
                    key={at + i}
                    data-testid="login-history-item"
                    className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-muted-foreground hover:bg-accent/30"
                  >
                    <span
                      className={cn(
                        "h-1.5 w-1.5 shrink-0 rounded-full",
                        i === 0 ? "bg-emerald-500" : "bg-border"
                      )}
                    />
                    <span className="truncate">{formatLoginTime(at)}</span>
                    {i === 0 && (
                      <span className="ml-auto shrink-0 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                        latest
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === "password" && (
          <form onSubmit={submitPassword} className="space-y-4">
            <Field
              id="profile-current-password"
              label="Current password"
              type="password"
              value={pwCurrent}
              onChange={setPwCurrent}
              autoComplete="current-password"
            />
            <Field
              id="profile-new-password"
              label="New password"
              type="password"
              value={pwNew}
              onChange={setPwNew}
              placeholder="At least 4 characters"
              autoComplete="new-password"
            />
            {samePassword && !pwSaving && (
              <div className="flex items-center gap-2 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400 ring-1 ring-inset ring-rose-500/20">
                New password must be different from the current one.
              </div>
            )}
            {pwError && (
              <div role="alert" className="flex items-center gap-2 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400 ring-1 ring-inset ring-rose-500/20">
                {pwError}
              </div>
            )}
            <button
              type="submit"
              disabled={pwSaving || !pwCurrent || !pwNew || samePassword}
              className="h-10 w-full rounded-xl bg-primary text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 shadow-sm"
            >
              {pwSaving ? "Updating…" : "Update password"}
            </button>
            <div className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
              You will be signed out after the change.
            </div>
          </form>
        )}

        {tab === "username" && (
          <form onSubmit={submitUsername} className="space-y-4">
            <Field
              id="profile-new-username"
              label="New username"
              value={newUsername}
              onChange={setNewUsername}
              placeholder={user?.username || "username"}
              autoComplete="username"
            />
            <Field
              id="profile-username-password"
              label="Password (to confirm)"
              type="password"
              value={unPassword}
              onChange={setUnPassword}
              autoComplete="current-password"
            />
            {unError && (
              <div role="alert" className="flex items-center gap-2 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400 ring-1 ring-inset ring-rose-500/20">
                {unError}
              </div>
            )}
            {unDone && !unError && (
              <div role="status" className="flex items-center gap-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20">
                Username updated.
              </div>
            )}
            <button
              type="submit"
              disabled={unSaving || !newUsername || !unPassword}
              className="h-10 w-full rounded-xl bg-primary text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 shadow-sm"
            >
              {unSaving ? "Saving…" : "Save username"}
            </button>
          </form>
        )}

        {tab === "recovery" && (
          <form onSubmit={createRecoveryCode} className="space-y-4">
            <div className="rounded-xl border border-border/60 bg-muted/20 p-4">
              <h3 className="text-sm font-semibold text-foreground">Account recovery code</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground [text-wrap:pretty]">
                Create a one-time code while signed in. A username alone cannot reset your vault password.
              </p>
            </div>
            <Field
              id="profile-recovery-password"
              label="Current password"
              type="password"
              value={recoveryPassword}
              onChange={setRecoveryPassword}
              placeholder="Confirm your current password"
              autoComplete="current-password"
            />
            <button
              type="submit"
              disabled={!recoveryPassword || recoveryBusy}
              data-testid="profile-create-recovery-btn"
              className="h-10 w-full rounded-xl bg-primary text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98]"
            >
              {recoveryBusy ? "Creating code…" : "Create recovery code"}
            </button>
            {recoveryMessage && (
              <p className="text-xs leading-relaxed text-muted-foreground" role="status">
                {recoveryMessage}
              </p>
            )}
            {recoveryCode && (
              <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-muted/30 p-2">
                <input
                  readOnly
                  value={recoveryCode}
                  aria-label="Recovery code"
                  data-testid="profile-recovery-code"
                  className="h-9 min-w-0 flex-1 bg-transparent px-2 font-mono text-sm text-foreground focus:outline-none"
                />
                <button
                  type="button"
                  onClick={copyRecoveryCode}
                  className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent active:scale-[0.98]"
                >
                  {recoveryCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            )}
          </form>
        )}
          </div>
        </div>
        </motion.div>
      </div>
    </>
  );
}

export default function ManageProfileMenu({
  className,
  onSignOut,
  variant = "top-right",
}: {
  className?: string;
  /** Sign-out handled by the parent so the nav can stay in sync. */
  onSignOut?: () => void;
  /**
   * Where the trigger sits, which sets the hover card's anchor:
   * "top-right" (navbar corner, card drops down) or
   * "bottom-left" (sidebar corner, card rises up). The window
   * itself is always screen-centered either way.
   */
  variant?: "top-right" | "bottom-left";
}) {
  const { user, logout, changePassword, changeUsername, loginHistory } = useAuth();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"overview" | "password" | "username" | "recovery" | "history">(
    "overview"
  );
  const reduce = useReducedMotion();

  // Change-password form
  const [pwCurrent, setPwCurrent] = useState("");
  const [pwNew, setPwNew] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSaving, setPwSaving] = useState(false);
  const [pwDone, setPwDone] = useState(false);

  // Change-username form
  const [newUsername, setNewUsername] = useState("");
  const [unPassword, setUnPassword] = useState("");
  const [unError, setUnError] = useState<string | null>(null);
  const [unSaving, setUnSaving] = useState(false);
  const [unDone, setUnDone] = useState(false);

  // Account recovery code (held in memory only, shown once after creation)
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState<string | null>(null);
  const [recoveryCopied, setRecoveryCopied] = useState(false);

  // Login history
  const [history, setHistory] = useState<string[] | null>(null);
  const [historyError, setHistoryError] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // The hover card is a nicety — show it while the trigger is
  // hovered/focused, not all the time.
  const [hovering, setHovering] = useState(false);

  // Close on Escape, and return focus to the trigger.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => triggerRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [open]);

  // Fresh history each time the window opens.
  useEffect(() => {
    if (!open || tab !== "history") return;
    let cancelled = false;
    setHistory(null);
    setHistoryError(false);
    (async () => {
      try {
        const rows = await loginHistory();
        if (cancelled) return;
        setHistory(rows);
      } catch {
        if (cancelled) return;
        setHistoryError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, tab, loginHistory]);

  const close = () => {
    setOpen(false);
    setPwError(null);
    setUnError(null);
    setPwDone(false);
    setUnDone(false);
    setRecoveryPassword("");
    setRecoveryCode("");
    setRecoveryMessage(null);
    setRecoveryCopied(false);
  };

  const createRecoveryCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryPassword || recoveryBusy) return;
    setRecoveryBusy(true);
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
    } catch (err: any) {
      setRecoveryMessage(err?.response?.data?.detail || "Could not create a recovery code.");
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

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwNew === pwCurrent) {
      setPwError("New password must be different from the current one.");
      return;
    }
    setPwSaving(true);
    setPwError(null);
    setPwDone(false);
    try {
      await changePassword(pwCurrent, pwNew);
      // The server invalidates the session on a password change,
      // so this signs the user out (the gate then shows login).
      await logout();
      onSignOut?.();
      return;
    } catch (err: any) {
      setPwError(
        err?.response?.data?.detail ||
          err?.message ||
          "Could not update the password"
      );
    } finally {
      setPwSaving(false);
    }
  };

  const submitUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUsername.trim()) {
      setUnError("Enter a username first");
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
    } catch (err: any) {
      setUnError(
        err?.response?.data?.detail ||
          err?.message ||
          "Could not change the username"
      );
    } finally {
      setUnSaving(false);
    }
  };

  const initials = (user?.username || "?").slice(0, 2).toUpperCase();
  const samePassword = pwCurrent !== "" && pwNew === pwCurrent;

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      {/* Trigger: hover/focus shows the account basics, click opens the window */}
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
        className="group relative flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <UserCircle2 className="h-[20px] w-[20px]" />
      </button>

      {/* Hover card — the account basics, without opening the window */}
      <AnimatePresence>
        {!open && hovering && (
          <motion.div
            initial={reduce ? false : { opacity: 0, y: variant === "bottom-left" ? 4 : -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: variant === "bottom-left" ? 4 : -4 }}
            transition={{ duration: 0.12 }}
            className={cn(
              "pointer-events-none absolute z-40 w-56 origin-top-right rounded-xl border border-border/60 bg-card/95 p-3 shadow-xl shadow-black/10 backdrop-blur-xl",
              variant === "bottom-left"
                ? "left-0 bottom-12 origin-bottom-left"
                : "right-0 top-12"
            )}
            data-testid="profile-hover-card"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                {initials}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">
                  {user?.username ?? "Account"}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {user?.email || "Local account"}
                </p>
              </div>
            </div>
            <p className="mt-2.5 flex items-center gap-1.5 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
              <ChevronRight className="h-3.5 w-3.5" />
              Click the avatar to manage the account
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Profile manager — its own window, not a dropdown.
          Rendered through a portal so the fixed positioning is
          never clipped by the navbar's stacking context. */}
      <AnimatePresence>
        {open && (
          <ProfilePortal key="profile-portal">
            <ProfileWindow
              reduce={reduce}
              tab={tab}
              setTab={setTab}
              initials={initials}
              user={user}
              history={history}
              historyError={historyError}
              pwCurrent={pwCurrent}
              pwNew={pwNew}
              pwError={pwError}
              pwSaving={pwSaving}
              samePassword={samePassword}
              newUsername={newUsername}
              unPassword={unPassword}
              unError={unError}
              unSaving={unSaving}
              unDone={unDone}
              recoveryPassword={recoveryPassword}
              recoveryCode={recoveryCode}
              recoveryBusy={recoveryBusy}
              recoveryMessage={recoveryMessage}
              recoveryCopied={recoveryCopied}
              setPwCurrent={setPwCurrent}
              setPwNew={setPwNew}
              setNewUsername={setNewUsername}
              setUnPassword={setUnPassword}
              setRecoveryPassword={setRecoveryPassword}
              submitPassword={submitPassword}
              submitUsername={submitUsername}
              createRecoveryCode={createRecoveryCode}
              copyRecoveryCode={copyRecoveryCode}
              close={close}
              logout={logout}
            />
          </ProfilePortal>
        )}
      </AnimatePresence>
    </div>
  );
}
