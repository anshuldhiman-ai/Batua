import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

const mockLogout = vi.fn().mockResolvedValue(undefined);
const mockChangePassword = vi.fn().mockResolvedValue(undefined);
const mockChangeUsername = vi.fn().mockResolvedValue(undefined);
const mockLoginHistory = vi.fn().mockResolvedValue([
  "2026-12-30T10:15:00Z",
  "2026-12-28T08:00:00Z",
]);

vi.mock("@/components/Auth", () => ({
  useAuth: () => ({
    user: { username: "anshul_dhiman", email: "anshul@example.com" },
    logout: mockLogout,
    changePassword: mockChangePassword,
    changeUsername: mockChangeUsername,
    loginHistory: mockLoginHistory,
  }),
}));

vi.mock("@/lib/utils-finance", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import ManageProfileMenu from "./ManageProfileMenu";
import { api } from "@/lib/utils-finance";

describe("ManageProfileMenu", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("opens an accessible dialog with tablist/tabpanel semantics and closes on Escape", async () => {
    render(<ManageProfileMenu />);
    const trigger = screen.getByTestId("manage-profile");
    fireEvent.click(trigger);

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByRole("tablist", { name: "Profile sections" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("supports keyboard ArrowDown, End, and Home roving tab navigation", async () => {
    render(<ManageProfileMenu />);
    fireEvent.click(screen.getByTestId("manage-profile"));

    const overviewTab = await screen.findByRole("tab", { name: "Overview" });
    fireEvent.keyDown(overviewTab, { key: "ArrowDown" });
    expect(screen.getByRole("tab", { name: "Username" })).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(screen.getByRole("tab", { name: "Username" }), { key: "End" });
    expect(screen.getByRole("tab", { name: "Sign in log" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findAllByTestId("login-history-item")).toHaveLength(2);

    fireEvent.keyDown(screen.getByRole("tab", { name: "Sign in log" }), { key: "Home" });
    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  });

  it("enforces 12-character minimum and confirmation match on password updates", async () => {
    render(<ManageProfileMenu />);
    fireEvent.click(screen.getByTestId("manage-profile"));
    fireEvent.click(await screen.findByTestId("profile-tab-password"));

    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "OldPassword123!" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "short" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/at least 12 characters/i);
    expect(screen.getByRole("button", { name: "Update password" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "NewSecurePass123!" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "Mismatch12345!" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/do not match/i);
    expect(screen.getByRole("button", { name: "Update password" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "NewSecurePass123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));
    await waitFor(() => {
      expect(mockChangePassword).toHaveBeenCalledWith("OldPassword123!", "NewSecurePass123!");
    });
  });

  it("updates username and displays accessible status feedback", async () => {
    render(<ManageProfileMenu />);
    fireEvent.click(screen.getByTestId("manage-profile"));
    fireEvent.click(await screen.findByTestId("profile-tab-username"));

    fireEvent.change(screen.getByLabelText("New username"), { target: { value: "new_handle" } });
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "SecretPass123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Save username" }));

    await waitFor(() => {
      expect(mockChangeUsername).toHaveBeenCalledWith("SecretPass123!", "new_handle");
      expect(screen.getByRole("status")).toHaveTextContent(/updated successfully/i);
    });
  });

  it("generates a one-time recovery code", async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ data: { username: "anshul_dhiman" } } as any);
    vi.mocked(api.post).mockResolvedValueOnce({ data: { token: "REC-1234-ABCD" } } as any);

    render(<ManageProfileMenu />);
    fireEvent.click(screen.getByTestId("manage-profile"));
    fireEvent.click(await screen.findByTestId("profile-tab-recovery"));

    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "SecretPass123!" } });
    fireEvent.click(screen.getByTestId("profile-create-recovery-btn"));

    const codeInput = await screen.findByTestId("profile-recovery-code");
    expect(codeInput).toHaveValue("REC-1234-ABCD");
  });
});
