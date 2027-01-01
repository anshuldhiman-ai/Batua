import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";

// Mock dependencies before imports — keep the real priceBreakdown logic so the
// preview's formula behaviour is actually exercised in tests.
vi.mock("@/lib/utils-finance", async () => {
  const actual = await vi.importActual("@/lib/utils-finance");
  return {
    ...actual,
    api: {
      post: vi.fn(),
      get: vi.fn(() => Promise.resolve({ data: { categories: [], methods: [] } })),
    },
    formatINR: vi.fn((n) => `₹${Number(n).toLocaleString("en-IN")}`),
    upcomingMonths: vi.fn(() => ["2026-07", "2026-08", "2026-09"]),
    currentYearMonth: vi.fn(() => "2026-07"),
  };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}));

vi.mock("@/components/AnimatedGlowBorder", () => ({
  default: ({ children }) => <>{children}</>,
}));

vi.mock("@/components/ui/card", () => ({
  Card: ({ children, glow: _glow, ...props }: any) => <div {...props}>{children}</div>,
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, disabled, ...props }) => (
    <button onClick={onClick} disabled={disabled} {...props}>{children}</button>
  ),
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props) => <input {...props} />,
}));

vi.mock("@/components/ui/badge", () => ({
  Badge: ({ children, ...props }) => <span {...props}>{children}</span>,
}));

vi.mock("@/components/ui/tabs", () => ({
  Tabs: ({ children, defaultValue }) => <div data-testid="tabs" data-default={defaultValue}>{children}</div>,
  TabsList: ({ children }) => <div data-testid="tabs-list">{children}</div>,
  TabsTrigger: ({ children, value, ...props }) => <button data-value={value} {...props}>{children}</button>,
  TabsContent: ({ children, value }) => <div data-content={value}>{children}</div>,
}));

vi.mock("@/components/ui/date-input", () => ({
  DateInput: ({ value, onChange, ...props }) => (
    <input data-testid="date-input" value={value || ""} onChange={(e) => onChange(e.target.value)} {...props} />
  ),
  DayInput: ({ value, onChange, ...props }) => (
    <input data-testid="day-input" value={value || ""} onChange={(e) => onChange(e.target.value)} {...props} />
  ),
}));

vi.mock("@/components/MonthPicker", () => ({
  default: ({ selected, onChange }) => (
    <div data-testid="month-picker">
      <button onClick={() => onChange(["2026-07", "2026-08"])}>Select Months</button>
    </div>
  ),
}));

import NLInputBar from "./NLInputBar";
import { api } from "@/lib/utils-finance";
import { toast } from "sonner";

const mockedPost = vi.mocked(api.post);

