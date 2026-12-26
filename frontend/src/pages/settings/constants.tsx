import {
  Database,
  Bot,
  Palette,
  ShieldCheck,
  EyeOff,
  RotateCcw,
  Lock,
  Wifi,
  Keyboard,
} from "lucide-react";

export const TABS = [
  { id: "appearance", label: "Appearance", icon: Palette, testid: "settings-tab-appearance" },
  { id: "ai", label: "Assistant & Voice", icon: Bot, testid: "settings-tab-ai" },
  { id: "shortcuts", label: "Shortcuts", icon: Keyboard, testid: "settings-tab-shortcuts" },
  { id: "system", label: "System", icon: Wifi, testid: "settings-tab-system" },
  { id: "data", label: "Data", icon: Database, testid: "settings-tab-data" },
];

// The routes pinged on the System tab. `data` is the POST body when the
// endpoint only accepts a body (NL parsing).
export const ENDPOINTS = [
  { label: "Transactions API", path: "/transactions/", method: "GET" },
  { label: "Analytics API", path: "/analytics/category-breakdown", method: "GET" },
  { label: "Dashboard API", path: "/dashboard/metrics", method: "GET" },
  { label: "Categories API", path: "/categories/", method: "GET" },
  { label: "NL Parser", path: "/parse-nl", method: "POST", data: { text: "test" } },
  { label: "ML Insights", path: "/ml/spending-patterns", method: "GET", timeout: 20000 },
];

export const REPO_URL = "https://github.com/anshuldhiman-ai/Batua";

/* ── Static security copy ──────────────────────────────────────── */

export const SECURITY_FEATURES = [
  {
    icon: Lock,
    title: "Server-side keys",
    desc: "Optional API keys stay on the backend in .env and are never exposed to the browser.",
  },
  {
    icon: ShieldCheck,
    title: "Hardened responses",
    desc: "API responses include strict security headers and no-cache protection.",
  },
  {
    icon: EyeOff,
    title: "Local by default",
    desc: "Transactions stay on your device unless you explicitly enable Gemini.",
  },
  {
    icon: RotateCcw,
    title: "Portable backups",
    desc: "Export a full JSON backup any time and restore it on another machine.",
  },
];
