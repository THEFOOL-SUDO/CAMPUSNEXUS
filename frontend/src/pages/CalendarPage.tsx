import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api } from "../api/client";
import { CalendarImportModal } from "../components/calendar/CalendarImportModal";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { FilterBar } from "../components/ui/FilterBar";
import { Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { TableSkeleton } from "../components/ui/Skeleton";
import { SegmentedControl } from "../components/ui/Tabs";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";

const CATEGORY_META: Record<string, { label: string; tone: "green" | "red" | "amber" | "blue" | "neutral" }> = {
  working_day: { label: "Working Day", tone: "green" },
  public_holiday: { label: "Public Holiday", tone: "red" },
  institutional_holiday: { label: "Institutional Holiday", tone: "red" },
  examination: { label: "Examination", tone: "amber" },
  internal_assessment: { label: "Internal Assessment", tone: "amber" },
  cultural_event: { label: "Cultural Event", tone: "blue" },
  technical_event: { label: "Technical Event", tone: "blue" },
  workshop: { label: "Workshop", tone: "blue" },
  placement: { label: "Placement Drive", tone: "blue" },
  faculty_development: { label: "FDP", tone: "neutral" },
  special_working_day: { label: "Special Working Day", tone: "green" },
  vacation: { label: "Vacation", tone: "neutral" },
};

const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const DEFAULT_MONTHS = [
  "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12",
  "2027-01", "2027-02", "2027-03", "2027-04", "2027-05",
];

function computeMonthsSpan(startDate?: string, endDate?: string, eventsList: any[] = []): string[] {
  const candidates: string[] = [];
  if (startDate && endDate) {
    candidates.push(startDate, endDate);
  }
  for (const ev of eventsList) {
    if (ev.start_date) candidates.push(ev.start_date);
    if (ev.end_date) candidates.push(ev.end_date);
  }
  if (candidates.length === 0) return DEFAULT_MONTHS;
  const minD = candidates.reduce((a, b) => (a < b ? a : b));
  const maxD = candidates.reduce((a, b) => (a > b ? a : b));
  const [sY, sM] = minD.split("-").map(Number);
  const [eY, eM] = maxD.split("-").map(Number);
  if (!sY || !sM || !eY || !eM) return DEFAULT_MONTHS;
  const out: string[] = [];
  let curY = sY;
  let curM = sM;
  for (let guard = 0; guard < 18; guard++) {
    out.push(`${curY}-${String(curM).padStart(2, "0")}`);
    if (curY > eY || (curY === eY && curM >= eM)) break;
    curM += 1;
    if (curM > 12) {
      curM = 1;
      curY += 1;
    }
  }
  return out.length > 0 ? out : DEFAULT_MONTHS;
}

export const CalendarPage: React.FC = () => {
  const { workspace, workspaceRevision, capabilities } = useWorkspace();
  const { pushToast } = useToast();

  const [view, setView] = useState<"month" | "year" | "day" | "timeline" | "cohorts">("month");
  const [selectedMonth, setSelectedMonth] = useState("2026-10");
  const [selectedDate, setSelectedDate] = useState("2026-10-02");
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [deptFilter, setDeptFilter] = useState("ALL");

  const [yearsData, setYearsData] = useState<{ years: any[]; patterns: any[] }>({ years: [], patterns: [] });
  const [events, setEvents] = useState<any[]>([]);
  const [batchCalendars, setBatchCalendars] = useState<any[]>([]);
  const [effectiveDay, setEffectiveDay] = useState<any>(null);
  const [syncInfo, setSyncInfo] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [cohortModalOpen, setCohortModalOpen] = useState(false);
  const [cohortYear, setCohortYear] = useState(1);
  const [cohortDept, setCohortDept] = useState("CSE");
  const [cohortTitle, setCohortTitle] = useState("First Year Engineering Cohort Calendar");
  const [cohortStart, setCohortStart] = useState("2026-07-15");
  const [cohortEnd, setCohortEnd] = useState("2026-12-18");

  // Create Event Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [evTitle, setEvTitle] = useState("");
  const [evCategory, setEvCategory] = useState("institutional_holiday");
  const [evStart, setEvStart] = useState("2026-10-15");
  const [evEnd, setEvEnd] = useState("2026-10-15");
  const [evFullDay, setEvFullDay] = useState(true);
  const [evPeriods, setEvPeriods] = useState<number[]>([1, 2, 3, 4, 5, 6, 7, 8]);
  const [evBlocksClasses, setEvBlocksClasses] = useState(true);
  const [evDept, setEvDept] = useState("");
  const [evRecurrence, setEvRecurrence] = useState("NONE");
  const [evFollowsDay, setEvFollowsDay] = useState<string>("");
  const [evNotes, setEvNotes] = useState("");
  const [impact, setImpact] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  const loadCalendar = async () => {
    setLoading(true);
    try {
      const [yRes, evList, eff, bcList, syncRes] = await Promise.all([
        api.getCalendarYears(),
        api.getCalendarEvents({ category: categoryFilter, department: deptFilter }),
        api.getEffectiveSchedule({ date: selectedDate, department: deptFilter }),
        api.listBatchCalendars({ department: deptFilter }),
        api.getSyncStatus().catch(() => null),
      ]);
      setYearsData(yRes);
      setEvents(evList);
      setEffectiveDay(eff);
      setBatchCalendars(bcList || []);
      setSyncInfo(syncRes);
    } catch (err: any) {
      pushToast({ type: "error", title: "Calendar load failed", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCalendar();
  }, [workspace, workspaceRevision, categoryFilter, deptFilter, selectedDate]);

  const monthDays = useMemo(() => {
    const [yr, mo] = selectedMonth.split("-").map(Number);
    const first = new Date(yr, mo - 1, 1);
    const daysInMonth = new Date(yr, mo, 0).getDate();
    const startPad = (first.getDay() + 6) % 7; // Mon=0
    const cells: (string | null)[] = Array(startPad).fill(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push(`${yr}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
    }
    return cells;
  }, [selectedMonth]);

  const eventsByDate = useMemo(() => {
    const map: Record<string, any[]> = {};
    for (const ev of events) {
      const s = new Date(ev.start_date + "T00:00:00");
      const e = new Date(ev.end_date + "T00:00:00");
      for (let dt = new Date(s); dt <= e; dt.setDate(dt.getDate() + 1)) {
        const key = dt.toISOString().slice(0, 10);
        if (!map[key]) map[key] = [];
        map[key].push(ev);
      }
    }
    return map;
  }, [events]);

  const handlePreviewImpact = async () => {
    try {
      const res = await api.previewCalendarImpact({
        start_date: evStart,
        end_date: evEnd,
        blocks_regular_classes: evBlocksClasses,
        affected_periods: evFullDay ? [1, 2, 3, 4, 5, 6, 7, 8] : evPeriods,
        affected_room_ids: [],
        department: evDept.trim() || null,
      });
      setImpact(res);
    } catch (err: any) {
      pushToast({ type: "error", title: "Impact check failed", description: err.message });
    }
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const activeYear = yearsData.years.find((y) => y.is_active) || yearsData.years[0];
      const activeSem = activeYear?.semesters?.find((s: any) => s.is_active) || activeYear?.semesters?.[0];
      await api.createCalendarEvent({
        academic_year_id: activeYear?.id ?? null,
        semester_id: activeSem?.id ?? null,
        title: evTitle,
        category: evCategory,
        start_date: evStart,
        end_date: evEnd,
        is_full_day: evFullDay,
        affected_periods: evFullDay ? [1, 2, 3, 4, 5, 6, 7, 8] : evPeriods,
        recurrence_rule: evRecurrence === "NONE" ? null : evRecurrence,
        department: evDept.trim() || null,
        blocks_regular_classes: evBlocksClasses,
        follows_weekday_pattern: evCategory === "special_working_day" && evFollowsDay !== "" ? Number(evFollowsDay) : null,
        notes: evNotes,
      });
      setModalOpen(false);
      setEvTitle("");
      setImpact(null);
      await loadCalendar();
      pushToast({ type: "success", title: "Calendar Event Saved" });
    } catch (err: any) {
      pushToast({ type: "error", title: "Save failed", description: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEvent = async (id: number) => {
    try {
      await api.deleteCalendarEvent(id);
      await loadCalendar();
      pushToast({ type: "info", title: "Calendar Event Deleted" });
    } catch (err: any) {
      pushToast({ type: "error", title: "Delete blocked", description: err.message });
    }
  };

  const activeYear = yearsData.years.find((y) => y.is_active) || yearsData.years[0];
  const availableMonths = useMemo(
    () => computeMonthsSpan(activeYear?.start_date, activeYear?.end_date, events),
    [activeYear, events]
  );

  useEffect(() => {
    if (availableMonths.length > 0 && !availableMonths.includes(selectedMonth)) {
      setSelectedMonth(availableMonths[0]);
    }
  }, [availableMonths]);

  if (loading && yearsData.years.length === 0) {
    return <TableSkeleton rows={6} />;
  }

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[{ label: "Operations" }, { label: "Academic Year Calendar" }]}
        title={activeYear ? activeYear.name : "Institutional Academic Year Calendar"}
        subtitle="Annual calendar, semesters, working-day patterns, holidays, exams, and date-specific schedule overlays"
        badge={
          <Badge tone={workspace === "demo" ? "amber" : "green"} dot>
            {workspace === "demo" ? "Synthetic Demo Calendar" : "Real Institutional Calendar"}
          </Badge>
        }
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
              onClick={() => setImportModalOpen(true)}
            >
              Import Excel Calendar
            </Button>
            <a
              href={`/api/calendar/export?workspace=${workspace}`}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] text-xs font-medium hover:bg-[#F3F6F4]"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </a>
            {capabilities.can_manage_calendar && (
              <Button size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setModalOpen(true)}>
                New Calendar Event
              </Button>
            )}
          </>
        }
      />

      {events.length === 0 && !activeYear && (
        <Card className="border-dashed border-[#B6C8BD] bg-[#F8FAF8] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs space-y-0.5">
            <div className="font-bold text-[#17211C]">No Academic Calendar Imported in {workspace.toUpperCase()} Workspace Yet</div>
            <div className="text-[#586962]">Upload your institution’s academic calendar Excel/CSV file to auto-classify holidays, exams, assessments &amp; special working days.</div>
          </div>
          <Button size="sm" icon={<FileSpreadsheet className="w-3.5 h-3.5" />} onClick={() => setImportModalOpen(true)}>
            Import &amp; Analyze Excel Calendar
          </Button>
        </Card>
      )}

      {/* Semesters & Working Patterns Strip */}
      {activeYear && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {activeYear.semesters?.map((s: any) => (
            <Card key={s.id} className="p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#17211C] dark:text-[#F0F5F1]">{s.name}</span>
                <Badge tone={s.is_active ? "green" : "neutral"}>{s.parity.toUpperCase()}</Badge>
              </div>
              <div className="text-[11px] text-[#586962] mt-1 tabular-nums">
                {s.start_date} → {s.end_date}
              </div>
            </Card>
          ))}
          <Card className="p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#17211C] dark:text-[#F0F5F1]">Working Pattern</span>
              <Badge tone="lime">Mon–Fri • 8P</Badge>
            </div>
            <div className="text-[11px] text-[#586962] mt-1">
              {yearsData.patterns[0]?.name || "Standard 5-Day Institutional Pattern"}
            </div>
          </Card>
        </div>
      )}

      <FilterBar
        right={
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter calendar category"
              className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] text-xs"
            >
              <option value="ALL">All Categories</option>
              {Object.entries(CATEGORY_META).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </select>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filter calendar department"
              className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] text-xs"
            >
              <option value="ALL">Institution-Wide</option>
              <option value="CSE">CSE</option>
              <option value="AI&DS">AI&DS</option>
              <option value="ECE">ECE</option>
              <option value="IT">IT</option>
              <option value="MECH">MECH</option>
            </select>
          </div>
        }
      >
        <SegmentedControl
          layoutId="calendar-view-seg"
          value={view}
          onChange={(v) => setView(v as any)}
          options={[
            { id: "month", label: "Month Grid" },
            { id: "year", label: "Year View" },
            { id: "day", label: "Effective Day Schedule" },
            { id: "cohorts", label: "Year-Wise Cohort Calendars" },
            { id: "timeline", label: "Academic Timeline" },
          ]}
        />
      </FilterBar>

      {view === "month" && (
        <Card>
          <CardHeader
            title={`Month View — ${selectedMonth}`}
            subtitle="Click any date cell to inspect the date-resolved timetable & calendar rules"
            action={
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] text-xs"
              >
                {availableMonths.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            }
          />
          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-[#586962] mb-2">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
              <div key={d} className="py-1">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {monthDays.map((dateStr, idx) => {
              if (!dateStr) return <div key={`pad-${idx}`} className="h-24 rounded-lg bg-[#F8FAF8]/60 dark:bg-[#121A15]/40" />;
              const dayEvents = eventsByDate[dateStr] || [];
              const isSelected = selectedDate === dateStr;
              return (
                <button
                  key={dateStr}
                  type="button"
                  onClick={() => {
                    setSelectedDate(dateStr);
                    setView("day");
                  }}
                  className={`h-24 p-2 rounded-lg border text-left flex flex-col justify-between transition-colors ${
                    isSelected
                      ? "border-[#0F5132] bg-[#E9F5EF] dark:bg-[#172B21]"
                      : "border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] hover:border-[#16865B]"
                  }`}
                >
                  <span className="text-xs font-bold tabular-nums text-[#17211C] dark:text-[#F0F5F1]">
                    {Number(dateStr.slice(-2))}
                  </span>
                  <div className="space-y-1 overflow-hidden">
                    {dayEvents.slice(0, 2).map((ev) => (
                      <div
                        key={ev.id}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold truncate ${
                          ev.blocks_regular_classes
                            ? "bg-[#FEF0F0] text-[#991B1B]"
                            : "bg-[#E9F5EF] text-[#0F5132]"
                        }`}
                      >
                        {ev.title.replace("Synthetic Demo: ", "")}
                      </div>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {view === "year" && (
        <Card>
          <CardHeader title={`Academic Year Overview (${availableMonths.length} Months)`} subtitle="Click any month card to zoom into its day grid" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {availableMonths.map((mo) => {
              const count = events.filter((ev) => ev.start_date.startsWith(mo) || ev.end_date.startsWith(mo)).length;
              return (
                <button
                  key={mo}
                  type="button"
                  onClick={() => {
                    setSelectedMonth(mo);
                    setView("month");
                  }}
                  className="p-4 rounded-xl border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] hover:border-[#16865B] text-left"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-[#17211C] dark:text-[#F0F5F1]">{mo}</span>
                    <Badge tone={count > 0 ? "amber" : "green"}>{count} event(s)</Badge>
                  </div>
                  <div className="text-[11px] text-[#586962] mt-1">
                    {count > 0 ? "Includes scheduled calendar markers" : "Regular academic weeks"}
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {view === "day" && effectiveDay && (
        <Card>
          <CardHeader
            title={`Effective Date Schedule — ${effectiveDay.date} (${effectiveDay.calendar_weekday})`}
            subtitle={effectiveDay.status_banner}
            action={
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] text-xs"
              />
            }
          />
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl border border-[#DCE4DE] dark:border-[#2A3A30] bg-[#F8FAF8] dark:bg-[#131D18] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-[#17211C] dark:text-[#F0F5F1]">
                {effectiveDay.is_working_day ? (
                  <CheckCircle2 className="w-4 h-4 text-[#16865B]" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-[#C93B3B]" />
                )}
                {effectiveDay.status_banner}
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={effectiveDay.is_working_day ? "green" : "red"}>
                  {effectiveDay.scheduled_sessions.length} Active Classes
                </Badge>
                {effectiveDay.suspended_sessions.length > 0 && (
                  <Badge tone="amber">{effectiveDay.suspended_sessions.length} Suspended</Badge>
                )}
              </div>
            </div>

            {effectiveDay.events.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#586962]">Active Calendar Events on {effectiveDay.date}</div>
                {effectiveDay.events.map((ev: any) => (
                  <div key={ev.id} className="p-3 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-[#17211C] dark:text-[#F0F5F1]">{ev.title}</span>
                      <span className="text-[#586962] ml-2">{ev.notes}</span>
                    </div>
                    <Badge tone={CATEGORY_META[ev.category]?.tone || "neutral"}>
                      {CATEGORY_META[ev.category]?.label || ev.category}
                    </Badge>
                  </div>
                ))}
              </div>
            )}

            {effectiveDay.scheduled_sessions.length === 0 ? (
              <EmptyState
                icon={<CalendarIcon className="w-5 h-5" />}
                title="No Regular Sessions Scheduled"
                description={effectiveDay.status_banner}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                {effectiveDay.scheduled_sessions.slice(0, 24).map((s: any) => (
                  <div key={s.allocation_id} className="p-3 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B]">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#0F5132] dark:text-[#45B982]">P{s.period} ({s.period_label})</span>
                      <Badge tone="neutral">{s.room_code}</Badge>
                    </div>
                    <div className="font-semibold text-[#17211C] dark:text-[#F0F5F1] mt-1">{s.course_code} — {s.course_name}</div>
                    <div className="text-[11px] text-[#586962] mt-0.5">{s.batch_code} • {s.faculty_name}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}

      {view === "cohorts" && (
        <Card>
          <CardHeader
            title="Year-Wise Cohort Batch Calendars (1st–4th Year)"
            subtitle={`Layered with institutional holidays${syncInfo?.latest_run ? ` • Daily 06:00 IST Sync: ${syncInfo.latest_run.status}` : ""}`}
            action={
              capabilities.can_manage_calendar ? (
                <Button size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setCohortModalOpen(true)}>
                  Add Cohort Calendar
                </Button>
              ) : null
            }
          />
          {batchCalendars.length === 0 ? (
            <EmptyState icon={<CalendarIcon className="w-5 h-5" />} title="No Cohort Calendars" description="No batch-specific semester calendars found for the selected filter." />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {batchCalendars.map((bc) => (
                <div key={bc.id} className="p-3.5 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#17211C]">{bc.title}</span>
                    <Badge tone="green">Year {bc.year_of_study}</Badge>
                  </div>
                  <div className="text-[11px] text-[#586962]">
                    Dept: <span className="font-semibold text-[#17211C]">{bc.department}</span> • Batch: {bc.batch_code || "All Year Batches"}
                  </div>
                  <div className="text-[11px] text-[#586962] tabular-nums">
                    {bc.start_date} → {bc.end_date}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {view === "timeline" && (
        <Card>
          <CardHeader title="Academic Events & Exceptions Timeline" subtitle="Chronological calendar entries across the active academic year" />
          {events.length === 0 ? (
            <EmptyState icon={<CalendarIcon className="w-5 h-5" />} title="No Calendar Events" description="Add holidays, exam windows, or special working days." />
          ) : (
            <div className="space-y-2.5">
              {events.map((ev) => (
                <div key={ev.id} className="p-3.5 rounded-xl border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#17211C] dark:text-[#F0F5F1]">{ev.title}</span>
                      <Badge tone={CATEGORY_META[ev.category]?.tone || "neutral"}>
                        {CATEGORY_META[ev.category]?.label || ev.category}
                      </Badge>
                      {ev.blocks_regular_classes && <Badge tone="red">Blocks Classes</Badge>}
                      {ev.follows_weekday_pattern !== null && ev.follows_weekday_pattern !== undefined && (
                        <Badge tone="green">Follows {WEEKDAY_NAMES[ev.follows_weekday_pattern]}</Badge>
                      )}
                    </div>
                    <div className="text-[11px] text-[#586962] tabular-nums">
                      {ev.start_date} → {ev.end_date} • {ev.department || "Institution-Wide"} {ev.notes ? `• ${ev.notes}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedDate(ev.start_date);
                        setView("day");
                      }}
                    >
                      Inspect Date
                    </Button>
                    {capabilities.can_manage_calendar && (
                      <Button size="sm" variant="danger" icon={<Trash2 className="w-3.5 h-3.5" />} onClick={() => handleDeleteEvent(ev.id)}>
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Create Event + Schedule Impact Preview Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Academic Calendar Event" subtitle="Configure holidays, examinations, events, or special working days with live impact analysis" maxWidth="max-w-xl">
        <form onSubmit={handleSaveEvent} className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-[#17211C] dark:text-[#F0F5F1] mb-1">Event Title</label>
            <input required value={evTitle} onChange={(e) => setEvTitle(e.target.value)} placeholder="e.g. Pongal Institutional Holiday" className="w-full h-9 px-3 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#101713]" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Category</label>
              <select value={evCategory} onChange={(e) => setEvCategory(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#101713]">
                {Object.entries(CATEGORY_META).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Department Scope (Optional)</label>
              <input value={evDept} onChange={(e) => setEvDept(e.target.value)} placeholder="Leave blank for all departments" className="w-full h-9 px-3 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#101713]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Start Date</label>
              <input type="date" required value={evStart} onChange={(e) => setEvStart(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#101713]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">End Date</label>
              <input type="date" required value={evEnd} onChange={(e) => setEvEnd(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#101713]" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Recurrence</label>
              <select value={evRecurrence} onChange={(e) => setEvRecurrence(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#101713]">
                <option value="NONE">One-Time / Date Range</option>
                <option value="WEEKLY">Weekly Recurring</option>
                <option value="MONTHLY">Monthly Recurring</option>
              </select>
            </div>
            {evCategory === "special_working_day" && (
              <div>
                <label className="block font-semibold mb-1">Follows Timetable Pattern</label>
                <select value={evFollowsDay} onChange={(e) => setEvFollowsDay(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#101713]">
                  <option value="">Select Weekday Pattern</option>
                  {WEEKDAY_NAMES.map((w, i) => (
                    <option key={w} value={i}>{w} Schedule</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={evFullDay} onChange={(e) => setEvFullDay(e.target.checked)} className="accent-[#0F5132]" />
              <span>Full Day (Periods 1–8)</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={evBlocksClasses} onChange={(e) => setEvBlocksClasses(e.target.checked)} className="accent-[#C93B3B]" />
              <span>Blocks Regular Academic Classes</span>
            </label>
          </div>

          {!evFullDay && (
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((p) => {
                const active = evPeriods.includes(p);
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setEvPeriods((prev) => (active ? prev.filter((x) => x !== p) : [...prev, p]))}
                    className={`px-2.5 py-1 rounded border text-[11px] font-semibold ${active ? "bg-[#0F5132] text-white border-[#0F5132]" : "border-[#DCE4DE]"}`}
                  >
                    P{p}
                  </button>
                );
              })}
            </div>
          )}

          <div>
            <label className="block font-semibold mb-1">Notes</label>
            <textarea rows={2} value={evNotes} onChange={(e) => setEvNotes(e.target.value)} className="w-full p-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#101713]" />
          </div>

          {impact && (
            <div className="p-3 rounded-lg bg-[#FEF7E8] border border-[#F6DDA8] text-[#8F5B09]">
              <div className="font-bold">Schedule Impact Preview: {impact.impacted_sessions_count} session(s) across {impact.impacted_days} day(s)</div>
              <div className="mt-0.5">{impact.recommendation}</div>
            </div>
          )}

          <div className="pt-2 border-t border-[#EFF3F0] flex flex-wrap items-center justify-between gap-2">
            <Button type="button" size="sm" variant="outline" icon={<Sparkles className="w-3.5 h-3.5" />} onClick={handlePreviewImpact}>
              Preview Schedule Impact
            </Button>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" loading={saving}>Save Event</Button>
            </div>
          </div>
        </form>
      </Modal>

      <CalendarImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onCommitted={(focusDate) => {
          setSelectedMonth(focusDate.slice(0, 7));
          setSelectedDate(focusDate);
          setView("month");
          loadCalendar();
        }}
      />

      <Modal open={cohortModalOpen} onClose={() => setCohortModalOpen(false)} title="Create Cohort / Year-Wise Calendar" subtitle="Configure batch or year-of-study semester boundaries layered with institutional holidays">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!activeYear?.id) {
              pushToast({ type: "error", title: "Create or import an Academic Year first." });
              return;
            }
            try {
              await api.createBatchCalendar({
                academic_year_id: activeYear.id,
                year_of_study: cohortYear,
                department: cohortDept,
                title: cohortTitle,
                start_date: cohortStart,
                end_date: cohortEnd,
                working_days: [0, 1, 2, 3, 4],
              });
              setCohortModalOpen(false);
              pushToast({ type: "success", title: "Cohort Calendar Added" });
              await loadCalendar();
            } catch (err: any) {
              pushToast({ type: "error", title: "Create failed", description: err.message });
            }
          }}
          className="space-y-3 text-xs"
        >
          <label className="block">
            <span className="font-semibold text-[#586962]">Calendar Title</span>
            <input required value={cohortTitle} onChange={(e) => setCohortTitle(e.target.value)} className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="font-semibold text-[#586962]">Year of Study</span>
              <select value={cohortYear} onChange={(e) => setCohortYear(Number(e.target.value))} className="mt-1 w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE]">
                <option value={1}>1st Year</option>
                <option value={2}>2nd Year</option>
                <option value={3}>3rd Year</option>
                <option value={4}>4th Year</option>
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-[#586962]">Department</span>
              <input required value={cohortDept} onChange={(e) => setCohortDept(e.target.value)} className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]" />
            </label>
            <label className="block">
              <span className="font-semibold text-[#586962]">Start Date</span>
              <input type="date" required value={cohortStart} onChange={(e) => setCohortStart(e.target.value)} className="mt-1 w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE]" />
            </label>
            <label className="block">
              <span className="font-semibold text-[#586962]">End Date</span>
              <input type="date" required value={cohortEnd} onChange={(e) => setCohortEnd(e.target.value)} className="mt-1 w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE]" />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCohortModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Cohort Calendar</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
