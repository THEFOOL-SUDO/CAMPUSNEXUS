import React, { Suspense, useCallback, useDeferredValue, useEffect, useState, useTransition } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Box,
  Building2,
  Flame,
  Grid,
  Layers,
  Pencil,
  ShieldAlert,
} from "lucide-react";
import { api } from "../api/client";
import { CampusEditorModal } from "../components/digital-twin/CampusEditorModal";
import { CampusFloorPlan2D } from "../components/digital-twin/CampusFloorPlan2D";
import { RoomDetailDrawer } from "../components/digital-twin/RoomDetailDrawer";
import {
  DAYS,
  DigitalTwinPayload,
  PERIODS,
  RoomRecord,
  RoomStatus,
  STATUS_META,
} from "../components/digital-twin/types";
import { ActiveFilterChip, ActiveFilterPills } from "../components/ui/ActiveFilterPills";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { ErrorState } from "../components/ui/ErrorState";
import { FilterBar, SearchInput } from "../components/ui/FilterBar";
import { PageHeader } from "../components/ui/PageHeader";
import { DashboardSkeleton } from "../components/ui/Skeleton";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";

const LazyCampusScene3D = React.lazy(() =>
  import("../components/digital-twin/CampusScene3D").then((m) => ({ default: m.CampusScene3D }))
);

