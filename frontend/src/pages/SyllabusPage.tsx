import React, { useEffect, useMemo, useState } from "react";
import { BookCheck, CheckCircle2, Clock, History, Plus, RefreshCw } from "lucide-react";
import { api } from "../api/client";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";

export const SyllabusPage: React.FC = () => {
  const { workspace, workspaceRevision, tier, actor, capabilities } = useWorkspace();
  const { pushToast } = useToast();

  const [syllabi, setSyllabi] = useState<any[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [deptFilter, setDeptFilter] = useState(actor.department && tier === "HOD" ? actor.department : "ALL");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [logsModal, setLogsModal] = useState<{ open: boolean; title: string; logs: any[] }>({
    open: false,
    title: "",
    logs: [],
  });
  const [createOpen, setCreateOpen] = useState(false);
  const [newSyl, setNewSyl] = useState({
    course_id: 0,
    batch_id: 0,
    year_of_study: 2,
    semester_start_date: "2026-07-15",
    semester_end_date: "2026-12-18",
    unit_title: "Unit 1: Core Foundations",
    topic_1: "Introduction & Problem Formulation",
    topic_2: "Core Algorithms & Complexity",
  });
  const [savingTopicId, setSavingTopicId] = useState<number | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [sList, cList, bList] = await Promise.all([
        api.listSyllabi({ department: deptFilter }),
        api.getCourses(),
        api.getBatches(),
      ]);
      setSyllabi(sList || []);
      setCourses(cList || []);
      setBatches(bList || []);
      if (sList?.length && expandedId === null) {
        setExpandedId(sList[0].id);
      }
      if (cList?.length && !newSyl.course_id) {
        setNewSyl((prev) => ({ ...prev, course_id: cList[0].id, batch_id: bList?.[0]?.id || 0 }));
      }
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to load syllabi", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [workspace, workspaceRevision, deptFilter]);

  const departments = useMemo(() => {
    const s = new Set<string>(["ALL"]);
    courses.forEach((c) => c.department && s.add(c.department));
    syllabi.forEach((sy) => sy.department && s.add(sy.department));
    return Array.from(s);
  }, [courses, syllabi]);

  const handleToggleTopic = async (topic: any) => {
    setSavingTopicId(topic.id);
    try {
      const nextDone = !topic.is_completed;
      const updated = await api.updateTopicProgress(topic.id, {
        is_completed: nextDone,
        hours_spent: nextDone ? Number(topic.planned_hours || 2) : 0,
        remarks: nextDone ? `Completed by ${actor.full_name}` : "Reopened for review",
      });
      setSyllabi((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      pushToast({
        type: "success",
        title: nextDone ? "Topic Marked Completed" : "Topic Reopened",
        description: `${updated.actual_completion_pct}% actual vs ${updated.expected_completion_pct}% expected.`,
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Progress update blocked", description: err.message });
    } finally {
      setSavingTopicId(null);
    }
  };

  const openLogs = async (syl: any) => {
    try {
      const logs = await api.getSyllabusLogs(syl.id);
      setLogsModal({ open: true, title: syl.title, logs: logs || [] });
    } catch (err: any) {
      pushToast({ type: "error", title: "Unable to load audit logs", description: err.message });
    }
  };

  const handleCreateSyllabus = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createSyllabus({
        course_id: Number(newSyl.course_id),
        batch_id: newSyl.batch_id ? Number(newSyl.batch_id) : undefined,
        year_of_study: Number(newSyl.year_of_study),
        semester_start_date: newSyl.semester_start_date,
        semester_end_date: newSyl.semester_end_date,
        units: [
          {
            unit_number: 1,
            title: newSyl.unit_title,
            planned_hours: 10,
            topics: [
              { title: newSyl.topic_1, planned_hours: 5 },
              { title: newSyl.topic_2, planned_hours: 5 },
            ],
          },
        ],
      });
      setCreateOpen(false);
      pushToast({ type: "success", title: "Syllabus Created" });
      await loadData();
    } catch (err: any) {
      pushToast({ type: "error", title: "Create failed", description: err.message });
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      <PageHeader
        breadcrumbs={[{ label: "Operations" }, { label: "Syllabus Progress" }]}
        title="Syllabus Management & Deficit Intelligence"
        subtitle={
          tier === "STAFF"
            ? "Track your assigned courses, mark unit topics completed, and maintain audited teaching hours."
            : "Monitor unit completion, expected calendar pace, and deficit signals feeding the substitute allocation engine."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {tier !== "STAFF" && (
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                aria-label="Filter syllabus by department"
                className="h-9 px-3 rounded-lg border border-[#DCE4DE] bg-white text-xs font-medium"
              >
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d === "ALL" ? "All Departments" : d}
                  </option>
                ))}
              </select>
            )}
            <Button variant="outline" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={loadData}>
              Refresh
            </Button>
            {(tier === "ADMIN" || tier === "HOD") && (
              <Button size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setCreateOpen(true)}>
                New Syllabus
              </Button>
            )}
          </div>
        }
      />

      {loading ? (
        <Card className="p-8 text-center text-xs text-[#586962]">Loading course syllabi & completion metrics...</Card>
      ) : syllabi.length === 0 ? (
        <EmptyState
          icon={<BookCheck className="w-6 h-6 text-[#0F5132]" />}
          title="No Syllabi Found"
          description="No course syllabi match the active workspace or role scope yet."
          action={
            (tier === "ADMIN" || tier === "HOD") && courses.length > 0 ? (
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                Create Course Syllabus
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {syllabi.map((syl) => {
            const isOpen = expandedId === syl.id;
            const behind = syl.deficit_pct > 5;
            return (
              <Card key={syl.id} className="overflow-hidden">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="green">{syl.department}</Badge>
                      <Badge tone="neutral">Year {syl.year_of_study}</Badge>
                      {syl.batch_code && <Badge tone="blue">{syl.batch_code}</Badge>}
                      <Badge tone={behind ? "red" : "lime"}>
                        {behind ? `${syl.deficit_pct.toFixed(1)}% Behind Expected` : "On Track"}
                      </Badge>
                    </div>
                    <h3 className="text-base font-bold text-[#17211C]">{syl.title}</h3>
                    <p className="text-xs text-[#586962]">
                      Assigned Faculty: <span className="font-semibold text-[#17211C]">{syl.faculty_name || "Unassigned"}</span> •{" "}
                      Calculation: <span className="font-medium">{syl.calculation_method?.replace(/_/g, " ")}</span> •{" "}
                      {syl.completed_hours}/{syl.total_planned_hours}h ({syl.completed_topics}/{syl.total_topics} topics)
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div className="w-48">
                      <div className="flex justify-between text-[11px] font-semibold mb-1 tabular-nums">
                        <span className="text-[#0F5132]">Actual {syl.actual_completion_pct}%</span>
                        <span className="text-[#586962]">Expected {syl.expected_completion_pct}%</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[#EFF3F1] overflow-hidden relative">
                        <div
                          className="h-full rounded-full bg-[#16865B] transition-all"
                          style={{ width: `${Math.min(100, syl.actual_completion_pct)}%` }}
                        />
                        <div
                          className="absolute top-0 bottom-0 w-0.5 bg-[#D99B32]"
                          style={{ left: `${Math.min(99, syl.expected_completion_pct)}%` }}
                          title={`Expected pace: ${syl.expected_completion_pct}%`}
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" icon={<History className="w-3.5 h-3.5" />} onClick={() => openLogs(syl)}>
                        Logs
                      </Button>
                      <Button variant={isOpen ? "secondary" : "primary"} size="sm" onClick={() => setExpandedId(isOpen ? null : syl.id)}>
                        {isOpen ? "Hide Units" : "Open Topics"}
                      </Button>
                    </div>
                  </div>
                </div>

                {isOpen && (
                  <div className="mt-4 pt-4 border-t border-[#E3E9E3] space-y-3">
                    {(syl.units || []).map((unit: any) => (
                      <div key={unit.id} className="rounded-xl border border-[#DCE4DE] bg-[#F8FAF8] p-3">
                        <div className="flex items-center justify-between mb-2">
                          <div className="text-xs font-bold text-[#17211C]">{unit.title}</div>
                          <span className="text-[11px] text-[#586962] tabular-nums">Planned: {unit.planned_hours}h</span>
                        </div>
                        <div className="space-y-1.5">
                          {(unit.topics || []).map((topic: any) => (
                            <div
                              key={topic.id}
                              className="flex items-center justify-between gap-3 p-2 rounded-lg bg-white border border-[#E7ECE9] text-xs"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {topic.is_completed ? (
                                  <CheckCircle2 className="w-4 h-4 text-[#167A55] shrink-0" />
                                ) : (
                                  <Clock className="w-4 h-4 text-[#D99B32] shrink-0" />
                                )}
                                <div className="min-w-0">
                                  <div className="font-medium text-[#17211C] truncate">{topic.title}</div>
                                  <div className="text-[11px] text-[#586962]">
                                    {topic.planned_hours}h planned
                                    {topic.completed_date ? ` • Completed ${topic.completed_date}` : ""}
                                    {topic.updated_by_name ? ` • By ${topic.updated_by_name}` : ""}
                                  </div>
                                </div>
                              </div>
                              {capabilities.can_manage_syllabus && (
                                <Button
                                  size="sm"
                                  variant={topic.is_completed ? "outline" : "primary"}
                                  loading={savingTopicId === topic.id}
                                  onClick={() => handleToggleTopic(topic)}
                                >
                                  {topic.is_completed ? "Reopen" : "Mark Done"}
                                </Button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={logsModal.open}
        onClose={() => setLogsModal({ open: false, title: "", logs: [] })}
        title="Syllabus Progress Audit Trail"
        subtitle={logsModal.title}
      >
        <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
          {logsModal.logs.length === 0 ? (
            <div className="text-center py-6 text-[#586962]">No progress updates logged yet.</div>
          ) : (
            logsModal.logs.map((lg) => (
              <div key={lg.id} className="p-2.5 rounded-lg border border-[#DCE4DE] bg-[#F8FAF8]">
                <div className="flex items-center justify-between font-semibold text-[#17211C]">
                  <span>{lg.actor_name}</span>
                  <span className="text-[11px] text-[#586962]">{lg.logged_at?.slice(0, 16).replace("T", " ")}</span>
                </div>
                <div className="text-[#586962] mt-0.5">
                  Topic #{lg.topic_id}: {lg.previous_completed ? "Completed" : "Pending"} →{" "}
                  <span className="font-semibold text-[#0F5132]">{lg.new_completed ? "Completed" : "Pending"}</span> ({lg.hours_logged}h)
                </div>
                {lg.remarks && <div className="text-[11px] text-[#68756C] italic mt-0.5">{lg.remarks}</div>}
              </div>
            ))
          )}
        </div>
      </Modal>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Course Syllabus" subtitle="Define planned units & topic hours">
        <form onSubmit={handleCreateSyllabus} className="space-y-3 text-xs">
          <label className="block">
            <span className="font-semibold text-[#586962]">Course</span>
            <select
              value={newSyl.course_id}
              onChange={(e) => setNewSyl((p) => ({ ...p, course_id: Number(e.target.value) }))}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.course_code} — {c.name} ({c.department})
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="font-semibold text-[#586962]">Batch</span>
              <select
                value={newSyl.batch_id}
                onChange={(e) => setNewSyl((p) => ({ ...p, batch_id: Number(e.target.value) }))}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              >
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batch_code} (Yr {b.year})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-[#586962]">Year of Study</span>
              <input
                type="number"
                min={1}
                max={4}
                value={newSyl.year_of_study}
                onChange={(e) => setNewSyl((p) => ({ ...p, year_of_study: Number(e.target.value) }))}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              />
            </label>
          </div>
          <label className="block">
            <span className="font-semibold text-[#586962]">Unit 1 Title</span>
            <input
              required
              value={newSyl.unit_title}
              onChange={(e) => setNewSyl((p) => ({ ...p, unit_title: e.target.value }))}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="font-semibold text-[#586962]">Topic 1 (5h)</span>
              <input
                required
                value={newSyl.topic_1}
                onChange={(e) => setNewSyl((p) => ({ ...p, topic_1: e.target.value }))}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-[#586962]">Topic 2 (5h)</span>
              <input
                required
                value={newSyl.topic_2}
                onChange={(e) => setNewSyl((p) => ({ ...p, topic_2: e.target.value }))}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Syllabus</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
