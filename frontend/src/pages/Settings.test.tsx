import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/utils-finance", async () => {
  const actual = await vi.importActual<any>("@/lib/utils-finance");
  return {
    ...actual,
    api: {
      get: vi.fn(),
      post: vi.fn(),
      put: vi.fn(),
      delete: vi.fn(),
    },
  };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

vi.mock("@/components/UserGuide", () => ({
  default: () => null,
}));

import Settings from "./Settings";
import { ThemeContext } from "@/App";
import { api } from "@/lib/utils-finance";

function renderSettings(initialEntry = "/settings") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeContext.Provider
        value={{
          theme: "dark",
          toggle: vi.fn(),
          accent: "emerald",
          setAccent: vi.fn(),
          customColor: "#10b981",
          setCustomColor: vi.fn(),
        } as any}
      >
        <MemoryRouter initialEntries={[initialEntry]}>
          <Settings />
        </MemoryRouter>
      </ThemeContext.Provider>
    </QueryClientProvider>
  );
}

describe("Settings restructuring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url === "/") return Promise.resolve({ data: { app: "Batua", storage: "sqlite", ai: false, ai_model: "gemini-3.8-flash" } } as any);
      if (url === "/settings/gemini-key") {
        return Promise.resolve({
          data: {
            configured: false,
            model: "gemini-3.8-flash",
            models: [
              { id: "gemini-3.8-flash", label: "3.8 Flash" },
              { id: "gemini-3.5-flash-lite", label: "3.5 Flash-Lite" },
            ],
          },
        } as any);
      }
      if (url === "/transcribe/status") {
        return Promise.resolve({ data: { gemini_available: false, whisper_available: false } } as any);
      }
      if (url === "/categories/") {
        return Promise.resolve({ data: { categories: ["Pets", "Other"], custom: ["Pets"] } } as any);
      }
      return Promise.resolve({ data: {} } as any);
    });
  });

  it("deep-links ?tab=ai directly to Assistant & Voice with GeminiCard and one clear-chat button", async () => {
    renderSettings("/settings?tab=ai");
    expect(await screen.findByTestId("gemini-key-input")).toBeInTheDocument();
    expect(screen.getAllByTestId("clear-chat-memory-btn")).toHaveLength(1);
    expect(screen.getByText(/Voice input test/i)).toBeInTheDocument();
  });

  it("keeps Data tab free of duplicate clear-chat and opens inline rename for custom categories", async () => {
    renderSettings("/settings?tab=data");
    expect(await screen.findByText("Pets")).toBeInTheDocument();
    expect(screen.queryByTestId("clear-chat-memory-btn")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit Pets" }));
    const input = await screen.findByTestId("edit-category-input-Pets");
    expect(input).toHaveValue("Pets");
  });

  it("requires confirmation before seeding demo data", async () => {
    renderSettings("/settings?tab=data");
    const btn = await screen.findByTestId("seed-demo-data-btn");
    fireEvent.click(btn);
    expect(api.post).not.toHaveBeenCalledWith("/settings/seed-demo-data");
    await waitFor(() => {
      expect(screen.getByText(/Load sample dataset\?/i)).toBeInTheDocument();
    });
  });
});