describe("NLInputBar Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function renderBar() {
    return render(<NLInputBar onSaved={() => {}} />);
  }

  function firstInput() {
    return screen.getAllByTestId("nl-input")[0];
  }

  it("renders a single unified entry area with the split '+' checkbox", () => {
    renderBar();
    expect(firstInput()).toBeInTheDocument();
    expect(screen.getByTestId("nl-split-plus-checkbox")).toBeInTheDocument();
    expect(screen.queryByTestId("nl-tab-recurring")).not.toBeInTheDocument();
    expect(screen.queryByTestId("nl-tab-bulk")).not.toBeInTheDocument();
  });

  it("splits '+' items into bulk transactions when split '+' checkbox is checked", async () => {
    mockedPost.mockResolvedValueOnce({
      data: {
        items: [
          { kind: "single", description: "Coffee", amount: -40, category: "Snacks" },
          { kind: "single", description: "Tea", amount: -20, category: "Snacks" },
        ],
      },
    } as any);
    renderBar();
    fireEvent.click(screen.getByTestId("nl-split-plus-checkbox"));
    const input = firstInput();
    fireEvent.change(input, { target: { value: "coffee 40 + tea 20" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(mockedPost).toHaveBeenCalledWith("/parse-nl/bulk", {
        text: "coffee 40\ntea 20",
      });
    });
  });

  it("calls the parse API when Enter is pressed with text", async () => {
    mockedPost.mockResolvedValue({
      data: { kind: "single", description: "Zomato", amount: -450, category: "Food" },
    } as any);
    renderBar();
    const input = firstInput();
    fireEvent.change(input, { target: { value: "zomato 450" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(mockedPost).toHaveBeenCalledWith("/parse-nl", {
        text: "zomato 450",
        force_recurring: false,
      });
    });
  });

  it("shows parsed draft after successful API response", async () => {
    mockedPost.mockResolvedValue({
      data: { kind: "single", description: "Zomato", amount: -450, category: "Food", date: "2026-07-26" },
    } as any);
    renderBar();
    const input = firstInput();
    fireEvent.change(input, { target: { value: "zomato 450" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(screen.getByTestId("preview-description")).toBeInTheDocument();
    });
  });

  it("shows error toast on parse failure", async () => {
    mockedPost.mockRejectedValue(new Error("Network error"));
    renderBar();
    const input = firstInput();
    fireEvent.change(input, { target: { value: "gibberish" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringMatching(/parse|rephrase|could not/i)
      );
    });
  });

  it("does nothing on empty input", () => {
    renderBar();
    const input = firstInput();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mockedPost).not.toHaveBeenCalled();
  });

  describe("history suggestions", () => {
    // The suggestions effect reads descriptions from this GET; the bar also
    // fetches categories on mount, so route by URL.
    function withHistory(descriptions: string[]) {
      vi.mocked(api.get).mockImplementation((url: string) =>
        Promise.resolve(
          url === "/transactions/descriptions"
            ? ({ data: { descriptions } } as any)
            : ({ data: { categories: [], methods: [] } } as any),
        ),
      );
    }

    // Both tab panels stay mounted and share the same text state, so every
    // assertion about the list has to allow for more than one instance.
    function suggestionLists() {
      return screen.queryAllByTestId("nl-suggestions");
    }

    // The single tab is the first InputRow, so its portal is the first list.
    function firstListOptions() {
      return within(suggestionLists()[0]).getAllByRole("option");
    }

    async function typeAndAwaitSuggestions(text: string) {
      const input = firstInput();
      fireEvent.change(input, { target: { value: text } });
      // The suggestions effect only runs once the mount GETs resolve and land
      // in state, so flush them before looking for the list.
      await waitFor(() => expect(api.get).toHaveBeenCalled());
      await waitFor(() => expect(suggestionLists().length).toBeGreaterThan(0));
      return input;
    }

    it("Enter on a suggestion completes the text but does NOT parse; a second Enter parses it", async () => {
      withHistory(["zomato dinner", "zomato lunch"]);
      mockedPost.mockResolvedValue({
        data: { kind: "single", description: "Zomato", amount: -450, category: "Food" },
      } as any);
      renderBar();

      const input = await typeAndAwaitSuggestions("zomato");

      // First Enter fills the input from the highlighted suggestion — only the
      // word completes; no parse request fires.
      fireEvent.keyDown(input, { key: "Enter" });
      expect(input).toHaveValue("zomato lunch");
      await waitFor(() => expect(suggestionLists()).toHaveLength(0));
      expect(mockedPost).not.toHaveBeenCalled();

      // The committed suggestion doesn't reopen the list, so the follow-up
      // Enter parses the completed line exactly once.
      fireEvent.keyDown(input, { key: "Enter" });
      await waitFor(() => {
        expect(mockedPost).toHaveBeenCalledTimes(1);
        expect(mockedPost).toHaveBeenCalledWith("/parse-nl", {
          text: "zomato lunch",
          force_recurring: false,
        });
      });
    });

    it("resurfaces suggestions when the user edits after picking one", async () => {
      withHistory(["zomato dinner", "zomato lunch"]);
      renderBar();

      const input = await typeAndAwaitSuggestions("zomato");
      fireEvent.keyDown(input, { key: "Enter" }); // completes "zomato lunch"
      expect(input).toHaveValue("zomato lunch");
      expect(suggestionLists()).toHaveLength(0);

      // Typing again is a fresh query, so the list comes back.
      fireEvent.change(input, { target: { value: "zomato lun" } });
      await waitFor(() => expect(suggestionLists().length).toBeGreaterThan(0));
    });

    it("lists each history entry once, ignoring case", async () => {
      // The history endpoint can hand back "Zomato" and "zomato" as separate
      // rows; showing both would just be a duplicated suggestion.
      withHistory(["Zomato", "zomato", "ZOMATO", "zomato dinner", "zomato lunch"]);
      renderBar();

      await typeAndAwaitSuggestions("zomato");

      const labels = firstListOptions().map((o) => o.textContent);
      expect(labels).toHaveLength(3);
      expect(new Set(labels.map((l) => l.toLowerCase())).size).toBe(3);
    });

    it("moves the highlight with ArrowDown/ArrowUp and wraps around", async () => {
      withHistory(["zomato dinner", "zomato lunch"]);
      renderBar();

      const input = await typeAndAwaitSuggestions("zomato");

      // The list opens with the first option highlighted.
      expect(firstListOptions()[0]).toHaveAttribute("aria-selected", "true");

      fireEvent.keyDown(input, { key: "ArrowDown" });
      expect(firstListOptions()[1]).toHaveAttribute("aria-selected", "true");
      expect(firstListOptions()[0]).toHaveAttribute("aria-selected", "false");

      // Past the end it wraps back to the top.
      fireEvent.keyDown(input, { key: "ArrowDown" });
      expect(firstListOptions()[0]).toHaveAttribute("aria-selected", "true");

      // And ArrowUp from the top wraps to the last entry.
      fireEvent.keyDown(input, { key: "ArrowUp" });
      expect(firstListOptions()[1]).toHaveAttribute("aria-selected", "true");
    });

    it("Enter picks the highlighted suggestion, not the first one", async () => {
      withHistory(["zomato lunch", "zomato dinner"]);
      renderBar();

      const input = await typeAndAwaitSuggestions("zomato");
      expect(firstListOptions()[0]).toHaveTextContent("zomato lunch");
      fireEvent.keyDown(input, { key: "ArrowDown" });
      fireEvent.keyDown(input, { key: "Enter" });

      // Only the text completes — the highlighted row, and no parse fires.
      expect(input).toHaveValue("zomato dinner");
      expect(mockedPost).not.toHaveBeenCalled();
    });

    it("Escape closes the list without picking anything", async () => {
      withHistory(["zomato dinner", "zomato lunch"]);
      mockedPost.mockResolvedValue({
        data: { kind: "single", description: "zomato", amount: -450, category: "Food" },
      } as any);
      renderBar();

      const input = await typeAndAwaitSuggestions("zomato");
      const openLists = suggestionLists();
      expect(openLists).toHaveLength(1);

      fireEvent.keyDown(input, { key: "Escape" });
      await waitFor(() => expect(suggestionLists()).toHaveLength(0));

      // The typed text is left exactly as the user had it, and the next Enter
      // parses that raw line rather than a suggestion.
      expect(input).toHaveValue("zomato");
      fireEvent.keyDown(input, { key: "Enter" });
      await waitFor(() => {
        expect(mockedPost).toHaveBeenCalledTimes(1);
        expect(mockedPost).toHaveBeenCalledWith("/parse-nl", {
          text: "zomato",
          force_recurring: false,
        });
      });
    });

    it("picking a suggestion only sets the text — it never parses or carries an amount, category or date", async () => {
      withHistory(["zomato lunch", "zomato dinner"]);
      renderBar();

      const input = await typeAndAwaitSuggestions("zomato");
      fireEvent.keyDown(input, { key: "ArrowDown" });
      fireEvent.keyDown(input, { key: "Enter" });

      // The pick only completes the word: nothing is sent anywhere, so a
      // stale amount/category/date can never leak into a parse, and nothing
      // is written to the ledger until the user submits.
      expect(input).toHaveValue("zomato dinner");
      expect(mockedPost).not.toHaveBeenCalled();
      expect(screen.queryByTestId("preview-description")).not.toBeInTheDocument();

      // A subsequent parse (the user submitting the completed line) sends only
      // the text — no draft fields ride along.
      mockedPost.mockResolvedValue({
        data: {
          kind: "single",
          description: "zomato dinner",
          amount: -650,
          category: "Food",
          payment_method: "UPI",
          date: "2026-07-26",
        },
      } as any);
      fireEvent.keyDown(input, { key: "Enter" });
      await waitFor(() => {
        expect(mockedPost).toHaveBeenCalledWith("/parse-nl", {
          text: "zomato dinner",
          force_recurring: false,
        });
      });
      const [, body] = mockedPost.mock.calls[0];
      expect(Object.keys(body).sort()).toEqual(["force_recurring", "text"]);
      expect(mockedPost).not.toHaveBeenCalledWith("/transactions", expect.anything());
    });
  });

  async function parseSingle(text) {
    renderBar();
    mockedPost.mockResolvedValueOnce({
      data: { kind: "single", description: "Banana", amount: -450, quantity: 1, price: 450, date: "2026-07-26", category: "Fruits", payment_method: "UPI" },
    } as any);
    const input = firstInput();
    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(screen.getByTestId("preview-description")).toBeInTheDocument();
    });
  }

  it("offers searchable category + payment pickers in the preview", async () => {
    await parseSingle("banana 450");
    const categoryBtn = screen.getByTestId("preview-category");
    const paymentBtn = screen.getByTestId("preview-payment");
    expect(categoryBtn.tagName).toBe("BUTTON");
    expect(paymentBtn.tagName).toBe("BUTTON");
    expect(paymentBtn).toHaveTextContent("UPI");
  });

  it("evaluates a price expression as the total, without multiplying by qty", async () => {
    await parseSingle("banana 450");
    const qtyInput = screen.getByTestId("preview-quantity");
    fireEvent.change(qtyInput, { target: { value: "2" } });

    const priceInput = screen.getByTestId("preview-price");
    fireEvent.change(priceInput, { target: { value: "12+15+48" } });

    // 12+15+48 = 75 — the basket total, NOT 75 × 2.
    expect(screen.getByTestId("preview-amount")).toHaveValue("-75");
  });

  it("multiplies a bare price by the quantity", async () => {
    await parseSingle("banana 450");
    const qtyInput = screen.getByTestId("preview-quantity");
    fireEvent.change(qtyInput, { target: { value: "2" } });

    const priceInput = screen.getByTestId("preview-price");
    fireEvent.change(priceInput, { target: { value: "10" } });

    // 10 per item × 2 qty = 20.
    expect(screen.getByTestId("preview-amount")).toHaveValue("-20");
  });

  const MULTI = {
    kind: "single",
    description: "Samosay + Cup Coffe",
    amount: -65,
    quantity: 1,
    price: 65,
    category: "Snacks",
    payment_method: "UPI",
    date: "2026-07-26",
    fragments: [
      { kind: "single", description: "Samosay", amount: -50, quantity: 2, price: 25, category: "Snacks", payment_method: "UPI", date: "2026-07-26" },
      { kind: "single", description: "Cup Coffe", amount: -15, quantity: 1, price: 15, category: "Snacks", payment_method: "Cash", date: "2026-07-26" },
    ],
  };

  async function parseMulti() {
    mockedPost.mockResolvedValue({ data: MULTI } as any);
    renderBar();
    const input = firstInput();
    fireEvent.change(input, { target: { value: "2 samosay 50 upi and 1 cup coffe 15 cash" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(screen.getByTestId("fragment-split")).toBeInTheDocument();
    });
  }

  it("shows a split toggle for a multi-item line and keeps one by default", async () => {
    await parseMulti();
    expect(screen.getByTestId("fragment-split")).toHaveTextContent("2 items detected");
    fireEvent.click(screen.getByTestId("nl-save-btn"));
    await waitFor(() => {
      expect(mockedPost).toHaveBeenCalledWith(
        "/transactions",
        expect.objectContaining({ description: "Samosay + Cup Coffe", amount: -65 })
      );
    });
    // The combined entry must not leak its fragment list into the payload.
    expect(mockedPost).not.toHaveBeenCalledWith(
      "/transactions",
      expect.objectContaining({ fragments: expect.anything() })
    );
  });

  it("splits a multi-item line into separate transactions on demand", async () => {
    await parseMulti();
    expect(screen.queryAllByTestId("fragment-item")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("fragment-split-btn"));
    // Split view shows every item.
    expect(screen.getAllByTestId("fragment-item")).toHaveLength(2);
    expect(screen.getByTestId("nl-save-btn")).toHaveTextContent("Save 2 transactions");

    fireEvent.click(screen.getByTestId("nl-save-btn"));
    await waitFor(() => {
      expect(mockedPost).toHaveBeenCalledWith(
        "/transactions",
        expect.objectContaining({ description: "Samosay", amount: -50, payment_method: "UPI", quantity: 2 })
      );
      expect(mockedPost).toHaveBeenCalledWith(
        "/transactions",
        expect.objectContaining({ description: "Cup Coffe", amount: -15, payment_method: "Cash", quantity: 1 })
      );
    });
  });

  describe("credit/debit toggle", () => {
    async function parseSalary() {
      mockedPost.mockResolvedValue({
        data: { kind: "single", description: "Gift", amount: 500, category: "Income", date: "2026-07-26", payment_method: "" },
      } as any);
      renderBar();
      const input = firstInput();
      fireEvent.change(input, { target: { value: "gift 500" } });
      fireEvent.keyDown(input, { key: "Enter" });
      await waitFor(() => expect(screen.getByTestId("nl-preview")).toBeInTheDocument());
    }

    it("shows the toggle reflecting the parsed direction", async () => {
      await parseSalary();
      expect(screen.getByTestId("preview-debit-toggle")).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByTestId("preview-credit-toggle")).toHaveAttribute("aria-pressed", "true");
    });

    it("flips a misparsed credit into a debit, dropping the Income category", async () => {
      await parseSalary();
      // The parser called it income; the user corrects it to a debit.
      fireEvent.click(screen.getByTestId("preview-debit-toggle"));

      expect(screen.getByTestId("preview-amount")).toHaveValue("-500");
      expect(screen.getByTestId("preview-debit-toggle")).toHaveAttribute("aria-pressed", "true");

      fireEvent.click(screen.getByTestId("nl-save-btn"));
      await waitFor(() => {
        expect(mockedPost).toHaveBeenCalledWith(
          "/transactions",
          expect.objectContaining({ description: "Gift", amount: -500, category: "Other" })
        );
      });
    });

    it("flips a debit back into a credit", async () => {
      mockedPost.mockResolvedValue({
        data: { kind: "single", description: "Zomato", amount: -450, category: "Food Delivery", date: "2026-07-26" },
      } as any);
      renderBar();
      const input = firstInput();
      fireEvent.change(input, { target: { value: "zomato 450" } });
      fireEvent.keyDown(input, { key: "Enter" });
      await waitFor(() => expect(screen.getByTestId("nl-preview")).toBeInTheDocument());

      fireEvent.click(screen.getByTestId("preview-credit-toggle"));
      expect(screen.getByTestId("preview-amount")).toHaveValue("450");

      fireEvent.click(screen.getByTestId("nl-save-btn"));
      await waitFor(() => {
        expect(mockedPost).toHaveBeenCalledWith(
          "/transactions",
          expect.objectContaining({ description: "Zomato", amount: 450 })
        );
      });
    });
  });

  describe("voice transcription fallback", () => {
    const origSpeech = (window as any).SpeechRecognition;
    const origWebkit = (window as any).webkitSpeechRecognition;
    const origMediaRecorder = (window as any).MediaRecorder;
    const origMediaDevices = navigator.mediaDevices;

    afterEach(() => {
      (window as any).SpeechRecognition = origSpeech;
      (window as any).webkitSpeechRecognition = origWebkit;
      (window as any).MediaRecorder = origMediaRecorder;
      Object.defineProperty(navigator, "mediaDevices", {
        value: origMediaDevices,
        configurable: true,
      });
    });

    it("falls back to Gemini MediaRecorder when browser speech emits network error", async () => {
      const stopTrack = vi.fn();
      let lastRecognition: any = null;
      (window as any).SpeechRecognition = class {
        onerror: any;
        onstart: any;
        onresult: any;
        onend: any;
        onnomatch: any;
        start() {
          lastRecognition = this;
          this.onstart?.();
        }
        stop() {}
        abort() {}
      };

      const fakeRecorder: any = {
        state: "inactive",
        mimeType: "audio/webm",
        ondataavailable: null,
        onstop: null,
        onerror: null,
        start() {
          this.state = "recording";
        },
        stop() {
          this.state = "inactive";
          const blob = new Blob([new Uint8Array(600)], { type: "audio/webm" });
          this.ondataavailable?.({ data: blob });
          this.onstop?.();
        },
      };
      (window as any).MediaRecorder = Object.assign(
        function () {
          return fakeRecorder;
        },
        { isTypeSupported: () => true }
      );
      Object.defineProperty(navigator, "mediaDevices", {
        value: {
          getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] }),
        },
        configurable: true,
      });

      vi.mocked(api.get).mockImplementation((url: string) =>
        Promise.resolve(
          url === "/transcribe/status"
            ? ({ data: { gemini_available: true, whisper_available: false } } as any)
            : ({ data: { categories: [], methods: [] } } as any)
        )
      );
      mockedPost.mockResolvedValueOnce({
        data: {
          text: "coffee 40 upi",
          engine: "gemini-2.5-flash",
          items: [
            { kind: "single", description: "Coffee", amount: -40, category: "Snacks", date: "2026-07-26" },
          ],
        },
      } as any);

      renderBar();
      await waitFor(() => expect(api.get).toHaveBeenCalledWith("/transcribe/status"));

      const micBtn = screen.getByRole("button", { name: /start voice input/i });
      fireEvent.click(micBtn);
      expect(lastRecognition).not.toBeNull();

      lastRecognition.onerror({ error: "network" });
      await waitFor(() => {
        expect(screen.getByText(/Recording with Gemini/i)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /stop voice input/i }));
      await waitFor(() => {
        expect(mockedPost).toHaveBeenCalledWith("/transcribe", expect.any(FormData));
      });
      await waitFor(() => {
        expect(screen.getByTestId("preview-description")).toBeInTheDocument();
      });
      expect(stopTrack).toHaveBeenCalled();
    });

    it("explains how to enable Gemini fallback when cloud speech is blocked and no key is set", async () => {
      let lastRecognition: any = null;
      (window as any).SpeechRecognition = class {
        onerror: any;
        onstart: any;
        start() {
          lastRecognition = this;
          this.onstart?.();
        }
        stop() {}
        abort() {}
      };
      vi.mocked(api.get).mockImplementation((url: string) =>
        Promise.resolve(
          url === "/transcribe/status"
            ? ({ data: { gemini_available: false, whisper_available: false } } as any)
            : ({ data: { categories: [], methods: [] } } as any)
        )
      );

      renderBar();
      await waitFor(() => expect(api.get).toHaveBeenCalledWith("/transcribe/status"));

      fireEvent.click(screen.getByRole("button", { name: /start voice input/i }));
      lastRecognition.onerror({ error: "network" });
      // Single transient retry happens when no Gemini key is configured.
      await new Promise((r) => setTimeout(r, 600));
      lastRecognition.onerror({ error: "network" });

      expect(toast.error).toHaveBeenCalledWith(
        expect.stringMatching(/Settings → Assistant & Voice/i),
        expect.any(Object)
      );
    });
  });

  describe("local-first catalog suggestions and source badges", () => {
    it("merges catalog suggestion while preserving trailing amount and payment method", async () => {
      vi.mocked(api.get).mockImplementation((url: string) => {
        if (url === "/parse-nl/suggest") {
          return Promise.resolve({
            data: {
              source: "local_catalog",
              items: [
                { name: "Nestlé Maggi Masala Noodles", category: "Snacks", source: "catalog" },
              ],
            },
          } as any);
        }
        return Promise.resolve({ data: { categories: [], methods: [], descriptions: [] } } as any);
      });

      renderBar();
      const input = firstInput();
      fireEvent.change(input, { target: { value: "maggie 28 upi" } });

      await waitFor(() => {
        expect(screen.getByText("Suggested items")).toBeInTheDocument();
        expect(screen.getByText("Nestlé Maggi Masala Noodles")).toBeInTheDocument();
      });

      fireEvent.mouseDown(screen.getByText("Nestlé Maggi Masala Noodles"));
      await waitFor(() => {
        expect(input).toHaveValue("Nestlé Maggi Masala Noodles 28 upi");
      });
    });

    it("renders the local catalog and Gemini RAG badges on the preview header", async () => {
      mockedPost.mockResolvedValueOnce({
        data: {
          kind: "single",
          description: "Nestlé Maggi Masala Noodles",
          amount: -28,
          txn_type: "debit",
          date: "2027-01-01",
          category: "Snacks",
          payment_method: "UPI",
          quantity: 1,
          price: 28,
          parser_source: "local_catalog",
        },
      } as any);

      renderBar();
      const input = firstInput();
      fireEvent.change(input, { target: { value: "maggie 28 upi" } });
      fireEvent.click(screen.getByTestId("nl-parse-btn"));

      await waitFor(() => {
        expect(screen.getByTestId("preview-rag-badge")).toHaveTextContent("Local · Catalog");
      });
    });
  });
});
