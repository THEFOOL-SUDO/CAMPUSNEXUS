import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  Sparkles,
  Upload,
} from "lucide-react";
import { api } from "../../api/client";
import { useWorkspace } from "../../context/WorkspaceContext";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { useToast } from "../ui/Toast";

interface Props {
  open: boolean;
  onClose: () => void;
  onCommitted: (focusDate: string) => void;
}

export const CalendarImportModal: React.FC<Props> = ({ open, onClose, onCommitted }) => {
  const { workspace, isDemo, actor, capabilities, bumpRevision } = useWorkspace();
  const { pushToast } = useToast();

  const [file, setFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [plan, setPlan] = useState<any>(null);
  const [replaceExisting, setReplaceExisting] = useState(true);

  const needsRealLogin = !isDemo && !actor.authenticated;
  const blockedByRole = !capabilities.can_manage_calendar || needsRealLogin;

  const handleFileChange = async (selected: File | null) => {
    if (!selected) return;
    setFile(selected);
    setPlan(null);
    setAnalyzing(true);
    try {
      const analyzed = await api.analyzeCalendarExcel(selected);
      setPlan(analyzed);
      pushToast({
        type: "success",
        title: "Calendar Excel Analyzed",
        description: `Planned ${analyzed.summary?.planned_events ?? 0} events across ${analyzed.detected_academic_year?.start_date} → ${analyzed.detected_academic_year?.end_date}.`,
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Could not analyze calendar file", description: err.message });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCommitPlan = async () => {
    if (!plan) return;
    setCommitting(true);
    try {
      const res = await api.commitCalendarExcel({
        plan,
        replace_existing_year_events: replaceExisting,
      });
      bumpRevision();
      const firstEvDate =
        plan.preview_events?.[0]?.start_date || res.start_date || "2026-07-15";
      pushToast({
        type: "success",
        title: "Academic Calendar Planned & Saved",
        description: `${res.events_created} events published to ${res.academic_year_name}.`,
      });
      onCommitted(firstEvDate);
      onClose();
    } catch (err: any) {
      pushToast({ type: "error", title: "Commit blocked", description: err.message });
    } finally {
      setCommitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import & Auto-Plan Academic Calendar from Excel"
      subtitle="Upload any college calendar (.xlsx, .xls, .csv) to classify holidays, exams, assessments & special working days"
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4 text-xs">
        {/* Step 1: Upload + Template */}
        <div className="p-4 rounded-xl border border-dashed border-[#B6C8BD] dark:border-[#2E4639] bg-[#F8FAF8] dark:bg-[#131D18] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="font-bold text-[#17211C] dark:text-[#F0F5F1] flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4 text-[#0F5132] dark:text-[#45B982]" />
              {file ? `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)` : "Select Academic Calendar Excel / CSV"}
            </div>
            <p className="text-[11px] text-[#586962] dark:text-[#A0B0A5]">
              Detects Date, Particulars/Title, Category, Special Working Days (e.g. "Follows Tuesday"), Exams &amp; Holidays automatically.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={api.getCalendarTemplateUrl()}
              download
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] text-[11px] font-semibold hover:bg-[#F3F6F4]"
            >
              <Download className="w-3.5 h-3.5" /> Template .xlsx
            </a>
            <label className="cursor-pointer inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[#0F5132] text-white text-[11px] font-semibold hover:bg-[#16865B]">
              <Upload className="w-3.5 h-3.5" />
              {analyzing ? "Analyzing..." : "Choose Excel"}
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
              />
            </label>
          </div>
        </div>

        {/* Step 2: Analyzed Academic Plan Preview */}
        {plan && (
          <div className="space-y-3">
            <div className="p-3.5 rounded-xl border border-[#BFE3D2] dark:border-[#285C42] bg-[#F5FBF8] dark:bg-[#13221B] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-[#0F5132] dark:text-[#45B982] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  Analyzed Plan: {plan.detected_academic_year?.name}
                </div>
                <Badge tone="green">
                  {plan.detected_academic_year?.start_date} → {plan.detected_academic_year?.end_date}
                </Badge>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {(plan.proposed_semesters || []).map((sem: any) => (
                  <Badge key={sem.code} tone={sem.is_active ? "lime" : "neutral"}>
                    {sem.name}
                  </Badge>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
              {[
                { label: "Planned Events", val: plan.summary?.planned_events ?? 0, tone: "text-[#0F5132]" },
                { label: "Holidays", val: plan.summary?.holidays ?? 0, tone: "text-[#C93B3B]" },
                { label: "Exams", val: plan.summary?.examinations ?? 0, tone: "text-[#B47814]" },
                { label: "Assessments", val: plan.summary?.assessments ?? 0, tone: "text-[#B47814]" },
                { label: "Special Working", val: plan.summary?.special_working_days ?? 0, tone: "text-[#16865B]" },
                { label: "Est. Teaching Days", val: plan.summary?.estimated_instruction_days ?? 0, tone: "text-[#17211C]" },
              ].map((m) => (
                <div key={m.label} className="p-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B]">
                  <div className="text-[10px] text-[#586962]">{m.label}</div>
                  <div className={`text-base font-extrabold tabular-nums mt-0.5 ${m.tone}`}>{m.val}</div>
                </div>
              ))}
            </div>

            {plan.summary?.impacted_active_sessions > 0 && (
              <div className="p-3 rounded-lg bg-[#FEF7E8] border border-[#F6DDA8] text-[#8F5B09] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong>Schedule Impact Notice:</strong> {plan.summary.impacted_active_sessions} scheduled session slot(s) in the active timetable intersect holiday/exam blocks in this Excel file.
                </div>
              </div>
            )}

            {plan.errors?.length > 0 && (
              <div className="p-3 rounded-lg bg-[#FEF6F6] border border-[#F5B7B7] text-[#991B1B] space-y-1">
                <div className="font-bold">Skipped / Unparsed Rows ({plan.errors.length})</div>
                {plan.errors.slice(0, 4).map((err: any, i: number) => (
                  <div key={i} className="text-[11px]">
                    [{err.sheet} row {err.row}] {err.message}
                  </div>
                ))}
              </div>
            )}

            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
              {(plan.preview_events || []).map((ev: any, idx: number) => (
                <div
                  key={`${ev.start_date}-${idx}`}
                  className="p-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[#17211C] dark:text-[#F0F5F1] truncate">{ev.title}</div>
                    <div className="text-[11px] text-[#586962] tabular-nums">
                      {ev.start_date}{ev.end_date !== ev.start_date ? ` → ${ev.end_date}` : ""}
                      {ev.department ? ` • ${ev.department}` : ""}
                      {ev.follows_weekday_pattern !== null && ev.follows_weekday_pattern !== undefined
                        ? ` • Follows ${["Mon", "Tue", "Wed", "Thu", "Fri"][ev.follows_weekday_pattern]} grid`
                        : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge tone={ev.blocks_regular_classes ? "red" : "green"}>
                      {ev.category.replace(/_/g, " ")}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>

            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
                className="accent-[#0F5132]"
              />
              <span>Replace existing events in {plan.detected_academic_year?.code} inside {workspace.toUpperCase()} workspace</span>
            </label>
          </div>
        )}

        {blockedByRole && (
          <div className="p-3 rounded-lg bg-[#FEF7E8] border border-[#F6DDA8] text-[#8F5B09] flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              {needsRealLogin
                ? "Preview is enabled, but committing to Real Institution Workspace (RMKCET) requires signing in via the top-right User Role menu."
                : `Current role '${actor.role}' is read-only for Academic Calendar commits.`}
            </span>
          </div>
        )}

        <div className="pt-3 border-t border-[#EFF3F0] dark:border-[#2A3A30] flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#586962]">
            Target workspace: <strong className="uppercase">{workspace}</strong>
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={committing}
              disabled={!plan || (plan.preview_events?.length ?? 0) === 0 || blockedByRole}
              icon={<CheckCircle2 className="w-3.5 h-3.5" />}
              onClick={handleCommitPlan}
            >
              Plan &amp; Publish Calendar
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
