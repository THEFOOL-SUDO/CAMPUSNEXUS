import React, { useEffect, useState } from "react";
import { CalendarClock, Edit3, Plus, Search, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { Badge, StatusBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { ConfirmDialog, Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { TableSkeleton } from "../components/ui/Skeleton";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";
import { FacultyMember } from "../types";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

export const FacultyPage: React.FC = () => {
  const [faculty, setFaculty] = useState<FacultyMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("ALL");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FacultyMember | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FacultyMember | null>(null);

  const [availTarget, setAvailTarget] = useState<FacultyMember | null>(null);
  const [availSlots, setAvailSlots] = useState<any[]>([]);
  const [savingAvail, setSavingAvail] = useState(false);

  const [form, setForm] = useState({
    faculty_code: "",
    name: "",
    email: "",
    department: "CSE",
    specialization: "",
    max_workload: 16,
    is_active: true,
  });

  const { pushToast } = useToast();
  const { workspace, workspaceRevision } = useWorkspace();

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.getFaculty();
      setFaculty(data);
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to load faculty", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [workspace, workspaceRevision]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      faculty_code: "",
      name: "",
      email: "",
      department: "CSE",
      specialization: "",
      max_workload: 16,
      is_active: true,
    });
    setModalOpen(true);
  };

  const openEdit = (f: FacultyMember) => {
    setEditing(f);
    setForm({
      faculty_code: f.faculty_code,
      name: f.name,
      email: f.email,
      department: f.department,
      specialization: f.specialization,
      max_workload: f.max_workload,
      is_active: f.is_active,
    });
    setModalOpen(true);
  };

  const openAvailability = async (f: FacultyMember) => {
    setAvailTarget(f);
    try {
      const res = await api.getAvailability("faculty", f.id);
      setAvailSlots(res.slots || []);
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to load availability", description: err.message });
    }
  };

  const toggleSlot = (day: number, period: number) => {
    setAvailSlots((prev) =>
      prev.map((s) =>
        s.day === day && s.period === period
          ? { ...s, is_available: !s.is_available, reason: s.is_available ? "Blocked by Admin" : null }
          : s
      )
    );
  };

  const saveAvailability = async () => {
    if (!availTarget) return;
    setSavingAvail(true);
    try {
      await api.updateAvailability(
        availSlots.map((s) => ({
          resource_type: "faculty",
          resource_id: availTarget.id,
          day: s.day,
          period: s.period,
          is_available: s.is_available,
          reason: s.reason,
        }))
      );
      pushToast({ type: "success", title: `Saved availability for ${availTarget.name}` });
      setAvailTarget(null);
      await load();
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to save availability", description: err.message });
    } finally {
      setSavingAvail(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await api.updateFaculty(editing.id, {
          name: form.name,
          email: form.email,
          department: form.department,
          specialization: form.specialization,
          max_workload: Number(form.max_workload),
          is_active: form.is_active,
        });
        pushToast({ type: "success", title: `Updated ${form.name}` });
      } else {
        await api.createFaculty(form);
        pushToast({ type: "success", title: `Added ${form.name}` });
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
      await api.deleteFaculty(deleteTarget.id);
      pushToast({ type: "success", title: `Removed ${deleteTarget.name}` });
      setDeleteTarget(null);
      await load();
    } catch (err: any) {
      pushToast({ type: "error", title: "Delete failed", description: err.message });
    }
  };

  const depts = ["ALL", ...Array.from(new Set(faculty.map((f) => f.department)))];
  const filtered = faculty.filter((f) => {
    if (deptFilter !== "ALL" && f.department !== deptFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        f.name.toLowerCase().includes(q) ||
        f.faculty_code.toLowerCase().includes(q) ||
        f.specialization.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Faculty Directory & Availability"
        subtitle={`${faculty.length} academic faculty members across departments`}
        actions={
          <Button icon={<Plus className="w-4 h-4" />} onClick={openCreate}>
            Add Faculty
          </Button>
        }
      />

      <Card padding={false} className="p-4">
        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#5B6D67] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search faculty name, ID, or specialization..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#DCE3DF] text-xs sm:text-sm"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {depts.map((d) => (
              <button
                key={d}
                onClick={() => setDeptFilter(d)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  deptFilter === d
                    ? "bg-[#102D26] text-white border-[#102D26]"
                    : "bg-white text-[#5B6D67] border-[#DCE3DF]"
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card padding={false} className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F5F7F6] border-b border-[#DCE3DF] text-[11px] uppercase text-[#5B6D67]">
                <th className="p-3">Faculty</th>
                <th className="p-3">Department</th>
                <th className="p-3">Specialization</th>
                <th className="p-3">Assigned Courses</th>
                <th className="p-3">Workload</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF3F1]">
              {filtered.map((f) => (
                <tr key={f.id} className="hover:bg-[#F9FBFA]">
                  <td className="p-3">
                    <div className="font-semibold text-[#0F1E1A]">{f.name}</div>
                    <div className="text-[11px] text-[#5B6D67]">{f.faculty_code} • {f.email}</div>
                  </td>
                  <td className="p-3"><Badge tone="neutral">{f.department}</Badge></td>
                  <td className="p-3 text-[#3D4F49]">{f.specialization}</td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1">
                      {f.assigned_courses.map((c) => (
                        <Badge key={c.id} tone="green">{c.course_code}</Badge>
                      ))}
                      {f.assigned_courses.length === 0 && <span className="text-[#9EB0AA]">Unassigned</span>}
                    </div>
                  </td>
                  <td className="p-3 tabular-nums font-medium">
                    <div className="flex items-center gap-2">
                      <span className="w-16">{f.current_workload} / {f.max_workload}h</span>
                      <div className="w-16 h-1.5 rounded-full bg-[#E3EAE6] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            f.current_workload / Math.max(1, f.max_workload) > 0.85 ? "bg-[#D99B32]" : "bg-[#167A55]"
                          }`}
                          style={{ width: `${Math.min(100, (f.current_workload / Math.max(1, f.max_workload)) * 100)}%` }}
                        />
                      </div>
                    </div>
                  </td>
                  <td className="p-3">
                    <StatusBadge status={f.is_active ? "ACTIVE" : "UNAVAILABLE"} />
                  </td>
                  <td className="p-3 text-right space-x-1 whitespace-nowrap">
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<CalendarClock className="w-3.5 h-3.5" />}
                      onClick={() => openAvailability(f)}
                    >
                      Availability
                    </Button>
                    <Button variant="ghost" size="sm" icon={<Edit3 className="w-3.5 h-3.5" />} onClick={() => openEdit(f)} />
                    <Button variant="ghost" size="sm" icon={<Trash2 className="w-3.5 h-3.5 text-[#D94F4F]" />} onClick={() => setDeleteTarget(f)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {/* Create/Edit Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit ${editing.name}` : "Add Faculty Member"}>
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Faculty Code</label>
              <input
                required
                disabled={Boolean(editing)}
                value={form.faculty_code}
                onChange={(e) => setForm({ ...form, faculty_code: e.target.value })}
                placeholder="FAC-043"
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF] disabled:bg-[#F5F7F6]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Full Name</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Email</label>
              <input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Department</label>
              <select
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF] bg-white"
              >
                {["CSE", "AI&DS", "IT", "ECE", "MECH", "S&H"].map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Specialization</label>
              <input
                required
                value={form.specialization}
                onChange={(e) => setForm({ ...form, specialization: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Max Weekly Workload (hrs)</label>
              <input
                type="number"
                min={1}
                max={40}
                value={form.max_workload}
                onChange={(e) => setForm({ ...form, max_workload: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
              />
            </div>
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Faculty</Button>
          </div>
        </form>
      </Modal>

      {/* Availability Matrix Modal */}
      <Modal
        open={Boolean(availTarget)}
        onClose={() => setAvailTarget(null)}
        title={`Weekly Availability — ${availTarget?.name}`}
        subtitle="Click any period cell to toggle Open vs Blocked for OR-Tools scheduling"
        maxWidth="max-w-xl"
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs text-center">
            <thead>
              <tr className="bg-[#F5F7F6] border-b border-[#DCE3DF]">
                <th className="p-2 text-left">Period</th>
                {DAYS.map((d) => (
                  <th key={d} className="p-2">{d}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF3F1]">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((p) => (
                <tr key={p}>
                  <td className="p-2 text-left font-semibold">P{p}</td>
                  {[0, 1, 2, 3, 4].map((d) => {
                    const slot = availSlots.find((s) => s.day === d && s.period === p);
                    const open = slot ? slot.is_available : true;
                    return (
                      <td key={d} className="p-1">
                        <button
                          type="button"
                          onClick={() => toggleSlot(d, p)}
                          className={`w-full py-1.5 rounded-md font-medium border transition-colors ${
                            open
                              ? "bg-[#E8F5EF] text-[#167A55] border-[#BFE3D2]"
                              : "bg-[#FEF0F0] text-[#D94F4F] border-[#F7C5C5]"
                          }`}
                        >
                          {open ? "Open" : "Blocked"}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setAvailTarget(null)}>Cancel</Button>
          <Button loading={savingAvail} onClick={saveAvailability}>Save Availability</Button>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Delete ${deleteTarget?.name}?`}
        description="This removes the faculty record and unlinks course assignments."
        confirmLabel="Delete Faculty"
      />
    </div>
  );
};
