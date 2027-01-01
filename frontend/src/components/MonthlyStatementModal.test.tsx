import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import MonthlyStatementModal from "./MonthlyStatementModal";

// Mock api
vi.mock("@/lib/utils-finance", () => ({
  api: {
    get: vi.fn().mockResolvedValue({
      data: {
        items: [
          {
            id: "t1",
            date: "2026-06-15",
            description: "Tech Corp Salary",
            category: "Salary",
            amount: 50000,
            payment_method: "Bank Transfer",
          },
          {
            id: "t2",
            date: "2026-06-18",
            description: "Supermarket Groceries",
            category: "Food & Dining",
            amount: -4500,
            payment_method: "Credit Card",
          },
          {
            id: "t3",
            date: "2026-06-25",
            description: "Electricity Utility",
            category: "Utilities",
            amount: -1800,
            payment_method: "UPI",
          },
        ],
      },
    }),
  },
  formatINR: vi.fn((v) => `₹${Math.abs(v).toLocaleString("en-IN")}`),
}));

// Mock ExportDialog so MonthlyStatementModal can render standalone in unit tests
vi.mock("@/components/ExportDialog", () => ({
  default: ({ trigger }: { trigger: React.ReactElement }) => trigger,
}));

// Mock sonner toast
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("MonthlyStatementModal", () => {
  const onClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not render when closed", () => {
    render(<MonthlyStatementModal open={false} onClose={onClose} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders statement header and action buttons when open", async () => {
    render(<MonthlyStatementModal open={true} onClose={onClose} initialMonth="2026-06" />);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Financial Statement Generator")).toBeInTheDocument();
    expect(screen.getByText("Print PDF")).toBeInTheDocument();
    expect(screen.getByText("Official Account Statement")).toBeInTheDocument();

    // Verify ledger items load
    await waitFor(() => {
      expect(screen.getByText("Tech Corp Salary")).toBeInTheDocument();
      expect(screen.getByText("Supermarket Groceries")).toBeInTheDocument();
    });
  });

  it("triggers window.print when Print PDF button is clicked", () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<MonthlyStatementModal open={true} onClose={onClose} initialMonth="2026-06" />);

    const printBtn = screen.getByText("Print PDF");
    fireEvent.click(printBtn);

    expect(printSpy).toHaveBeenCalled();
    printSpy.mockRestore();
  });

  it("allows switching between Month View and Custom Timeline mode", async () => {
    render(<MonthlyStatementModal open={true} onClose={onClose} initialMonth="2026-06" />);

    const customTimelineBtn = screen.getByText("Custom Timeline");
    fireEvent.click(customTimelineBtn);

    expect(screen.getByText("From")).toBeInTheDocument();
    expect(screen.getByText("To")).toBeInTheDocument();
  });

  it("filters transactions by type in the itemized ledger", async () => {
    render(<MonthlyStatementModal open={true} onClose={onClose} initialMonth="2026-06" />);

    await waitFor(() => {
      expect(screen.getByText("Tech Corp Salary")).toBeInTheDocument();
      expect(screen.getByText("Supermarket Groceries")).toBeInTheDocument();
    });

    // Filter to Debits only (expenses)
    const debitsBtn = screen.getByRole("button", { name: /Debits \(/i });
    fireEvent.click(debitsBtn);

    expect(screen.getByText("Supermarket Groceries")).toBeInTheDocument();
    expect(screen.queryByText("Tech Corp Salary")).not.toBeInTheDocument();

    // Filter to Credits only (income)
    const creditsBtn = screen.getByRole("button", { name: /Credits \(/i });
    fireEvent.click(creditsBtn);

    expect(screen.getByText("Tech Corp Salary")).toBeInTheDocument();
    expect(screen.queryByText("Supermarket Groceries")).not.toBeInTheDocument();
  });

  it("toggles between Paper White and Executive Dark document theme", async () => {
    render(<MonthlyStatementModal open={true} onClose={onClose} initialMonth="2026-06" />);

    const doc = document.getElementById("printable-statement");
    expect(doc).toHaveAttribute("data-theme", "light");

    const themeToggleBtn = screen.getByRole("button", { name: /Executive Dark|Paper White/i });
    expect(themeToggleBtn).toBeInTheDocument();

    fireEvent.click(themeToggleBtn);
    expect(doc).toHaveAttribute("data-theme", "dark");
    expect(screen.getByRole("button", { name: /Paper White/i })).toBeInTheDocument();
  });

  it("renders S.No., Item / Particulars, Price, Total Price (red debit / green + credit), DD-MM-YY date in ascending order, and Final Total Spent", async () => {
    render(<MonthlyStatementModal open={true} onClose={onClose} initialMonth="2026-06" />);

    await waitFor(() => {
      expect(screen.getByText("Tech Corp Salary")).toBeInTheDocument();
    });

    // Verify exact column headers in order
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent?.trim());
    expect(headers).toEqual(
      expect.arrayContaining(["S.No.", "Item / Particulars", "Price", "Total Price", "Date"])
    );

    // Verify DD-MM-YY date formatting (ascending order: 15-06-26, 18-06-26, 25-06-26)
    const ledgerTable = screen.getByTestId("statement-ledger-table") as HTMLTableElement;
    const ledgerRows = Array.from(ledgerTable.tBodies[0].rows);
    expect(ledgerRows).toHaveLength(3);

    // Row 1: 15-06-26 Tech Corp Salary (+₹50,000 in green)
    expect(ledgerRows[0].textContent).toContain("1");
    expect(ledgerRows[0].textContent).toContain("Tech Corp Salary");
    expect(ledgerRows[0].textContent).toContain("+₹50,000");
    expect(ledgerRows[0].textContent).toContain("15-06-26");
    expect(ledgerRows[0].innerHTML).toContain("text-emerald-600");

    // Row 2: 18-06-26 Supermarket Groceries (-₹4,500 in red, without category below item name)
    expect(ledgerRows[1].textContent).toContain("2");
    expect(ledgerRows[1].textContent).toContain("Supermarket Groceries");
    expect(ledgerRows[1].textContent).not.toContain("Food & Dining");
    expect(ledgerRows[1].textContent).toContain("-₹4,500");
    expect(ledgerRows[1].textContent).toContain("18-06-26");
    expect(ledgerRows[1].innerHTML).toContain("text-rose-600");

    // Row 3: 25-06-26 Electricity Utility (-₹1,800 in red)
    expect(ledgerRows[2].textContent).toContain("3");
    expect(ledgerRows[2].textContent).toContain("Electricity Utility");
    expect(ledgerRows[2].textContent).toContain("-₹1,800");
    expect(ledgerRows[2].textContent).toContain("25-06-26");

    // Verify Final Total Spent footer (4500 + 1800 = 6300)
    const tfoot = ledgerTable.querySelector("tfoot");
    expect(tfoot?.textContent).toContain("Final Total Spent");
    expect(tfoot?.textContent).toContain("₹6,300");

    // Verify Donut Chart & Insights section renders below the table and old footer is gone
    expect(screen.getByTestId("statement-donut-insights")).toBeInTheDocument();
    expect(screen.getByText("Spending Breakdown & Insights")).toBeInTheDocument();
    expect(screen.getByTestId("statement-export-btn")).toBeInTheDocument();
    expect(screen.queryByText(/Electronically generated statement/i)).not.toBeInTheDocument();
  });

  it("displays verbatim arithmetic price_text (15+40) and quantity multiplier (10*2) in the Price column", async () => {
    const { api } = await import("@/lib/utils-finance");
    (api.get as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        items: [
          {
            id: "a1",
            date: "2026-06-10",
            description: "Snacks",
            category: "Snacks",
            amount: -55,
            price: 55,
            quantity: 1,
            price_text: "15+40",
          },
          {
            id: "a2",
            date: "2026-06-11",
            description: "Pens",
            category: "Education",
            amount: -20,
            price: 10,
            quantity: 2,
            price_text: "10*2",
          },
        ],
      },
    });

    render(<MonthlyStatementModal open={true} onClose={onClose} initialMonth="2026-06" />);

    await waitFor(() => {
      expect(screen.getByText("Pens")).toBeInTheDocument();
    });

    const ledgerTable = screen.getByTestId("statement-ledger-table") as HTMLTableElement;
    const rows = Array.from(ledgerTable.tBodies[0].rows);
    expect(rows[0].textContent).toContain("₹15+40");
    expect(rows[0].textContent).toContain("-₹55");
    expect(rows[1].textContent).toContain("₹10*2");
    expect(rows[1].textContent).toContain("-₹20");
  });

  it("selects December 2026 for Last Month on Jan 1, 2027 IST (no UTC shift to November)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-01T00:30:00+05:30"));
    try {
      render(<MonthlyStatementModal open={true} onClose={onClose} />);
      const monthInput = screen.getByTestId("statement-month-input") as HTMLInputElement;
      expect(monthInput.value).toBe("2027-01");

      fireEvent.click(screen.getByRole("button", { name: "Last Month" }));
      expect(monthInput.value).toBe("2026-12");

      fireEvent.click(screen.getByRole("button", { name: "This Month" }));
      expect(monthInput.value).toBe("2027-01");
    } finally {
      vi.useRealTimers();
    }
  });

  it("wraps printable statement in repeating 14mm spacer table without aria-hidden", () => {
    render(<MonthlyStatementModal open={true} onClose={onClose} initialMonth="2026-12" />);
    const doc = document.getElementById("printable-statement");
    const layoutTable = doc?.querySelector("table.print-layout-table");
    expect(layoutTable).not.toBeNull();

    const headSpacer = layoutTable?.querySelector("thead.print-page-spacer-head");
    const footSpacer = layoutTable?.querySelector("tfoot.print-page-spacer-foot");
    expect(headSpacer).not.toBeNull();
    expect(footSpacer).not.toBeNull();
    expect(headSpacer).not.toHaveAttribute("aria-hidden");
    expect(footSpacer).not.toHaveAttribute("aria-hidden");
    expect(headSpacer?.querySelector("td.print-page-spacer-cell")?.textContent).toBe("\u00a0");
    expect(footSpacer?.querySelector("td.print-page-spacer-cell")?.textContent).toBe("\u00a0");
  });
});
