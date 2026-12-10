import React, { useEffect, useState } from "react";
import { CalendarCheck2, Check, Plus, RefreshCw, Sparkles, UserCheck, X } from "lucide-react";
import { api } from "../api/client";
import { Badge, StatusBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { PageHeader } from "../components/ui/PageHeader";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";

export const LeavesAndSubstitutesPage: React.FC = () => {
  const { workspace, workspaceRevision, tier, actor, capabilities } = useWorkspace();
  const { pushToast } = useToast();

  const [leaves, setLeaves] = useState<any[]>([]);
  const [substitutes, setSubstitutes] = useState<any[]>([]);
  const [facultyList, setFacultyList] = useState<any[]>([]);
  const [selectedCandidateBySub, setSelectedCandidateBySub] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    faculty_id: actor.faculty_id || 0,
    start_date: today,
    end_date: today,
    is_full_day: true,
    reason: "",
    is_emergency: false,
  });

  const loadAll = async () => {
    setLoading(true);
    try {
      const [lv, sb, fac] = await Promise.all([
        api.listLeaves(),
        api.listSubstitutes(),
        tier === "STAFF" ? Promise.resolve([]) : api.getFaculty(),
      ]);
      setLeaves(lv || []);
      setSubstitutes(sb || []);
      setFacultyList(fac || []);
      const defaults: Record<number, number> = {};
      (sb || []).forEach((item: any) => {
        if (item.substitute_faculty_id) defaults[item.id] = item.substitute_faculty_id;
      });
      setSelectedCandidateBySub(defaults);
      if (actor.faculty_id && !form.faculty_id) {
        setForm((p) => ({ ...p, faculty_id: actor.faculty_id || 0 }));
      } else if (fac?.length && !form.faculty_id) {
        setForm((p) => ({ ...p, faculty_id: fac[0].id }));
      }
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to load leaves & substitutes", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [workspace, workspaceRevision, tier]);

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.submitLeave({
        faculty_id: tier === "STAFF" ? actor.faculty_id : Number(form.faculty_id),
        start_date: form.start_date,
        end_date: form.end_date,
        is_full_day: form.is_full_day,
        reason: form.reason,
        is_emergency: form.is_emergency,
      });
      setForm((p) => ({ ...p, reason: "" }));
      pushToast({ type: "success", title: "Leave Request Submitted", description: "Sent to Department HOD for review." });
      await loadAll();
    } catch (err: any) {
      pushToast({ type: "error", title: "Leave submission failed", description: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewLeave = async (leaveId: number, approve: boolean) => {
    try {
      const res = await api.reviewLeave(
        leaveId,
        approve,
        approve ? "Approved by HOD; syllabus-aware substitute scan completed." : "Rejected due to peak schedule load."
      );
      pushToast({
        type: approve ? "success" : "info",
        title: approve ? "Leave Approved" : "Leave Rejected",
        description: approve ? `Generated ${res.proposals?.length || 0} substitute proposal(s).` : undefined,
      });
      await loadAll();
    } catch (err: any) {
      pushToast({ type: "error", title: "Review failed", description: err.message });
    }
  };

  const handleDecideSub = async (subId: number, action: "approve" | "reject") => {
    try {
      const chosen = selectedCandidateBySub[subId];
      await api.decideSubstitute(subId, action, action === "approve" ? chosen : undefined);
      pushToast({
        type: action === "approve" ? "success" : "info",
        title: action === "approve" ? "Substitute Published to Schedule Overlay" : "Substitute Proposal Rejected",
        description: action === "approve" ? "Active weekly timetable preserved; daily date overlay updated." : undefined,
      });
      await loadAll();
    } catch (err: any) {
      pushToast({ type: "error", title: "Decision failed", description: err.message });
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      <PageHeader
        breadcrumbs={[{ label: "Operations" }, { label: "Leaves & Substitutes" }]}
        title="Leave Workflow & Syllabus-Aware Substitute Engine"
        subtitle="Approve leave requests and deploy qualified, free-slot faculty prioritized by course syllabus completion deficit"
        actions={
          <Button variant="outline" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={loadAll}>
            Refresh
          </Button>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Leave Submission & History */}
        <div className="xl:col-span-5 space-y-5">
          {capabilities.can_submit_leave && (
            <Card>
              <CardHeader title="Submit Faculty Leave Request" subtitle="Full-day or emergency absence reporting" />
              <form onSubmit={handleSubmitLeave} className="space-y-3 text-xs">
                {tier !== "STAFF" && facultyList.length > 0 && (
                  <label className="block">
                    <span className="font-semibold text-[#586962]">Faculty Member</span>
                    <select
                      value={form.faculty_id}
                      onChange={(e) => setForm((p) => ({ ...p, faculty_id: Number(e.target.value) }))}
                      className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
                    >
                      {facultyList.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} ({f.department})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="font-semibold text-[#586962]">Start Date</span>
                    <input
                      type="date"
                      required
                      value={form.start_date}
                      onChange={(e) => setForm((p) => ({ ...p, start_date: e.target.value, end_date: e.target.value }))}
                      className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
                    />
                  </label>
                  <label className="block">
                    <span className="font-semibold text-[#586962]">End Date</span>
                    <input
                      type="date"
                      required
                      value={form.end_date}
                      onChange={(e) => setForm((p) => ({ ...p, end_date: e.target.value }))}
                      className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="font-semibold text-[#586962]">Reason</span>
                  <textarea
                    required
                    rows={2}
                    value={form.reason}
                    onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))}
                    placeholder="Medical leave, FDP workshop, conference..."
                    className="mt-1 w-full p-2.5 rounded-lg border border-[#DCE4DE]"
                  />
                </label>
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-2 text-[#17211C] font-medium">
                    <input
                      type="checkbox"
                      checked={form.is_emergency}
                      onChange={(e) => setForm((p) => ({ ...p, is_emergency: e.target.checked }))}
                    />
                    Emergency Absence (Immediate Alert)
                  </label>
                  <Button type="submit" size="sm" icon={<Plus className="w-3.5 h-3.5" />} loading={submitting}>
                    Submit Leave
                  </Button>
                </div>
              </form>
            </Card>
          )}

          <Card>
            <CardHeader title="Leave Requests" subtitle={`${leaves.length} record(s) in current scope`} />
            {loading ? (
              <div className="py-6 text-center text-xs text-[#586962]">Loading leaves...</div>
            ) : leaves.length === 0 ? (
              <EmptyState icon={<CalendarCheck2 className="w-5 h-5" />} title="No Leave Requests" description="No faculty leaves logged yet." />
            ) : (
              <div className="space-y-2.5 max-h-[460px] overflow-y-auto">
                {leaves.map((lv) => (
                  <div key={lv.id} className="p-3 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8] text-xs space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-[#17211C]">{lv.faculty_name}</div>
                        <div className="text-[11px] text-[#586962]">
                          {lv.department} • {lv.start_date} {lv.end_date !== lv.start_date ? `→ ${lv.end_date}` : ""}
                        </div>
                      </div>
                      <StatusBadge status={lv.status} />
                    </div>
                    <p className="text-[#455751]">{lv.reason}</p>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-[#586962]">
                        {lv.substitute_proposals_count} proposal(s) • {lv.published_substitutes_count} published
                      </span>
                      {capabilities.can_approve_leave && lv.status === "pending" && (
                        <div className="flex gap-1.5">
                          <Button size="sm" variant="outline" icon={<X className="w-3 h-3" />} onClick={() => handleReviewLeave(lv.id, false)}>
                            Reject
                          </Button>
                          <Button size="sm" icon={<Check className="w-3 h-3" />} onClick={() => handleReviewLeave(lv.id, true)}>
                            Approve
                          </Button>
                        </div>
                      )}
                      {capabilities.can_approve_leave && lv.status === "approved" && (
                        <Button
                          size="sm"
                          variant="outline"
                          icon={<Sparkles className="w-3 h-3" />}
                          onClick={async () => {
                            try {
                              const props = await api.generateSubstitutes(lv.id);
                              pushToast({ type: "success", title: `Scanned Leave #${lv.id}`, description: `${props.length} substitute proposal(s) ready.` });
                              await loadAll();
                            } catch (err: any) {
                              pushToast({ type: "error", title: "Scan failed", description: err.message });
                            }
                          }}
                        >
                          Scan Substitutes
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Syllabus-Aware Substitute Allocation Queue */}
        <div className="xl:col-span-7">
          <Card>
            <CardHeader
              title="Syllabus-Aware Substitute Allocation Proposals"
              subtitle="Prioritized by subject syllabus completion deficit (never penalizes substitute's own progress)"
            />
            {substitutes.length === 0 ? (
              <EmptyState
                icon={<Sparkles className="w-6 h-6 text-[#0F5132]" />}
                title="No Substitute Proposals Pending"
                description="Approve a faculty leave on a scheduled weekday to automatically compute deficit-ranked qualified substitutes."
              />
            ) : (
              <div className="space-y-3">
                {substitutes.map((sub) => (
                  <div key={sub.id} className="p-4 rounded-xl border border-[#DCE4DE] bg-white space-y-2.5 text-xs shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="lime">Urgency {sub.urgency_score}</Badge>
                        {sub.syllabus_deficit_pct > 0 && (
                          <Badge tone="red">{sub.syllabus_deficit_pct}% Syllabus Deficit</Badge>
                        )}
                        <Badge tone="neutral">
                          {sub.date} ({sub.day_name}) • P{sub.period}
                        </Badge>
                        <StatusBadge status={sub.status} />
                      </div>
                      <span className="font-semibold text-[#0F5132]">
                        {sub.course_code} • {sub.batch_code} • {sub.room_code}
                      </span>
                    </div>

                    <div className="text-[#17211C] font-medium">
                      Replacing <span className="font-bold">{sub.original_faculty_name}</span> for{" "}
                      <span className="font-bold">{sub.course_name}</span> (Actual {sub.syllabus_actual_pct}% vs Expected{" "}
                      {sub.syllabus_expected_pct}%)
                    </div>

                    <p className="p-2.5 rounded-lg bg-[#F5F9F6] border border-[#DCE4DE] text-[#3D4F49] leading-relaxed">
                      {sub.explanation}
                    </p>

                    {sub.candidates?.length > 0 && (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-2 flex-1">
                          <UserCheck className="w-4 h-4 text-[#0F5132] shrink-0" />
                          <select
                            disabled={sub.status === "published" || !capabilities.can_approve_leave}
                            value={selectedCandidateBySub[sub.id] || sub.substitute_faculty_id || ""}
                            onChange={(e) =>
                              setSelectedCandidateBySub((prev) => ({ ...prev, [sub.id]: Number(e.target.value) }))
                            }
                            className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-xs w-full sm:w-auto"
                          >
                            {sub.candidates.map((c: any) => (
                              <option key={c.faculty_id} value={c.faculty_id}>
                                {c.faculty_name || c.name} — Score {c.score ?? c.candidate_score} ({c.current_workload ?? c.weekly_hours}/{c.max_workload}h/wk)
                              </option>
                            ))}
                          </select>
                        </div>

                        {capabilities.can_approve_leave && sub.status === "proposed" && (
                          <div className="flex items-center gap-2">
                            <Button size="sm" variant="outline" onClick={() => handleDecideSub(sub.id, "reject")}>
                              Reject
                            </Button>
                            <Button size="sm" icon={<Check className="w-3.5 h-3.5" />} onClick={() => handleDecideSub(sub.id, "approve")}>
                              Approve & Publish
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};
