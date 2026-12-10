import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FlaskConical,
  Play,
  RefreshCw,
  Server,
  Upload,
  XCircle,
} from "lucide-react";
import { api } from "../api/client";
import { Badge, StatusBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { ColumnDef, DataTable } from "../components/ui/DataTable";
import { FilterBar } from "../components/ui/FilterBar";
import { PageHeader } from "../components/ui/PageHeader";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";
import { RoomItem } from "../types";

const SAMPLE_ROOMS_CSV = `room_code,name,building,floor,capacity,room_type
RM-C101,Classroom C-101,Academic Block B,2,64,classroom
RM-C102,Seminar Hall C-102,Academic Block B,2,90,seminar_hall`;

export const JobsMonitorPage: React.FC = () => {
  const [health, setHealth] = useState<any>(null);
  const [jobs, setJobs] = useState<any[]>([]);
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [simRoomIds, setSimRoomIds] = useState<number[]>([]);
  const [simTitle, setSimTitle] = useState("Lab Outage What-If Simulation");
  const [importEntity, setImportEntity] = useState<"rooms" | "faculty">("rooms");
  const [csvText, setCsvText] = useState(SAMPLE_ROOMS_CSV);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { workspace, workspaceRevision } = useWorkspace();

  const loadAll = async () => {
    try {
      const [h, j, r] = await Promise.all([api.getJobsHealth(), api.getJobs(50), api.getRooms()]);
      setHealth(h);
      setJobs(j);
      setRooms(r);
      if (simRoomIds.length === 0 && r.length > 0) {
        const cseLab = r.find((x: RoomItem) => x.room_code === "LAB-CSE01");
        if (cseLab) setSimRoomIds([cseLab.id]);
      }
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to load job queue", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [workspace, workspaceRevision]);

  useEffect(() => {
    const hasActive = jobs.some((j) => ["QUEUED", "RUNNING", "VALIDATING"].includes(j.status));
    if (!hasActive) return;
    const timer = setInterval(loadAll, 1500);
    return () => clearInterval(timer);
  }, [jobs]);

  const handleCancel = async (jobUuid: string) => {
    try {
      await api.cancelJob(jobUuid);
      pushToast({ type: "info", title: "Queued job cancelled" });
      await loadAll();
    } catch (err: any) {
      pushToast({ type: "error", title: "Cancel failed", description: err.message });
    }
  };

  const handleRunWhatIf = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction("sim");
    try {
      const job = await api.enqueueWhatIf({
        title: simTitle,
        room_ids: simRoomIds,
        faculty_ids: [],
        timeout_seconds: 15,
      });
      pushToast({
        type: "info",
        title: `What-If Simulation Queued (${job.status})`,
        description: `Job ${job.job_uuid.slice(0, 8)} dispatched to Celery.`,
      });
      await loadAll();
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to queue simulation", description: err.message });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction("import");
    try {
      const job = await api.enqueueBulkImport({
        entity_type: importEntity,
        csv_content: csvText,
      });
      pushToast({
        type: "info",
        title: `Bulk Import Queued (${job.status})`,
        description: `Job ${job.job_uuid.slice(0, 8)} dispatched to Celery.`,
      });
      await loadAll();
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to queue bulk import", description: err.message });
    } finally {
      setBusyAction(null);
    }
  };

  const toggleSimRoom = (id: number) =>
    setSimRoomIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const filteredJobs = jobs.filter((j) => {
    if (statusFilter !== "ALL" && j.status !== statusFilter) return false;
    if (typeFilter !== "ALL" && j.task_type !== typeFilter) return false;
    return true;
  });

  const latestSim = jobs.find((j) => j.task_type === "what_if_simulation" && j.status === "COMPLETED");

  const columns: ColumnDef<any>[] = [
    {
      key: "job_uuid",
      header: "Job ID",
      sortValue: (j) => j.job_uuid,
      render: (j) => <span className="font-mono text-[11px] font-semibold">{j.job_uuid.slice(0, 8)}</span>,
    },
    {
      key: "task_type",
      header: "Task Type",
      sortValue: (j) => j.task_type,
      render: (j) => <span className="font-medium capitalize">{j.task_type.replace(/_/g, " ")}</span>,
    },
    {
      key: "status",
      header: "Persisted State",
      sortValue: (j) => j.status,
      render: (j) => (
        <div className="flex items-center gap-1.5">
          <StatusBadge
            status={j.status === "COMPLETED" ? "ACTIVE" : j.status === "VALIDATING" ? "PROPOSED" : j.status}
          />
          <span className="text-[10px] font-semibold text-[#586962]">{j.status}</span>
        </div>
      ),
    },
    {
      key: "stage",
      header: "Measured Stage & Diagnostics",
      render: (j) => (
        <div className="max-w-sm">
          <div className="text-[#17211C]">{j.stage}</div>
          {j.error_message && <div className="text-[11px] text-[#C93B3B] mt-0.5">{j.error_message}</div>}
        </div>
      ),
    },
    {
      key: "timestamps",
      header: "Submitted / Completed",
      render: (j) => (
        <div className="text-[11px] text-[#586962] tabular-nums whitespace-nowrap">
          <div>{j.created_at ? new Date(j.created_at).toLocaleTimeString() : "-"}</div>
          <div>{j.completed_at ? new Date(j.completed_at).toLocaleTimeString() : "In progress"}</div>
        </div>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (j) => (
        <div className="space-x-1.5 whitespace-nowrap">
          {j.status === "QUEUED" && (
            <Button
              size="sm"
              variant="ghost"
              icon={<XCircle className="w-3.5 h-3.5 text-[#C93B3B]" />}
              onClick={() => handleCancel(j.job_uuid)}
            >
              Cancel
            </Button>
          )}
          {j.status === "COMPLETED" && j.result?.download_url && (
            <a
              href={j.result.download_url}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-[#0F5132] text-white text-[11px] font-medium"
            >
              <Download className="w-3 h-3" /> Download
            </a>
          )}
          {j.status === "COMPLETED" && j.result?.route && (
            <Button
              size="sm"
              variant="outline"
              icon={<CheckCircle2 className="w-3 h-3 text-[#0F5132]" />}
              onClick={() => navigate(j.result.route)}
            >
              Inspect
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: "Intelligence" }, { label: "Background Jobs" }]}
        title="Background Jobs, Simulations & Broker Health"
        subtitle="Redis + Celery asynchronous OR-Tools execution with persistent SQLite job tracking and atomic safety locks"
        badge={
          health ? (
            <Badge
              tone={health.status === "healthy" ? "green" : health.status === "degraded" ? "amber" : "red"}
              dot
            >
              {health.status === "healthy"
                ? `Redis Online • ${health.workers_online} Celery Worker(s)`
                : health.status === "degraded"
                ? "Redis Online • 0 Celery Workers"
                : "Redis Broker Unavailable"}
            </Badge>
          ) : null
        }
        actions={
          <Button variant="outline" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={loadAll}>
            Refresh Queue
          </Button>
        }
      />

      {health && health.status !== "healthy" && (
        <Card className="border-[#F7C5C5] bg-[#FEF6F6]">
          <div className="flex items-start gap-3 text-xs text-[#7F1D1D]">
            <AlertTriangle className="w-5 h-5 shrink-0 text-[#C93B3B]" />
            <div className="space-y-1">
              <div className="font-semibold text-sm">
                {health.redis_reachable
                  ? "Celery Worker Offline — Tasks remain QUEUED in SQLite/Redis until worker starts"
                  : "Redis Message Broker Unreachable — Async task submission is blocked safely"}
              </div>
              <p>
                Broker URL: <code>{health.broker_url}</code> {health.redis_error ? `(${health.redis_error})` : ""}
              </p>
              <p className="text-[11px]">
                Start commands: <code>docker compose up -d redis</code> and{" "}
                <code>.venv/bin/celery -A app.celery_app worker --loglevel=info --concurrency=2</code>
              </p>
            </div>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader
            title="Non-Destructive What-If Simulation"
            subtitle="Simulate room/lab outages in Celery without modifying the active timetable"
            action={<FlaskConical className="w-4 h-4 text-[#2563EB]" />}
          />
          <form onSubmit={handleRunWhatIf} className="space-y-3 text-xs">
            <div>
              <label className="block font-medium mb-1">Simulation Label</label>
              <input
                value={simTitle}
                onChange={(e) => setSimTitle(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Hypothetical Offline Rooms / Labs</label>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 rounded-lg border border-[#DCE4DE] bg-[#F8FAF8]">
                {rooms.slice(0, 12).map((r) => (
                  <button
                    type="button"
                    key={r.id}
                    onClick={() => toggleSimRoom(r.id)}
                    className={`px-2 py-1 rounded text-[11px] font-medium border ${
                      simRoomIds.includes(r.id)
                        ? "bg-[#0F5132] text-white border-[#0F5132]"
                        : "bg-white text-[#42524B] border-[#DCE4DE]"
                    }`}
                  >
                    {r.name}
                  </button>
                ))}
              </div>
            </div>
            <Button type="submit" loading={busyAction === "sim"} icon={<Play className="w-3.5 h-3.5" />}>
              Queue What-If Simulation (HTTP 202)
            </Button>
          </form>

          {latestSim?.result && (
            <div className="mt-4 p-3 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-xs space-y-1">
              <div className="font-semibold text-[#1E3A8A]">
                Latest Simulation: {latestSim.result.simulation_title} ({latestSim.result.solver_status})
              </div>
              <div className="text-[#42524B]">
                Feasible: <strong>{latestSim.result.feasible ? "Yes" : "No"}</strong> •{" "}
                Relocated: <strong>{latestSim.result.changed_count}</strong> •{" "}
                Preserved: <strong>{latestSim.result.preserved_count}</strong> •{" "}
                Duration: <strong>{latestSim.result.solve_time_ms} ms</strong>
              </div>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Async CSV Bulk Import"
            subtitle="Validate and import rooms or faculty inside an atomic Celery SQLite transaction"
            action={<Upload className="w-4 h-4 text-[#0F5132]" />}
          />
          <form onSubmit={handleRunImport} className="space-y-3 text-xs">
            <div className="flex items-center gap-3">
              <label className="font-medium">Entity Type:</label>
              <select
                value={importEntity}
                onChange={(e) => setImportEntity(e.target.value as any)}
                className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] bg-white"
              >
                <option value="rooms">Rooms / Laboratories</option>
                <option value="faculty">Faculty Members</option>
              </select>
            </div>
            <textarea
              rows={4}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-[#DCE4DE] font-mono text-[11px]"
            />
            <Button type="submit" variant="outline" loading={busyAction === "import"} icon={<Upload className="w-3.5 h-3.5" />}>
              Queue Bulk CSV Import (HTTP 202)
            </Button>
          </form>
        </Card>
      </div>

      <FilterBar>
        <span className="text-xs font-semibold text-[#17211C] inline-flex items-center gap-1.5">
          <Server className="w-4 h-4 text-[#0F5132]" /> Persistent SQLite Job History
        </span>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter job status"
          className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-xs"
        >
          <option value="ALL">All States</option>
          {["QUEUED", "RUNNING", "VALIDATING", "COMPLETED", "FAILED", "CANCELLED"].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter task type"
          className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-xs"
        >
          <option value="ALL">All Task Types</option>
          {["generate_timetable", "emergency_reschedule", "what_if_simulation", "generate_report", "bulk_import"].map((t) => (
            <option key={t} value={t}>{t.replace(/_/g, " ")}</option>
          ))}
        </select>
      </FilterBar>

      <DataTable
        data={filteredJobs}
        columns={columns}
        rowKey={(j) => j.job_uuid}
        loading={loading}
        emptyTitle="No matching background jobs"
        emptyDescription="Submit an optimization, what-if simulation, report export, or CSV import job to monitor real execution stages."
      />
    </div>
  );
};
