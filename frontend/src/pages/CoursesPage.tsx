import React, { useEffect, useState } from "react";
import { BookOpen, Cpu, Edit3, Plus, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { ConfirmDialog, Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { TableSkeleton } from "../components/ui/Skeleton";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";
import { BatchItem, CourseItem, FacultyMember } from "../types";

export const CoursesPage: React.FC = () => {
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [batches, setBatches] = useState<BatchItem[]>([]);
  const [faculty, setFaculty] = useState<FacultyMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [deptFilter, setDeptFilter] = useState("ALL");
  const [search, setSearch] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CourseItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CourseItem | null>(null);
  const [deriveReport, setDeriveReport] = useState<any>(null);
  const [deriving, setDeriving] = useState(false);

  const [form, setForm] = useState({
    course_code: "",
    name: "",
    department: "CSE",
    weekly_hours: 3,
    required_room_type: "classroom",
    equipment_text: "Projector",
    batch_ids: [] as number[],
    faculty_ids: [] as number[],
  });

  const { pushToast } = useToast();
  const { workspace, workspaceRevision } = useWorkspace();

  const load = async () => {
    setLoading(true);
    try {
      const [c, b, f] = await Promise.all([api.getCourses(), api.getBatches(), api.getFaculty()]);
      setCourses(c);
      setBatches(b);
      setFaculty(f);
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to load courses", description: err.message });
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
      course_code: "",
      name: "",
      department: "CSE",
      weekly_hours: 3,
      required_room_type: "classroom",
      equipment_text: "Projector",
      batch_ids: batches[0] ? [batches[0].id] : [],
      faculty_ids: faculty[0] ? [faculty[0].id] : [],
    });
    setModalOpen(true);
  };

  const openEdit = (c: CourseItem) => {
    setEditing(c);
    setForm({
      course_code: c.course_code,
      name: c.name,
      department: c.department,
      weekly_hours: c.weekly_hours,
      required_room_type: c.required_room_type,
      equipment_text: (c.required_equipment || []).join(", "),
      batch_ids: c.batch_ids || [],
      faculty_ids: c.faculty.map((f) => f.id),
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const required_equipment = form.equipment_text
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      if (editing) {
        await api.updateCourse(editing.id, {
          name: form.name,
          department: form.department,
          weekly_hours: Number(form.weekly_hours),
          required_room_type: form.required_room_type,
          required_equipment,
          batch_ids: form.batch_ids,
          faculty_ids: form.faculty_ids,
        });
        pushToast({ type: "success", title: `Updated ${form.course_code}` });
      } else {
        await api.createCourse({
          course_code: form.course_code,
          name: form.name,
          department: form.department,
          weekly_hours: Number(form.weekly_hours),
          required_room_type: form.required_room_type,
          required_equipment,
          batch_ids: form.batch_ids,
          faculty_ids: form.faculty_ids,
        });
        pushToast({ type: "success", title: `Created ${form.course_code}` });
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
      await api.deleteCourse(deleteTarget.id);
      pushToast({ type: "success", title: `Deleted ${deleteTarget.course_code}` });
      setDeleteTarget(null);
      await load();
    } catch (err: any) {
      pushToast({ type: "error", title: "Delete failed", description: err.message });
    }
  };

  const depts = ["ALL", ...Array.from(new Set(courses.map((c) => c.department)))];
  const filtered = courses.filter((c) => {
    if (deptFilter !== "ALL" && c.department !== deptFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return c.name.toLowerCase().includes(q) || c.course_code.toLowerCase().includes(q);
    }
    return true;
  });

  const toggleId = (arr: number[], id: number) =>
    arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id];

  const handleDeriveSessions = async () => {
    setDeriving(true);
    try {
      const rep = await api.deriveCourseSessions();
      setDeriveReport(rep);
      pushToast({
        type: rep.missing_requirements?.length > 0 ? "info" : "success",
        title: `Synced ${rep.synced_sessions_count} Weekly Session(s)`,
        description:
          rep.missing_requirements?.length > 0
            ? `${rep.missing_requirements.length} course(s) missing faculty or batch assignment.`
            : "All courses ready for CP-SAT scheduling.",
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Session derivation failed", description: err.message });
    } finally {
      setDeriving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Academic Courses & Session Requirements"
        subtitle={`${courses.length} active courses mapped to student batches, faculty, and equipment`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" loading={deriving} icon={<Cpu className="w-4 h-4" />} onClick={handleDeriveSessions}>
              Derive Required Sessions
            </Button>
            <Button icon={<Plus className="w-4 h-4" />} onClick={openCreate}>
              Add Course
            </Button>
          </div>
        }
      />

      {deriveReport && (
        <Card className={deriveReport.missing_requirements?.length > 0 ? "border-[#F6DDA8] bg-[#FEF7E8]" : "border-[#BFE3D2] bg-[#F5FBF8]"}>
          <div className="text-xs space-y-1">
            <div className="font-bold text-[#17211C]">
              Session Derivation Report: {deriveReport.synced_sessions_count} weekly session(s) derived across {deriveReport.ready_courses}/{deriveReport.courses_checked} ready course(s)
            </div>
            {deriveReport.missing_requirements?.length > 0 && (
              <div className="text-[#8F5B09]">
                Missing explicit mappings (never invented):{" "}
                {deriveReport.missing_requirements
                  .map((m: any) => `${m.course_code} [${m.missing.join(", ")}]`)
                  .join(" • ")}
              </div>
            )}
          </div>
        </Card>
      )}

      <Card padding={false} className="p-4 flex flex-col sm:flex-row gap-3 justify-between items-start sm:items-center">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search course code or title..."
          className="h-9 px-3 rounded-lg border border-[#DCE3DF] text-xs sm:text-sm w-full sm:max-w-xs"
        />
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
      </Card>

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card padding={false} className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F5F7F6] border-b border-[#DCE3DF] text-[11px] uppercase text-[#5B6D67]">
                <th className="p-3">Course</th>
                <th className="p-3">Dept</th>
                <th className="p-3">Weekly Hrs</th>
                <th className="p-3">Room Type</th>
                <th className="p-3">Required Equipment</th>
                <th className="p-3">Batches</th>
                <th className="p-3">Assigned Faculty</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF3F1]">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-[#F9FBFA]">
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-[#167A55] shrink-0" />
                      <div>
                        <div className="font-semibold text-[#0F1E1A]">{c.name}</div>
                        <div className="text-[11px] text-[#5B6D67]">{c.course_code}</div>
                      </div>
                    </div>
                  </td>
                  <td className="p-3"><Badge tone="neutral">{c.department}</Badge></td>
                  <td className="p-3 font-bold tabular-nums">{c.weekly_hours} hrs</td>
                  <td className="p-3">
                    <Badge tone={c.required_room_type === "laboratory" ? "blue" : "green"}>
                      {c.required_room_type}
                    </Badge>
                  </td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1">
                      {c.required_equipment.map((eq) => (
                        <Badge key={eq} tone="neutral">{eq}</Badge>
                      ))}
                    </div>
                  </td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1">
                      {c.batches.map((b) => (
                        <Badge key={b.id} tone="amber">{b.batch_code}</Badge>
                      ))}
                    </div>
                  </td>
                  <td className="p-3">{c.faculty.map((f) => f.name).join(", ")}</td>
                  <td className="p-3 text-right space-x-1 whitespace-nowrap">
                    <Button variant="ghost" size="sm" icon={<Edit3 className="w-3.5 h-3.5" />} onClick={() => openEdit(c)} />
                    <Button variant="ghost" size="sm" icon={<Trash2 className="w-3.5 h-3.5 text-[#D94F4F]" />} onClick={() => setDeleteTarget(c)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit ${editing.course_code}` : "Add Course"} maxWidth="max-w-xl">
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Course Code</label>
              <input
                required
                disabled={Boolean(editing)}
                value={form.course_code}
                onChange={(e) => setForm({ ...form, course_code: e.target.value })}
                placeholder="CS3601"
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
                {["CSE", "AI&DS", "IT", "ECE", "MECH", "S&H"].map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium mb-1">Course Name</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Weekly Hours</label>
              <input
                type="number"
                min={1}
                max={12}
                value={form.weekly_hours}
                onChange={(e) => setForm({ ...form, weekly_hours: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Required Room Type</label>
              <select
                value={form.required_room_type}
                onChange={(e) => setForm({ ...form, required_room_type: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF] bg-white"
              >
                <option value="classroom">Classroom</option>
                <option value="laboratory">Laboratory</option>
                <option value="seminar_hall">Seminar Hall</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium mb-1">Required Equipment (comma-separated)</label>
            <input
              value={form.equipment_text}
              onChange={(e) => setForm({ ...form, equipment_text: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Target Student Batches</label>
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 border border-[#DCE3DF] rounded-lg">
              {batches.map((b) => (
                <button
                  type="button"
                  key={b.id}
                  onClick={() => setForm({ ...form, batch_ids: toggleId(form.batch_ids, b.id) })}
                  className={`px-2 py-1 rounded text-[11px] font-medium border ${
                    form.batch_ids.includes(b.id)
                      ? "bg-[#167A55] text-white border-[#167A55]"
                      : "bg-[#F5F7F6] text-[#3D4F49] border-[#DCE3DF]"
                  }`}
                >
                  {b.batch_code}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block font-medium mb-1">Assigned Faculty</label>
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 border border-[#DCE3DF] rounded-lg">
              {faculty.map((f) => (
                <button
                  type="button"
                  key={f.id}
                  onClick={() => setForm({ ...form, faculty_ids: toggleId(form.faculty_ids, f.id) })}
                  className={`px-2 py-1 rounded text-[11px] font-medium border ${
                    form.faculty_ids.includes(f.id)
                      ? "bg-[#102D26] text-white border-[#102D26]"
                      : "bg-[#F5F7F6] text-[#3D4F49] border-[#DCE3DF]"
                  }`}
                >
                  {f.name}
                </button>
              ))}
            </div>
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Course</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Delete ${deleteTarget?.course_code}?`}
        description="Deleting this course removes its weekly sessions from future schedule generations."
        confirmLabel="Delete Course"
      />
    </div>
  );
};
