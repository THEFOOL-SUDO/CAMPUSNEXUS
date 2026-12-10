import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Cpu,
  Database,
  FileSpreadsheet,
  FlaskConical,
  Map,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { api } from "../api/client";
import { ArcGauge } from "../components/ui/ArcGauge";
import { Badge, StatusBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { ChartContainer } from "../components/ui/ChartContainer";
import { ErrorState } from "../components/ui/ErrorState";
import { HatchedBarChart } from "../components/ui/HatchedBarChart";
import { MetricDisplay } from "../components/ui/MetricDisplay";
import { SpotlightCard } from "../components/ui/MotionExtras";
import { StaggerGrid, StaggerItem } from "../components/ui/MotionPrimitives";
import { PageHeader } from "../components/ui/PageHeader";
import { DashboardSkeleton } from "../components/ui/Skeleton";
import { SegmentedControl } from "../components/ui/Tabs";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";

export const DashboardPage: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [chartTab, setChartTab] = useState<"daily" | "dept">("dept");

  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { workspace, setWorkspace, isDemo, workspaceRevision, bumpRevision, tier, actor, capabilities } = useWorkspace();
  const [roleExtras, setRoleExtras] = useState<{
    syllabi: any[];
    leaves: any[];
    substitutes: any[];
    reports: any[];
    todaySchedule: any | null;
    syncStatus: any | null;
  }>({ syllabi: [], leaves: [], substitutes: [], reports: [], todaySchedule: null, syncStatus: null });

  const load = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const [res, sylRes, lvRes, subRes, repRes, effRes, syncRes] = await Promise.all([
        api.dashboard(),
        tier !== "STUDENT" ? api.listSyllabi().catch(() => []) : Promise.resolve([]),
        tier !== "STUDENT" ? api.listLeaves().catch(() => []) : Promise.resolve([]),
        tier === "HOD" || tier === "ADMIN" ? api.listSubstitutes().catch(() => []) : Promise.resolve([]),
        api.listStudentReports().catch(() => []),
        api.getEffectiveSchedule({ date: todayIso, department: actor.department || undefined }).catch(() => null),
        tier === "HOD" || tier === "ADMIN" ? api.getSyncStatus().catch(() => null) : Promise.resolve(null),
      ]);
      setData(res);
      setRoleExtras({
        syllabi: sylRes || [],
        leaves: lvRes || [],
        substitutes: subRes || [],
        reports: repRes || [],
        todaySchedule: effRes,
        syncStatus: syncRes,
      });
    } catch (err: any) {
      setErrorMsg(err.message || "Unable to fetch dashboard telemetry.");
      pushToast({ type: "error", title: "Failed to load dashboard", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [workspace, workspaceRevision]);

  const handleQuickGenerate = async () => {
    setGenerating(true);
    try {
      const v = await api.generateTimetable({
        label: "Campus Master Schedule (OR-Tools)",
        activate_if_valid: true,
      });
      if (v.validation_passed) {
        pushToast({
          type: "success",
          title: `Timetable v${v.version_number} Generated (${v.solver_status})`,
          description: `${v.allocated_count} sessions scheduled in ${v.solve_time_ms} ms with 0 conflicts.`,
        });
      } else {
        pushToast({
          type: "error",
          title: `Solver returned ${v.solver_status}`,
          description: "Active timetable was preserved safely.",
        });
      }
      await load();
    } catch (err: any) {
      pushToast({ type: "error", title: "Generation failed", description: err.message });
    } finally {
      setGenerating(false);
    }
  };

  const handleDemoReset = async () => {
    setResettingDemo(true);
    try {
      await api.resetDemoWorkspace();
      pushToast({
        type: "success",
        title: "Demo Workspace Reset",
        description: "Demo availability & disruptions restored. Real Institution Workspace untouched.",
      });
      bumpRevision();
    } catch (err: any) {
      pushToast({ type: "error", title: "Reset failed", description: err.message });
    } finally {
      setResettingDemo(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-5">
        <PageHeader
          breadcrumbs={[{ label: "Overview" }, { label: "Dashboard" }]}
          title="Campus Operations Dashboard"
          subtitle="Loading live workspace telemetry..."
        />
        <DashboardSkeleton />
      </div>
    );
  }

  if (errorMsg || !data) {
    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-5">
        <PageHeader
          breadcrumbs={[{ label: "Overview" }, { label: "Dashboard" }]}
          title="Campus Operations Dashboard"
          subtitle="Campus resource and scheduling overview"
        />
        <ErrorState message={errorMsg || "No dashboard payload returned."} onRetry={load} />
      </div>
    );
  }

  const m = data.metrics;
  const active = data.active_timetable;
  const sourceLabel = isDemo ? "Demo Workspace (Synthetic SQLite)" : "Real Workspace (RMKCET SQLite)";

  // Dedicated Student Portal Dashboard (clean, read-only, zero Admin clutter)
  if (tier === "STUDENT") {
    const todaySessions = roleExtras.todaySchedule?.scheduled_sessions || [];
    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
        <PageHeader
          breadcrumbs={[{ label: "Student Portal" }, { label: "Overview" }]}
          title={`Welcome, ${actor.full_name}`}
          subtitle={`${actor.department || "Academic"} Batch Schedule • ${actor.roll_number ? `Roll ${actor.roll_number}` : "Read-Only Student Access"}`}
          actions={
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => navigate("/timetable")}>
                Full Timetable
              </Button>
              <Button size="sm" onClick={() => navigate("/reports-center")}>
                Report Class / Schedule Issue
              </Button>
            </div>
          }
        />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="bg-[#C8F169]/35 border-[#A7D83B]">
            <div className="text-xs font-semibold text-[#0F5132]">Today&apos;s Active Sessions</div>
            <div className="text-2xl font-extrabold text-[#0F5132] mt-1 tabular-nums">{todaySessions.length}</div>
            <div className="text-[11px] text-[#3D4F49] mt-0.5">
              {roleExtras.todaySchedule?.status_banner || "Calendar & substitute overlays applied"}
            </div>
          </Card>
          <Card>
            <div className="text-xs font-semibold text-[#586962]">Active Timetable Version</div>
            <div className="text-2xl font-extrabold text-[#17211C] mt-1">
              {active ? `v${active.version_number}` : "Pending"}
            </div>
            <div className="text-[11px] text-[#586962] mt-0.5">{active ? active.solver_status : "Not published yet"}</div>
          </Card>
          <Card>
            <div className="text-xs font-semibold text-[#586962]">My Submitted Reports</div>
            <div className="text-2xl font-extrabold text-[#17211C] mt-1 tabular-nums">{roleExtras.reports.length}</div>
            <div className="text-[11px] text-[#586962] mt-0.5">Anonymous to faculty • Audit-protected</div>
          </Card>
        </div>

        <Card>
          <CardHeader title="Today&apos;s Resolved Schedule (With Substitute & Holiday Overlays)" subtitle={roleExtras.todaySchedule?.date || "Today"} />
          {todaySessions.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#586962]">
              {roleExtras.todaySchedule?.status_banner || "No classes scheduled for today (holiday or weekend)."}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {todaySessions.slice(0, 12).map((s: any) => (
                <div key={s.allocation_id} className="p-3 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8]">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#0F5132]">P{s.period} ({s.period_label})</span>
                    {s.exception_applied ? <StatusBadge status="substitute" /> : <Badge tone="neutral">{s.room_code}</Badge>}
                  </div>
                  <div className="font-bold text-[#17211C] mt-1">{s.course_code} — {s.course_name}</div>
                  <div className="text-[11px] text-[#586962] mt-0.5">
                    {s.faculty_name} • Room {s.room_code}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    );
  }

  // Dedicated Staff / Faculty Dashboard
  if (tier === "STAFF") {
    const behindCount = roleExtras.syllabi.filter((s) => s.deficit_pct > 5).length;
    const pendingLeaves = roleExtras.leaves.filter((l) => l.status === "pending").length;
    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
        <PageHeader
          breadcrumbs={[{ label: "Staff Portal" }, { label: "Overview" }]}
          title={`Faculty Operations — ${actor.full_name}`}
          subtitle={`${actor.department || "Department"} Teaching Schedule, Assigned Syllabus Progress & Leave Tracking`}
          actions={
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => navigate("/syllabus")}>
                Update Syllabus
              </Button>
              <Button size="sm" onClick={() => navigate("/leaves")}>
                Apply for Leave
              </Button>
            </div>
          }
        />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="bg-[#C8F169]/35 border-[#A7D83B]">
            <div className="text-xs font-semibold text-[#0F5132]">Assigned Course Syllabi</div>
            <div className="text-2xl font-extrabold text-[#0F5132] mt-1 tabular-nums">{roleExtras.syllabi.length}</div>
            <div className="text-[11px] text-[#3D4F49] mt-0.5">{behindCount} syllabus trailing expected calendar pace</div>
          </Card>
          <Card>
            <div className="text-xs font-semibold text-[#586962]">My Leave Requests</div>
            <div className="text-2xl font-extrabold text-[#17211C] mt-1 tabular-nums">{roleExtras.leaves.length}</div>
            <div className="text-[11px] text-[#586962] mt-0.5">{pendingLeaves} pending HOD approval</div>
          </Card>
          <Card>
            <div className="text-xs font-semibold text-[#586962]">Student Issues (Anonymized)</div>
            <div className="text-2xl font-extrabold text-[#17211C] mt-1 tabular-nums">{roleExtras.reports.length}</div>
            <div className="text-[11px] text-[#586962] mt-0.5">Identities strictly protected</div>
          </Card>
        </div>

        <Card>
          <CardHeader title="Assigned Syllabus Completion" subtitle="Update topic completion to keep substitute prioritization accurate" />
          <div className="space-y-2.5 text-xs">
            {roleExtras.syllabi.map((s) => (
              <div key={s.id} className="p-3 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8] flex items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-[#17211C]">{s.title}</div>
                  <div className="text-[11px] text-[#586962]">
                    Actual {s.actual_completion_pct}% vs Expected {s.expected_completion_pct}%
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={s.deficit_pct > 5 ? "red" : "green"}>
                    {s.deficit_pct > 5 ? `${s.deficit_pct}% Behind` : "On Track"}
                  </Badge>
                  <Button size="sm" variant="outline" onClick={() => navigate("/syllabus")}>
                    Open
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Full-Bleed Edge-to-Edge Deep Emerald Backdrop Band */}
      <div className="w-full px-4 sm:px-6 pt-5 pb-16 bg-gradient-to-br from-[#0E462D] via-[#135B3B] to-[#1A734C] dark:from-[#0E1813] dark:via-[#122019] dark:to-[#172820] text-white border-b border-[#0B3823] dark:border-[#24362C] transition-colors">
        <div className="max-w-[1440px] mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A8D9C0]">
              {isDemo ? "Demo Workspace" : "Real Institution Workspace"} • Overview
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-white">
                Campus Operations Dashboard
              </h1>
              {active ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#C8F169] text-[#0F492F] text-[11px] font-extrabold">
                  ● {active.solver_status} (v{active.version_number})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-white text-[11px] font-semibold">
                  Awaiting Solve
                </span>
              )}
            </div>
            <p className="text-xs text-[#CBE9D9] dark:text-[#A0B0A5]">
              {data.dataset_meta?.banner ||
                "Database-backed scheduling, spatial utilization, and disruption status"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={load}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-semibold text-white transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
            {isDemo && (
              <button
                type="button"
                disabled={resettingDemo}
                onClick={handleDemoReset}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-semibold text-white transition-colors disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Demo Data
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate("/rescheduling")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-xs font-semibold text-white transition-colors"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-[#FDE68A]" /> Emergency Reschedule
            </button>
            {isDemo && (
              <Button
                variant="lime"
                size="sm"
                shimmer
                className="!rounded-full px-4"
                icon={<Cpu className="w-3.5 h-3.5" />}
                loading={generating}
                onClick={handleQuickGenerate}
              >
                {active ? "Re-Optimize" : "Generate Timetable"}
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Centered Pull-Up Split Workspace */}
      <div className="-mt-10 max-w-[1440px] mx-auto px-4 sm:px-6 grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Feed Column with Spotlight Hover Glow */}
        <SpotlightCard className="xl:col-span-4 shadow-[0_10px_30px_-12px_rgba(15,81,50,0.12)]">
          <div className="p-5 border-b border-[#E3E9E3] dark:border-[#2A3A30]">
            <div className="text-[11px] font-semibold text-[#586962] dark:text-[#A0B0A5]">
              Welcome to Operations
            </div>
            <div className="flex items-center justify-between gap-2 mt-1">
              <h2 className="text-xl font-extrabold text-[#111E18] dark:text-[#F0F5F1] tracking-tight">
                {isDemo ? "Demo Campus" : "RMKCET Campus"}
              </h2>
              <button
                type="button"
                onClick={() => setWorkspace(isDemo ? "real" : "demo")}
                className="px-2.5 py-1 rounded-full bg-[#E8F6EE] dark:bg-[#1E2E26] text-[#145C3B] dark:text-[#45B982] text-[10px] font-bold hover:opacity-85 transition-opacity"
              >
                Switch Source
              </button>
            </div>
          </div>

          {/* Activity Feed ("Messages" style from Arcedia using real SQLite events) */}
          <div className="p-5 border-b border-[#E3E9E3] dark:border-[#2A3A30] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#17231D] dark:text-[#F0F5F1]">
                Recent Campus Events
              </span>
              <button
                type="button"
                onClick={() => navigate("/copilot")}
                aria-label="Open Copilot Assistant"
                className="w-6 h-6 rounded-full border border-[#E3E9E3] dark:border-[#2A3A30] flex items-center justify-center text-xs font-bold text-[#586962] dark:text-[#A0B0A5] hover:bg-[#F0F3EF] dark:hover:bg-[#1E2B23]"
              >
                +
              </button>
            </div>

            {data.recent_activity.length === 0 ? (
              <div className="py-5 text-center text-xs text-[#68756C] dark:text-[#A0B0A5]">
                No audit events recorded yet. Run CP-SAT or emergency reschedule to populate activity.
              </div>
            ) : (
              <div className="space-y-3">
                {data.recent_activity.slice(0, 4).map((act: any) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => navigate("/reports")}
                    className="w-full text-left flex items-center justify-between gap-3 group hover:bg-[#F7F8F6] dark:hover:bg-[#1E2B23] p-1.5 -mx-1.5 rounded-xl transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-9 h-9 rounded-full bg-[#E8F6EE] dark:bg-[#1E2E26] text-[#145C3B] dark:text-[#45B982] text-xs font-extrabold flex items-center justify-center shrink-0 uppercase">
                        {(act.actor || "SYS").slice(0, 2)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#17231D] dark:text-[#F0F5F1] truncate group-hover:text-[#145C3B] dark:group-hover:text-[#45B982]">
                          {act.action?.replace(/_/g, " ") || "Schedule Event"}
                        </div>
                        <div className="text-[11px] text-[#68756C] dark:text-[#A0B0A5] truncate">
                          {act.summary}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-medium text-[#68756C] dark:text-[#A0B0A5] tabular-nums shrink-0">
                      {act.created_at
                        ? new Date(act.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                        : "Live"}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Notifications & Active Disruptions List */}
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#17231D] dark:text-[#F0F5F1] inline-flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-[#145C3B] dark:text-[#45B982]" />
                Disruptions &amp; Alerts
              </span>
              <span className="text-[11px] font-semibold text-[#68756C] dark:text-[#A0B0A5] tabular-nums">
                {data.recent_disruptions.length} logged
              </span>
            </div>

            {data.recent_disruptions.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-[#F7F8F6] dark:bg-[#101713] border border-[#E3E9E3] dark:border-[#2A3A30] text-xs text-[#586962] dark:text-[#A0B0A5] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#1C9564] dark:text-[#45B982] shrink-0" />
                <span>All classrooms &amp; labs operating normally with 0 open disruptions.</span>
              </div>
            ) : (
              <div className="space-y-2">
                {data.recent_disruptions.slice(0, 3).map((d: any) => (
                  <div
                    key={d.id}
                    className="p-3 rounded-xl bg-[#F7F8F6] dark:bg-[#101713] border border-[#E3E9E3] dark:border-[#2A3A30] flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#17231D] dark:text-[#F0F5F1] truncate">{d.title}</div>
                      <div className="text-[11px] text-[#68756C] dark:text-[#A0B0A5] truncate">
                        Impacts {d.affected_sessions_count} session(s)
                      </div>
                    </div>
                    <StatusBadge status={d.status} />
                  </div>
                ))}
              </div>
            )}

            <div className="pt-1 flex justify-center">
              <button
                type="button"
                onClick={() => navigate("/rescheduling")}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full border border-[#DCE4DE] dark:border-[#2A3A30] text-xs font-semibold text-[#145C3B] dark:text-[#45B982] hover:bg-[#F0F3EF] dark:hover:bg-[#1E2B23] transition-colors"
              >
                Open Disruption Center <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </SpotlightCard>

        {/* Right Primary Analytics & Operations Bento Workspace */}
        <div className="xl:col-span-8 space-y-5">
          {/* KPI Strip featuring Lime-Chartreuse Spotlight & Circular Black Icon Containers */}
          <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StaggerItem>
              <MetricDisplay
                variant="lime"
                label="Scheduled Sessions"
                value={`${m.scheduled_sessions} / ${m.required_sessions}`}
                detail={`${m.unallocated_sessions} unallocated • ${m.scheduling_conflicts} conflict(s)`}
                icon={<CalendarCheck className="w-4 h-4" />}
                provenance={active ? `v${active.version_number}` : "Pending"}
              />
            </StaggerItem>
            <StaggerItem>
              <MetricDisplay
                label="Classrooms Online"
                value={`${m.available_classrooms} / ${m.total_classrooms}`}
                detail={`${m.classroom_utilization_pct}% slot utilization`}
                icon={<Building2 className="w-4 h-4" />}
                tone="emerald"
                provenance={isDemo ? "Synthetic" : "Verified"}
              />
            </StaggerItem>
            <StaggerItem>
              <MetricDisplay
                label="Laboratories Online"
                value={`${m.available_labs} / ${m.total_labs}`}
                detail={`${m.lab_utilization_pct}% lab utilization`}
                icon={<FlaskConical className="w-4 h-4" />}
                tone="blue"
                provenance={isDemo ? "Synthetic" : "Verified"}
              />
            </StaggerItem>
            <StaggerItem>
              <MetricDisplay
                label="Faculty & Batches"
                value={`${m.total_faculty} / ${m.total_batches}`}
                detail={`Avg ${m.average_faculty_workload}h/wk • ${m.open_disruptions} disruption(s)`}
                icon={<Users className="w-4 h-4" />}
                tone={m.open_disruptions > 0 ? "red" : "emerald"}
              />
            </StaggerItem>
          </StaggerGrid>

          {/* Middle Row: Two-Tone Hatched-Cap Chart + 22-Segment Brick Arc Gauge */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <ChartContainer
              className="lg:col-span-7"
              title="Schedule & Utilization Statistics"
              subtitle="Observed allocation load from the active timetable version"
              timeRange="Monday–Friday (40 periods)"
              dataSource={sourceLabel}
              isEmpty={m.scheduled_sessions === 0}
              emptyIcon={<FileSpreadsheet className="w-5 h-5" />}
              emptyTitle={isDemo ? "No Active Timetable Published" : "Real Institution Workspace Ready"}
              emptyDescription={
                isDemo
                  ? `Run OR-Tools CP-SAT to schedule all ${m.required_sessions} weekly course sessions.`
                  : "Real Institution records remain strictly separated from synthetic demo data."
              }
              emptyAction={
                <div className="flex flex-wrap gap-2 justify-center">
                  {isDemo ? (
                    <Button size="sm" icon={<Cpu className="w-3.5 h-3.5" />} loading={generating} onClick={handleQuickGenerate}>
                      Run CP-SAT Optimizer
                    </Button>
                  ) : (
                    <>
                      <Button size="sm" icon={<FileSpreadsheet className="w-3.5 h-3.5" />} onClick={() => navigate("/imports")}>
                        Launch Import Wizard
                      </Button>
                      <Button size="sm" variant="outline" icon={<Database className="w-3.5 h-3.5" />} onClick={() => setWorkspace("demo")}>
                        Inspect Demo Workspace
                      </Button>
                    </>
                  )}
                </div>
              }
              action={
                <SegmentedControl
                  layoutId="dash-chart-toggle"
                  value={chartTab}
                  onChange={(v) => setChartTab(v as "daily" | "dept")}
                  options={[
                    { id: "dept", label: "Departments" },
                    { id: "daily", label: "Weekly" },
                  ]}
                />
              }
            >
              <div className="h-60 pt-1">
                {chartTab === "dept" ? (
                  <HatchedBarChart
                    data={data.department_demand}
                    xKey="department"
                    yKey="scheduled_sessions"
                    seriesName="Scheduled"
                    peakLabelSuffix="Top"
                  />
                ) : (
                  <HatchedBarChart
                    data={data.daily_overview}
                    xKey="day"
                    yKey="sessions"
                    seriesName="Sessions"
                    peakLabelSuffix="Peak"
                  />
                )}
              </div>
            </ChartContainer>

            <Card className="lg:col-span-5 flex flex-col justify-between">
              <CardHeader
                title="Operational Efficiency"
                subtitle="22-segment seat fit & constraint lock"
              />
              <div className="py-1">
                <ArcGauge
                  value={m.seat_utilization_pct || 0}
                  label="Seat Efficiency"
                  badgeText={active?.validation_passed ? "0 Violations Passed" : "Awaiting Solve"}
                  sublabel="Unused capacity"
                />
              </div>

              <div className="pt-2 grid grid-cols-2 gap-2">
                <Button variant="outline" size="sm" icon={<Map className="w-3.5 h-3.5" />} onClick={() => navigate("/digital-twin")}>
                  3D Twin
                </Button>
                <Button variant="outline" size="sm" icon={<Sparkles className="w-3.5 h-3.5" />} onClick={() => navigate("/copilot")}>
                  Copilot
                </Button>
                <Button variant="outline" size="sm" icon={<ShieldCheck className="w-3.5 h-3.5" />} onClick={() => navigate("/timetable")}>
                  Master Grid
                </Button>
                <Button variant="outline" size="sm" icon={<Cpu className="w-3.5 h-3.5" />} onClick={() => navigate("/jobs")}>
                  Job Queue
                </Button>
              </div>
            </Card>
          </div>

          {/* Bottom Floating Operational Activity Table ("Deals Static" style) */}
          <Card>
            <CardHeader
              title="Optimization & Operational Stream"
              subtitle="Live verified events from SQLite audit trail"
              action={
                <Button variant="ghost" size="sm" onClick={() => navigate("/reports")}>
                  Full Audit Log →
                </Button>
              }
            />
            {data.recent_activity.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#68756C] dark:text-[#A0B0A5]">
                No recent solver or administrative activity in this workspace.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E3E9E3] dark:border-[#2A3A30] text-[10px] font-bold uppercase tracking-wider text-[#68756C] dark:text-[#A0B0A5]">
                      <th className="py-2.5 pr-3">Event</th>
                      <th className="py-2.5 px-3">Actor</th>
                      <th className="py-2.5 px-3">Summary</th>
                      <th className="py-2.5 px-3">Time</th>
                      <th className="py-2.5 pl-3 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFF3F0] dark:divide-[#24332A]">
                    {data.recent_activity.slice(0, 5).map((act: any) => (
                      <tr key={act.id} className="hover:bg-[#F7F8F6] dark:hover:bg-[#1E2B23] transition-colors">
                        <td className="py-2.5 pr-3 font-bold text-[#17231D] dark:text-[#F0F5F1] whitespace-nowrap">
                          {act.action?.replace(/_/g, " ") || "EVENT"}
                        </td>
                        <td className="py-2.5 px-3 text-[#586962] dark:text-[#A0B0A5] whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-5 h-5 rounded-full bg-[#E8F6EE] dark:bg-[#1E2E26] text-[#145C3B] dark:text-[#45B982] text-[9px] font-bold flex items-center justify-center uppercase">
                              {(act.actor || "SY").slice(0, 2)}
                            </span>
                            {act.actor || "system"}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[#3D4F49] dark:text-[#A0B0A5] max-w-xs truncate">
                          {act.summary}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-[#68756C] dark:text-[#A0B0A5] whitespace-nowrap">
                          {act.created_at
                            ? new Date(act.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                            : "—"}
                        </td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => navigate("/timetable")}
                            className="px-2.5 py-1 rounded-full border border-[#DCE4DE] dark:border-[#2A3A30] text-[11px] font-semibold text-[#145C3B] dark:text-[#45B982] hover:bg-[#E8F6EE] dark:hover:bg-[#1E2E26]"
                          >
                            View Grid
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};
