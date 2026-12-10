import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FlaskConical,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { api } from "../api/client";
import { ArcGauge } from "../components/ui/ArcGauge";
import { Badge, StatusBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { DateRangePicker } from "../components/ui/DateRangePicker";
import { PageHeader } from "../components/ui/PageHeader";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";
import { DisruptionItem, FacultyMember, RescheduleResult, RoomItem } from "../types";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

export const EmergencyReschedulingPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [faculty, setFaculty] = useState<FacultyMember[]>([]);
  const [disruptions, setDisruptions] = useState<DisruptionItem[]>([]);
  const [result, setResult] = useState<RescheduleResult | null>(null);
  const [resilience, setResilience] = useState<any>(null);
  const [wRealloc, setWRealloc] = useState(0.45);
  const [wContinuity, setWContinuity] = useState(0.35);
  const [wUnresolved, setWUnresolved] = useState(0.20);

  const [disruptionType, setDisruptionType] = useState("laboratory_unavailable");
  const [resourceId, setResourceId] = useState<number>(0);
  const [reason, setReason] = useState("Emergency HVAC & power panel maintenance");
  const [severity, setSeverity] = useState("critical");
  const [startDay, setStartDay] = useState(0);
  const [endDay, setEndDay] = useState(4);

  const [submitting, setSubmitting] = useState(false);
  const [reschedulingId, setReschedulingId] = useState<number | null>(null);
  const [reschedJob, setReschedJob] = useState<any>(null);
  const [approving, setApproving] = useState(false);
  const [demoLoading, setDemoLoading] = useState<string | null>(null);

  const { pushToast } = useToast();
  const { workspace, workspaceRevision } = useWorkspace();

  useEffect(() => {
    if (!reschedJob || !["QUEUED", "RUNNING", "VALIDATING"].includes(reschedJob.status)) return;
    const timer = setInterval(async () => {
      try {
        const updated = await api.getJob(reschedJob.job_uuid);
        setReschedJob(updated);
        if (updated.status === "COMPLETED" || updated.status === "FAILED") {
          setReschedulingId(null);
          if (updated.result) {
            setResult(updated.result);
          }
          await loadAll();
          if (updated.status === "COMPLETED") {
            pushToast({
              type: "success",
              title: `Rescheduling Proposed (${updated.result?.proposed_version?.solver_status})`,
              description: `${updated.result?.changed_count ?? 0} session(s) relocated, ${updated.result?.preserved_count ?? 0} preserved.`,
            });
          } else {
            pushToast({
              type: "error",
              title: "Rescheduling Failed — Active Schedule Preserved",
              description: updated.error_message,
            });
          }
        }
      } catch {
        // retry next tick
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [reschedJob]);

  const loadAll = async () => {
    try {
      const [rList, fList, dList, resData] = await Promise.all([
        api.getRooms(),
        api.getFaculty(),
        api.getDisruptions(),
        api.getResilienceScore({ w_realloc: wRealloc, w_continuity: wContinuity, w_unresolved: wUnresolved }).catch(() => null),
      ]);
      setRooms(rList);
      setFaculty(fList);
      setDisruptions(dList);
      if (resData) setResilience(resData);
      const requestedRoomId = Number(searchParams.get("room_id") || 0);
      const matchedReq = requestedRoomId ? rList.find((r: RoomItem) => r.id === requestedRoomId) : null;
      if (matchedReq) {
        setDisruptionType(matchedReq.room_type === "laboratory" ? "laboratory_unavailable" : "classroom_unavailable");
        setResourceId(matchedReq.id);
      } else {
        const cseLab = rList.find((r: RoomItem) => r.room_code === "LAB-CSE01") || rList[0];
        if (cseLab && resourceId === 0) setResourceId(cseLab.id);
      }
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to load disruption data", description: err.message });
    }
  };

  useEffect(() => {
    loadAll();
  }, [workspace, workspaceRevision, wRealloc, wContinuity, wUnresolved]);

  const resourceType = disruptionType === "faculty_leave" ? "faculty" : "room";

  useEffect(() => {
    if (resourceType === "faculty" && faculty.length > 0) {
      setResourceId(faculty[0].id);
    } else if (resourceType === "room" && rooms.length > 0) {
      const preferred =
        disruptionType === "laboratory_unavailable"
          ? rooms.find((r) => r.room_code === "LAB-CSE01") || rooms.find((r) => r.room_type === "laboratory")
          : rooms.find((r) => r.room_type === "classroom");
      if (preferred) setResourceId(preferred.id);
    }
  }, [disruptionType, rooms.length, faculty.length]);

  const handleLogDisruption = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const created = await api.createDisruption({
        disruption_type: disruptionType,
        resource_type: resourceType,
        resource_id: Number(resourceId),
        reason,
        severity,
        start_day: startDay,
        end_day: endDay,
        affected_periods: [1, 2, 3, 4, 5, 6, 7, 8],
      });
      pushToast({
        type: "info",
        title: `Disruption Logged (#${created.id})`,
        description: `${created.affected_sessions_count} active session(s) impacted.`,
      });
      await loadAll();
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to log disruption", description: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunReschedule = async (disruptionId: number) => {
    setReschedulingId(disruptionId);
    try {
      const job = await api.enqueueReschedule({
        disruption_id: disruptionId,
        auto_approve: false,
      });
      setReschedJob(job);
      pushToast({
        type: "info",
        title: `Emergency Reschedule Queued (${job.job_uuid.slice(0, 8)})`,
        description: "Running minimum-disruption CP-SAT solver in Celery worker.",
      });
    } catch (err: any) {
      if (err.status === 503) {
        // Redis unavailable: inform user and fall back cleanly only on explicit retry or show exact message
        pushToast({ type: "error", title: "Redis Broker Unavailable", description: err.message });
      } else {
        pushToast({ type: "error", title: "Rescheduling enqueue failed", description: err.message });
      }
      setReschedulingId(null);
    }
  };

  const handleApproveProposed = async () => {
    if (!result?.proposed_version) return;
    setApproving(true);
    try {
      await api.approveVersion(result.proposed_version.id, result.disruption?.id);
      pushToast({
        type: "success",
        title: `Activated Timetable v${result.proposed_version.version_number}`,
        description: "Disruption resolved and audit history recorded.",
      });
      setResult(null);
      await loadAll();
    } catch (err: any) {
      pushToast({ type: "error", title: "Approval blocked", description: err.message });
    } finally {
      setApproving(false);
    }
  };

  const handleDemoScenario = async (scenario: string) => {
    setDemoLoading(scenario);
    try {
      const res = await api.triggerDemoScenario(scenario);
      if (scenario === "reset") {
        setResult(null);
        pushToast({ type: "success", title: "Campus Reset Complete", description: res.message });
      } else if (scenario === "infeasible_scenario") {
        setResult(res.reschedule_result);
        pushToast({
          type: "error",
          title: "Infeasible Scenario Triggered (Truthful Failure)",
          description: "All GPU labs offline — solver proved INFEASIBLE and preserved active schedule.",
        });
      } else {
        pushToast({
          type: "info",
          title: `Demo Scenario Loaded: ${res.disruption.title}`,
          description: `${res.disruption.affected_sessions_count} session(s) impacted. Click 'Execute OR-Tools Reschedule' to optimize.`,
        });
      }
      await loadAll();
    } catch (err: any) {
      pushToast({ type: "error", title: "Scenario error", description: err.message });
    } finally {
      setDemoLoading(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations • Minimum-Disruption Recovery"
        title="Autonomous Emergency Rescheduling"
        subtitle="Minimum-disruption OR-Tools CP-SAT recovery via Celery with before-and-after verification and safe rollback"
        badge={<Badge tone="amber" dot>Signature PS06 Engine</Badge>}
      />

      {reschedJob && (
        <Card className={reschedJob.status === "FAILED" ? "border-[#F7C5C5] bg-[#FEF6F6]" : "border-[#BFE3D2] bg-[#F5FBF8]"}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-semibold">Async Job {reschedJob.job_uuid.slice(0, 8)} ({reschedJob.status}):</span>{" "}
              <span>{reschedJob.stage}</span>
            </div>
            {reschedJob.error_message && <span className="text-[#991B1B]">{reschedJob.error_message}</span>}
          </div>
        </Card>
      )}

      {/* Demo Scenario Launcher */}
      <Card className="bg-[#102D26] text-white border-[#1D4E42]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-[#8CE6C0]">
              Live Demo Scenarios (Reproducible Synthetic Campus)
            </div>
            <p className="text-xs text-[#C6DBD4] mt-0.5">
              Trigger a realistic campus disruption or test truthful infeasibility protection in one click.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              icon={<FlaskConical className="w-3.5 h-3.5" />}
              loading={demoLoading === "cse_lab_maintenance"}
              onClick={() => handleDemoScenario("cse_lab_maintenance")}
            >
              CSE Lab 01 Maintenance
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={demoLoading === "faculty_leave"}
              onClick={() => handleDemoScenario("faculty_leave")}
            >
              Faculty Leave
            </Button>
            <Button
              size="sm"
              variant="danger"
              icon={<ShieldAlert className="w-3.5 h-3.5" />}
              loading={demoLoading === "infeasible_scenario"}
              onClick={() => handleDemoScenario("infeasible_scenario")}
            >
              Infeasible Lab Shutdown
            </Button>
            <Button
              size="sm"
              variant="outline"
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              loading={demoLoading === "reset"}
              onClick={() => handleDemoScenario("reset")}
            >
              Reset Availability
            </Button>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Create Disruption Form */}
        <Card>
          <CardHeader title="Report Resource Disruption" subtitle="Log room, lab, or faculty unavailability" />
          <form onSubmit={handleLogDisruption} className="space-y-3.5 text-xs">
            <div>
              <label className="block font-medium text-[#0F1E1A] mb-1">Disruption Type</label>
              <select
                value={disruptionType}
                onChange={(e) => setDisruptionType(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF] bg-white"
              >
                <option value="laboratory_unavailable">Laboratory Unavailable</option>
                <option value="classroom_unavailable">Classroom Unavailable</option>
                <option value="faculty_leave">Faculty Emergency Leave</option>
                <option value="equipment_failure">Equipment Failure</option>
                <option value="maintenance">Infrastructure Maintenance</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-[#0F1E1A] mb-1">
                Affected {resourceType === "faculty" ? "Faculty Member" : "Room / Laboratory"}
              </label>
              <select
                value={resourceId}
                onChange={(e) => setResourceId(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF] bg-white"
              >
                {resourceType === "faculty"
                  ? faculty.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.faculty_code} • {f.department})
                      </option>
                    ))
                  : rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.room_code} • {r.room_type})
                      </option>
                    ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-[#17211C] mb-1">Affected Day Range</label>
              <DateRangePicker
                startDay={startDay}
                endDay={endDay}
                onChange={(s, e) => {
                  setStartDay(s);
                  setEndDay(e);
                }}
              />
            </div>

            <div>
              <label className="block font-medium text-[#0F1E1A] mb-1">Severity</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF] bg-white"
              >
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-[#0F1E1A] mb-1">Reason / Incident Notes</label>
              <textarea
                rows={2}
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full p-2.5 rounded-lg border border-[#DCE3DF] text-xs"
              />
            </div>

            <Button type="submit" className="w-full" loading={submitting} icon={<AlertTriangle className="w-3.5 h-3.5" />}>
              Log Disruption & Identify Impact
            </Button>
          </form>
        </Card>

        {/* Active Disruptions Queue */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Disruption Queue & Affected Sessions"
            subtitle="Select an open disruption to run minimum-change OR-Tools rescheduling"
          />
          {disruptions.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#5B6D67]">
              No disruptions logged yet. Use the form on the left or click &ldquo;CSE Lab 01 Maintenance&rdquo; above.
            </div>
          ) : (
            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
              {disruptions.map((d) => (
                <div
                  key={d.id}
                  className="p-4 rounded-xl border border-[#DCE3DF] bg-[#FAFBFB] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[#0F1E1A]">{d.title}</span>
                      <StatusBadge status={d.status} />
                      <StatusBadge status={d.severity} />
                    </div>
                    <p className="text-xs text-[#5B6D67]">{d.reason}</p>
                    <p className="text-xs font-medium text-[#0F1E1A]">
                      Resource: <span className="text-[#167A55]">{d.resource_label}</span> •{" "}
                      Impacted Sessions: <span className="font-bold">{d.affected_sessions_count}</span>
                    </p>
                    {d.affected_sessions?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {d.affected_sessions.map((s) => (
                          <Badge key={s.id} tone="amber">
                            {s.course_code} ({s.batch_code}) • {s.day_name} P{s.period}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="shrink-0 flex items-center gap-2">
                    {d.status !== "resolved" && d.status !== "reverted" && (
                      <Button
                        size="sm"
                        icon={<Play className="w-3.5 h-3.5" />}
                        loading={reschedulingId === d.id}
                        onClick={() => handleRunReschedule(d.id)}
                      >
                        Execute Reschedule
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Before-and-After Comparison Panel */}
      {result && (
        <Card className={result.success ? "border-[#167A55] border-2" : "border-[#D94F4F] border-2"}>
          <CardHeader
            title={
              result.success
                ? `Proposed Recovery Schedule (v${result.proposed_version.version_number}) — Before & After Comparison`
                : `Rescheduling Failed (${result.proposed_version.solver_status}) — Active Timetable Safely Preserved`
            }
            subtitle={
              result.success
                ? `Baseline v${result.baseline_version.version_number} → Proposed v${result.proposed_version.version_number} • ${result.changed_count} relocated, ${result.preserved_count} preserved untouched`
                : "OR-Tools proved no conflict-free recovery exists under current simultaneous outages."
            }
            action={
              result.success ? (
                <Button
                  icon={<CheckCircle2 className="w-4 h-4" />}
                  loading={approving}
                  onClick={handleApproveProposed}
                >
                  Approve & Activate v{result.proposed_version.version_number}
                </Button>
              ) : (
                <StatusBadge status={result.proposed_version.solver_status} />
              )
            }
          />

          {result.success ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-lg bg-[#E8F5EF] border border-[#BFE3D2]">
                  <div className="text-[11px] text-[#5B6D67]">Solver Status</div>
                  <div className="text-sm font-bold text-[#167A55] mt-0.5">
                    {result.proposed_version.solver_status}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#F5F7F6] border border-[#DCE3DF]">
                  <div className="text-[11px] text-[#5B6D67]">Hard Violations</div>
                  <div className="text-sm font-bold text-[#0F1E1A] mt-0.5 flex items-center gap-1">
                    <ShieldCheck className="w-4 h-4 text-[#167A55]" />
                    {result.proposed_version.hard_violations} (Validated)
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#FEF7E8] border border-[#F6DDA8]">
                  <div className="text-[11px] text-[#5B6D67]">Changed Assignments</div>
                  <div className="text-sm font-bold text-[#B47814] mt-0.5 tabular-nums">
                    {result.changed_count} session(s)
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE]">
                  <div className="text-[11px] text-[#5B6D67]">Preserved Unaffected</div>
                  <div className="text-sm font-bold text-[#2563EB] mt-0.5 tabular-nums">
                    {result.preserved_count} session(s)
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto border border-[#DCE3DF] rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F5F7F6] border-b border-[#DCE3DF] text-[11px] uppercase text-[#5B6D67]">
                      <th className="p-3">Course & Batch</th>
                      <th className="p-3">Faculty</th>
                      <th className="p-3">Before (Disrupted)</th>
                      <th className="p-3 text-center">Shift</th>
                      <th className="p-3">After (Proposed Alternative)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFF3F1]">
                    {result.after_changed.map((ch) => (
                      <tr key={ch.id} className="hover:bg-[#F9FBFA]">
                        <td className="p-3">
                          <div className="font-semibold text-[#0F1E1A]">
                            {ch.course_code} — {ch.course_name}
                          </div>
                          <div className="text-[11px] text-[#5B6D67]">Batch {ch.batch_code}</div>
                        </td>
                        <td className="p-3">{ch.faculty_name}</td>
                        <td className="p-3">
                          <Badge tone="red">
                            {ch.previous_room_name} • {ch.previous_day_name} P{ch.previous_period}
                          </Badge>
                        </td>
                        <td className="p-3 text-center">
                          <ArrowRight className="w-4 h-4 text-[#167A55] mx-auto" />
                        </td>
                        <td className="p-3">
                          <Badge tone="green">
                            {ch.room_name} • {ch.day_name} P{ch.period}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-[#FEF0F0] border border-[#F7C5C5] space-y-2 text-xs text-[#7F1D1D]">
              <div className="font-semibold text-sm">
                Truthful Infeasibility Report — Active Timetable v{result.baseline_version.version_number} Unchanged
              </div>
              <p>{result.proposed_version.explanation?.summary}</p>
              <ul className="list-disc pl-5 space-y-1">
                {(result.proposed_version.explanation?.infeasibility_reasons || []).map(
                  (reasonText: string, idx: number) => (
                    <li key={idx}>{reasonText}</li>
                  )
                )}
              </ul>
              {(result.proposed_version.explanation as any)?.corrective_actions?.length > 0 && (
                <div className="pt-2 border-t border-[#F7C5C5] space-y-1">
                  <div className="font-semibold">Corrective Action Recommendations:</div>
                  {(result.proposed_version.explanation as any).corrective_actions.map((ca: any, idx: number) => (
                    <div key={idx} className="bg-white/75 rounded px-2.5 py-1">
                      <span className="font-semibold">{ca.title}:</span> {ca.action}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {/* Campus Resilience Score Studio */}
      {resilience?.has_versions && resilience.focused && (
        <Card>
          <CardHeader
            title="Campus Resilience Score Studio & Scenario Comparison"
            subtitle={resilience.formula}
            action={<Badge tone="lime">Score: {resilience.focused.resilience_score} / 100</Badge>}
          />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
            <div className="lg:col-span-3 rounded-2xl bg-[#F8FAF8] border border-[#DCE4DE] p-3">
              <ArcGauge
                value={resilience.focused.resilience_score}
                label={`v${resilience.focused.version_number} Resilience`}
                badgeText={
                  resilience.focused.unresolved_sessions_count === 0
                    ? "0 Unresolved"
                    : `${resilience.focused.unresolved_sessions_count} Unresolved`
                }
                sublabel={`${resilience.focused.recovery_time_ms} ms recovery`}
              />
            </div>

            <div className="lg:col-span-4 space-y-2.5 text-xs">
              <div className="font-semibold text-[#17211C]">Configurable Scoring Weights</div>
              <label className="block">
                <span className="text-[#586962]">Reallocation Rate ({Math.round(wRealloc * 100)}%)</span>
                <input
                  type="range"
                  min={0.1}
                  max={0.8}
                  step={0.05}
                  value={wRealloc}
                  onChange={(e) => setWRealloc(Number(e.target.value))}
                  className="w-full accent-[#0F5132]"
                />
              </label>
              <label className="block">
                <span className="text-[#586962]">Schedule Continuity ({Math.round(wContinuity * 100)}%)</span>
                <input
                  type="range"
                  min={0.1}
                  max={0.8}
                  step={0.05}
                  value={wContinuity}
                  onChange={(e) => setWContinuity(Number(e.target.value))}
                  className="w-full accent-[#16865B]"
                />
              </label>
              <label className="block">
                <span className="text-[#586962]">Zero-Conflict Integrity ({Math.round(wUnresolved * 100)}%)</span>
                <input
                  type="range"
                  min={0.1}
                  max={0.8}
                  step={0.05}
                  value={wUnresolved}
                  onChange={(e) => setWUnresolved(Number(e.target.value))}
                  className="w-full accent-[#0F5132]"
                />
              </label>
            </div>

            <div className="lg:col-span-5 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F8FAF8] text-[#586962] border-y border-[#DCE4DE]">
                  <tr>
                    <th className="py-2 px-2">Version</th>
                    <th className="py-2 px-2">Alloc%</th>
                    <th className="py-2 px-2">Preserved%</th>
                    <th className="py-2 px-2">Unresolved</th>
                    <th className="py-2 px-2">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFF3F0]">
                  {(resilience.comparisons || []).map((c: any) => (
                    <tr key={c.version_id} className={c.is_active ? "bg-[#E9F5EF]/50 font-semibold" : ""}>
                      <td className="py-2 px-2">
                        v{c.version_number} {c.is_active ? "(Active)" : ""}
                      </td>
                      <td className="py-2 px-2 tabular-nums">{c.reallocation_rate_pct}%</td>
                      <td className="py-2 px-2 tabular-nums">{c.preserved_continuity_pct}%</td>
                      <td className="py-2 px-2 tabular-nums">{c.unresolved_sessions_count}</td>
                      <td className="py-2 px-2 font-bold text-[#0F5132] tabular-nums">{c.resilience_score}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
};
