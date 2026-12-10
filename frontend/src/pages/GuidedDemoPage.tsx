import React, { useEffect, useState } from "react";
import { CheckCircle2, PlayCircle, RotateCcw, ShieldAlert } from "lucide-react";
import { api } from "../api/client";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";

export const GuidedDemoPage: React.FC = () => {
  const { workspace, setWorkspace, bumpRevision, tier } = useWorkspace();
  const { pushToast } = useToast();

  const [executions, setExecutions] = useState<any[]>([]);
  const [activeRun, setActiveRun] = useState<any | null>(null);
  const [running, setRunning] = useState(false);
  const [resetting, setResetting] = useState(false);

  const loadHistory = async () => {
    try {
      const rows = await api.listDemoExecutions();
      setExecutions(rows || []);
      if (rows?.length && !activeRun) {
        setActiveRun(rows[0]);
      }
    } catch {
      // ignore if non-admin
    }
  };

  useEffect(() => {
    if (tier === "ADMIN") {
      loadHistory();
    }
  }, [tier]);

  const handleRunGuidedDemo = async () => {
    if (workspace !== "demo") {
      setWorkspace("demo");
    }
    setRunning(true);
    try {
      const res = await api.runGuidedDemo();
      setActiveRun(res);
      pushToast({
        type: "success",
        title: "18-Step Guided Demo Completed",
        description: `Executed all ${res.completed_steps}/18 workflows inside isolated Demo SQLite (${res.summary?.duration_ms || 0} ms).`,
      });
      await loadHistory();
      bumpRevision();
    } catch (err: any) {
      pushToast({ type: "error", title: "Guided Demo blocked", description: err.message });
    } finally {
      setRunning(false);
    }
  };

  const handleResetDemo = async () => {
    setResetting(true);
    try {
      await api.resetDemoWorkspace();
      bumpRevision();
      pushToast({
        type: "success",
        title: "Demo Workspace Reset Complete",
        description: "Real Institution records remained strictly untouched.",
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Reset failed", description: err.message });
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      <PageHeader
        breadcrumbs={[{ label: "Intelligence" }, { label: "18-Step Guided Demo" }]}
        title="Admin-Only End-to-End 18-Step Guided Demo"
        subtitle="Runs every real CAMPUSNEXUS academic workflow sequentially inside the isolated Demo Workspace (zero fabricated numbers)"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} loading={resetting} onClick={handleResetDemo}>
              Reset Demo Data
            </Button>
            <Button size="sm" icon={<PlayCircle className="w-3.5 h-3.5" />} loading={running} onClick={handleRunGuidedDemo}>
              Execute 18-Step Live Demo
            </Button>
          </div>
        }
      />

      {workspace !== "demo" && (
        <Card className="border-[#F6DDA8] bg-[#FEF7E8]">
          <div className="flex items-center justify-between gap-3 text-xs text-[#8F5B09]">
            <span className="flex items-center gap-2 font-semibold">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              Active workspace is currently Real Institution. Guided Demo only runs inside Demo Workspace.
            </span>
            <Button size="sm" onClick={() => setWorkspace("demo")}>
              Switch to Demo Workspace
            </Button>
          </div>
        </Card>
      )}

      {activeRun ? (
        <Card>
          <CardHeader
            title={`Execution ${activeRun.execution_uuid} • ${activeRun.completed_steps}/${activeRun.total_steps} Steps`}
            subtitle={`Triggered by ${activeRun.triggered_by} • Status: ${activeRun.status}`}
            action={<Badge tone="lime">{activeRun.status.toUpperCase()}</Badge>}
          />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {(activeRun.steps || []).map((st: any) => (
              <div key={st.step} className="p-3 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8] text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-[#0F5132]">STEP {st.step}</span>
                  <CheckCircle2 className="w-4 h-4 text-[#167A55]" />
                </div>
                <div className="font-bold text-[#17211C]">{st.title}</div>
                <p className="text-[11px] text-[#586962] leading-snug">{st.detail}</p>
              </div>
            ))}
          </div>
        </Card>
      ) : (
        <Card className="p-8 text-center text-xs text-[#586962]">
          Click <span className="font-bold text-[#0F5132]">Execute 18-Step Live Demo</span> above to run the full Academic Year → Cohort Calendars → CP-SAT → Syllabus Progress → Leave → Deficit-Prioritized Substitute → Student Report → Audited Identity Reveal → Daily 06:00 Sync → 7 KPIs flow against Demo SQLite.
        </Card>
      )}

      {executions.length > 0 && (
        <Card>
          <CardHeader title="Recent Guided Demo Executions" subtitle="Persisted in SQLite demo_executions" />
          <div className="space-y-2 text-xs">
            {executions.map((ex) => (
              <button
                key={ex.execution_uuid}
                type="button"
                onClick={() => setActiveRun(ex)}
                className="w-full text-left p-3 rounded-xl border border-[#DCE4DE] hover:bg-[#F8FAF8] flex items-center justify-between"
              >
                <div>
                  <span className="font-bold text-[#17211C]">{ex.execution_uuid}</span>
                  <span className="text-[#586962] ml-2">by {ex.triggered_by}</span>
                </div>
                <Badge tone="green">{ex.completed_steps}/{ex.total_steps} Completed</Badge>
              </button>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};
