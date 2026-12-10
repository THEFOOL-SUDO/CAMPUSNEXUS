import React, { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Cpu, GitCompare, History, RotateCcw, Sliders } from "lucide-react";
import { api } from "../api/client";
import { Badge, StatusBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { ConfirmDialog } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { Sheet } from "../components/ui/Sheet";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";
import { SolverWeights, TimetableVersion } from "../types";

const DEFAULT_WEIGHTS: SolverWeights = {
  faculty_idle_gap: 10,
  workload_balance: 8,
  consecutive_sessions: 12,
  room_changes: 6,
  capacity_fit: 4,
  week_distribution: 7,
  disruption_change_penalty: 100,
};

export const SchedulerPage: React.FC = () => {
  const [label, setLabel] = useState("Optimized Campus Timetable");
  const [timeoutSec, setTimeoutSec] = useState(15);
  const [blockedPeriods, setBlockedPeriods] = useState<number[]>([]);
  const [weights, setWeights] = useState<SolverWeights>(DEFAULT_WEIGHTS);
  const [versions, setVersions] = useState<TimetableVersion[]>([]);
  const [lastResult, setLastResult] = useState<TimetableVersion | null>(null);
  const [running, setRunning] = useState(false);
  const [activeJob, setActiveJob] = useState<any>(null);
  const [brokerDown, setBrokerDown] = useState(false);
  const [rollbackTarget, setRollbackTarget] = useState<TimetableVersion | null>(null);
  const [rollingBack, setRollingBack] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareLeftId, setCompareLeftId] = useState<number>(0);
  const [compareRightId, setCompareRightId] = useState<number>(0);
  const [compareDiff, setCompareDiff] = useState<any>(null);
  const [comparing, setComparing] = useState(false);
  const { pushToast } = useToast();
  const { workspace, workspaceRevision } = useWorkspace();

  const loadVersions = async () => {
    try {
      const [vers, settings] = await Promise.all([api.getVersions(), api.getSettings()]);
      setVersions(vers);
      if (settings.weights) setWeights(settings.weights);
      if (vers.length > 0 && !lastResult) {
        setLastResult(vers[0]);
      }
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to load versions", description: err.message });
    }
  };

  useEffect(() => {
    loadVersions();
  }, [workspace, workspaceRevision]);

  useEffect(() => {
    if (!activeJob || !["QUEUED", "RUNNING", "VALIDATING"].includes(activeJob.status)) return;
    const timer = setInterval(async () => {
      try {
        const updated = await api.getJob(activeJob.job_uuid);
        setActiveJob(updated);
        if (updated.status === "COMPLETED") {
          setRunning(false);
          await loadVersions();
          const vId = updated.result?.version_id;
          if (vId) {
            const vDetail = await api.getVersionDetail(vId);
            setLastResult(vDetail);
          }
          pushToast({
            type: "success",
            title: `Version v${updated.result?.version_number} Validated (${updated.result?.solver_status})`,
            description: `${updated.result?.allocated_count} sessions scheduled in ${updated.result?.solve_time_ms} ms.`,
          });
        } else if (updated.status === "FAILED" || updated.status === "CANCELLED") {
          setRunning(false);
          await loadVersions();
          pushToast({
            type: "error",
            title: `Job ${updated.status}`,
            description: updated.error_message || "Active timetable preserved safely.",
          });
        }
      } catch {
        // retry next tick
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [activeJob]);

  const handleGenerate = async () => {
    setRunning(true);
    setBrokerDown(false);
    try {
      const job = await api.enqueueGenerateTimetable({
        label: label.trim() || "Optimized Campus Timetable",
        timeout_seconds: timeoutSec,
        activate_if_valid: true,
        blocked_periods: blockedPeriods,
        weights,
      });
      setActiveJob(job);
      pushToast({
        type: "info",
        title: `Optimization Job Queued (${job.job_uuid.slice(0, 8)})`,
        description: "Dispatched to Redis + Celery worker.",
      });
    } catch (err: any) {
      setRunning(false);
      if (err.status === 503) setBrokerDown(true);
      pushToast({ type: "error", title: "Unable to queue job", description: err.message });
    }
  };

  const handleSyncFallback = async () => {
    setRunning(true);
    try {
      const res = await api.generateTimetable({
        label: label.trim() || "Optimized Campus Timetable",
        timeout_seconds: timeoutSec,
        activate_if_valid: true,
        weights,
      });
      setLastResult(res);
      await loadVersions();
      if (res.validation_passed) {
        pushToast({
          type: "success",
          title: `Version v${res.version_number} Activated (${res.solver_status})`,
          description: `${res.allocated_count} sessions scheduled in ${res.solve_time_ms} ms.`,
        });
      } else {
        pushToast({
          type: "error",
          title: `Optimization ${res.solver_status}`,
          description: "Schedule did not pass validation; previous active timetable preserved.",
        });
      }
    } catch (err: any) {
      pushToast({ type: "error", title: "Solver error", description: err.message });
    } finally {
      setRunning(false);
    }
  };

  const handleActivate = async (v: TimetableVersion) => {
    try {
      await api.approveVersion(v.id);
      pushToast({ type: "success", title: `Activated Timetable v${v.version_number}` });
      await loadVersions();
    } catch (err: any) {
      pushToast({ type: "error", title: "Activation blocked", description: err.message });
    }
  };

  const openComparator = () => {
    const valid = versions.filter((v) => v.validation_passed);
    if (valid.length >= 2) {
      setCompareLeftId(valid[1].id);
      setCompareRightId(valid[0].id);
    } else if (valid.length === 1) {
      setCompareLeftId(valid[0].id);
      setCompareRightId(valid[0].id);
    }
    setCompareDiff(null);
    setCompareOpen(true);
  };

  const runComparison = async () => {
    if (!compareLeftId || !compareRightId) return;
    setComparing(true);
    try {
      const [vA, vB] = await Promise.all([
        api.getVersionDetail(compareLeftId),
        api.getVersionDetail(compareRightId),
      ]);
      const mapA = new Map((vA.allocations || []).map((a: any) => [a.session_id, a]));
      const mapB = new Map((vB.allocations || []).map((a: any) => [a.session_id, a]));
      const moved: any[] = [];
      let unchanged = 0;
      let added = 0;
      let removed = 0;

      for (const [sid, bAlloc] of mapB.entries() as any) {
        const aAlloc: any = mapA.get(sid);
        if (!aAlloc) {
          added += 1;
        } else if (
          aAlloc.room_id !== bAlloc.room_id ||
          aAlloc.day !== bAlloc.day ||
          aAlloc.period !== bAlloc.period
        ) {
          moved.push({
            course: `${bAlloc.course_code} — ${bAlloc.course_name}`,
            batch: bAlloc.batch_code,
            from: `${aAlloc.room_name} (${aAlloc.day_name} P${aAlloc.period})`,
            to: `${bAlloc.room_name} (${bAlloc.day_name} P${bAlloc.period})`,
          });
        } else {
          unchanged += 1;
        }
      }
      for (const sid of mapA.keys()) {
        if (!mapB.has(sid)) removed += 1;
      }

      const seatPct = (allocs: any[]) => {
        const sSum = allocs.reduce((acc, a) => acc + (a.batch_strength || 0), 0);
        const cSum = allocs.reduce((acc, a) => acc + (a.room_capacity || 0), 0);
        return cSum > 0 ? Math.round((sSum / cSum) * 1000) / 10 : 0;
      };
      const seatA = seatPct(vA.allocations || []);
      const seatB = seatPct(vB.allocations || []);

      setCompareDiff({
        vA,
        vB,
        unchanged,
        added,
        removed,
        moved,
        seatA,
        seatB,
        seatDelta: Math.round((seatB - seatA) * 10) / 10,
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Comparison failed", description: err.message });
    } finally {
      setComparing(false);
    }
  };

  const handleConfirmRollback = async () => {
    if (!rollbackTarget) return;
    setRollingBack(true);
    try {
      await api.rollbackVersion(
        rollbackTarget.id,
        `Administrator rollback to v${rollbackTarget.version_number}`
      );
      pushToast({
        type: "success",
        title: `Rolled Back to v${rollbackTarget.version_number}`,
      });
      setRollbackTarget(null);
      await loadVersions();
    } catch (err: any) {
      pushToast({ type: "error", title: "Rollback failed", description: err.message });
    } finally {
      setRollingBack(false);
    }
  };

  const weightFields: { key: keyof SolverWeights; label: string; desc: string }[] = [
    { key: "faculty_idle_gap", label: "Faculty Idle Gaps", desc: "Penalize empty periods between classes" },
    { key: "consecutive_sessions", label: "Consecutive Load (>2)", desc: "Avoid >2 back-to-back sessions" },
    { key: "week_distribution", label: "Weekly Distribution", desc: "Spread course hours across Mon–Fri" },
    { key: "capacity_fit", label: "Capacity Alignment", desc: "Prefer tight room-to-batch sizing" },
    { key: "workload_balance", label: "Workload Balance", desc: "Balance faculty teaching hours" },
    { key: "room_changes", label: "Room Continuity", desc: "Minimize room switching per course" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations • OR-Tools CP-SAT + Celery"
        title="OR-Tools CP-SAT Optimization Studio"
        subtitle="Configure soft objective weights, dispatch asynchronous solver jobs via Redis + Celery, and manage validated versions"
        actions={
          <div className="flex items-center gap-2">
            {brokerDown && (
              <Button variant="outline" size="sm" loading={running} onClick={handleSyncFallback}>
                Run Sync Fallback
              </Button>
            )}
            <Button icon={<Cpu className="w-4 h-4" />} loading={running} onClick={handleGenerate}>
              Generate Optimized Timetable
            </Button>
          </div>
        }
      />

      {activeJob && (
        <Card className={activeJob.status === "FAILED" ? "border-[#F7C5C5] bg-[#FEF6F6]" : "border-[#BFE3D2] bg-[#F5FBF8]"}>
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <StatusBadge status={activeJob.status === "COMPLETED" ? "ACTIVE" : activeJob.status === "VALIDATING" ? "PROPOSED" : activeJob.status} />
              <span className="font-semibold text-[#0F1E1A]">
                Job {activeJob.job_uuid.slice(0, 8)} ({activeJob.status}):
              </span>
              <span className="text-[#3D4F49]">{activeJob.stage}</span>
            </div>
            {activeJob.error_message && (
              <span className="text-[#991B1B] font-medium">{activeJob.error_message}</span>
            )}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Solver Configuration */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Optimization Parameters & Soft Weights"
            subtitle="Hard constraints (zero faculty/room/batch collisions, capacity, labs, equipment, availability) are strictly enforced"
            action={<Sliders className="w-4 h-4 text-[#167A55]" />}
          />

          <div className="mb-4 p-3 rounded-xl bg-[#F8FAF8] border border-[#DCE4DE] text-xs">
            <div className="font-semibold text-[#17211C] mb-1.5">
              Optional Blocked / Lunch Window Periods (P1–P8)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((p) => {
                const blocked = blockedPeriods.includes(p);
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() =>
                      setBlockedPeriods((prev) =>
                        prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p].sort((a, b) => a - b)
                      )
                    }
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                      blocked
                        ? "bg-[#C93B3B] text-white border-[#C93B3B]"
                        : "bg-white text-[#42524B] border-[#DCE4DE] hover:bg-[#EFF3F0]"
                    }`}
                  >
                    P{p} {blocked ? "(Lunch/Blocked)" : ""}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
            <div>
              <label className="block text-xs font-medium text-[#0F1E1A] mb-1">Version Label</label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF] text-sm focus:outline-none focus:border-[#167A55]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F1E1A] mb-1">
                Solver Timeout ({timeoutSec}s)
              </label>
              <input
                type="range"
                min={2}
                max={30}
                value={timeoutSec}
                onChange={(e) => setTimeoutSec(Number(e.target.value))}
                className="w-full accent-[#167A55] mt-2"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#E9F5EF] border border-[#BFE3D2] mb-5 text-xs">
            <div className="font-semibold text-[#0F5132] mb-1.5">
              Immutable Hard Constraints (Never Overridden by Soft Preferences)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[11px] text-[#17211C]">
              <span>• Zero Faculty / Room / Batch Overlap</span>
              <span>• Room Capacity ≥ Batch Strength</span>
              <span>• Lab Type & Equipment Matching</span>
              <span>• Faculty & Room Availability Windows</span>
              <span>• Mandatory Weekly Session Counts</span>
              <span>• Independent Post-Solve Validator</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {weightFields.map((wf) => (
              <div key={wf.key} className="p-3 rounded-lg bg-[#F5F7F6] border border-[#E3EAE6]">
                <div className="flex items-center justify-between text-xs font-semibold text-[#0F1E1A]">
                  <span>{wf.label}</span>
                  <span className="tabular-nums text-[#167A55]">{weights[wf.key]}</span>
                </div>
                <p className="text-[11px] text-[#5B6D67] mt-0.5">{wf.desc}</p>
                <input
                  type="range"
                  min={0}
                  max={30}
                  value={weights[wf.key]}
                  onChange={(e) =>
                    setWeights((prev) => ({ ...prev, [wf.key]: Number(e.target.value) }))
                  }
                  className="w-full accent-[#167A55] mt-2"
                />
              </div>
            ))}
          </div>
        </Card>

        {/* Latest Run Telemetry */}
        <Card>
          <CardHeader title="Latest Optimization Result" subtitle="Truthful solver & validator output" />
          {!lastResult ? (
            <div className="py-10 text-center text-xs text-[#5B6D67]">
              No solver runs executed yet. Click Generate Optimized Timetable to run CP-SAT.
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#5B6D67]">Version</span>
                <span className="font-bold text-[#0F1E1A]">v{lastResult.version_number}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#5B6D67]">Solver Status</span>
                <StatusBadge status={lastResult.solver_status} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#5B6D67]">Independent Validation</span>
                <StatusBadge status={lastResult.validation_passed ? "PASSED" : "FAILED"} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#5B6D67]">Allocated / Unallocated</span>
                <span className="font-semibold tabular-nums">
                  {lastResult.allocated_count} / {lastResult.unallocated_count}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#5B6D67]">Hard Violations</span>
                <span className="font-semibold tabular-nums">{lastResult.hard_violations}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#5B6D67]">Objective Penalty</span>
                <span className="font-semibold tabular-nums">
                  {lastResult.objective_score !== null ? lastResult.objective_score.toFixed(0) : "N/A"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#5B6D67]">Solve Duration</span>
                <span className="font-semibold tabular-nums">{lastResult.solve_time_ms} ms</span>
              </div>
              <div className="p-3 rounded-lg bg-[#F5F7F6] border border-[#DCE3DF] text-[11px] text-[#3D4F49] leading-relaxed">
                {lastResult.explanation?.summary || "No summary available."}
              </div>
              {lastResult.explanation?.infeasibility_reasons?.length > 0 && (
                <div className="p-3 rounded-lg bg-[#FEF0F0] border border-[#F7C5C5] text-[11px] text-[#991B1B] space-y-2">
                  <div className="font-semibold">Infeasibility Diagnostics:</div>
                  {lastResult.explanation.infeasibility_reasons.map((r: string, i: number) => (
                    <div key={i}>• {r}</div>
                  ))}
                  {lastResult.explanation?.corrective_actions?.length > 0 && (
                    <div className="pt-2 border-t border-[#F7C5C5] space-y-1">
                      <div className="font-semibold text-[#7F1D1D]">Suggested Corrective Actions:</div>
                      {lastResult.explanation.corrective_actions.map((ca: any, idx: number) => (
                        <div key={idx} className="bg-white/70 rounded px-2 py-1">
                          <span className="font-semibold">{ca.title}:</span> {ca.action}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* Version History Table */}
      <Card padding={false}>
        <div className="px-5 py-4 border-b border-[#DCE3DF] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#167A55]" />
            <h3 className="text-sm font-semibold text-[#0F1E1A]">Timetable Version History & Rollback</h3>
          </div>
          <div className="flex items-center gap-2.5">
            {versions.filter((v) => v.validation_passed).length >= 1 && (
              <Button size="sm" variant="outline" icon={<GitCompare className="w-3.5 h-3.5" />} onClick={openComparator}>
                Compare Versions
              </Button>
            )}
            <span className="text-xs text-[#5B6D67]">{versions.length} version(s)</span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F5F7F6] border-b border-[#DCE3DF] text-[11px] uppercase text-[#5B6D67]">
                <th className="p-3">Version</th>
                <th className="p-3">Label</th>
                <th className="p-3">Solver Status</th>
                <th className="p-3">Validation</th>
                <th className="p-3">Allocated</th>
                <th className="p-3">Solve Time</th>
                <th className="p-3">State</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF3F1]">
              {versions.map((v) => (
                <tr key={v.id} className="hover:bg-[#F9FBFA]">
                  <td className="p-3 font-bold tabular-nums">v{v.version_number}</td>
                  <td className="p-3 font-medium text-[#0F1E1A]">{v.label}</td>
                  <td className="p-3"><StatusBadge status={v.solver_status} /></td>
                  <td className="p-3">
                    {v.validation_passed ? (
                      <Badge tone="green">0 Violations</Badge>
                    ) : (
                      <Badge tone="red">{v.hard_violations} Error(s)</Badge>
                    )}
                  </td>
                  <td className="p-3 tabular-nums">{v.allocated_count}</td>
                  <td className="p-3 tabular-nums">{v.solve_time_ms} ms</td>
                  <td className="p-3">
                    {v.is_active ? <Badge tone="emerald" dot>ACTIVE</Badge> : <StatusBadge status={v.status} />}
                  </td>
                  <td className="p-3 text-right space-x-2">
                    {!v.is_active && v.validation_passed && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                          onClick={() => handleActivate(v)}
                        >
                          Activate
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<RotateCcw className="w-3.5 h-3.5" />}
                          onClick={() => setRollbackTarget(v)}
                        >
                          Rollback
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {versions.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-[#5B6D67]">
                    No timetable versions generated yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(rollbackTarget)}
        onClose={() => setRollbackTarget(null)}
        onConfirm={handleConfirmRollback}
        title={`Rollback to Timetable v${rollbackTarget?.version_number}?`}
        description="This will restore the selected validated timetable version as the active campus schedule and archive the current version in audit history."
        confirmLabel="Confirm Rollback"
        tone="primary"
        loading={rollingBack}
      />

      {/* Version Diff & Impact Comparator Slide-Over Sheet */}
      <Sheet
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        title="Version Diff & Impact Comparator"
        subtitle="Compare two validated timetable versions side-by-side"
        widthClass="max-w-2xl"
      >
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block font-medium mb-1">Baseline Version (A)</label>
              <select
                value={compareLeftId}
                onChange={(e) => setCompareLeftId(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE] bg-white"
              >
                {versions.filter((v) => v.validation_passed).map((v) => (
                  <option key={v.id} value={v.id}>
                    v{v.version_number} — {v.label} ({v.solver_status})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Target Version (B)</label>
              <select
                value={compareRightId}
                onChange={(e) => setCompareRightId(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE] bg-white"
              >
                {versions.filter((v) => v.validation_passed).map((v) => (
                  <option key={v.id} value={v.id}>
                    v{v.version_number} — {v.label} ({v.solver_status})
                  </option>
                ))}
              </select>
            </div>
            <Button loading={comparing} icon={<GitCompare className="w-3.5 h-3.5" />} onClick={runComparison}>
              Compute Version Diff
            </Button>
          </div>

          {compareDiff && (
            <div className="space-y-3 pt-2 border-t border-[#EFF3F0]">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-2.5 rounded-lg bg-[#E9F5EF] border border-[#BFE3D2]">
                  <div className="text-[10px] text-[#586962]">Preserved</div>
                  <div className="font-bold text-sm text-[#0F5132] tabular-nums">{compareDiff.unchanged}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#FEF7E8] border border-[#F6DDA8]">
                  <div className="text-[10px] text-[#586962]">Moved / Reassigned</div>
                  <div className="font-bold text-sm text-[#B47814] tabular-nums">{compareDiff.moved.length}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE]">
                  <div className="text-[10px] text-[#586962]">Added / Removed</div>
                  <div className="font-bold text-sm text-[#2563EB] tabular-nums">+{compareDiff.added} / -{compareDiff.removed}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#F8FAF8] border border-[#DCE4DE]">
                  <div className="text-[10px] text-[#586962]">Seat Efficiency Delta</div>
                  <div className="font-bold text-sm tabular-nums">
                    {compareDiff.seatA}% → {compareDiff.seatB}% ({compareDiff.seatDelta >= 0 ? "+" : ""}{compareDiff.seatDelta}%)
                  </div>
                </div>
              </div>

              {compareDiff.moved.length === 0 ? (
                <div className="p-4 rounded-lg bg-[#F8FAF8] text-center text-[#586962]">
                  Zero session-level differences between v{compareDiff.vA.version_number} and v{compareDiff.vB.version_number}.
                </div>
              ) : (
                <div className="max-h-80 overflow-y-auto border border-[#DCE4DE] rounded-lg divide-y divide-[#EFF3F0]">
                  {compareDiff.moved.map((m: any, i: number) => (
                    <div key={i} className="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#17211C]">{m.course}</div>
                        <div className="text-[11px] text-[#586962]">Batch {m.batch}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                        <Badge tone="red">{m.from}</Badge>
                        <ArrowRight className="w-3.5 h-3.5 text-[#0F5132]" />
                        <Badge tone="green">{m.to}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Sheet>
    </div>
  );
};
