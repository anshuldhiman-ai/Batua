import React, { useState } from "react";
import {
  AlertCircle,
  AtSign,
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  Shield,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { validateUsername } from "@/lib/validation";

export type ProfileTab = "overview" | "username" | "password" | "recovery" | "history";

export const PASSWORD_MIN = 12;

/** Human-friendly relative timestamp for the sign-in log. */
export function formatLoginTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const now = new Date();
  const time = d.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  const dayKey = (x: Date) => x.toDateString();
  if (dayKey(d) === dayKey(now)) return `Today, ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(yesterday)) return `Yesterday, ${time}`;
  return (
    d.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
    }) + `, ${time}`
  );
}

interface ProfileFieldProps {
  id: string;
  label: string;
  type?: "text" | "password";
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  hint?: string;
  error?: string | null;
  disabled?: boolean;
  required?: boolean;
}

export function ProfileField({
  id,
  label,
  type = "text",
  value,
  onChange,
  placeholder,
  autoComplete,
  hint,
  error,
  disabled,
  required,
}: ProfileFieldProps) {
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === "password";
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-xs font-medium text-foreground"
      >
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={isPassword && revealed ? "text" : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          disabled={disabled}
          required={required}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={describedBy}
          className={cn(
            "h-10 w-full rounded-xl bg-background px-3 text-sm text-foreground ring-1 ring-inset transition-colors duration-150 ease-decel placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-60",
            error
              ? "ring-destructive/60 focus-visible:ring-destructive"
              : "ring-input focus-visible:ring-ring",
            isPassword && "pr-10"
          )}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setRevealed((r) => !r)}
            aria-label={revealed ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            aria-pressed={revealed}
            className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 ease-decel hover:bg-muted hover:text-foreground active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {revealed ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        )}
      </div>
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="mt-1.5 flex items-center gap-1.5 text-xs text-destructive"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={hintId} className="mt-1.5 text-xs text-muted-foreground [text-wrap:pretty]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function OverviewPanel({
  user,
  onNavigate,
  onLogout,
}: {
  user: { username?: string; email?: string } | null;
  onNavigate: (tab: ProfileTab) => void;
  onLogout: () => Promise<void>;
}) {
  const quickActions: {
    tab: ProfileTab;
    label: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      tab: "username",
      label: "Change username",
      desc: "Update the display handle used to sign in",
      icon: AtSign,
    },
    {
      tab: "password",
      label: "Update password",
      desc: `Requires at least ${PASSWORD_MIN} characters`,
      icon: KeyRound,
    },
    {
      tab: "recovery",
      label: "Recovery code",
      desc: "Generate a one time reset code",
      icon: Shield,
    },
    {
      tab: "history",
      label: "Sign in log",
      desc: "Review recent authentication activity",
      icon: History,
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-sm font-semibold tracking-tight text-foreground [text-wrap:balance]">
          Account overview
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground [text-wrap:pretty]">
          Your identity details and local storage summary.
        </p>
      </div>

      <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="rounded-xl bg-muted/35 px-4 py-3">
          <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Username
          </dt>
          <dd className="mt-1 truncate text-sm font-semibold text-foreground">
            {user?.username || "Not set"}
          </dd>
        </div>
        <div className="rounded-xl bg-muted/35 px-4 py-3">
          <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Email
          </dt>
          <dd className="mt-1 truncate text-sm font-semibold text-foreground">
            {user?.email || "Local account"}
          </dd>
        </div>
        <div className="rounded-xl bg-muted/35 px-4 py-3">
          <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Account type
          </dt>
          <dd className="mt-1 text-sm font-semibold text-foreground">
            Local single user
          </dd>
        </div>
        <div className="rounded-xl bg-muted/35 px-4 py-3">
          <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Data storage
          </dt>
          <dd className="mt-1 text-sm font-semibold text-foreground">
            Saved on this device
          </dd>
        </div>
      </dl>

      <div>
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Quick actions
        </h3>
        <div className="divide-y divide-border/40 overflow-hidden rounded-xl bg-muted/25">
          {quickActions.map(({ tab, label, desc, icon: Icon }) => (
            <button
              key={tab}
              type="button"
              onClick={() => onNavigate(tab)}
              className="group flex w-full cursor-pointer items-center gap-3 px-3.5 py-3 text-left transition-colors duration-150 ease-decel hover:bg-accent/55 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-background/80 text-muted-foreground transition-colors group-hover:text-primary">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-foreground">{label}</span>
                <span className="block truncate text-xs text-muted-foreground">{desc}</span>
              </span>
              <ChevronRight
                className="h-4 w-4 shrink-0 text-muted-foreground/70 transition-transform duration-150 ease-decel group-hover:translate-x-0.5 group-hover:text-foreground"
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => void onLogout()}
        className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-destructive/10 px-4 text-sm font-medium text-destructive transition-colors duration-150 ease-decel hover:bg-destructive/15 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
      >
        <LogOut className="h-4 w-4" aria-hidden="true" />
        Sign out
      </button>
    </div>
  );
}

export function UsernamePanel({
  currentUsername,
  newUsername,
  unPassword,
  unError,
  unSaving,
  unDone,
  setNewUsername,
  setUnPassword,
  onSubmit,
}: {
  currentUsername?: string;
  newUsername: string;
  unPassword: string;
  unError: string | null;
  unSaving: boolean;
  unDone: boolean;
  setNewUsername: (v: string) => void;
  setUnPassword: (v: string) => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  const usernameCheck = newUsername ? validateUsername(newUsername) : { valid: true };
  const inlineError = newUsername && !usernameCheck.valid ? usernameCheck.error : null;
  const unchanged =
    Boolean(currentUsername) &&
    newUsername.trim().toLowerCase() === (currentUsername || "").trim().toLowerCase();

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold tracking-tight text-foreground [text-wrap:balance]">
          Change username
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground [text-wrap:pretty]">
          Current handle:{" "}
          <span className="font-medium text-foreground">{currentUsername || "Not set"}</span>
        </p>
      </div>

      <ProfileField
        id="profile-new-username"
        label="New username"
        value={newUsername}
        onChange={setNewUsername}
        placeholder="e.g. anshul_dhiman"
        autoComplete="username"
        hint="Use 3 to 20 letters, numbers, or underscores."
        error={inlineError || (unchanged ? "Choose a different username from the current one." : null)}
        required
      />

      <ProfileField
        id="profile-username-password"
        label="Current password"
        type="password"
        value={unPassword}
        onChange={setUnPassword}
        placeholder="Confirm with your password"
        autoComplete="current-password"
        required
      />

      {unError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{unError}</span>
        </div>
      )}

      {unDone && !unError && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-600 dark:text-emerald-400"
        >
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Username updated successfully.</span>
        </div>
      )}

      <button
        type="submit"
        disabled={unSaving || !newUsername.trim() || !unPassword || Boolean(inlineError) || unchanged}
        className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary text-sm font-medium text-primary-foreground transition-colors duration-150 ease-decel hover:bg-primary/90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
      >
        {unSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {unSaving ? "Saving…" : "Save username"}
      </button>
    </form>
  );
}

export function PasswordPanel({
  pwCurrent,
  pwNew,
  pwConfirm,
  pwError,
  pwSaving,
  samePassword,
  setPwCurrent,
  setPwNew,
  setPwConfirm,
  onSubmit,
}: {
  pwCurrent: string;
  pwNew: string;
  pwConfirm: string;
  pwError: string | null;
  pwSaving: boolean;
  samePassword: boolean;
  setPwCurrent: (v: string) => void;
  setPwNew: (v: string) => void;
  setPwConfirm: (v: string) => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  const tooShort = pwNew.length > 0 && pwNew.length < PASSWORD_MIN;
  const mismatch = pwConfirm.length > 0 && pwConfirm !== pwNew;
  const metLength = pwNew.length >= PASSWORD_MIN;
  const pct = Math.min(100, Math.round((pwNew.length / PASSWORD_MIN) * 100));

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold tracking-tight text-foreground [text-wrap:balance]">
          Update password
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground [text-wrap:pretty]">
          You will be signed out after changing your password so active sessions reset cleanly.
        </p>
      </div>

      <ProfileField
        id="profile-current-password"
        label="Current password"
        type="password"
        value={pwCurrent}
        onChange={setPwCurrent}
        autoComplete="current-password"
        required
      />

      <div className="space-y-2">
        <ProfileField
          id="profile-new-password"
          label="New password"
          type="password"
          value={pwNew}
          onChange={setPwNew}
          placeholder={`At least ${PASSWORD_MIN} characters`}
          autoComplete="new-password"
          error={
            samePassword && !pwSaving
              ? "New password must be different from your current password."
              : tooShort
              ? `Use at least ${PASSWORD_MIN} characters.`
              : null
          }
          required
        />
        {pwNew.length > 0 && (
          <div className="space-y-1" aria-live="polite">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Minimum length</span>
              <span
                className={cn(
                  "font-mono font-medium tabular-nums",
                  metLength ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                )}
              >
                {pwNew.length}/{PASSWORD_MIN}
              </span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-200 ease-decel",
                  metLength ? "bg-emerald-500" : "bg-primary"
                )}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      <ProfileField
        id="profile-confirm-password"
        label="Confirm new password"
        type="password"
        value={pwConfirm}
        onChange={setPwConfirm}
        placeholder="Re enter your new password"
        autoComplete="new-password"
        error={mismatch ? "Passwords do not match." : null}
        required
      />

      {pwError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{pwError}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={
          pwSaving || !pwCurrent || !metLength || !pwConfirm || mismatch || samePassword
        }
        className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary text-sm font-medium text-primary-foreground transition-colors duration-150 ease-decel hover:bg-primary/90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
      >
        {pwSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {pwSaving ? "Updating…" : "Update password"}
      </button>
    </form>
  );
}

export function RecoveryPanel({
  recoveryPassword,
  recoveryCode,
  recoveryBusy,
  recoveryError,
  recoveryMessage,
  recoveryCopied,
  setRecoveryPassword,
  onCreate,
  onCopy,
}: {
  recoveryPassword: string;
  recoveryCode: string;
  recoveryBusy: boolean;
  recoveryError: string | null;
  recoveryMessage: string | null;
  recoveryCopied: boolean;
  setRecoveryPassword: (v: string) => void;
  onCreate: (e: React.FormEvent) => void;
  onCopy: () => void;
}) {
  return (
    <form onSubmit={onCreate} noValidate className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold tracking-tight text-foreground [text-wrap:balance]">
          Account recovery code
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground [text-wrap:pretty]">
          Generate a single use reset code while signed in. A username alone cannot reset your password.
        </p>
      </div>

      <div className="rounded-xl bg-muted/35 p-3.5 text-xs leading-relaxed text-muted-foreground [text-wrap:pretty]">
        Creating a new code replaces any previous unused code. Store it in a password manager or printed backup.
      </div>

      <ProfileField
        id="profile-recovery-password"
        label="Current password"
        type="password"
        value={recoveryPassword}
        onChange={setRecoveryPassword}
        placeholder="Confirm your current password"
        autoComplete="current-password"
        error={recoveryError}
        required
      />

      <button
        type="submit"
        disabled={!recoveryPassword || recoveryBusy}
        data-testid="profile-create-recovery-btn"
        className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary text-sm font-medium text-primary-foreground transition-colors duration-150 ease-decel hover:bg-primary/90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
      >
        {recoveryBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {recoveryBusy ? "Creating code…" : "Create recovery code"}
      </button>

      {recoveryMessage && (
        <p
          role="status"
          aria-live="polite"
          className="text-xs leading-relaxed text-emerald-600 dark:text-emerald-400 [text-wrap:pretty]"
        >
          {recoveryMessage}
        </p>
      )}

      {recoveryCode && (
        <div className="flex items-center gap-2 rounded-xl bg-muted/45 p-2">
          <input
            readOnly
            value={recoveryCode}
            aria-label="Recovery code"
            data-testid="profile-recovery-code"
            onFocus={(e) => e.currentTarget.select()}
            className="h-9 min-w-0 flex-1 bg-transparent px-2 font-mono text-sm tracking-wide text-foreground focus:outline-none"
          />
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-background px-3 text-xs font-medium text-foreground ring-1 ring-inset ring-border transition-colors duration-150 ease-decel hover:bg-accent active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {recoveryCopied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy
              </>
            )}
          </button>
        </div>
      )}
    </form>
  );
}

export function HistoryPanel({
  history,
  historyError,
  onRefresh,
}: {
  history: string[] | null;
  historyError: boolean;
  onRefresh: () => void;
}) {
  const loading = history === null && !historyError;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-foreground [text-wrap:balance]">
            Sign in log
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground [text-wrap:pretty]">
            {loading
              ? "Loading recent activity…"
              : historyError
              ? "Could not reach the server."
              : history && history.length > 0
              ? `${history.length} recent sign in${history.length === 1 ? "" : "s"} recorded.`
              : "No sign ins recorded yet."}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh sign in log"
          className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-muted/45 px-2.5 text-xs font-medium text-muted-foreground transition-colors duration-150 ease-decel hover:bg-accent hover:text-foreground active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RefreshCw
            className={cn("h-3.5 w-3.5", loading && "animate-spin")}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {loading && (
        <div className="space-y-2" aria-label="Loading sign in history">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded-xl bg-muted/40" />
          ))}
        </div>
      )}

      {historyError && (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-xl bg-destructive/10 px-4 py-6 text-center"
        >
          <p className="text-xs font-medium text-destructive">
            Could not load the sign in log.
          </p>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-background px-3 text-xs font-medium text-foreground ring-1 ring-inset ring-border transition-colors hover:bg-accent active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Try again
          </button>
        </div>
      )}

      {!loading && !historyError && history && history.length === 0 && (
        <div className="rounded-xl bg-muted/30 px-4 py-8 text-center text-xs text-muted-foreground">
          No sign ins recorded yet.
        </div>
      )}

      {history && history.length > 0 && (
        <ul
          aria-label="Recent sign ins"
          className="max-h-72 divide-y divide-border/40 overflow-y-auto rounded-xl bg-muted/25 pr-1"
        >
          {history.map((at, i) => (
            <li
              key={`${at}-${i}`}
              data-testid="login-history-item"
              className="flex items-center gap-3 px-3.5 py-2.5 text-xs"
            >
              <span
                className={cn(
                  "h-2 w-2 shrink-0 rounded-full",
                  i === 0 ? "bg-emerald-500" : "bg-muted-foreground/35"
                )}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 truncate font-mono text-foreground tabular-nums">
                {formatLoginTime(at)}
              </span>
              {i === 0 && (
                <span className="shrink-0 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                  Latest
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
