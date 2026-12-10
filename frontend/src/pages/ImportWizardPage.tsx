import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  Play,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { api } from "../api/client";
import { Badge, StatusBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { SegmentedControl } from "../components/ui/Tabs";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";

export const ImportWizardPage: React.FC = () => {
  const { workspace, isDemo, workspaceRevision, bumpRevision } = useWorkspace();
  const { pushToast } = useToast();

  const [wizardMode, setWizardMode] = useState<"spreadsheet" | "multimodal">("spreadsheet");
  const [mmKind, setMmKind] = useState<"timetable" | "calendar" | "faculty" | "syllabus">("timetable");
  const [mmFile, setMmFile] = useState<File | null>(null);
  const [mmDoc, setMmDoc] = useState<any | null>(null);
  const [mmRows, setMmRows] = useState<any[]>([]);
  const [mmPublish, setMmPublish] = useState(false);
  const [mmBusy, setMmBusy] = useState(false);

  const [file, setFile] = useState<File | null>(null);
  const [inspectData, setInspectData] = useState<any>(null);
  const [sheetConfigs, setSheetConfigs] = useState<Record<string, any>>({});
  const [duplicatePolicy, setDuplicatePolicy] = useState<"skip" | "update" | "fail">("skip");
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [diffReport, setDiffReport] = useState<any>(null);
  const [batches, setBatches] = useState<any[]>([]);
  const [asyncJob, setAsyncJob] = useState<any>(null);

  const loadBatches = useCallback(async () => {
    try {
      const list = await api.getImportBatches();
      setBatches(list);
    } catch {
      // ignore initial fetch failure
    }
  }, [workspace, workspaceRevision]);

  useEffect(() => {
    loadBatches();
  }, [loadBatches]);

  useEffect(() => {
    if (!asyncJob || !["QUEUED", "RUNNING", "VALIDATING"].includes(asyncJob.status)) return;
    const t = setInterval(async () => {
      try {
        const updated = await api.getJob(asyncJob.job_uuid);
        setAsyncJob(updated);
        if (updated.status === "COMPLETED") {
          setResult(updated.result);
          setStep(4);
          bumpRevision();
          loadBatches();
          pushToast({ type: "success", title: "Background Multi-Sheet Import Completed" });
        } else if (updated.status === "FAILED") {
          setResult(updated.result || { rolled_back: true, errors: [{ message: updated.error_message }] });
          setStep(4);
          loadBatches();
          pushToast({ type: "error", title: "Import Rolled Back", description: updated.error_message });
        }
      } catch {
        // ignore transient poll
      }
    }, 1000);
    return () => clearInterval(t);
  }, [asyncJob, bumpRevision, loadBatches, pushToast]);

  const handleFileSelected = async (selected: File | null) => {
    if (!selected) return;
    setFile(selected);
    setResult(null);
    setAsyncJob(null);
    setBusy(true);
    try {
      const inspected = await api.inspectImportWorkbook(selected);
      setInspectData(inspected);
      const initialCfg: Record<string, any> = {};
      for (const sh of inspected.sheets || []) {
        initialCfg[sh.sheet_name] = {
          entity: sh.detected_entity || "rooms",
          skip: !sh.detected_entity,
          mapping: sh.suggested_mapping || {},
        };
      }
      setSheetConfigs(initialCfg);
      setStep(2);
      pushToast({
        type: "info",
        title: "Workbook Parsed Safely",
        description: `Detected ${inspected.sheets?.length || 0} sheet(s) / ${inspected.total_rows} row(s).`,
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Inspection failed", description: err.message });
    } finally {
      setBusy(false);
    }
  };

  const runSmartDiff = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const diff = await api.diffPreviewImportWorkbook(file, sheetConfigs);
      setDiffReport(diff);
      setStep(3);
      pushToast({
        type: diff.summary?.conflict > 0 ? "info" : "success",
        title: "Smart Diff Classification Ready",
        description: `${diff.summary?.new ?? 0} new • ${diff.summary?.updated ?? 0} updated • ${diff.summary?.unchanged ?? 0} unchanged • ${diff.summary?.conflict ?? 0} conflict`,
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Smart diff failed", description: err.message });
    } finally {
      setBusy(false);
    }
  };

  const runImport = async (dryRun: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      const res = await api.commitImportWorkbook({
        file,
        dry_run: dryRun,
        duplicate_policy: duplicatePolicy,
        sheet_configs: sheetConfigs,
      });
      if (res.async && res.job_uuid) {
        setAsyncJob({ job_uuid: res.job_uuid, status: "QUEUED", stage: "Queued in Celery worker" });
        setStep(4);
        pushToast({ type: "info", title: "Large Import Queued", description: `Processing ${res.total_rows} rows asynchronously.` });
      } else {
        setResult(res);
        setStep(dryRun ? 3 : 4);
        loadBatches();
        if (res.committed) {
          bumpRevision();
          pushToast({
            type: "success",
            title: "Import Committed Atomically",
            description: `${res.summary?.created ?? 0} created, ${res.summary?.updated ?? 0} updated.`,
          });
        } else if (res.summary?.errors > 0) {
          pushToast({
            type: "error",
            title: dryRun ? "Dry-Run Found Errors" : "Import Rolled Back Safely",
            description: `${res.summary.errors} validation error(s) detected; zero rows modified.`,
          });
        } else {
          pushToast({ type: "success", title: "Dry-Run Validation Passed", description: "Ready to commit atomically." });
        }
      }
    } catch (err: any) {
      pushToast({ type: "error", title: "Import request failed", description: err.message });
    } finally {
      setBusy(false);
    }
  };

  const updateMappingField = (sheetName: string, canonicalField: string, sourceCol: string) => {
    setSheetConfigs((prev) => ({
      ...prev,
      [sheetName]: {
        ...(prev[sheetName] || {}),
        mapping: {
          ...(prev[sheetName]?.mapping || {}),
          [canonicalField]: sourceCol,
        },
      },
    }));
  };

  const schemas = inspectData?.schemas || {};

  const handleMultimodalExtract = async (selectedFile: File | null) => {
    if (!selectedFile) return;
    setMmFile(selectedFile);
    setMmBusy(true);
    try {
      const doc = await api.extractMultimodalDoc(selectedFile, mmKind);
      setMmDoc(doc);
      setMmRows(doc.extracted?.records || []);
      pushToast({
        type: "success",
        title: `Extracted ${mmKind} (${doc.extractor_mode})`,
        description: `Confidence ${(Number(doc.confidence_score || 0) * 100).toFixed(0)}% • ${(doc.extracted?.records || []).length} record(s) ready for review.`,
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Extraction failed", description: err.message });
    } finally {
      setMmBusy(false);
    }
  };

  const handleMultimodalCommit = async () => {
    if (!mmDoc) return;
    setMmBusy(true);
    try {
      const res = await api.commitMultimodalDoc(mmDoc.doc_uuid, {
        reviewed_records: mmRows,
        publish_if_valid: mmPublish,
      });
      pushToast({
        type: "success",
        title: `Committed ${mmKind} import`,
        description: JSON.stringify(res).slice(0, 120),
      });
      setMmDoc({ ...mmDoc, status: "committed" });
      bumpRevision();
    } catch (err: any) {
      pushToast({ type: "error", title: "Commit failed", description: err.message });
    } finally {
      setMmBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: "Campus & Academics" }, { label: "Import Center" }]}
        title="Institutional & Gemini Multimodal Import Center"
        subtitle="Extract timetables, academic calendars, faculty rosters & syllabi from Excel, CSV, PDF, or scanned images with editable review"
        badge={
          <Badge tone={isDemo ? "amber" : "green"} dot>
            Target: {isDemo ? "Demo Workspace" : "Real Institution (RMKCET)"}
          </Badge>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <a href={api.getImportTemplateUrl("xlsx")} download>
              <Button variant="outline" size="sm" icon={<Download className="w-3.5 h-3.5" />}>
                Multi-Sheet .xlsx Template
              </Button>
            </a>
            <a href={api.getImportTemplateUrl("csv")} download>
              <Button variant="outline" size="sm" icon={<Download className="w-3.5 h-3.5" />}>
                Rooms .csv Template
              </Button>
            </a>
            <a href={api.getWorkspaceExportUrl()} download>
              <Button variant="outline" size="sm" icon={<FileSpreadsheet className="w-3.5 h-3.5" />}>
                Export Workspace Data
              </Button>
            </a>
          </div>
        }
      />

      <SegmentedControl
        layoutId="import-mode-seg"
        value={wizardMode}
        onChange={(v) => setWizardMode(v as any)}
        options={[
          { id: "spreadsheet", label: "Multi-Sheet Excel / CSV Wizard" },
          { id: "multimodal", label: "Gemini Multimodal (PDF / JPG / PNG / XLSX)" },
        ]}
      />

      {wizardMode === "multimodal" ? (
        <div className="space-y-5">
          <Card>
            <CardHeader
              title="Gemini Document Intelligence & Review"
              subtitle="Accepts .pdf, .jpg, .jpeg, .png, .xlsx, .xls, .csv — requires human review before DB commit"
              action={<Sparkles className="w-4 h-4 text-[#0F5132]" />}
            />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end text-xs">
              <label className="block">
                <span className="font-semibold text-[#586962]">Document Type</span>
                <select
                  value={mmKind}
                  onChange={(e) => setMmKind(e.target.value as any)}
                  className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE] bg-white"
                >
                  <option value="timetable">Timetable (Weekly Slots / Rooms / Faculty)</option>
                  <option value="calendar">Academic Calendar (Holidays / Exams)</option>
                  <option value="faculty">Faculty & Subject Assignments</option>
                  <option value="syllabus">Course Syllabus Units & Topics</option>
                </select>
              </label>
              <label className="block md:col-span-2">
                <span className="font-semibold text-[#586962]">Upload Document or Scan (.pdf, .png, .jpg, .xlsx, .csv)</span>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.csv"
                  disabled={mmBusy}
                  onChange={(e) => handleMultimodalExtract(e.target.files?.[0] || null)}
                  className="mt-1 block w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#DCE4DE] file:bg-[#F8FAF8] file:font-semibold"
                />
              </label>
            </div>
            {mmFile && (
              <div className="mt-3 text-[11px] text-[#586962]">
                Selected: <span className="font-semibold text-[#17211C]">{mmFile.name}</span> ({mmBusy ? "Analyzing..." : "Ready"})
              </div>
            )}
          </Card>

          {mmDoc && (
            <Card>
              <CardHeader
                title={`Extracted Review Table (${mmRows.length} rows)`}
                subtitle={`Extractor: ${mmDoc.extractor_mode} • Confidence: ${(Number(mmDoc.confidence_score || 0) * 100).toFixed(0)}% • Status: ${mmDoc.status}`}
                action={
                  <div className="flex items-center gap-2">
                    {mmKind === "timetable" && (
                      <label className="inline-flex items-center gap-1.5 text-xs text-[#17211C]">
                        <input type="checkbox" checked={mmPublish} onChange={(e) => setMmPublish(e.target.checked)} />
                        Publish Timetable
                      </label>
                    )}
                    <Button size="sm" loading={mmBusy} onClick={handleMultimodalCommit} disabled={mmDoc.status === "committed"}>
                      {mmDoc.status === "committed" ? "Committed" : "Confirm & Commit to DB"}
                    </Button>
                  </div>
                }
              />

              {mmDoc.warnings?.length > 0 && (
                <div className="mb-3 p-3 rounded-xl bg-[#FEF7E8] border border-[#F6DDA8] text-xs text-[#8F5B09]">
                  <span className="font-bold">Extraction Warnings:</span> {mmDoc.warnings.join(" • ")}
                </div>
              )}

              {mmRows.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#586962]">
                  No structured rows returned yet. Check warnings or upload a clearer table/document.
                </p>
              ) : (
                <div className="overflow-x-auto max-h-80">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAF8] border-y border-[#DCE4DE] text-[#586962]">
                      <tr>
                        {Object.keys(mmRows[0] || {}).slice(0, 6).map((col) => (
                          <th key={col} className="py-2 px-2.5">{col}</th>
                        ))}
                        <th className="py-2 px-2.5 text-right">Remove</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFF3F0]">
                      {mmRows.map((row, idx) => (
                        <tr key={idx}>
                          {Object.keys(mmRows[0] || {}).slice(0, 6).map((col) => (
                            <td key={col} className="py-1.5 px-2">
                              <input
                                value={row[col] ?? ""}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setMmRows((prev) => prev.map((r, rIdx) => (rIdx === idx ? { ...r, [col]: val } : r)));
                                }}
                                className="w-full h-7 px-2 rounded border border-[#DCE4DE] text-xs bg-white"
                              />
                            </td>
                          ))}
                          <td className="py-1.5 px-2 text-right">
                            <button
                              type="button"
                              onClick={() => setMmRows((prev) => prev.filter((_, rIdx) => rIdx !== idx))}
                              className="p-1 text-[#C93B3B] hover:bg-[#FEF0F0] rounded"
                              aria-label="Remove extracted row"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </div>
      ) : (
        <>

      {/* Stepper Header */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { num: 1, title: "1. Upload File", sub: ".xlsx, .xls, .csv (<=5 MB)" },
          { num: 2, title: "2. Map Sheets & Columns", sub: "Target entity & duplicates" },
          { num: 3, title: "3. Dry-Run Preview", sub: "Zero silent row drops" },
          { num: 4, title: "4. Commit & Audit", sub: "Atomic DB + ImportBatch" },
        ].map((item) => (
          <div
            key={item.num}
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              step === item.num
                ? "bg-[#C8F169] border-[#9FD437] text-[#0F5132]"
                : step > item.num
                ? "bg-[#E9F5EF] border-[#BFE3D2] text-[#0F5132]"
                : "bg-white border-[#DCE4DE] text-[#586962]"
            }`}
          >
            <div className="font-bold">{item.title}</div>
            <div className="text-[11px] opacity-85 mt-0.5">{item.sub}</div>
          </div>
        ))}
      </div>

      {/* Step 1: Upload Card */}
      <Card>
        <CardHeader
          title="Upload Institutional Workbook or CSV"
          subtitle="Formula cells are stripped defensively; files never auto-execute macros or alter another workspace."
        />
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-dashed border-[#B6C8BD] bg-[#F8FAF8]">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[#17211C]">
              {file ? `Selected: ${file.name} (${Math.round(file.size / 1024)} KB)` : "Choose a campus .xlsx, .xls, or .csv file"}
            </div>
            <p className="text-[11px] text-[#586962]">
              Workbooks &gt; 150 rows automatically queue in Celery + Redis for non-blocking validation.
            </p>
          </div>
          <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#16865B] transition-colors shrink-0">
            <Upload className="w-3.5 h-3.5" />
            {busy ? "Inspecting..." : "Choose Workbook"}
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => handleFileSelected(e.target.files?.[0] || null)}
            />
          </label>
        </div>
      </Card>

      {/* Step 2: Sheet Detection, Entity & Column Mapping */}
      {inspectData && (
        <Card>
          <CardHeader
            title={`Step 2 — Detected Sheets & Column Mapping (${inspectData.filename})`}
            subtitle="Confirm target entity, column mappings, and duplicate handling policy before running validation"
            action={
              <div className="flex items-center gap-2 text-xs">
                <label className="font-semibold text-[#586962]">Duplicates:</label>
                <select
                  aria-label="Duplicate Policy"
                  value={duplicatePolicy}
                  onChange={(e) => setDuplicatePolicy(e.target.value as any)}
                  className="h-8 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-[#17211C]"
                >
                  <option value="skip">Skip existing records (Idempotent)</option>
                  <option value="update">Update existing records in active workspace</option>
                  <option value="fail">Fail batch on any duplicate key</option>
                </select>
              </div>
            }
          />

          <div className="space-y-5">
            {(inspectData.sheets || []).map((sh: any) => {
              const cfg = sheetConfigs[sh.sheet_name] || {};
              const entity = cfg.entity || "rooms";
              const schema = schemas[entity] || { required: [], optional: [] };
              const allFields = [...(schema.required || []), ...(schema.optional || [])];
              return (
                <div key={sh.sheet_name} className="rounded-xl border border-[#DCE4DE] p-4 bg-[#FAFCFA] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#17211C]">{sh.sheet_name}</span>
                      <Badge tone="neutral">{sh.row_count} rows</Badge>
                      {sh.detected_entity && <Badge tone="green">Detected: {sh.detected_entity}</Badge>}
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <label className="inline-flex items-center gap-1.5 text-[#586962]">
                        <input
                          type="checkbox"
                          checked={!cfg.skip}
                          onChange={(e) =>
                            setSheetConfigs((p) => ({
                              ...p,
                              [sh.sheet_name]: { ...(p[sh.sheet_name] || {}), skip: !e.target.checked },
                            }))
                          }
                        />
                        Import Sheet
                      </label>
                      <select
                        value={entity}
                        onChange={(e) =>
                          setSheetConfigs((p) => ({
                            ...p,
                            [sh.sheet_name]: {
                              ...(p[sh.sheet_name] || {}),
                              entity: e.target.value,
                            },
                          }))
                        }
                        className="h-8 px-2 rounded-lg border border-[#DCE4DE] bg-white text-xs"
                      >
                        <option value="rooms">Entity: Rooms &amp; Labs</option>
                        <option value="faculty">Entity: Faculty</option>
                        <option value="batches">Entity: Student Batches</option>
                        <option value="courses">Entity: Courses</option>
                        <option value="calendar_events">Entity: Calendar Events</option>
                      </select>
                    </div>
                  </div>

                  {!cfg.skip && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 text-xs">
                      {allFields.map((field) => {
                        const isReq = (schema.required || []).includes(field);
                        return (
                          <div key={field} className="bg-white rounded-lg border border-[#DCE4DE] p-2">
                            <div className="text-[10px] font-semibold text-[#586962] uppercase mb-1">
                              {field} {isReq && <span className="text-[#C93B3B]">*</span>}
                            </div>
                            <select
                              value={cfg.mapping?.[field] || ""}
                              onChange={(e) => updateMappingField(sh.sheet_name, field, e.target.value)}
                              className="w-full h-7 px-1.5 rounded border border-[#DCE4DE] bg-[#F8FAF8] text-[11px]"
                            >
                              <option value="">-- unmapped --</option>
                              {(sh.headers || []).map((h: string) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button variant="outline" loading={busy} onClick={runSmartDiff}>
                Smart Diff Preview
              </Button>
              <Button variant="outline" loading={busy} icon={<ShieldCheck className="w-3.5 h-3.5" />} onClick={() => runImport(true)}>
                Run Dry-Run Validation (No Writes)
              </Button>
              <Button variant="primary" loading={busy} icon={<Play className="w-3.5 h-3.5" />} onClick={() => runImport(false)}>
                Validate &amp; Commit to {workspace.toUpperCase()} Workspace
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Smart Diff Report */}
      {diffReport && (
        <Card>
          <CardHeader
            title="Step 3 — Smart Data Diff Classification"
            subtitle="Inspect new, updated, unchanged, and conflicting records without mutating active workspace tables"
          />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs mb-4">
            <div className="p-3 rounded-xl bg-[#E9F5EF] border border-[#BFE3D2] text-[#0F5132]">
              <div>New Records</div>
              <div className="text-lg font-extrabold tabular-nums">{diffReport.summary?.new ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-[#FEF7E8] border border-[#F6DDA8] text-[#8F5B09]">
              <div>Updated Records</div>
              <div className="text-lg font-extrabold tabular-nums">{diffReport.summary?.updated ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-[#F8FAF8] border border-[#DCE4DE] text-[#586962]">
              <div>Unchanged</div>
              <div className="text-lg font-extrabold tabular-nums">{diffReport.summary?.unchanged ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-[#FEF0F0] border border-[#F5B7B7] text-[#991B1B]">
              <div>Conflicts</div>
              <div className="text-lg font-extrabold tabular-nums">{diffReport.summary?.conflict ?? 0}</div>
            </div>
          </div>
          {diffReport.rows?.length > 0 && (
            <div className="max-h-56 overflow-y-auto space-y-1.5 text-xs">
              {diffReport.rows.map((r: any, i: number) => (
                <div key={i} className="p-2.5 rounded-lg border border-[#DCE4DE] flex items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-[#17211C]">{r.entity} • {r.code}</span>
                    {r.changes?.length > 0 && <span className="text-[#586962] ml-2">({r.changes.join("; ")})</span>}
                  </div>
                  <Badge tone={r.action === "new" ? "green" : r.action === "updated" ? "amber" : r.action === "conflict" ? "red" : "neutral"}>
                    {r.action.toUpperCase()}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Async Job Tracker */}
      {asyncJob && (
        <Card className="border-[#BFE3D2] bg-[#F5FBF8]">
          <div className="flex items-center justify-between text-xs">
            <div>
              <span className="font-bold">Celery Import Job {asyncJob.job_uuid.slice(0, 8)}</span> —{" "}
              <span>{asyncJob.stage}</span>
            </div>
            <StatusBadge status={asyncJob.status} />
          </div>
        </Card>
      )}

      {/* Validation & Commit Report */}
      {result && (
        <Card>
          <CardHeader
            title={`Import Validation Report (${result.status})`}
            subtitle={`Batch ID: ${result.import_batch_id || "pending"} • Zero silent row drops`}
            action={
              result.import_batch_id && (result.errors?.length > 0 || result.warnings?.length > 0) ? (
                <a href={api.getBatchErrorsCsvUrl(result.import_batch_id)} download>
                  <Button variant="outline" size="sm" icon={<Download className="w-3.5 h-3.5" />}>
                    Download Row Errors CSV
                  </Button>
                </a>
              ) : null
            }
          />
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs mb-4">
            <div className="p-3 rounded-xl bg-[#F8FAF8] border border-[#DCE4DE]">
              <div className="text-[#586962]">Total Rows</div>
              <div className="text-lg font-extrabold tabular-nums">{result.summary?.rows_total ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-[#E9F5EF] border border-[#BFE3D2]">
              <div className="text-[#0F5132]">Created</div>
              <div className="text-lg font-extrabold text-[#0F5132] tabular-nums">{result.summary?.created ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE]">
              <div className="text-[#2563EB]">Updated</div>
              <div className="text-lg font-extrabold text-[#2563EB] tabular-nums">{result.summary?.updated ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-[#FEF7E8] border border-[#F6DDA8]">
              <div className="text-[#B47814]">Skipped</div>
              <div className="text-lg font-extrabold text-[#B47814] tabular-nums">{result.summary?.skipped ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-[#FEF0F0] border border-[#F5B7B7]">
              <div className="text-[#C93B3B]">Blocking Errors</div>
              <div className="text-lg font-extrabold text-[#C93B3B] tabular-nums">{result.summary?.errors ?? 0}</div>
            </div>
          </div>

          {result.errors?.length > 0 ? (
            <div className="rounded-xl border border-[#F5B7B7] bg-[#FEF0F0] p-3 text-xs space-y-1.5 max-h-60 overflow-y-auto">
              <div className="font-bold text-[#7F1D1D] flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" /> Row Validation Errors (Atomic Rollback Protected DB)
              </div>
              {result.errors.map((er: any, idx: number) => (
                <div key={idx} className="text-[#7F1D1D]">
                  <span className="font-semibold">
                    [{er.sheet} row {er.row} • {er.field}]
                  </span>{" "}
                  {er.message}
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-[#BFE3D2] bg-[#E9F5EF] p-3 text-xs text-[#0F5132] flex items-center gap-2 font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {result.dry_run
                ? "Dry-run validation passed cleanly with 0 blocking errors. Click Validate & Commit to persist."
                : "Import batch committed atomically with provenance metadata attached."}
            </div>
          )}
        </Card>
      )}

      {/* Persisted Import Batch History */}
      <Card>
        <CardHeader
          title="Import Batch Audit History"
          subtitle={`Persisted upload batches for ${workspace} workspace`}
          action={<History className="w-4 h-4 text-[#586962]" />}
        />
        {batches.length === 0 ? (
          <p className="text-xs text-[#586962] py-6 text-center">No import batches recorded in this workspace yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#F8FAF8] text-[#586962] border-y border-[#DCE4DE]">
                <tr>
                  <th className="py-2.5 px-3">Batch</th>
                  <th className="py-2.5 px-3">Filename</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Created / Updated / Errors</th>
                  <th className="py-2.5 px-3 text-right">Error CSV</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF3F0]">
                {batches.map((b) => (
                  <tr key={b.batch_uuid}>
                    <td className="py-2.5 px-3 font-mono text-[11px]">{b.batch_uuid.slice(0, 8)}</td>
                    <td className="py-2.5 px-3 font-medium text-[#17211C]">{b.filename}</td>
                    <td className="py-2.5 px-3">
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="py-2.5 px-3 tabular-nums">
                      +{b.summary?.created ?? 0} / ~{b.summary?.updated ?? 0} / {b.summary?.errors ?? 0} err
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {b.error_count > 0 ? (
                        <a
                          href={api.getBatchErrorsCsvUrl(b.batch_uuid)}
                          className="text-[#0F5132] font-semibold hover:underline"
                          download
                        >
                          Download CSV
                        </a>
                      ) : (
                        <span className="text-[#73847D]">Clean</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
        </>
      )}
    </div>
  );
};
