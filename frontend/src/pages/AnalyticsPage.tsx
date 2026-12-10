import React, { useEffect, useState } from "react";
import { BarChart3, Lightbulb, TrendingUp } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import { Badge } from "../components/ui/Badge";
import { Card, CardHeader } from "../components/ui/Card";
import { ChartContainer } from "../components/ui/ChartContainer";
import { ErrorState } from "../components/ui/ErrorState";
import { MetricDisplay } from "../components/ui/MetricDisplay";
import { PageHeader } from "../components/ui/PageHeader";
import { DashboardSkeleton } from "../components/ui/Skeleton";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";

export const AnalyticsPage: React.FC = () => {
  const [util, setUtil] = useState<any>(null);
  const [workload, setWorkload] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const { pushToast } = useToast();
  const { workspace, isDemo, workspaceRevision } = useWorkspace();

  const load = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [u, w] = await Promise.all([api.getUtilization(), api.getWorkload()]);
      setUtil(u);
      setWorkload(w);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to load analytics");
      pushToast({ type: "error", title: "Failed to load analytics", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [workspace, workspaceRevision]);

  if (loading) {
    return (
      <div>
        <PageHeader breadcrumbs={[{ label: "Intelligence" }, { label: "Analytics" }]} title="Resource Intelligence & Analytics" subtitle="Calculating database-backed utilization metrics..." />
        <DashboardSkeleton />
      </div>
    );
  }

  if (errorMsg || !util || !workload) {
    return (
      <div>
        <PageHeader breadcrumbs={[{ label: "Intelligence" }, { label: "Analytics" }]} title="Resource Intelligence & Analytics" />
        <ErrorState message={errorMsg || "Unable to compute utilization metrics."} onRetry={load} />
      </div>
    );
  }

  const s = util.summary;
  const topFaculty = [...(workload.faculty || [])]
    .sort((a: any, b: any) => b.assigned_hours - a.assigned_hours)
    .slice(0, 12);
  const sourceDesc = isDemo ? "Demo Workspace (Synthetic SQLite)" : "Real Workspace (RMKCET SQLite)";

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: "Intelligence" }, { label: "Resource Intelligence" }]}
        title="Resource Intelligence & Utilization Analytics"
        subtitle="Observed telemetry derived strictly from active timetable allocations, separated from heuristic projections"
        badge={
          util.has_active_timetable ? (
            <Badge tone="green">Active v{util.active_version_number}</Badge>
          ) : (
            <Badge tone="amber">No Active Timetable</Badge>
          )
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricDisplay
          variant="lime"
          label="Classroom Utilization"
          value={`${s.classroom_utilization_pct}%`}
          detail={`${s.available_classrooms} classrooms online`}
          tone="emerald"
          provenance={isDemo ? "Synthetic" : "Observed"}
        />
        <MetricDisplay
          label="Laboratory Utilization"
          value={`${s.lab_utilization_pct}%`}
          detail={`${s.available_labs} laboratories online`}
          tone="blue"
          provenance={isDemo ? "Synthetic" : "Observed"}
        />
        <MetricDisplay
          label="Seat Efficiency"
          value={`${s.seat_utilization_pct}%`}
          detail="Student headcount vs room seats"
          tone="emerald"
        />
        <MetricDisplay
          label="Unused Room Hours"
          value={s.unused_time_slots}
          detail={`Peak: ${s.peak_slot.day} P${s.peak_slot.period} (${s.peak_slot.count} rooms)`}
          tone="amber"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ChartContainer
          title="Top Faculty Weekly Workload (Hours vs Max Limit)"
          subtitle="Calculated from active timetable allocations"
          timeRange="Weekly Cycle (Mon–Fri)"
          dataSource={sourceDesc}
          isEmpty={topFaculty.length === 0}
          action={<BarChart3 className="w-4 h-4 text-[#0F5132]" />}
        >
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topFaculty}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E4EAE6" />
                <XAxis dataKey="faculty_code" tick={{ fontSize: 10, fill: "#586962" }} />
                <YAxis tick={{ fontSize: 11, fill: "#586962" }} />
                <Tooltip />
                <Bar dataKey="assigned_hours" name="Assigned Hrs" fill="#0F5132" radius={[4, 4, 0, 0]} />
                <Bar dataKey="max_workload" name="Max Limit" fill="#DCE4DE" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartContainer>

        <ChartContainer
          title="Campus Slot Occupancy Heatmap (Rooms Occupied per Period)"
          subtitle="Identifies peak congestion windows and open capacity across Mon–Fri"
          timeRange="40 Weekly Periods (Mon–Fri × P1–P8)"
          dataSource={sourceDesc}
        >
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-center text-xs">
              <thead>
                <tr className="text-[11px] text-[#586962]">
                  <th className="p-2 text-left">Day</th>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((p) => (
                    <th key={p} className="p-2">P{p}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF3F0]">
                {util.heatmap.map((row: any) => (
                  <tr key={row.day}>
                    <td className="p-2 text-left font-semibold text-[#17211C]">{row.day.slice(0, 3)}</td>
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((p) => {
                      const val = row[`P${p}`] || 0;
                      const bg =
                        val === 0
                          ? "bg-[#F8FAF8] text-[#9AA8A1]"
                          : val <= 4
                          ? "bg-[#E9F5EF] text-[#0F5132]"
                          : val <= 8
                          ? "bg-[#BFE3D2] text-[#0F3D2C]"
                          : "bg-[#0F5132] text-white";
                      return (
                        <td key={p} className="p-1">
                          <div className={`py-2 rounded-md font-bold tabular-nums ${bg}`}>{val}</div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartContainer>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader
            title="Actionable Recommendations (Observed Telemetry)"
            subtitle="Generated strictly from calculated database metrics"
            action={<Lightbulb className="w-4 h-4 text-[#C9821E]" />}
          />
          <div className="space-y-3">
            {util.recommendations.map((rec: any, i: number) => (
              <div key={i} className="p-3 rounded-lg bg-[#F8FAF8] border border-[#DCE4DE] text-xs">
                <div className="font-semibold text-[#17211C]">{rec.title}</div>
                <p className="text-[#586962] mt-0.5 leading-relaxed">{rec.detail}</p>
              </div>
            ))}
          </div>
        </Card>

        <Card className="border-[#BFDBFE] bg-[#F8FBFF]">
          <CardHeader
            title="Demand Forecast (Heuristic Projection)"
            subtitle={util.forecast.methodology}
            action={<Badge tone="blue"><TrendingUp className="w-3 h-3 mr-1" /> Projection Only</Badge>}
          />
          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-white border border-[#DCE4DE]">
              <div className="text-[11px] text-[#586962]">Projected Sessions</div>
              <div className="text-lg font-bold text-[#17211C] mt-0.5 tabular-nums">
                {util.forecast.projected_weekly_sessions}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-white border border-[#DCE4DE]">
              <div className="text-[11px] text-[#586962]">Projected Lab Util</div>
              <div className="text-lg font-bold text-[#2563EB] mt-0.5 tabular-nums">
                {util.forecast.projected_lab_utilization_pct}%
              </div>
            </div>
            <div className="p-3 rounded-lg bg-white border border-[#DCE4DE]">
              <div className="text-[11px] text-[#586962]">Projected Room Util</div>
              <div className="text-lg font-bold text-[#0F5132] mt-0.5 tabular-nums">
                {util.forecast.projected_classroom_utilization_pct}%
              </div>
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-[#DBEAFE] space-y-1 text-[11px] text-[#586962]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Window: {util.forecast.forecast_window || "Next Academic Term"}</span>
              <span>
                Confidence:{" "}
                <strong className="text-[#17211C]">
                  {util.forecast.sufficient_history ? util.forecast.confidence : "Omitted (Insufficient History)"}
                </strong>
              </span>
            </div>
            <p className="text-[#B47814] font-medium">
              {util.forecast.warning ||
                "Insufficient multi-semester historical time series to fit statistical confidence intervals; heuristic +10% demand projection shown separately from observed telemetry."}
            </p>
          </div>
        </Card>
      </div>

      {/* 7 Calculated Efficiency KPIs & Historical Snapshots */}
      {util.kpis && (
        <Card>
          <CardHeader
            title="Optimization Telemetry & 7 Calculated Efficiency KPIs"
            subtitle="Computed strictly from live SQLite schedules and persisted OptimizationMetricSnapshot runs (never backfilled)"
            action={
              <Badge tone={util.has_sufficient_snapshot_history ? "green" : "amber"}>
                {util.has_sufficient_snapshot_history
                  ? `${util.snapshot_history?.length || 0} Recorded Snapshots`
                  : "insufficient-history (< 2 runs)"}
              </Badge>
            }
          />
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs mb-5">
            <div className="p-3 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8]">
              <div className="text-[10px] text-[#586962]">1. Unresolved Conflicts</div>
              <div className="text-lg font-extrabold tabular-nums text-[#17211C]">{util.kpis.unresolved_conflicts}</div>
            </div>
            <div className="p-3 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8]">
              <div className="text-[10px] text-[#586962]">2. Room / Lab Util</div>
              <div className="text-sm font-extrabold tabular-nums text-[#0F5132] mt-1">
                {util.kpis.classroom_utilization_pct}% / {util.kpis.lab_utilization_pct}%
              </div>
            </div>
            <div className="p-3 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8]">
              <div className="text-[10px] text-[#586962]">3. Avg Seat Util</div>
              <div className="text-lg font-extrabold tabular-nums text-[#17211C]">{util.kpis.seat_utilization_pct}%</div>
            </div>
            <div className="p-3 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8]">
              <div className="text-[10px] text-[#586962]">4. Solver / Queue ms</div>
              <div className="text-sm font-extrabold tabular-nums text-[#17211C] mt-1">
                {util.kpis.runtime_ms} / {util.kpis.queue_wait_ms} ms
              </div>
            </div>
            <div className="p-3 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8]">
              <div className="text-[10px] text-[#586962]">5. Repair Latency</div>
              <div className="text-sm font-extrabold tabular-nums text-[#17211C] mt-1">
                {util.kpis.disruption_to_activation_ms !== null
                  ? `${util.kpis.disruption_to_activation_ms} ms`
                  : "N/A (0 repairs)"}
              </div>
            </div>
            <div className="p-3 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8]">
              <div className="text-[10px] text-[#586962]">6. Alloc Efficiency</div>
              <div className="text-lg font-extrabold tabular-nums text-[#0F5132]">{util.kpis.allocation_efficiency_pct}%</div>
            </div>
            <div className="p-3 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8]">
              <div className="text-[10px] text-[#586962]">7. Hard / Soft Score</div>
              <div className="text-sm font-extrabold tabular-nums text-[#17211C] mt-1">
                {util.kpis.hard_constraints_satisfied ? "PASS" : "FAIL"} • {util.kpis.soft_objective_score ?? 0}
              </div>
            </div>
          </div>

          {util.kpis.building_utilization?.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs mb-4">
              {util.kpis.building_utilization.map((b: any) => (
                <div key={b.building} className="p-3 rounded-lg border border-[#DCE4DE] flex items-center justify-between">
                  <span className="font-semibold text-[#17211C]">{b.building}</span>
                  <span className="tabular-nums font-bold text-[#0F5132]">
                    {b.utilization_pct}% ({b.used_hours}/{b.available_hours}h)
                  </span>
                </div>
              ))}
            </div>
          )}

          {!util.has_sufficient_snapshot_history ? (
            <div className="p-4 rounded-xl border border-dashed border-[#C7D4CD] bg-[#FAFBF9] text-xs text-[#586962]">
              <strong>Insufficient Snapshot History:</strong> Run at least 2 real optimizations or Studio publishes to view genuine multi-version KPI runtime &amp; seat-efficiency trends.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={util.snapshot_history}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4EAE6" />
                  <XAxis dataKey="trigger_type" tick={{ fontSize: 10, fill: "#586962" }} />
                  <YAxis tick={{ fontSize: 11, fill: "#586962" }} />
                  <Tooltip />
                  <Bar dataKey="seat_utilization_pct" name="Seat Util %" fill="#0F5132" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="allocation_efficiency_pct" name="Alloc Efficiency %" fill="#84CC16" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      )}
    </div>
  );
};
