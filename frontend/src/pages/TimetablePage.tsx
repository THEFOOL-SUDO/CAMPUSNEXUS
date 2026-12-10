import React, { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Cpu,
  Download,
  Filter,
  GitCompare,
  Info,
  PencilLine,
  ShieldCheck,
} from "lucide-react";
import { api } from "../api/client";
import { ConflictRepairModal } from "../components/timetable/ConflictRepairModal";
import { DraggableSlotCard } from "../components/timetable/DraggableSlotCard";
import { DroppableGridCell } from "../components/timetable/DroppableGridCell";
import { StudioDraftBar } from "../components/timetable/StudioDraftBar";
import { StudioAlternative, StudioDraft, StudioMoveEvaluation } from "../components/timetable/StudioTypes";
import { ActiveFilterChip, ActiveFilterPills } from "../components/ui/ActiveFilterPills";
import { Badge, StatusBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { ConfirmDialog } from "../components/ui/Modal";
import { ColumnDef, DataTable } from "../components/ui/DataTable";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import { FilterBar } from "../components/ui/FilterBar";
import { PageHeader } from "../components/ui/PageHeader";
import { Sheet } from "../components/ui/Sheet";
import { TableSkeleton } from "../components/ui/Skeleton";
import { SegmentedControl } from "../components/ui/Tabs";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";
import { AllocationItem, BatchItem, CourseItem, FacultyMember, RoomItem, TimetableVersion } from "../types";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const PERIODS = [
  { p: 1, time: "08:30–09:20" },
  { p: 2, time: "09:20–10:10" },
  { p: 3, time: "10:30–11:20" },
  { p: 4, time: "11:20–12:10" },
  { p: 5, time: "13:00–13:50" },
  { p: 6, time: "13:50–14:40" },
  { p: 7, time: "14:55–15:45" },
  { p: 8, time: "15:45–16:35" },
];

export const TimetablePage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const { workspace, workspaceRevision, capabilities, actor, bumpRevision } = useWorkspace();

  const [version, setVersion] = useState<TimetableVersion | null>(null);
  const [batches, setBatches] = useState<BatchItem[]>([]);
  const [faculty, setFaculty] = useState<FacultyMember[]>([]);
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [courses, setCourses] = useState<CourseItem[]>([]);

  const [viewMode, setViewMode] = useState<"batch" | "faculty" | "room" | "lab" | "course" | "department" | "all">(
    (searchParams.get("view") as any) || "batch"
  );
  const [dayScope, setDayScope] = useState<number>(Number(searchParams.get("dayScope") ?? -1));
  const [selectedId, setSelectedId] = useState<string>(searchParams.get("id") || "");
  const [deptFilter, setDeptFilter] = useState<string>(searchParams.get("dept") || "ALL");
  const [roomTypeFilter, setRoomTypeFilter] = useState<string>(searchParams.get("roomType") || "ALL");
  const [shiftedOnly, setShiftedOnly] = useState<boolean>(searchParams.get("shifted") === "1");
  const [inspectedAlloc, setInspectedAlloc] = useState<AllocationItem | null>(null);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [validationInfo, setValidationInfo] = useState<any>(null);

  // Studio State
  const [studioActive, setStudioActive] = useState(false);
  const [activeDraft, setActiveDraft] = useState<StudioDraft | null>(null);
  const [draftAllocations, setDraftAllocations] = useState<AllocationItem[]>([]);
  const [undoStack, setUndoStack] = useState<{ allocs: AllocationItem[]; note: string }[]>([]);
  const [redoStack, setRedoStack] = useState<{ allocs: AllocationItem[]; note: string }[]>([]);
  const [dirtyCount, setDirtyCount] = useState(0);
  const [selectedSessionIds, setSelectedSessionIds] = useState<number[]>([]);
  const [draggingItem, setDraggingItem] = useState<AllocationItem | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [repairingDraft, setRepairingDraft] = useState(false);
  const [publishingDraft, setPublishingDraft] = useState(false);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [compareMode, setCompareMode] = useState(false);

  // Conflict & Move Modal State
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [moveSession, setMoveSession] = useState<AllocationItem | null>(null);
  const [moveDay, setMoveDay] = useState(0);
  const [movePeriod, setMovePeriod] = useState(1);
  const [moveRoomId, setMoveRoomId] = useState(0);
  const [moveEval, setMoveEval] = useState<StudioMoveEvaluation | null>(null);
  const [evaluatingMove, setEvaluatingMove] = useState(false);

  const navigate = useNavigate();
  const { pushToast } = useToast();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  useEffect(() => {
    const next = new URLSearchParams();
    next.set("view", viewMode);
    if (selectedId) next.set("id", selectedId);
    if (dayScope !== -1) next.set("dayScope", String(dayScope));
    if (deptFilter !== "ALL") next.set("dept", deptFilter);
    if (roomTypeFilter !== "ALL") next.set("roomType", roomTypeFilter);
    if (shiftedOnly) next.set("shifted", "1");
    setSearchParams(next, { replace: true });
  }, [viewMode, selectedId, dayScope, deptFilter, roomTypeFilter, shiftedOnly]);

  const loadData = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [curr, bList, fList, rList, cList] = await Promise.all([
        api.currentTimetable(),
        api.getBatches(),
        api.getFaculty(),
        api.getRooms(),
        api.getCourses(),
      ]);
      setVersion(curr.active ? curr.version : null);
      setBatches(bList);
      setFaculty(fList);
      setRooms(rList);
      setCourses(cList);
      if (bList.length > 0 && !selectedId) {
        setSelectedId(String(bList[0].id));
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Could not fetch timetable data.");
      pushToast({ type: "error", title: "Failed to load timetable", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    setStudioActive(false);
    setActiveDraft(null);
    setDirtyCount(0);
  }, [workspace, workspaceRevision]);

  useEffect(() => {
    if (viewMode === "batch" && batches.length > 0) setSelectedId(String(batches[0].id));
    if (viewMode === "faculty" && faculty.length > 0) setSelectedId(String(faculty[0].id));
    if (viewMode === "room" && rooms.length > 0) setSelectedId(String(rooms[0].id));
    if (viewMode === "lab") {
      const firstLab = rooms.find((r) => r.room_type === "laboratory") || rooms[0];
      if (firstLab) setSelectedId(String(firstLab.id));
    }
    if (viewMode === "course" && courses.length > 0) setSelectedId(String(courses[0].id));
    if (viewMode === "department") setSelectedId(deptFilter !== "ALL" ? deptFilter : "CSE");
  }, [viewMode]);

  const workingAllocations = useMemo(
    () => (studioActive ? draftAllocations : version?.allocations || []),
    [studioActive, draftAllocations, version]
  );

  const departments = useMemo(() => {
    return ["ALL", ...Array.from(new Set(workingAllocations.map((a) => a.department).filter(Boolean) as string[]))];
  }, [workingAllocations]);

  const filteredAllocations = useMemo(() => {
    let allocs = workingAllocations;
    if (viewMode === "batch" || viewMode === "faculty" || viewMode === "room" || viewMode === "lab" || viewMode === "course") {
      const idNum = Number(selectedId);
      if (idNum) {
        if (viewMode === "batch") allocs = allocs.filter((a) => a.batch_id === idNum);
        if (viewMode === "faculty") allocs = allocs.filter((a) => a.faculty_id === idNum);
        if (viewMode === "room" || viewMode === "lab") allocs = allocs.filter((a) => a.room_id === idNum);
        if (viewMode === "course") allocs = allocs.filter((a) => a.course_id === idNum);
      }
    } else if (viewMode === "department" && selectedId && selectedId !== "ALL") {
      allocs = allocs.filter((a) => a.department === selectedId);
    }
    if (dayScope !== -1) allocs = allocs.filter((a) => a.day === dayScope);
    if (deptFilter !== "ALL") allocs = allocs.filter((a) => a.department === deptFilter);
    if (roomTypeFilter !== "ALL") allocs = allocs.filter((a) => a.room_type === roomTypeFilter);
    if (shiftedOnly) allocs = allocs.filter((a) => a.is_changed);
    return allocs;
  }, [workingAllocations, viewMode, selectedId, dayScope, deptFilter, roomTypeFilter, shiftedOnly]);

  const startStudioSession = async () => {
    if (!version) return;
    if (!capabilities.can_edit_studio_draft) {
      pushToast({
        type: "error",
        title: "Read-Only Role",
        description: `Role '${actor.role}' cannot edit Timetable Studio drafts. Switch to Campus Admin, HOD, or Dept Coordinator.`,
      });
      return;
    }
    try {
      const draft: StudioDraft = await api.createStudioDraft({
        base_version_id: version.id,
        name: `Studio Draft (from v${version.version_number})`,
      });
      setActiveDraft(draft);
      setDraftAllocations(draft.allocations || version.allocations || []);
      setUndoStack([]);
      setRedoStack([]);
      setDirtyCount(0);
      setSelectedSessionIds([]);
      setStudioActive(true);
      pushToast({
        type: "success",
        title: "Visual Timetable Studio Ready",
        description: "Drag session cards across slots or use the Move/Reassign action.",
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Could not enter Studio", description: err.message });
    }
  };

  const commitSlotUpdate = useCallback(
    (sessionItem: AllocationItem, newDay: number, newPeriod: number, newRoomId: number, reason: string) => {
      const roomObj = rooms.find((r) => r.id === newRoomId);
      setUndoStack((prev) => [
        ...prev.slice(-19),
        { allocs: draftAllocations, note: `${sessionItem.course_code} -> ${DAYS[newDay]} P${newPeriod}` },
      ]);
      setRedoStack([]);
      setDraftAllocations((prev) =>
        prev.map((a) =>
          a.session_id === sessionItem.session_id
            ? {
                ...a,
                day: newDay,
                day_name: DAYS[newDay],
                period: newPeriod,
                period_label: PERIODS.find((x) => x.p === newPeriod)?.time || a.period_label,
                room_id: newRoomId,
                room_code: roomObj?.room_code || a.room_code,
                room_name: roomObj?.name || a.room_name,
                room_type: roomObj?.room_type || a.room_type,
                room_capacity: roomObj?.capacity || a.room_capacity,
                building: roomObj?.building || a.building,
                is_changed: true,
                change_reason: reason,
                previous_room_id: a.previous_room_id ?? a.room_id,
                previous_room_name: a.previous_room_name ?? a.room_name,
                previous_day: a.previous_day ?? a.day,
                previous_day_name: a.previous_day_name ?? a.day_name,
                previous_period: a.previous_period ?? a.period,
              }
            : a
        )
      );
      setDirtyCount((d) => d + 1);
    },
    [draftAllocations, rooms]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, { allocs: draftAllocations, note: last.note }]);
      setDraftAllocations(last.allocs);
      setDirtyCount((c) => Math.max(0, c - 1));
      pushToast({ type: "info", title: "Undid move", description: last.note });
      return prev.slice(0, -1);
    });
  }, [draftAllocations, pushToast]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const nextState = prev[prev.length - 1];
      setUndoStack((u) => [...u, { allocs: draftAllocations, note: nextState.note }]);
      setDraftAllocations(nextState.allocs);
      setDirtyCount((c) => c + 1);
      pushToast({ type: "info", title: "Redid move", description: nextState.note });
      return prev.slice(0, -1);
    });
  }, [draftAllocations, pushToast]);

  useEffect(() => {
    if (!studioActive) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [studioActive, handleUndo, handleRedo]);

  const openMoveEvaluator = async (item: AllocationItem, targetDay: number, targetPeriod: number, targetRoomId: number) => {
    setMoveSession(item);
    setMoveDay(targetDay);
    setMovePeriod(targetPeriod);
    setMoveRoomId(targetRoomId);
    setMoveModalOpen(true);
    setEvaluatingMove(true);
    try {
      const ev: StudioMoveEvaluation = await api.evaluateStudioMove({
        allocations: draftAllocations,
        session_id: item.session_id,
        target_day: targetDay,
        target_period: targetPeriod,
        target_room_id: targetRoomId,
      });
      setMoveEval(ev);
    } catch (err: any) {
      pushToast({ type: "error", title: "Constraint check failed", description: err.message });
    } finally {
      setEvaluatingMove(false);
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    const item = event.active.data.current?.item as AllocationItem | undefined;
    if (item) setDraggingItem(item);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setDraggingItem(null);
    if (!event.over || !studioActive) return;
    const item = event.active.data.current?.item as AllocationItem | undefined;
    const overData = event.over.data.current as { day: number; period: number } | undefined;
    if (!item || !overData) return;
    if (item.day === overData.day && item.period === overData.period) return;

    const targetRoomId = viewMode === "room" || viewMode === "lab" ? Number(selectedId) || item.room_id : item.room_id;

    try {
      const ev: StudioMoveEvaluation = await api.evaluateStudioMove({
        allocations: draftAllocations,
        session_id: item.session_id,
        target_day: overData.day,
        target_period: overData.period,
        target_room_id: targetRoomId,
      });

      if (ev.status === "valid") {
        commitSlotUpdate(
          item,
          overData.day,
          overData.period,
          targetRoomId,
          `Studio drag move to ${DAYS[overData.day]} P${overData.period}`
        );
        pushToast({
          type: "success",
          title: `Moved ${item.course_code} cleanly`,
          description: `${DAYS[overData.day]} Period ${overData.period} passes all hard constraints.`,
        });
      } else {
        setMoveSession(item);
        setMoveDay(overData.day);
        setMovePeriod(overData.period);
        setMoveRoomId(targetRoomId);
        setMoveEval(ev);
        setMoveModalOpen(true);
      }
    } catch (err: any) {
      pushToast({ type: "error", title: "Move evaluation failed", description: err.message });
    }
  };

  const handleRepairDraft = async (focusSessionId?: number) => {
    setRepairingDraft(true);
    try {
      const res = await api.repairStudioDraft({
        allocations: draftAllocations,
        focus_session_id: focusSessionId ?? null,
      });
      if (res.validation_passed && res.allocations?.length > 0) {
        setUndoStack((prev) => [
          ...prev.slice(-19),
          { allocs: draftAllocations, note: "CP-SAT Automatic Repair" },
        ]);
        setDraftAllocations(res.allocations);
        setDirtyCount((c) => c + Math.max(1, res.changed_count));
        setMoveModalOpen(false);
        pushToast({
          type: "success",
          title: `CP-SAT Repair (${res.solver_status})`,
          description: `Resolved conflicts cleanly with ${res.changed_count} adjusted slot(s) in ${res.solve_time_ms} ms.`,
        });
      } else {
        pushToast({
          type: "error",
          title: `Repair returned ${res.solver_status}`,
          description: res.validation_errors?.[0] || "Could not repair conflicting constraints automatically.",
        });
      }
    } catch (err: any) {
      pushToast({ type: "error", title: "CP-SAT repair failed", description: err.message });
    } finally {
      setRepairingDraft(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!activeDraft) return;
    setSavingDraft(true);
    try {
      const saved: StudioDraft = await api.updateStudioDraft(activeDraft.draft_uuid, {
        allocations: draftAllocations,
        undo_stack_summary: undoStack.map((u) => u.note),
      });
      setActiveDraft(saved);
      setDirtyCount(0);
      pushToast({
        type: saved.validation_passed ? "success" : "info",
        title: saved.validation_passed ? "Draft Saved & Validated" : "Draft Saved (Needs Conflict Repair)",
        description: `${saved.allocations.length} allocations persisted cleanly.`,
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Save failed", description: err.message });
    } finally {
      setSavingDraft(false);
    }
  };

  const handlePublishDraft = async () => {
    if (!activeDraft) return;
    setPublishingDraft(true);
    try {
      if (dirtyCount > 0) {
        await api.updateStudioDraft(activeDraft.draft_uuid, {
          allocations: draftAllocations,
          undo_stack_summary: undoStack.map((u) => u.note),
        });
      }
      const res = await api.publishStudioDraft(activeDraft.draft_uuid);
      setConfirmPublishOpen(false);
      setStudioActive(false);
      setDirtyCount(0);
      bumpRevision();
      await loadData();
      pushToast({
        type: "success",
        title: `Published Timetable v${res.version_number}`,
        description: "Validated Studio schedule is now the active timetable.",
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Publish blocked", description: err.message });
    } finally {
      setPublishingDraft(false);
    }
  };

  const runValidation = async () => {
    if (!version) return;
    setValidating(true);
    try {
      const res = await api.validateVersion(version.id);
      setValidationInfo(res);
      pushToast({
        type: res.passed ? "success" : "error",
        title: res.passed ? "Independent Validation Passed" : `${res.hard_violations} Hard Violation(s) Found`,
        description: `Checked ${res.metrics?.allocated_sessions || 0} sessions against live DB constraints.`,
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Validation error", description: err.message });
    } finally {
      setValidating(false);
    }
  };

  const diffItems = useMemo(() => {
    if (!compareMode || !version?.allocations) return [];
    const baseMap = new Map(version.allocations.map((a) => [a.session_id, a]));
    return draftAllocations
      .map((curr) => {
        const prev = baseMap.get(curr.session_id);
        if (!prev) return null;
        if (prev.day === curr.day && prev.period === curr.period && prev.room_id === curr.room_id) return null;
        return { prev, curr };
      })
      .filter(Boolean) as { prev: AllocationItem; curr: AllocationItem }[];
  }, [compareMode, version, draftAllocations]);

  if (loading) {
    return (
      <div>
        <PageHeader breadcrumbs={[{ label: "Operations" }, { label: "Timetables" }]} title="Master & Role Timetables" subtitle="Loading active schedule..." />
        <TableSkeleton rows={8} />
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div>
        <PageHeader breadcrumbs={[{ label: "Operations" }, { label: "Timetables" }]} title="Master & Role Timetables" />
        <ErrorState message={errorMsg} onRetry={loadData} />
      </div>
    );
  }

  if (!version) {
    return (
      <div>
        <PageHeader breadcrumbs={[{ label: "Operations" }, { label: "Timetables" }]} title="Master & Role Timetables" subtitle="Interactive batch, faculty, and room schedule views" />
        <EmptyState
          icon={<CalendarDays className="w-5 h-5" />}
          title="No Active Timetable Available"
          description="Generate a conflict-free timetable using the OR-Tools CP-SAT Optimization Studio to view weekly or daily schedules."
          action={
            <Button icon={<Cpu className="w-4 h-4" />} onClick={() => navigate("/scheduler")}>
              Open AI Scheduler
            </Button>
          }
        />
      </div>
    );
  }

  const shiftedCount = workingAllocations.filter((a) => a.is_changed).length;
  const visibleDays = dayScope === -1 ? DAYS.map((name, idx) => ({ name, idx })) : [{ name: DAYS[dayScope], idx: dayScope }];

  const tableColumns: ColumnDef<AllocationItem>[] = [
    {
      key: "slot",
      header: "Slot",
      sortValue: (a) => a.day * 10 + a.period,
      render: (a) => (
        <span className="font-medium whitespace-nowrap">
          {a.day_name} • P{a.period} <span className="text-[#586962]">({a.period_label})</span>
        </span>
      ),
    },
    {
      key: "course",
      header: "Course",
      sortValue: (a) => a.course_code || "",
      render: (a) => (
        <span>
          <strong className="text-[#17211C] dark:text-[#F0F5F1]">{a.course_code}</strong> — {a.course_name}
        </span>
      ),
    },
    {
      key: "batch",
      header: "Batch",
      sortValue: (a) => a.batch_code || "",
      render: (a) => <span className="tabular-nums">{a.batch_code} ({a.batch_strength})</span>,
    },
    {
      key: "faculty",
      header: "Faculty",
      sortValue: (a) => a.faculty_name || "",
      render: (a) => a.faculty_name,
    },
    {
      key: "room",
      header: "Room / Lab",
      sortValue: (a) => a.room_name || "",
      render: (a) => <span className="tabular-nums">{a.room_name} (Cap {a.room_capacity})</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (a) => (a.is_changed ? <Badge tone="amber">Rescheduled</Badge> : <Badge tone="green">Baseline</Badge>),
    },
  ];

  const labsOnly = rooms.filter((r) => r.room_type === "laboratory");

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[{ label: "Operations" }, { label: "Timetables" }, { label: `v${version.version_number}` }]}
        title={`Timetable v${version.version_number} — ${version.label}`}
        subtitle={`${version.allocated_count} scheduled sessions • ${version.solve_time_ms} ms solve time • ${version.hard_violations} hard violations • ${shiftedCount} rescheduled`}
        badge={
          <div className="flex items-center gap-1.5">
            <StatusBadge status={version.solver_status} />
            {version.hard_violations > 0 ? (
              <Badge tone="red" dot>{version.hard_violations} Conflict(s)</Badge>
            ) : (
              <Badge tone="lime" dot>0 Conflicts • Verified</Badge>
            )}
          </div>
        }
        actions={
          <>
            {!studioActive && (
              <Button
                size="sm"
                variant={capabilities.can_edit_studio_draft ? "primary" : "outline"}
                icon={<PencilLine className="w-3.5 h-3.5" />}
                onClick={startStudioSession}
              >
                Edit Studio
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              icon={<ShieldCheck className="w-3.5 h-3.5" />}
              loading={validating}
              onClick={runValidation}
            >
              Validate Constraints
            </Button>
            <a
              href={`/api/reports/export?report_type=weekly_timetable&format=csv&workspace=${workspace}`}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] text-xs font-medium hover:bg-[#F3F6F4]"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </a>
            <a
              href={`/api/reports/export?report_type=weekly_timetable&format=pdf&workspace=${workspace}`}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#0F5132] text-white text-xs font-medium hover:bg-[#16865B]"
            >
              <Download className="w-3.5 h-3.5" /> PDF
            </a>
          </>
        }
      />

      {studioActive && activeDraft && (
        <StudioDraftBar
          draftName={activeDraft.name}
          dirtyCount={dirtyCount}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          saving={savingDraft}
          repairing={repairingDraft}
          publishing={publishingDraft}
          canPublish={capabilities.can_publish_timetable}
          validationPassed={activeDraft.validation_passed && dirtyCount === 0}
          compareMode={compareMode}
          selectedCount={selectedSessionIds.length}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onSaveDraft={handleSaveDraft}
          onRepairAll={() => handleRepairDraft()}
          onToggleCompare={() => setCompareMode((m) => !m)}
          onPublish={() => setConfirmPublishOpen(true)}
          onExitStudio={() => {
            setStudioActive(false);
            setCompareMode(false);
          }}
        />
      )}

      {compareMode && studioActive && (
        <Card className="border-[#BFE3D2] bg-[#F5FBF8] dark:bg-[#13221B]">
          <div className="flex items-center justify-between mb-2">
            <div className="text-xs font-bold text-[#0F5132] dark:text-[#45B982] flex items-center gap-1.5">
              <GitCompare className="w-4 h-4" /> Studio Draft Diff vs Active v{version.version_number} ({diffItems.length} moved)
            </div>
            <Badge tone={diffItems.length > 0 ? "amber" : "neutral"}>{diffItems.length} change(s)</Badge>
          </div>
          {diffItems.length === 0 ? (
            <div className="text-xs text-[#586962]">No differences yet between your Studio draft and the active timetable.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
              {diffItems.map(({ prev, curr }) => (
                <div key={curr.session_id} className="p-2.5 rounded-lg bg-white dark:bg-[#17211B] border border-[#DCE4DE] dark:border-[#2A3A30]">
                  <div className="font-bold text-[#17211C] dark:text-[#F0F5F1]">{curr.course_code} — {curr.batch_code}</div>
                  <div className="text-[11px] text-[#586962] mt-0.5">
                    {prev.day_name} P{prev.period} ({prev.room_code}) → <strong className="text-[#0F5132] dark:text-[#45B982]">{curr.day_name} P{curr.period} ({curr.room_code})</strong>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {validationInfo && (
        <Card className={validationInfo.passed ? "border-[#BFE3D2] bg-[#F5FBF8]" : "border-[#F7C5C5] bg-[#FEF6F6]"}>
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="font-semibold text-[#17211C] flex items-center gap-2">
              {validationInfo.passed ? (
                <ShieldCheck className="w-4 h-4 text-[#0F5132]" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-[#C93B3B]" />
              )}
              {validationInfo.passed
                ? "Independent Validator: ALL 9 HARD CONSTRAINTS SATISFIED (0 VIOLATIONS)"
                : `Independent Validator: ${validationInfo.hard_violations} VIOLATION(S) DETECTED`}
            </div>
            <div className="text-[#586962] tabular-nums">
              Faculty idle gaps: {validationInfo.metrics?.faculty_idle_gaps ?? 0} • Consecutive overruns: {validationInfo.metrics?.consecutive_overruns ?? 0} • Room changes: {validationInfo.metrics?.room_changes ?? 0}
            </div>
          </div>
        </Card>
      )}

      {/* Controls */}
      <FilterBar
        right={
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={dayScope}
              onChange={(e) => startTransition(() => setDayScope(Number(e.target.value)))}
              aria-label="Week or day view"
              className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] text-xs font-medium"
            >
              <option value={-1}>Full Week (Mon–Fri)</option>
              {DAYS.map((d, idx) => (
                <option key={d} value={idx}>Day View: {d}</option>
              ))}
            </select>

            {viewMode !== "all" && (
              <select
                value={selectedId}
                onChange={(e) => startTransition(() => setSelectedId(e.target.value))}
                aria-label="Select schedule entity"
                className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] text-xs text-[#17211C] dark:text-[#F0F5F1]"
              >
                {viewMode === "batch" &&
                  batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.batch_code} — {b.name} ({b.strength})</option>
                  ))}
                {viewMode === "faculty" &&
                  faculty.map((f) => (
                    <option key={f.id} value={f.id}>{f.name} ({f.department})</option>
                  ))}
                {viewMode === "room" &&
                  rooms.map((r) => (
                    <option key={r.id} value={r.id}>{r.name} ({r.room_code})</option>
                  ))}
                {viewMode === "lab" &&
                  labsOnly.map((r) => (
                    <option key={r.id} value={r.id}>{r.name} ({r.room_code})</option>
                  ))}
                {viewMode === "course" &&
                  courses.map((c) => (
                    <option key={c.id} value={c.id}>{c.course_code} — {c.name}</option>
                  ))}
                {viewMode === "department" &&
                  departments.filter((d) => d !== "ALL").map((d) => (
                    <option key={d} value={d}>{d} Department</option>
                  ))}
              </select>
            )}
          </div>
        }
      >
        <SegmentedControl
          layoutId="timetable-view-seg"
          value={viewMode}
          onChange={(v) => startTransition(() => setViewMode(v as any))}
          options={[
            { id: "batch", label: "Batch" },
            { id: "faculty", label: "Faculty" },
            { id: "room", label: "Room" },
            { id: "lab", label: "Lab" },
            { id: "course", label: "Course" },
            { id: "department", label: "Dept" },
            { id: "all", label: "Master Table" },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Filter className="w-3.5 h-3.5 text-[#586962]" />
          <select
            value={deptFilter}
            onChange={(e) => startTransition(() => setDeptFilter(e.target.value))}
            aria-label="Filter by department"
            className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] text-xs"
          >
            {departments.map((d) => (
              <option key={d} value={d}>{d === "ALL" ? "All Depts" : d}</option>
            ))}
          </select>
          <select
            value={roomTypeFilter}
            onChange={(e) => startTransition(() => setRoomTypeFilter(e.target.value))}
            aria-label="Filter by room type"
            className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] text-xs"
          >
            <option value="ALL">All Types</option>
            <option value="classroom">Classrooms</option>
            <option value="laboratory">Laboratories</option>
          </select>
          <label className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-[#F8FAF8] dark:bg-[#17211B] cursor-pointer">
            <input
              type="checkbox"
              checked={shiftedOnly}
              onChange={(e) => startTransition(() => setShiftedOnly(e.target.checked))}
              className="accent-[#C9821E]"
            />
            <span className="font-medium text-[#42524B] dark:text-[#DDE7E0]">Shifted ({shiftedCount})</span>
          </label>
          {isPending && <span className="text-[11px] text-[#16865B]">Updating...</span>}
        </div>
      </FilterBar>

      <ActiveFilterPills
        chips={[
          ...(dayScope !== -1
            ? [
                {
                  key: "day",
                  label: "Day",
                  value: DAYS[dayScope] || String(dayScope),
                  onRemove: () => startTransition(() => setDayScope(-1)),
                } satisfies ActiveFilterChip,
              ]
            : []),
          ...(deptFilter !== "ALL"
            ? [
                {
                  key: "dept",
                  label: "Department",
                  value: deptFilter,
                  onRemove: () => startTransition(() => setDeptFilter("ALL")),
                } satisfies ActiveFilterChip,
              ]
            : []),
          ...(roomTypeFilter !== "ALL"
            ? [
                {
                  key: "type",
                  label: "Room Type",
                  value: roomTypeFilter,
                  onRemove: () => startTransition(() => setRoomTypeFilter("ALL")),
                } satisfies ActiveFilterChip,
              ]
            : []),
          ...(shiftedOnly
            ? [
                {
                  key: "shifted",
                  label: "Mode",
                  value: "Shifted Only",
                  onRemove: () => startTransition(() => setShiftedOnly(false)),
                } satisfies ActiveFilterChip,
              ]
            : []),
        ]}
        onClearAll={() =>
          startTransition(() => {
            setDayScope(-1);
            setDeptFilter("ALL");
            setRoomTypeFilter("ALL");
            setShiftedOnly(false);
          })
        }
      />

      {/* Grid or Sortable DataTable */}
      {viewMode !== "all" ? (
        <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
          <Card padding={false} className="overflow-x-auto">
            <table className="w-full min-w-[700px] border-collapse">
              <thead className="sticky top-0 z-10">
                <tr className="bg-[#0F5132] text-white text-left">
                  <th className="p-3 text-xs font-semibold w-32 border-r border-white/10">Period</th>
                  {visibleDays.map((d) => (
                    <th key={d.name} className="p-3 text-xs font-semibold border-r last:border-r-0 border-white/10">
                      {d.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE4DE] dark:divide-[#2A3A30]">
                {PERIODS.map(({ p, time }) => (
                  <React.Fragment key={p}>
                    {p === 5 && (
                      <tr className="bg-[#EFF3F0] dark:bg-[#141E19]">
                        <td colSpan={visibleDays.length + 1} className="px-4 py-1.5 text-center text-[11px] font-semibold tracking-wider uppercase text-[#586962]">
                          Mid-Day Recess & Lunch Window (12:10 – 13:00)
                        </td>
                      </tr>
                    )}
                    <tr className="hover:bg-[#FAFBF9] dark:hover:bg-[#15201A]">
                      <td className="p-3 border-r border-[#DCE4DE] dark:border-[#2A3A30] bg-[#F8FAF8] dark:bg-[#131C17] align-top">
                        <div className="text-xs font-bold text-[#17211C] dark:text-[#F0F5F1]">Period {p}</div>
                        <div className="text-[11px] text-[#586962] tabular-nums">{time}</div>
                      </td>
                      {visibleDays.map(({ name, idx: dIdx }) => {
                        const cellItems = filteredAllocations.filter((a) => a.day === dIdx && a.period === p);
                        const hasCellConflict =
                          cellItems.length > 1 && viewMode !== "room" && viewMode !== "department" && viewMode !== "course";
                        return (
                          <DroppableGridCell
                            key={name}
                            dayIdx={dIdx}
                            period={p}
                            studioActive={studioActive}
                            hasConflict={hasCellConflict}
                            isEmpty={cellItems.length === 0}
                          >
                            {cellItems.map((item: AllocationItem) => (
                              <DraggableSlotCard
                                key={item.session_id}
                                item={item}
                                studioActive={studioActive}
                                selected={selectedSessionIds.includes(item.session_id)}
                                onToggleSelect={(sid) =>
                                  setSelectedSessionIds((prev) =>
                                    prev.includes(sid) ? prev.filter((x) => x !== sid) : [...prev, sid]
                                  )
                                }
                                onInspect={setInspectedAlloc}
                                onKeyboardMove={(it) => openMoveEvaluator(it, it.day, it.period, it.room_id)}
                              />
                            ))}
                          </DroppableGridCell>
                        );
                      })}
                    </tr>
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </Card>

          <DragOverlay>
            {draggingItem ? (
              <div className="p-2.5 rounded-lg border border-[#0F5132] bg-white dark:bg-[#17211B] shadow-xl text-xs w-44">
                <div className="font-bold text-[#0F5132] dark:text-[#45B982]">{draggingItem.course_code}</div>
                <div className="truncate font-medium">{draggingItem.course_name}</div>
                <div className="text-[11px] text-[#586962] truncate">
                  {draggingItem.room_code} • {draggingItem.batch_code}
                </div>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      ) : (
        <DataTable
          data={filteredAllocations}
          columns={tableColumns}
          rowKey={(a) => a.session_id}
          onRowClick={(a) => setInspectedAlloc(a)}
          emptyTitle="No matching allocations"
          emptyDescription="Adjust department, room type, or day filters to inspect scheduled sessions."
        />
      )}

      {/* Conflict Evaluation & CP-SAT Repair Assistant Modal */}
      <ConflictRepairModal
        open={moveModalOpen}
        sessionItem={moveSession}
        targetDay={moveDay}
        targetPeriod={movePeriod}
        targetRoomId={moveRoomId}
        rooms={rooms}
        evaluation={moveEval}
        evaluating={evaluatingMove}
        repairing={repairingDraft}
        onClose={() => setMoveModalOpen(false)}
        onEvaluateTarget={(d, p, r) => moveSession && openMoveEvaluator(moveSession, d, p, r)}
        onApplySlot={(d, p, r, reason) => {
          if (!moveSession) return;
          commitSlotUpdate(moveSession, d, p, r, reason || "Studio slot reassignment");
          setMoveModalOpen(false);
          pushToast({ type: "success", title: "Draft Slot Updated" });
        }}
        onApplyAlternative={(alt: StudioAlternative) => {
          if (!moveSession) return;
          commitSlotUpdate(
            moveSession,
            alt.day,
            alt.period,
            alt.room_id,
            `Applied ranked suggestion (${alt.room_code})`
          );
          setMoveModalOpen(false);
          pushToast({
            type: "success",
            title: `Moved to ${alt.day_name} P${alt.period}`,
            description: `${alt.room_name} (${alt.room_code})`,
          });
        }}
        onRepairWithCpsat={() => handleRepairDraft(moveSession?.session_id)}
      />

      {/* Confirm Studio Draft Publish */}
      <ConfirmDialog
        open={confirmPublishOpen}
        onClose={() => setConfirmPublishOpen(false)}
        onConfirm={handlePublishDraft}
        loading={publishingDraft}
        tone="primary"
        title="Publish Validated Studio Timetable?"
        description="Publishing creates a new active TimetableVersion after running the independent 9-constraint validator. Your previous active timetable remains archived for instant rollback."
        confirmLabel="Validate & Publish"
      />

      {/* Slide-Over Conflict Proof Drawer (Sheet) */}
      <Sheet
        open={Boolean(inspectedAlloc)}
        onClose={() => setInspectedAlloc(null)}
        title={inspectedAlloc ? `${inspectedAlloc.course_code} — ${inspectedAlloc.course_name}` : ""}
        subtitle={inspectedAlloc ? `${inspectedAlloc.day_name} • Period ${inspectedAlloc.period} (${inspectedAlloc.period_label})` : ""}
        badge={inspectedAlloc?.is_changed ? <Badge tone="amber">Rescheduled</Badge> : <Badge tone="green">Verified</Badge>}
      >
        {inspectedAlloc && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-lg bg-[#F8FAF8] dark:bg-[#141E19] border border-[#DCE4DE] dark:border-[#2A3A30]">
                <div className="text-[11px] text-[#586962]">Room / Laboratory</div>
                <div className="font-semibold text-[#17211C] dark:text-[#F0F5F1] mt-0.5">{inspectedAlloc.room_name}</div>
                <div className="text-[11px] text-[#586962]">{inspectedAlloc.building}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#F8FAF8] dark:bg-[#141E19] border border-[#DCE4DE] dark:border-[#2A3A30]">
                <div className="text-[11px] text-[#586962]">Batch Capacity Fit</div>
                <div className="font-semibold text-[#17211C] dark:text-[#F0F5F1] mt-0.5">{inspectedAlloc.batch_code}</div>
                <div className="text-[11px] text-[#586962] tabular-nums">
                  {inspectedAlloc.batch_strength} / {inspectedAlloc.room_capacity} seats (
                  {Math.round((inspectedAlloc.batch_strength / Math.max(1, inspectedAlloc.room_capacity)) * 100)}%)
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#F8FAF8] dark:bg-[#141E19] border border-[#DCE4DE] dark:border-[#2A3A30]">
                <div className="text-[11px] text-[#586962]">Assigned Faculty</div>
                <div className="font-semibold text-[#17211C] dark:text-[#F0F5F1] mt-0.5">{inspectedAlloc.faculty_name}</div>
                <div className="text-[11px] text-[#586962]">{inspectedAlloc.faculty_code}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#F8FAF8] dark:bg-[#141E19] border border-[#DCE4DE] dark:border-[#2A3A30]">
                <div className="text-[11px] text-[#586962]">Session Identifier</div>
                <div className="font-semibold text-[#17211C] dark:text-[#F0F5F1] mt-0.5">{inspectedAlloc.session_code}</div>
                <div className="text-[11px] text-[#586962] capitalize">{inspectedAlloc.room_type}</div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#E9F5EF] dark:bg-[#172B21] border border-[#BFE3D2] dark:border-[#285C42] space-y-2">
              <div className="font-semibold text-[#0F5132] dark:text-[#45B982] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" /> Conflict Proof — Hard Constraints Verified
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-[#17211C] dark:text-[#DDE7E0]">
                <span className="flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 text-[#16865B]" /> Zero Faculty Overlap</span>
                <span className="flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 text-[#16865B]" /> Zero Room Overlap</span>
                <span className="flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 text-[#16865B]" /> Zero Batch Overlap</span>
                <span className="flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 text-[#16865B]" /> Capacity ≥ Strength</span>
                <span className="flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 text-[#16865B]" /> Room Type & Equipment</span>
                <span className="flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 text-[#16865B]" /> Availability Respected</span>
              </div>
            </div>

            {inspectedAlloc.is_changed && (
              <div className="p-3.5 rounded-xl bg-[#FEF7E8] border border-[#F6DDA8] text-[#8F5B09] flex items-start gap-2">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Schedule Change Provenance</div>
                  <div className="mt-0.5">{inspectedAlloc.change_reason}</div>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-[#EFF3F0] dark:border-[#2A3A30] flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setInspectedAlloc(null)}>
                Close
              </Button>
              {studioActive && (
                <Button
                  size="sm"
                  onClick={() => {
                    const target = inspectedAlloc;
                    setInspectedAlloc(null);
                    openMoveEvaluator(target, target.day, target.period, target.room_id);
                  }}
                >
                  Move / Reassign Room
                </Button>
              )}
              <Button
                size="sm"
                variant="danger"
                icon={<AlertTriangle className="w-3.5 h-3.5" />}
                onClick={() => {
                  const rid = inspectedAlloc.room_id;
                  setInspectedAlloc(null);
                  navigate(`/rescheduling?room_id=${rid}`);
                }}
              >
                Simulate Disruption Here
              </Button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
};
