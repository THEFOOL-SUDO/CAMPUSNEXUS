import React, { useEffect, useState } from "react";
import { Eye, Flag, Lock, Plus, RefreshCw, ShieldAlert } from "lucide-react";
import { api } from "../api/client";
import { Badge, StatusBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";

const CATEGORIES = [
  { value: "faculty_absent", label: "Faculty Absent" },
  { value: "class_not_conducted", label: "Class Not Conducted" },
  { value: "timetable_mismatch", label: "Timetable Mismatch" },
  { value: "room_unavailable", label: "Room Unavailable" },
  { value: "schedule_issue", label: "Schedule Issue" },
  { value: "other", label: "Other" },
];

export const ReportsCenterPage: React.FC = () => {
  const { workspace, workspaceRevision, tier, capabilities } = useWorkspace();
  const { pushToast } = useToast();

  const [reports, setReports] = useState<any[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    category: "faculty_absent",
    incident_date: new Date().toISOString().slice(0, 10),
    period: 1,
    course_id: "",
    description: "",
    evidence_note: "",
  });

  const [revealModal, setRevealModal] = useState<{
    open: boolean;
    reportId: number | null;
    reason: string;
    result: any | null;
  }>({ open: false, reportId: null, reason: "Department HOD verification of schedule irregularity", result: null });

  const [notesDraft, setNotesDraft] = useState<Record<number, string>>({});

  const loadReports = async () => {
    setLoading(true);
    try {
      const [reps, crs] = await Promise.all([api.listStudentReports(), api.getCourses()]);
      setReports(reps || []);
      setCourses(crs || []);
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to load issue reports", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReports();
  }, [workspace, workspaceRevision, tier]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.submitStudentReport({
        category: form.category,
        incident_date: form.incident_date,
        period: Number(form.period),
        course_id: form.course_id ? Number(form.course_id) : undefined,
        description: form.description,
        evidence_note: form.evidence_note || undefined,
      });
      setForm((p) => ({ ...p, description: "", evidence_note: "" }));
      pushToast({
        type: "success",
        title: "Report Submitted Securely",
        description: "Your identity stays anonymous to all faculty/staff and is protected by audit logging.",
      });
      await loadReports();
    } catch (err: any) {
      pushToast({ type: "error", title: "Submission failed", description: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevealIdentity = async () => {
    if (!revealModal.reportId) return;
    try {
      const res = await api.revealStudentReportIdentity(revealModal.reportId, revealModal.reason);
      setRevealModal((p) => ({ ...p, result: res }));
      pushToast({
        type: "info",
        title: "Identity Revealed & Audit-Logged",
        description: "This access has been permanently recorded in ReportIdentityAccessLog.",
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Identity access denied", description: err.message });
    }
  };

  const handleReviewStatus = async (repId: number, status: string) => {
    try {
      await api.reviewStudentReport(repId, {
        status,
        hod_internal_notes: notesDraft[repId] || undefined,
      });
      pushToast({ type: "success", title: `Report Marked ${status.replace("_", " ")}` });
      await loadReports();
    } catch (err: any) {
      pushToast({ type: "error", title: "Update failed", description: err.message });
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      <PageHeader
        breadcrumbs={[{ label: "Operations" }, { label: "Issue Reports" }]}
        title={
          tier === "STUDENT"
            ? "Anonymous Class & Schedule Issue Reporting"
            : tier === "STAFF"
            ? "Student Issues (Anonymized View)"
            : "Student Issue Triage & Protected Identity Governance"
        }
        subtitle={
          tier === "STAFF"
            ? "Student names and roll numbers are strictly stripped from Staff views."
            : "Accountable escalation channel: anonymous to faculty/staff, audit-logged reveal only for HOD/Admin."
        }
        actions={
          <Button variant="outline" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={loadReports}>
            Refresh
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {(tier === "STUDENT" || tier === "ADMIN") && (
          <div className="lg:col-span-5">
            <Card>
              <CardHeader
                title="Submit Schedule / Faculty Absence Report"
                subtitle="Protected identity — completely anonymous to faculty & staff"
              />
              <form onSubmit={handleSubmit} className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="font-semibold text-[#586962]">Issue Category</span>
                    <select
                      value={form.category}
                      onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                      className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-semibold text-[#586962]">Period</span>
                    <select
                      value={form.period}
                      onChange={(e) => setForm((p) => ({ ...p, period: Number(e.target.value) }))}
                      className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
                    >
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((p) => (
                        <option key={p} value={p}>
                          Period {p}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="font-semibold text-[#586962]">Date</span>
                    <input
                      type="date"
                      required
                      value={form.incident_date}
                      onChange={(e) => setForm((p) => ({ ...p, incident_date: e.target.value }))}
                      className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
                    />
                  </label>
                  <label className="block">
                    <span className="font-semibold text-[#586962]">Course (Optional)</span>
                    <select
                      value={form.course_id}
                      onChange={(e) => setForm((p) => ({ ...p, course_id: e.target.value }))}
                      className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
                    >
                      <option value="">Select course...</option>
                      {courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.course_code} — {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block">
                  <span className="font-semibold text-[#586962]">Description</span>
                  <textarea
                    required
                    rows={3}
                    value={form.description}
                    onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Describe what happened cleanly (e.g., substitute did not arrive for P2)..."
                    className="mt-1 w-full p-2.5 rounded-lg border border-[#DCE4DE]"
                  />
                </label>

                <div className="p-2.5 rounded-lg bg-[#E9F5EF] border border-[#BFE3D2] text-[11px] text-[#0F5132] flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  Identity is never exposed to Staff. Only Department HOD / Admin may trigger an audit-logged reveal.
                </div>

                <Button type="submit" size="sm" icon={<Plus className="w-3.5 h-3.5" />} loading={submitting} className="w-full">
                  Submit Protected Report
                </Button>
              </form>
            </Card>
          </div>
        )}

        <div className={tier === "STUDENT" || tier === "ADMIN" ? "lg:col-span-7" : "lg:col-span-12"}>
          <Card>
            <CardHeader
              title={tier === "STUDENT" ? "My Submitted Reports" : "Reported Schedule Issues"}
              subtitle={`${reports.length} report(s)`}
            />
            {loading ? (
              <div className="py-8 text-center text-xs text-[#586962]">Loading reports...</div>
            ) : reports.length === 0 ? (
              <EmptyState icon={<Flag className="w-6 h-6 text-[#0F5132]" />} title="No Reports Logged" description="No reports present in this role scope." />
            ) : (
              <div className="space-y-3">
                {reports.map((rep) => (
                  <div key={rep.id} className="p-4 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8] text-xs space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold text-[#17211C]">{rep.report_code}</span>
                        <Badge tone="neutral">{rep.category.replace(/_/g, " ")}</Badge>
                        <Badge tone="blue">{rep.department}</Badge>
                        {rep.period && <Badge tone="neutral">{rep.incident_date} • P{rep.period}</Badge>}
                        <StatusBadge status={rep.status} />
                      </div>
                      <Badge tone={rep.identity_protected ? "green" : "amber"}>
                        {rep.reporter_display}
                      </Badge>
                    </div>

                    <p className="text-[#17211C]">{rep.description}</p>
                    {rep.hod_internal_notes && (
                      <div className="p-2 rounded-lg bg-white border border-[#DCE4DE] text-[11px] text-[#455751]">
                        <span className="font-semibold">HOD Notes:</span> {rep.hod_internal_notes}
                      </div>
                    )}

                    {capabilities.can_reveal_report_identity && (
                      <div className="pt-2 border-t border-[#E3E9E3] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <input
                          value={notesDraft[rep.id] ?? rep.hod_internal_notes ?? ""}
                          onChange={(e) => setNotesDraft((p) => ({ ...p, [rep.id]: e.target.value }))}
                          placeholder="HOD internal investigation note..."
                          className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] bg-white flex-1"
                        />
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            icon={<Eye className="w-3.5 h-3.5" />}
                            onClick={() =>
                              setRevealModal({
                                open: true,
                                reportId: rep.id,
                                reason: "Department HOD verification of schedule irregularity",
                                result: null,
                              })
                            }
                          >
                            Reveal Identity
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => handleReviewStatus(rep.id, "under_review")}>
                            Reviewing
                          </Button>
                          <Button size="sm" onClick={() => handleReviewStatus(rep.id, "resolved")}>
                            Resolve
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      <Modal
        open={revealModal.open}
        onClose={() => setRevealModal({ open: false, reportId: null, reason: "", result: null })}
        title="Audit-Logged Protected Identity Access"
        subtitle="Every identity reveal writes an immutable record to ReportIdentityAccessLog"
      >
        <div className="space-y-3 text-xs">
          {!revealModal.result ? (
            <>
              <div className="p-3 rounded-xl bg-[#FEF7E8] border border-[#F6DDA8] text-[#8F5B09] flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                Authorized HOD/Admin access only. Specify the official investigation reason below.
              </div>
              <label className="block">
                <span className="font-semibold text-[#586962]">Investigation Justification</span>
                <input
                  value={revealModal.reason}
                  onChange={(e) => setRevealModal((p) => ({ ...p, reason: e.target.value }))}
                  className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
                />
              </label>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setRevealModal((p) => ({ ...p, open: false }))}>
                  Cancel
                </Button>
                <Button onClick={handleRevealIdentity}>Confirm Audit-Logged Reveal</Button>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-[#E9F5EF] border border-[#BFE3D2]">
                <div className="font-bold text-[#0F5132]">
                  {revealModal.result.report?.student_name} ({revealModal.result.report?.student_roll})
                </div>
                <div className="text-[11px] text-[#3D4F49] mt-0.5">
                  Dept: {revealModal.result.report?.department} • Batch: {revealModal.result.report?.batch_code || "N/A"}
                </div>
              </div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#586962]">
                Access Audit History ({revealModal.result.access_history?.length || 0})
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1.5">
                {(revealModal.result.access_history || []).map((log: any) => (
                  <div key={log.id} className="p-2 rounded-lg border border-[#DCE4DE] bg-[#F8FAF8]">
                    <span className="font-semibold">{log.accessor_username}</span> ({log.accessor_role}) — {log.reason}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
