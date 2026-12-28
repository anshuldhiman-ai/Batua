import React from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  Database,
  Download,
  Edit,
  Github,
  HardDrive,
  HelpCircle,
  Plus,
  Tags,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/utils-finance";
import { parseBackupFile } from "@/lib/backupValidation";
import { REPO_URL } from "./constants";
import { ActionRow, Panel, PanelContent, PanelHeader } from "./primitives";

export default function DataTab({
  onOpenGuide,
  onClearAll,
}: {
  onOpenGuide: () => void;
  onClearAll: () => void;
}) {
  const queryClient = useQueryClient();

  const [categories, setCategories] = React.useState<string[]>([]);
  const [customCategories, setCustomCategories] = React.useState<string[]>([]);
  const [newCategoryName, setNewCategoryName] = React.useState("");
  const [editingCategory, setEditingCategory] = React.useState<{
    name: string;
    newName: string;
  } | null>(null);
  const [deleteCategoryOpen, setDeleteCategoryOpen] = React.useState(false);
  const [categoryToDelete, setCategoryToDelete] = React.useState<string | null>(null);
  const [reassignTo, setReassignTo] = React.useState("Other");

  const [restoring, setRestoring] = React.useState(false);
  const restoreInputRef = React.useRef<HTMLInputElement | null>(null);
  const [restorePending, setRestorePending] = React.useState<any>(null);
  const [restoreText, setRestoreText] = React.useState("");

  const [seedConfirmOpen, setSeedConfirmOpen] = React.useState(false);
  const [seeding, setSeeding] = React.useState(false);

  const loadCategories = React.useCallback(async () => {
    try {
      const { data } = await api.get("/categories/");
      setCategories(data.categories || []);
      setCustomCategories(data.custom || []);
    } catch {
      /* non-fatal */
    }
  }, []);

  React.useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  const addCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    try {
      await api.post("/categories/add", { name: trimmed });
      toast.success(`Category "${trimmed}" added`);
      setNewCategoryName("");
      await loadCategories();
    } catch (e: any) {
      toast.error(e.response?.data?.detail || "Failed to add category");
    }
  };

  const saveCategoryRename = async () => {
    const next = editingCategory?.newName?.trim();
    if (!editingCategory || !next) return;
    try {
      await api.post("/categories/rename", {
        old_name: editingCategory.name,
        new_name: next,
      });
      toast.success(`Category renamed to "${next}"`);
      setEditingCategory(null);
      await loadCategories();
    } catch (e: any) {
      toast.error(e.response?.data?.detail || "Failed to rename category");
    }
  };

  const confirmDeleteCategory = async () => {
    if (!categoryToDelete || !reassignTo) return;
    try {
      await api.post("/categories/delete", {
        name: categoryToDelete,
        reassign_to: reassignTo,
      });
      toast.success(`Category "${categoryToDelete}" deleted and reassigned`);
      setDeleteCategoryOpen(false);
      setCategoryToDelete(null);
      await loadCategories();
    } catch (e: any) {
      toast.error(e.response?.data?.detail || "Failed to delete category");
    }
  };

  const downloadBackup = async () => {
    try {
      const { data } = await api.get("/backup");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `batua-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(
        `Backup downloaded — ${data.transactions?.length ?? 0} transactions, ${data.budgets?.length ?? 0} budgets`
      );
    } catch {
      toast.error("Could not create backup");
    }
  };

  const restoreBackup = async (file?: File) => {
    if (!file) return;
    setRestoring(true);
    try {
      const result = await parseBackupFile(file);
      if (!result.valid) {
        throw new Error(result.error || "Invalid backup file");
      }
      if (result.warnings?.length) {
        result.warnings.forEach((w: string) => toast.warning(w));
      }
      setRestorePending(result.data);
      setRestoreText("");
    } catch (e: any) {
      toast.error(e?.response?.data?.detail || e.message || "Restore failed");
    } finally {
      setRestoring(false);
      if (restoreInputRef.current) restoreInputRef.current.value = "";
    }
  };

  const confirmRestore = async () => {
    if (!restorePending) return;
    try {
      const { data } = await api.post("/restore", restorePending);
      setRestorePending(null);
      setRestoreText("");
      toast.success(
        `Restored ${data.transactions} transactions and ${data.budgets} budgets` +
          (data.skipped ? ` · skipped ${data.skipped} invalid rows` : "")
      );
      setTimeout(() => window.location.reload(), 900);
    } catch (e: any) {
      toast.error(e?.response?.data?.detail || e.message || "Restore failed");
    }
  };

  const handleSeedDemoData = async () => {
    setSeeding(true);
    try {
      const { data } = await api.post("/settings/seed-demo-data");
      queryClient.invalidateQueries();
      setSeedConfirmOpen(false);
      toast.success(data?.message || "Sample portfolio data loaded.");
    } catch (err: any) {
      toast.error(err.response?.data?.detail || "Failed to seed demo data");
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Custom Categories */}
      <Panel>
        <PanelHeader
          icon={Tags}
          title="Custom Categories"
          desc="Create, rename, or remove your own transaction categories."
        />
        <PanelContent className="space-y-4">
          <div className="flex gap-2">
            <Input
              placeholder="New category name"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void addCategory()}
              data-testid="new-category-input"
              className="h-9 rounded-lg"
            />
            <Button
              onClick={() => void addCategory()}
              data-testid="add-category-btn"
              size="sm"
              className="h-9 shrink-0 gap-1.5 rounded-lg px-4 active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Add
            </Button>
          </div>

          <div className="space-y-2">
            {customCategories.map((cat) => (
              <div
                key={cat}
                className="flex items-center justify-between rounded-xl bg-muted/35 px-4 py-2.5 transition-colors duration-150 ease-decel hover:bg-muted/55"
              >
                {editingCategory?.name === cat ? (
                  <div className="flex flex-1 items-center gap-2">
                    <Input
                      value={editingCategory.newName}
                      autoFocus
                      onChange={(e) =>
                        setEditingCategory({ ...editingCategory, newName: e.target.value })
                      }
                      onKeyDown={(e) => e.key === "Enter" && void saveCategoryRename()}
                      data-testid={`edit-category-input-${cat}`}
                      className="h-9 rounded-lg bg-background"
                    />
                    <Button
                      size="sm"
                      onClick={() => void saveCategoryRename()}
                      className="h-9 gap-1 active:scale-[0.98]"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" /> Save
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditingCategory(null)}
                      aria-label="Cancel rename"
                      className="h-9 w-9 p-0 active:scale-[0.98]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-3">
                      <span className="h-2 w-2 rounded-full bg-primary/70" aria-hidden="true" />
                      <span className="text-sm font-medium">{cat}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit ${cat}`}
                        onClick={() => setEditingCategory({ name: cat, newName: cat })}
                        className="h-8 w-8 p-0 active:scale-[0.98]"
                      >
                        <Edit className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete ${cat}`}
                        onClick={() => {
                          setCategoryToDelete(cat);
                          setReassignTo("Other");
                          setDeleteCategoryOpen(true);
                        }}
                        className="h-8 w-8 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive active:scale-[0.98]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </>
                )}
              </div>
            ))}
            {customCategories.length === 0 && (
              <div className="flex items-center justify-center gap-2 rounded-xl bg-muted/25 px-4 py-6 text-sm text-muted-foreground">
                <Tags className="h-4 w-4" aria-hidden="true" /> No custom categories yet. Add one above.
              </div>
            )}
          </div>
        </PanelContent>
      </Panel>

      {/* Backup & Restore */}
      <Panel>
        <PanelHeader
          icon={HardDrive}
          title="Backup & Restore"
          desc="Export everything to JSON, or restore a previous snapshot."
        />
        <PanelContent className="space-y-1">
          <ActionRow
            icon={Download}
            title="Download full backup"
            desc="Saves every transaction and budget into one portable JSON file."
            buttonLabel="Backup"
            buttonTestid="backup-download-btn"
            onAction={() => void downloadBackup()}
          />
          <ActionRow
            icon={UploadCloud}
            title="Restore from backup"
            desc="Load a previously exported JSON backup. Replaces current data."
            buttonLabel={restoring ? "Restoring…" : "Restore"}
            buttonTestid="backup-restore-btn"
            onAction={() => restoreInputRef.current?.click()}
            buttonDisabled={restoring}
          />
          <ActionRow
            icon={Database}
            title="Load sample dataset"
            desc="Adds demo transactions, budgets, and goals to explore features."
            buttonLabel={seeding ? "Loading…" : "Load demo"}
            buttonTestid="seed-demo-data-btn"
            onAction={() => setSeedConfirmOpen(true)}
            buttonDisabled={seeding}
          />
        </PanelContent>
        <input
          ref={restoreInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => void restoreBackup(e.target.files?.[0])}
          data-testid="backup-restore-input"
        />
      </Panel>

      {/* Help & Resources */}
      <Panel>
        <PanelHeader
          icon={HelpCircle}
          title="Help & Resources"
          desc="Documentation and source repository."
        />
        <PanelContent className="space-y-1">
          <ActionRow
            icon={BookOpen}
            title="User Guide"
            desc="Walkthrough of features and keyboard shortcuts."
            buttonLabel="Open Guide"
            onAction={onOpenGuide}
          />
          <ActionRow
            icon={Github}
            title="GitHub Repository"
            desc="Report issues, inspect source code, or contribute."
            buttonLabel="Visit"
            onAction={() => window.open(REPO_URL, "_blank", "noopener,noreferrer")}
          />
        </PanelContent>
      </Panel>

      {/* Danger zone — isolated destructive actions */}
      <Panel className="border-rose-500/25 bg-gradient-to-b from-rose-500/[0.04] to-transparent">
        <PanelHeader
          icon={AlertTriangle}
          title="Danger zone"
          desc="Permanent actions. Export a backup before proceeding."
          tone="rose"
        />
        <PanelContent>
          <ActionRow
            destructive
            icon={Trash2}
            title="Clear all transactions"
            desc="Permanently deletes every transaction. Cannot be undone."
            buttonLabel="Clear all"
            buttonTestid="clear-all-btn"
            onAction={onClearAll}
            buttonVariant="destructive"
          />
        </PanelContent>
      </Panel>

      <ConfirmDialog
        open={seedConfirmOpen}
        onOpenChange={setSeedConfirmOpen}
        title="Load sample dataset?"
        description="This adds 35+ sample transactions, budgets, and goals to your current ledger. Download a backup first if you want to revert cleanly."
        confirmLabel="Load sample data"
        busy={seeding}
        onConfirm={() => void handleSeedDemoData()}
        testId="seed-demo-dialog"
      />

      <Dialog
        open={Boolean(restorePending)}
        onOpenChange={(o) => {
          if (!o) setRestorePending(null);
          setRestoreText("");
        }}
      >
        <DialogContent
          onClose={() => {
            setRestorePending(null);
            setRestoreText("");
          }}
        >
          <DialogHeader>
            <DialogTitle>Restore this backup?</DialogTitle>
            <DialogDescription>
              This will <strong>replace</strong> all current data with{" "}
              {restorePending?.transactions?.length ?? 0} transactions and{" "}
              {restorePending?.budgets?.length ?? 0} budgets. Type <strong>RESTORE</strong> below
              to confirm.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={restoreText}
            onChange={(e) => setRestoreText(e.target.value)}
            placeholder='Type "RESTORE" to confirm'
            data-testid="confirm-restore-input"
            autoFocus
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setRestorePending(null);
                setRestoreText("");
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void confirmRestore()}
              disabled={restoreText.trim().toUpperCase() !== "RESTORE"}
              data-testid="confirm-restore-btn"
            >
              Yes, restore backup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteCategoryOpen} onOpenChange={setDeleteCategoryOpen}>
        <DialogContent
          onClose={() => {
            setDeleteCategoryOpen(false);
            setCategoryToDelete(null);
          }}
        >
          <DialogHeader>
            <DialogTitle>Delete category "{categoryToDelete}"?</DialogTitle>
            <DialogDescription>
              Choose a category to reassign existing transactions to.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label className="text-sm font-medium">Reassign to:</label>
            <select
              value={reassignTo}
              onChange={(e) => setReassignTo(e.target.value)}
              className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
              data-testid="reassign-category-select"
            >
              {categories
                .filter((c) => c !== categoryToDelete)
                .map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
            </select>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDeleteCategoryOpen(false);
                setCategoryToDelete(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void confirmDeleteCategory()}
              data-testid="confirm-delete-category-btn"
            >
              Delete & Reassign
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