export const DigitalTwinPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const { workspace, workspaceRevision, isDemo } = useWorkspace();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [twin, setTwin] = useState<DigitalTwinPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Filters synchronized with URL
  const [day, setDay] = useState(Number(searchParams.get("day") ?? 0));
  const [period, setPeriod] = useState(Number(searchParams.get("period") ?? 1));
  const [versionId, setVersionId] = useState<number | undefined>(
    searchParams.get("version") ? Number(searchParams.get("version")) : undefined
  );
  const [selectedBuilding, setSelectedBuilding] = useState<string>(searchParams.get("building") || "ALL");
  const [selectedFloor, setSelectedFloor] = useState<number>(Number(searchParams.get("floor") ?? -1));
  const [departmentFilter, setDepartmentFilter] = useState<string>(searchParams.get("dept") || "ALL");
  const [roomTypeFilter, setRoomTypeFilter] = useState<string>(searchParams.get("type") || "ALL");
  const [statusFilter, setStatusFilter] = useState<string>(searchParams.get("status") || "ALL");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);

  const [viewMode, setViewMode] = useState<"3d" | "2d">(
    searchParams.get("view") === "2d" ? "2d" : "3d"
  );
  const [webglFallbackReason, setWebglFallbackReason] = useState<string | null>(null);
  const [viewOverlay, setViewOverlay] = useState<"status" | "heatmap">(
    searchParams.get("overlay") === "heatmap" ? "heatmap" : "status"
  );
  const [calendarDate, setCalendarDate] = useState<string>("");
  const [calendarBanner, setCalendarBanner] = useState<{ banner: string; isWorking: boolean } | null>(null);

  // Drawers & Modals
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorRoom, setEditorRoom] = useState<RoomRecord | null>(null);

  useEffect(() => {
    const next = new URLSearchParams();
    next.set("day", String(day));
    next.set("period", String(period));
    if (versionId) next.set("version", String(versionId));
    if (selectedBuilding !== "ALL") next.set("building", selectedBuilding);
    if (selectedFloor !== -1) next.set("floor", String(selectedFloor));
    if (departmentFilter !== "ALL") next.set("dept", departmentFilter);
    if (roomTypeFilter !== "ALL") next.set("type", roomTypeFilter);
    if (statusFilter !== "ALL") next.set("status", statusFilter);
    if (viewOverlay !== "status") next.set("overlay", viewOverlay);
    if (viewMode !== "3d") next.set("view", viewMode);
    setSearchParams(next, { replace: true });
  }, [
    day,
    period,
    versionId,
    selectedBuilding,
    selectedFloor,
    departmentFilter,
    roomTypeFilter,
    statusFilter,
    viewOverlay,
    viewMode,
    setSearchParams,
  ]);

  const load = useCallback(async () => {
    setLoading((prev) => (!twin ? true : prev));
    setErrorMsg(null);
    try {
      const res: DigitalTwinPayload = await api.getDigitalTwin({
        day,
        period,
        version_id: versionId,
        building: selectedBuilding,
        floor: selectedFloor,
        department: departmentFilter,
        room_type: roomTypeFilter,
        status: statusFilter,
      });
      setTwin(res);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to load Digital Twin state.");
    } finally {
      setLoading(false);
    }
  }, [
    day,
    period,
    versionId,
    selectedBuilding,
    selectedFloor,
    departmentFilter,
    roomTypeFilter,
    statusFilter,
    workspace,
    workspaceRevision,
  ]);

  useEffect(() => {
    load();
  }, [load]);

  const handleWebGLFallback = useCallback((reason: string) => {
    setWebglFallbackReason(reason);
    setViewMode("2d");
  }, []);

  const handleSelectRoom = (id: number) => {
    setSelectedRoomId(id);
    setDrawerOpen(true);
  };

  const handleMarkUnavailable = async (room: RoomRecord) => {
    setBusy(true);
    try {
      const dis = await api.createDisruption({
        disruption_type: room.room_type === "laboratory" ? "laboratory_unavailable" : "classroom_unavailable",
        resource_type: "room",
        resource_id: room.id,
        reason: `Maintenance outage triggered from Campus Digital Twin (${room.name})`,
        severity: "critical",
        start_day: 0,
        end_day: 4,
        affected_periods: [1, 2, 3, 4, 5, 6, 7, 8],
      });
      pushToast({
        type: "info",
        title: `${room.name} Marked Unavailable`,
        description: `${dis.affected_sessions_count} session(s) impacted. Opening Emergency Rescheduling...`,
      });
      setDrawerOpen(false);
      await load();
      navigate("/rescheduling");
    } catch (err: any) {
      pushToast({ type: "error", title: "Operation failed", description: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreRoom = async (room: RoomRecord) => {
    setBusy(true);
    try {
      await api.updateRoom(room.id, { is_available: true, unavailable_reason: null });
      pushToast({ type: "success", title: `${room.name} restored to Available` });
      await load();
    } catch (err: any) {
      pushToast({ type: "error", title: "Restore failed", description: err.message });
    } finally {
      setBusy(false);
    }
  };

  if (loading && !twin) {
    return (
      <div>
        <PageHeader
          eyebrow="Campus & Spatial Twin"
          title="3D Campus Digital Twin"
          subtitle="Loading procedural blocks, floor cutaway coordinates, and active schedule occupancy..."
        />
        <DashboardSkeleton />
      </div>
    );
  }

  if (errorMsg && !twin) {
    return (
      <div>
        <PageHeader eyebrow="Campus & Spatial Twin" title="3D Campus Digital Twin" />
        <ErrorState message={errorMsg} onRetry={load} />
      </div>
    );
  }

  const rooms: RoomRecord[] = (twin?.rooms || []).filter((r) => {
    if (!deferredSearch.trim()) return true;
    const q = deferredSearch.toLowerCase();
    return (
      r.name.toLowerCase().includes(q) ||
      r.room_code.toLowerCase().includes(q) ||
      r.building.toLowerCase().includes(q)
    );
  });

  const buildings = twin?.buildings || [];
  const summary = twin?.summary || { available: 0, occupied: 0, upcoming: 0, unavailable: 0 };
  const activeRoom = rooms.find((r) => r.id === selectedRoomId) || twin?.rooms.find((r) => r.id === selectedRoomId) || null;
  const effectiveView = webglFallbackReason ? "2d" : viewMode;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Campus & Spatial Operations"
        title="3D Campus Digital Twin"
        subtitle="RMKCET-inspired procedural 3D campus & architectural floor plans backed live by active timetable allocations and disruption logs"
        badge={
          <div className="flex flex-wrap items-center gap-1.5">
            {twin?.selected_version ? (
              <Badge tone="green" dot>
                v{twin.selected_version.version_number} • {twin.selected_version.solver_status}
              </Badge>
            ) : (
              <Badge tone="amber">No Active Schedule</Badge>
            )}
            <Badge tone={isDemo ? "amber" : "blue"}>
              {isDemo ? "Estimated Synthetic Topology" : "Real Institution Workspace"}
            </Badge>
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* 3D vs 2D Toggle */}
            <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-[#DCE4DE]">
              <button
                type="button"
                disabled={!!webglFallbackReason}
                onClick={() => setViewMode("3d")}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 disabled:opacity-45 ${
                  effectiveView === "3d" ? "bg-[#0F5132] text-white" : "text-[#586962]"
                }`}
              >
                <Box className="w-3.5 h-3.5" /> 3D Scene
              </button>
              <button
                type="button"
                onClick={() => setViewMode("2d")}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 ${
                  effectiveView === "2d" ? "bg-[#0F5132] text-white" : "text-[#586962]"
                }`}
              >
                <Grid className="w-3.5 h-3.5" /> 2D Blueprint
              </button>
            </div>

            {/* Occupancy vs Heatmap Overlay */}
            <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-[#DCE4DE]">
              <button
                type="button"
                onClick={() => setViewOverlay("status")}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 ${
                  viewOverlay === "status" ? "bg-[#17211C] text-white" : "text-[#586962]"
                }`}
              >
                <Layers className="w-3.5 h-3.5" /> Live Status
              </button>
              <button
                type="button"
                onClick={() => setViewOverlay("heatmap")}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 ${
                  viewOverlay === "heatmap" ? "bg-[#16865B] text-white" : "text-[#586962]"
                }`}
              >
                <Flame className="w-3.5 h-3.5" /> Heatmap
              </button>
            </div>

            <Button
              size="sm"
              variant="outline"
              icon={<Pencil className="w-3.5 h-3.5" />}
              onClick={() => {
                setEditorRoom(null);
                setEditorOpen(true);
              }}
            >
              Campus Editor
            </Button>
          </div>
        }
      />

      {/* Geometry Provenance & RMKCET Data-Honesty Disclosure */}
      {calendarBanner && (
        <div
          className={`rounded-xl border px-4 py-2.5 flex items-center justify-between gap-2 text-xs ${
            calendarBanner.isWorking
              ? "border-[#BFE3D2] bg-[#E9F5EF] text-[#0F5132]"
              : "border-[#F5B7B7] bg-[#FEF0F0] text-[#991B1B]"
          }`}
        >
          <span className="font-semibold">Calendar Date ({calendarDate}): {calendarBanner.banner}</span>
          <button
            type="button"
            onClick={() => {
              setCalendarDate("");
              setCalendarBanner(null);
            }}
            className="underline text-[11px] font-semibold"
          >
            Clear Date
          </button>
        </div>
      )}
      <div className="rounded-xl border border-[#DCE4DE] bg-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-[#3D4F49]">
          <ShieldAlert className="w-4 h-4 text-[#D99B32] shrink-0" />
          <span>
            <strong className="text-[#17211C]">{twin?.geometry_notice}</strong> — Building coordinates &amp; footprints are design placeholders visually inspired by campus architecture, not surveyed measurements.
          </span>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-semibold text-[#586962]">
          <span>Estimated: {twin?.provenance_summary?.estimated ?? 0}</span>
          <span>•</span>
          <span>Uploaded: {twin?.provenance_summary?.uploaded ?? 0}</span>
          <span>•</span>
          <span>Verified: {twin?.provenance_summary?.verified ?? 0}</span>
        </div>
      </div>

      {/* Time Slice, Building, Floor & Resource Filters */}
      <FilterBar
        right={
          isPending && <span className="text-[11px] font-medium text-[#16865B]">Updating slice...</span>
        }
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search room code or name..."
          className="w-full sm:w-52"
        />

        <input
          type="date"
          aria-label="Calendar Date Overlay"
          value={calendarDate}
          onChange={async (e) => {
            const val = e.target.value;
            setCalendarDate(val);
            if (!val) {
              setCalendarBanner(null);
              return;
            }
            try {
              const eff = await api.getEffectiveSchedule({ date: val });
              setCalendarBanner({ banner: eff.status_banner, isWorking: Boolean(eff.is_working_day) });
              if (eff.effective_day_index !== null && eff.effective_day_index !== undefined) {
                startTransition(() => setDay(eff.effective_day_index));
              }
            } catch {
              setCalendarBanner(null);
            }
          }}
          className="h-9 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-xs text-[#17211C]"
          title="Optional calendar date to apply holidays or special working Saturdays"
        />

        <select
          aria-label="Day of Week"
          value={day}
          onChange={(e) => startTransition(() => setDay(Number(e.target.value)))}
          className="h-9 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-xs text-[#17211C]"
        >
          {DAYS.map((dName, idx) => (
            <option key={dName} value={idx}>
              {dName}
            </option>
          ))}
        </select>

        <select
          aria-label="Period Slot"
          value={period}
          onChange={(e) => startTransition(() => setPeriod(Number(e.target.value)))}
          className="h-9 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-xs text-[#17211C]"
        >
          {PERIODS.map((p) => (
            <option key={p.p} value={p.p}>
              {p.label}
            </option>
          ))}
        </select>

        {twin?.available_versions && twin.available_versions.length > 0 && (
          <select
            aria-label="Timetable Version"
            value={versionId ?? twin.selected_version?.id ?? ""}
            onChange={(e) =>
              startTransition(() => setVersionId(e.target.value ? Number(e.target.value) : undefined))
            }
            className="h-9 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-xs text-[#17211C]"
          >
            {twin.available_versions.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.version_number} {v.is_active ? "(Active)" : ""} — {v.solver_status}
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="Building Filter"
          value={selectedBuilding}
          onChange={(e) =>
            startTransition(() => {
              setSelectedBuilding(e.target.value);
              setSelectedFloor(-1);
            })
          }
          className="h-9 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-xs text-[#17211C]"
        >
          <option value="ALL">All Buildings</option>
          {buildings.map((b) => (
            <option key={b.id} value={b.name}>
              {b.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Floor Cutaway Filter"
          value={selectedFloor}
          onChange={(e) => startTransition(() => setSelectedFloor(Number(e.target.value)))}
          className="h-9 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-xs text-[#17211C]"
        >
          <option value={-1}>All Storeys (Exterior)</option>
          <option value={1}>Floor 1 Cutaway</option>
          <option value={2}>Floor 2 Cutaway</option>
          <option value={3}>Floor 3 Cutaway</option>
        </select>

        <select
          aria-label="Department Filter"
          value={departmentFilter}
          onChange={(e) => startTransition(() => setDepartmentFilter(e.target.value))}
          className="h-9 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-xs text-[#17211C]"
        >
          <option value="ALL">All Departments</option>
          {(twin?.departments || []).map((dept) => (
            <option key={dept} value={dept}>
              {dept}
            </option>
          ))}
        </select>

        <select
          aria-label="Room Type Filter"
          value={roomTypeFilter}
          onChange={(e) => startTransition(() => setRoomTypeFilter(e.target.value))}
          className="h-9 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-xs text-[#17211C]"
        >
          <option value="ALL">Classrooms &amp; Labs</option>
          <option value="classroom">Classrooms Only</option>
          <option value="laboratory">Laboratories Only</option>
        </select>

        <select
          aria-label="Status Filter"
          value={statusFilter}
          onChange={(e) => startTransition(() => setStatusFilter(e.target.value))}
          className="h-9 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-xs text-[#17211C]"
        >
          <option value="ALL">All Statuses</option>
          <option value="available">Available</option>
          <option value="occupied">Occupied</option>
          <option value="upcoming">Upcoming</option>
          <option value="unavailable">Maintenance</option>
        </select>
      </FilterBar>

      <ActiveFilterPills
        chips={[
          ...(search.trim()
            ? [
                {
                  key: "search",
                  label: "Query",
                  value: search.trim(),
                  onRemove: () => setSearch(""),
                } satisfies ActiveFilterChip,
              ]
            : []),
          ...(selectedBuilding !== "ALL"
            ? [
                {
                  key: "building",
                  label: "Building",
                  value: selectedBuilding,
                  onRemove: () =>
                    startTransition(() => {
                      setSelectedBuilding("ALL");
                      setSelectedFloor(-1);
                    }),
                } satisfies ActiveFilterChip,
              ]
            : []),
          ...(selectedFloor !== -1
            ? [
                {
                  key: "floor",
                  label: "Floor",
                  value: `F${selectedFloor}`,
                  onRemove: () => startTransition(() => setSelectedFloor(-1)),
                } satisfies ActiveFilterChip,
              ]
            : []),
          ...(departmentFilter !== "ALL"
            ? [
                {
                  key: "dept",
                  label: "Dept",
                  value: departmentFilter,
                  onRemove: () => startTransition(() => setDepartmentFilter("ALL")),
                } satisfies ActiveFilterChip,
              ]
            : []),
          ...(roomTypeFilter !== "ALL"
            ? [
                {
                  key: "type",
                  label: "Type",
                  value: roomTypeFilter,
                  onRemove: () => startTransition(() => setRoomTypeFilter("ALL")),
                } satisfies ActiveFilterChip,
              ]
            : []),
          ...(statusFilter !== "ALL"
            ? [
                {
                  key: "status",
                  label: "Status",
                  value: statusFilter,
                  onRemove: () => startTransition(() => setStatusFilter("ALL")),
                } satisfies ActiveFilterChip,
              ]
            : []),
        ]}
        onClearAll={() =>
          startTransition(() => {
            setSearch("");
            setSelectedBuilding("ALL");
            setSelectedFloor(-1);
            setDepartmentFilter("ALL");
            setRoomTypeFilter("ALL");
            setStatusFilter("ALL");
          })
        }
      />

      {/* Accessible Legend & Instant Live Status Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {(["occupied", "available", "upcoming", "unavailable"] as RoomStatus[]).map((key) => {
          const meta = STATUS_META[key];
          return (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter((prev) => (prev === key ? "ALL" : key))}
              className={`bg-white rounded-xl border px-3.5 py-2.5 text-left flex items-center justify-between transition-all hover:shadow-sm ${
                statusFilter === key ? "border-[#0F5132] ring-1 ring-[#0F5132]" : "border-[#DCE4DE]"
              }`}
            >
              <div>
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: meta.hex3d }}
                  />
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#586962]">
                    {meta.label}
                  </span>
                </div>
                <div className="text-lg font-extrabold text-[#17211C] tabular-nums mt-0.5">
                  {summary[key] ?? 0}
                </div>
              </div>
              <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-[#F3F6F4] border border-[#DCE4DE] text-[#17211C]">
                {meta.shortTag}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main 3D Architectural Viewport or 2D Blueprint */}
      {effectiveView === "3d" && twin ? (
        <div className="space-y-4">
          <Suspense
            fallback={
              <div className="h-[460px] rounded-xl border border-[#DCE4DE] bg-white flex flex-col items-center justify-center gap-2 text-xs text-[#586962]">
                <div className="w-7 h-7 rounded-full border-2 border-[#16865B] border-t-transparent animate-spin" />
                <span>Initializing Three.js 3D Campus Engine...</span>
              </div>
            }
          >
            <LazyCampusScene3D
              buildings={buildings}
              campusZones={twin.campus_zones || []}
              rooms={rooms}
              selectedBuilding={selectedBuilding}
              selectedFloor={selectedFloor}
              selectedRoomId={selectedRoomId}
              viewOverlay={viewOverlay}
              geometryNotice={twin.geometry_notice}
              onSelectBuilding={(bName) =>
                startTransition(() => setSelectedBuilding(bName))
              }
              onSelectFloor={(fNum) => startTransition(() => setSelectedFloor(fNum))}
              onSelectRoom={handleSelectRoom}
              onWebGLFallback={handleWebGLFallback}
            />
          </Suspense>

          {/* Compact Selectable Floor/Room Strip right under 3D Viewport */}
          <Card>
            <CardHeader
              title={`Interactive Room Directory (${rooms.length} matching room bays)`}
              subtitle="Click any room pill to open live schedule telemetry, weekly matrix, or maintenance controls — or switch to Floor Cutaway above to click 3D room volumes directly."
            />
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-2">
              {rooms.map((r) => {
                const meta = STATUS_META[r.status as RoomStatus] || STATUS_META.available;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleSelectRoom(r.id)}
                    style={{
                      backgroundColor: meta.fill,
                      borderColor: r.id === selectedRoomId ? "#0F5132" : meta.stroke,
                    }}
                    className={`rounded-lg border p-2 text-left transition-all hover:shadow-sm ${
                      r.id === selectedRoomId ? "ring-2 ring-[#0F5132]" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-[#17211C] truncate">{r.room_code}</span>
                      <span className="text-[9px] font-bold px-1 rounded bg-white/80 text-[#17211C]">
                        F{r.floor}
                      </span>
                    </div>
                    <div className="text-[10px] text-[#3D4F49] truncate mt-0.5">{r.name}</div>
                  </button>
                );
              })}
            </div>
          </Card>
        </div>
      ) : (
        twin && (
          <CampusFloorPlan2D
            buildings={buildings}
            campusZones={twin.campus_zones || []}
            rooms={rooms}
            selectedBuilding={selectedBuilding}
            selectedFloor={selectedFloor}
            selectedRoomId={selectedRoomId}
            viewOverlay={viewOverlay}
            fallbackReason={webglFallbackReason}
            onSelectBuilding={(bName) => startTransition(() => setSelectedBuilding(bName))}
            onSelectFloor={(fNum) => startTransition(() => setSelectedFloor(fNum))}
            onSelectRoom={handleSelectRoom}
          />
        )
      )}

      {/* Building Cards + Weekly Campus Demand Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Weekly Slot Demand Heatmap"
            subtitle="Occupied room count per period across the campus (click any cell to jump time slice)"
          />
          <div className="overflow-x-auto">
            <div className="min-w-[520px] space-y-1.5">
              <div className="grid grid-cols-9 gap-1.5 text-[10px] font-semibold text-[#586962]">
                <div>Day</div>
                {PERIODS.map((p) => (
                  <div key={p.p} className="text-center">
                    P{p.p}
                  </div>
                ))}
              </div>
              {(twin?.slot_heatmap || []).map((row) => (
                <div key={row.day} className="grid grid-cols-9 gap-1.5 items-center">
                  <div className="text-xs font-semibold text-[#17211C]">{row.day.slice(0, 3)}</div>
                  {row.periods.map((cell) => {
                    const isCurrent = row.day_index === day && cell.period === period;
                    const ratio = Math.min(1, cell.occupied_rooms / Math.max(1, twin?.rooms.length || 30));
                    const bg =
                      cell.occupied_rooms === 0
                        ? "#F3F6F4"
                        : ratio < 0.35
                        ? "#DCEFE5"
                        : ratio < 0.7
                        ? "#74C49B"
                        : "#0F5132";
                    const fg = ratio >= 0.7 ? "#FFFFFF" : "#17211C";
                    return (
                      <button
                        key={cell.period}
                        type="button"
                        onClick={() => {
                          setDay(row.day_index);
                          setPeriod(cell.period);
                        }}
                        style={{ backgroundColor: bg, color: fg }}
                        className={`h-8 rounded-md text-xs font-bold tabular-nums transition-transform hover:scale-[1.03] ${
                          isCurrent ? "ring-2 ring-[#17211C] ring-offset-1" : "border border-[#DCE4DE]"
                        }`}
                      >
                        {cell.occupied_rooms}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Building Utilization Summary" subtitle="Click a block to focus camera & filter" />
          <div className="space-y-2.5">
            {buildings.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() =>
                  startTransition(() => {
                    setSelectedBuilding((prev) => (prev === b.name ? "ALL" : b.name));
                    setSelectedFloor(-1);
                  })
                }
                className={`w-full text-left p-3 rounded-lg border transition-colors ${
                  selectedBuilding === b.name
                    ? "bg-[#E9F5EF] border-[#0F5132]"
                    : "bg-[#F8FAF8] border-[#DCE4DE] hover:bg-[#F1F6F3]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-xs text-[#17211C]">
                    <Building2 className="w-3.5 h-3.5 text-[#0F5132]" />
                    {b.name}
                  </div>
                  <span className="text-xs font-bold text-[#0F5132]">{b.stats.utilization_pct}%</span>
                </div>
                <div className="text-[11px] text-[#586962] mt-1">
                  {b.schematic_floors} floors • {b.stats.occupied} occupied • {b.stats.available} open
                  {b.stats.unavailable > 0 ? ` • ${b.stats.unavailable} down` : ""}
                </div>
              </button>
            ))}
          </div>
        </Card>
      </div>

      {/* Room Detail Slide-over Sheet */}
      <RoomDetailDrawer
        open={drawerOpen && !!activeRoom}
        onClose={() => setDrawerOpen(false)}
        room={activeRoom}
        day={day}
        period={period}
        busy={busy}
        onSelectSlot={(dIdx, pNum) => {
          setDay(dIdx);
          setPeriod(pNum);
        }}
        onMarkUnavailable={handleMarkUnavailable}
        onRestoreRoom={handleRestoreRoom}
        onEditGeometry={(room) => {
          setDrawerOpen(false);
          setEditorRoom(room);
          setEditorOpen(true);
        }}
      />

      {/* Campus Schematic Editor Modal */}
      <CampusEditorModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        buildings={buildings}
        initialRoom={editorRoom}
        onSaved={load}
      />
    </div>
  );
};
