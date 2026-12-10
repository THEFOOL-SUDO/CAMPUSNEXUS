import React, { useEffect, useState } from "react";
import { Clock, Download, FileText, History } from "lucide-react";
import { api } from "../api/client";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";

export const ReportsPage: React.FC = () => {
  const [summary, setSummary] = useState<any>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [queuingId, setQueuingId] = useState<string | null>(null);
  const [reportJob, setReportJob] = useState<any>(null);
  const { pushToast } = useToast();
  const { workspace, workspaceRevision, isDemo } = useWorkspace();

  useEffect(() => {
    Promise.all([api.getReportsSummary(), api.getAuditLogs(100)])
      .then(([s, l]) => {
        setSummary(s);
        setLogs(l);
      })
      .catch((err) =>
        pushToast({ type: "error", title: "Failed to load reports", description: err.message })
      );
  }, [workspace, workspaceRevision]);

  useEffect(() => {
    if (!reportJob || !["QUEUED", "RUNNING", "VALIDATING"].includes(reportJob.status)) return;
    const timer = setInterval(async () => {
      try {
        const updated = await api.getJob(reportJob.job_uuid);
        setReportJob(updated);
        if (updated.status === "COMPLETED") {
          setQueuingId(null);
          pushToast({
            type: "success",
            title: "Background Report Ready",
            description: `${updated.result?.filename} (${updated.result?.bytes} bytes)`,
          });
        } else if (updated.status === "FAILED") {
          setQueuingId(null);
          pushToast({ type: "error", title: "Report Job Failed", description: updated.error_message });
        }
      } catch {
        // ignore transient poll
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [reportJob]);

  const handleQueueAsyncReport = async (reportId: string) => {
    setQueuingId(reportId);
    try {
      const job = await api.enqueueReport({ report_type: reportId, format: "pdf" });
      setReportJob(job);
      pushToast({
        type: "info",
        title: `Report Export Queued (${job.job_uuid.slice(0, 8)})`,
        description: "Generating PDF asynchronously in Celery worker.",
      });
    } catch (err: any) {
      setQueuingId(null);
      pushToast({ type: "error", title: "Failed to queue report", description: err.message });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Intelligence • Exports & Compliance"
        title="Reports & Immutable Audit History"
        subtitle="Export branded CAMPUSNEXUS operational reports synchronously or via Celery background jobs and inspect administrative history"
        badge={
          <div className="flex items-center gap-1.5">
            {summary?.active_version_number ? (
              <Badge tone="green">Active v{summary.active_version_number}</Badge>
            ) : null}
            <Badge tone={isDemo ? "amber" : "blue"}>
              {isDemo ? "Synthetic Demo Data" : "Real Institution"}
            </Badge>
          </div>
        }
      />

      {reportJob && (
        <Card className="border-[#BFE3D2] bg-[#F5FBF8]">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <span className="font-semibold">Async Report Job {reportJob.job_uuid.slice(0, 8)} ({reportJob.status}):</span>{" "}
              <span>{reportJob.stage}</span>
            </div>
            {reportJob.status === "COMPLETED" && reportJob.result?.download_url && (
              <a
                href={reportJob.result.download_url}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#167A55] text-white text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" /> Download {reportJob.result.filename}
              </a>
            )}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {(summary?.available_reports || []).map((rep: any) => (
          <Card key={rep.id} className="flex flex-col justify-between">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-[#E8F5EF] text-[#167A55] shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#0F1E1A]">{rep.title}</h3>
                <p className="text-[11px] text-[#5B6D67] mt-0.5">
                  Includes CAMPUSNEXUS header, timestamp & version metadata
                </p>
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-[#EFF3F1] space-y-2">
              <div className="flex gap-2">
                <a
                  href={`/api/reports/export?report_type=${rep.id}&format=pdf&workspace=${workspace}`}
                  className="flex-1 inline-flex items-center justify-center gap-1 h-8 rounded-lg bg-[#0F5132] text-white text-xs font-medium hover:bg-[#16865B]"
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </a>
                <a
                  href={`/api/reports/export?report_type=${rep.id}&format=csv&workspace=${workspace}`}
                  className="flex-1 inline-flex items-center justify-center gap-1 h-8 rounded-lg border border-[#DCE3DF] bg-white text-[#0F1E1A] text-xs font-medium hover:bg-[#F5F7F6]"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </a>
                <a
                  href={`/api/reports/export?report_type=${rep.id}&format=xlsx&workspace=${workspace}`}
                  className="flex-1 inline-flex items-center justify-center gap-1 h-8 rounded-lg border border-[#BFE3D2] bg-[#E9F5EF] text-[#0F5132] text-xs font-semibold hover:bg-[#DCF1E6]"
                >
                  <Download className="w-3.5 h-3.5" /> Excel
                </a>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="w-full"
                loading={queuingId === rep.id}
                icon={<Clock className="w-3.5 h-3.5" />}
                onClick={() => handleQueueAsyncReport(rep.id)}
              >
                Queue Background PDF Job
              </Button>
            </div>
          </Card>
        ))}
      </div>

      {/* Audit History */}
      <Card padding={false}>
        <div className="px-5 py-4 border-b border-[#DCE3DF] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#167A55]" />
            <h3 className="text-sm font-semibold text-[#0F1E1A]">System Audit Log</h3>
          </div>
          <span className="text-xs text-[#5B6D67]">{logs.length} recent entries</span>
        </div>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F5F7F6] border-b border-[#DCE3DF] text-[11px] uppercase text-[#5B6D67]">
                <th className="p-3">Time</th>
                <th className="p-3">Action</th>
                <th className="p-3">Entity</th>
                <th className="p-3">Actor</th>
                <th className="p-3">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF3F1]">
              {logs.map((l) => (
                <tr key={l.id} className="hover:bg-[#F9FBFA]">
                  <td className="p-3 whitespace-nowrap text-[#5B6D67] tabular-nums">
                    {l.created_at ? new Date(l.created_at).toLocaleString() : ""}
                  </td>
                  <td className="p-3"><Badge tone="neutral">{l.action}</Badge></td>
                  <td className="p-3 capitalize">{l.entity_type}</td>
                  <td className="p-3">{l.actor}</td>
                  <td className="p-3 font-medium text-[#0F1E1A]">{l.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
