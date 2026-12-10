import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowRight, CheckCircle2, Circle, Cpu } from "lucide-react";
import { api } from "../api/client";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { ProgressIndicator } from "../components/ui/ProgressIndicator";
import { TableSkeleton } from "../components/ui/Skeleton";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";

export const PlanningPage: React.FC = () => {
  const { workspace, workspaceRevision, bumpRevision } = useWorkspace();
  const [readiness, setReadiness] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [optimizing, setOptimizing] = useState(false);
  const [scopeDept, setScopeDept] = useState("");
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const loadReadiness = async () => {
    setLoading(true);
    try {
      const res = await api.getPlanningReadiness();
      setReadiness(res);
    } catch (err: any) {
      pushToast({ type: "error", title: "Planning readiness check failed", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReadiness();
  }, [workspace, workspaceRevision]);

  const handleRunCalendarAwareSolve = async () => {
    setOptimizing(true);
    try {
      const yearsRes = await api.getCalendarYears();
      const activeYear = yearsRes.years?.find((y: any) => y.is_active) || yearsRes.years?.[0];
      const activeSem = activeYear?.semesters?.find((s: any) => s.is_active) || activeYear?.semesters?.[0];
      const res = await api.generateTimetable({
        label: scopeDept ? `${scopeDept} Scoped Calendar Schedule` : "Calendar-Aware Semester Schedule",
        academic_year_id: activeYear?.id ?? null,
        semester_id: activeSem?.id ?? null,
        scope_department: scopeDept || null,
        activate_if_valid: true,
      });
      bumpRevision();
      await loadReadiness();
      pushToast({
        type: res.validation_passed ? "success" : "error",
        title: `CP-SAT Completed (${res.solver_status})`,
        description: `${res.allocated_count} sessions scheduled in ${res.solve_time_ms} ms.`,
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Optimization blocked", description: err.message });
    } finally {
      setOptimizing(false);
    }
  };

  if (loading && !readiness) {
    return <TableSkeleton rows={6} />;
  }

  const pct = readiness ? Math.round((readiness.ready_steps / Math.max(1, readiness.total_steps)) * 100) : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[{ label: "Operations" }, { label: "Annual Planning Studio" }]}
        title="10-Step Annual Academic Planning Intelligence"
        subtitle="End-to-end readiness pipeline linking Academic Year Calendar, Master Infrastructure, Course Sessions, and Calendar-Aware CP-SAT"
        badge={
          <Badge tone={pct === 100 ? "lime" : "amber"} dot>
            {readiness?.ready_steps ?? 0} / {readiness?.total_steps ?? 10} Steps Ready ({pct}%)
          </Badge>
        }
        actions={
          <div className="flex items-center gap-2">
            <select
              value={scopeDept}
              onChange={(e) => setScopeDept(e.target.value)}
              aria-label="Optional department scope"
              className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] text-xs"
            >
              <option value="">Full Institution Solve</option>
              <option value="CSE">Scope: CSE Only (Freeze Others)</option>
              <option value="AI&DS">Scope: AI&DS Only (Freeze Others)</option>
              <option value="ECE">Scope: ECE Only (Freeze Others)</option>
              <option value="IT">Scope: IT Only (Freeze Others)</option>
              <option value="MECH">Scope: MECH Only (Freeze Others)</option>
            </select>
            <Button size="sm" icon={<Cpu className="w-3.5 h-3.5" />} loading={optimizing} onClick={handleRunCalendarAwareSolve}>
              Run Calendar-Aware CP-SAT
            </Button>
          </div>
        }
      />

      <Card className="p-4 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[#17211C] dark:text-[#F0F5F1]">Institutional Scheduling Readiness</span>
          <span className="tabular-nums font-bold text-[#0F5132] dark:text-[#45B982]">{pct}%</span>
        </div>
        <ProgressIndicator value={pct} />
      </Card>

      {readiness?.missing_curriculum_links?.length > 0 && (
        <Card className="border-[#F6DDA8] bg-[#FEF7E8] p-4">
          <div className="flex items-start gap-2.5 text-xs text-[#8F5B09]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Missing Course-Faculty-Batch Requirements ({readiness.missing_curriculum_links.length})</div>
              <div className="mt-1">
                CAMPUSNEXUS never fabricates missing assignments. Link faculty & batches in Courses before deriving sessions for:{" "}
                {readiness.missing_curriculum_links.map((c: any) => c.course_code).join(", ")}.
              </div>
            </div>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader title="Annual Planning Pipeline" subtitle="Each step verifies genuine SQLite institutional records in the active workspace" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(readiness?.steps || []).map((st: any) => (
            <div
              key={st.step}
              className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs ${
                st.ready
                  ? "border-[#BFE3D2] bg-[#F5FBF8] dark:bg-[#13221B] dark:border-[#285C42]"
                  : "border-[#DCE4DE] bg-white dark:bg-[#17211B] dark:border-[#2A3A30]"
              }`}
            >
              <div className="flex items-start gap-2.5">
                {st.ready ? (
                  <CheckCircle2 className="w-4 h-4 text-[#16865B] shrink-0 mt-0.5" />
                ) : (
                  <Circle className="w-4 h-4 text-[#9AA8A1] shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-bold text-[#17211C] dark:text-[#F0F5F1]">
                    Step {st.step}: {st.title}
                  </div>
                  <div className="text-[11px] text-[#586962] mt-0.5 tabular-nums">
                    Recorded items: {st.count}
                  </div>
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => navigate(st.route)} icon={<ArrowRight className="w-3 h-3" />}>
                Open
              </Button>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};
