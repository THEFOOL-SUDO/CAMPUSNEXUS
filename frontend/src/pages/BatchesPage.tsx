import React, { useEffect, useState } from "react";
import { Edit3, GraduationCap, Plus, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { ConfirmDialog, Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { TableSkeleton } from "../components/ui/Skeleton";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";
import { BatchItem } from "../types";

export const BatchesPage: React.FC = () => {
  const [batches, setBatches] = useState<BatchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BatchItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BatchItem | null>(null);
  const [form, setForm] = useState({
    batch_code: "",
    name: "",
    department: "CSE",
    year: 2,
    strength: 58,
  });
  const { pushToast } = useToast();
  const { workspace, workspaceRevision } = useWorkspace();

  const load = async () => {
    setLoading(true);
    try {
      setBatches(await api.getBatches());
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to load batches", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [workspace, workspaceRevision]);

  const openCreate = () => {
    setEditing(null);
    setForm({ batch_code: "", name: "", department: "CSE", year: 2, strength: 58 });
    setModalOpen(true);
  };

  const openEdit = (b: BatchItem) => {
    setEditing(b);
    setForm({
      batch_code: b.batch_code,
      name: b.name,
      department: b.department,
      year: b.year,
      strength: b.strength,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await api.updateBatch(editing.id, {
          name: form.name,
          department: form.department,
          year: Number(form.year),
          strength: Number(form.strength),
        });
        pushToast({ type: "success", title: `Updated ${form.batch_code}` });
      } else {
        await api.createBatch({ ...form, year: Number(form.year), strength: Number(form.strength) });
        pushToast({ type: "success", title: `Created ${form.batch_code}` });
      }
      setModalOpen(false);
      await load();
    } catch (err: any) {
      pushToast({ type: "error", title: "Save failed", description: err.message });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteBatch(deleteTarget.id);
      pushToast({ type: "success", title: `Deleted ${deleteTarget.batch_code}` });
      setDeleteTarget(null);
      await load();
    } catch (err: any) {
      pushToast({ type: "error", title: "Delete failed", description: err.message });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Student Batches"
        subtitle={`${batches.length} active cohorts across engineering departments`}
        actions={
          <Button icon={<Plus className="w-4 h-4" />} onClick={openCreate}>
            Add Batch
          </Button>
        }
      />

      {loading ? (
        <TableSkeleton />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {batches.map((b) => (
            <Card key={b.id} className="flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-[#E8F5EF] text-[#167A55]">
                      <GraduationCap className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-[#0F1E1A]">{b.batch_code}</h3>
                      <p className="text-xs text-[#5B6D67]">{b.name}</p>
                    </div>
                  </div>
                  <Badge tone="neutral">{b.department}</Badge>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-center bg-[#F5F7F6] rounded-lg p-2.5 border border-[#E3EAE6] text-xs">
                  <div>
                    <div className="text-[10px] text-[#5B6D67]">Year</div>
                    <div className="font-bold">{b.year}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#5B6D67]">Strength</div>
                    <div className="font-bold tabular-nums">{b.strength}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#5B6D67]">Weekly Hrs</div>
                    <div className="font-bold tabular-nums">{b.weekly_sessions_count}</div>
                  </div>
                </div>
              </div>
              <div className="mt-3 pt-3 border-t border-[#EFF3F1] flex justify-end gap-1.5">
                <Button variant="ghost" size="sm" icon={<Edit3 className="w-3.5 h-3.5" />} onClick={() => openEdit(b)}>
                  Edit
                </Button>
                <Button variant="ghost" size="sm" icon={<Trash2 className="w-3.5 h-3.5 text-[#D94F4F]" />} onClick={() => setDeleteTarget(b)}>
                  Delete
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit ${editing.batch_code}` : "Add Student Batch"}>
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Batch Code</label>
              <input
                required
                disabled={Boolean(editing)}
                value={form.batch_code}
                onChange={(e) => setForm({ ...form, batch_code: e.target.value })}
                placeholder="CSE-4A"
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF] disabled:bg-[#F5F7F6]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Department</label>
              <select
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF] bg-white"
              >
                {["CSE", "AI&DS", "IT", "ECE", "MECH"].map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium mb-1">Batch Name</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="CSE Year 4 - Section A"
              className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Year</label>
              <input
                type="number"
                min={1}
                max={5}
                value={form.year}
                onChange={(e) => setForm({ ...form, year: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Student Strength</label>
              <input
                type="number"
                min={5}
                max={300}
                value={form.strength}
                onChange={(e) => setForm({ ...form, strength: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
              />
            </div>
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Batch</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Delete ${deleteTarget?.batch_code}?`}
        description="Deleting a student batch removes its scheduled sessions from future optimization runs."
        confirmLabel="Delete Batch"
      />
    </div>
  );
};
