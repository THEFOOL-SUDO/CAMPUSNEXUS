import React, { useEffect, useState } from "react";
import { Bell, Mail, RefreshCw, RotateCcw, Save, Shield } from "lucide-react";
import { api } from "../api/client";
import { Badge, StatusBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { ConfirmDialog } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";
import { SolverWeights } from "../types";

export const SettingsPage: React.FC = () => {
  const [settings, setSettings] = useState<any>(null);
  const [weights, setWeights] = useState<SolverWeights | null>(null);
  const [timeoutSec, setTimeoutSec] = useState(15);
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  const [prefs, setPrefs] = useState({ in_app_enabled: true, email_enabled: true, emergency_immediate: true });
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [syncStatus, setSyncStatus] = useState<any>(null);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [syncingNow, setSyncingNow] = useState(false);

  const { pushToast } = useToast();
  const { workspace, isDemo, bumpRevision, tier, workspaceRevision } = useWorkspace();

  const loadNotificationsAndSync = async () => {
    try {
      const p = await api.getNotificationPrefs().catch(() => null);
      if (p) setPrefs(p);
      if (tier === "ADMIN" || tier === "HOD") {
        const [sy, em] = await Promise.all([
          api.getSyncStatus().catch(() => null),
          api.listEmailDeliveries(20).catch(() => []),
        ]);
        setSyncStatus(sy);
        setEmailLogs(em || []);
      }
    } catch {
      // ignore non-fatal notification load error
    }
  };

  useEffect(() => {
    api.getSettings()
      .then((res) => {
        setSettings(res);
        setWeights(res.weights);
        setTimeoutSec(res.solver_timeout_seconds || 15);
      })
      .catch((err) =>
        pushToast({ type: "error", title: "Failed to load settings", description: err.message })
      );
    loadNotificationsAndSync();
  }, [workspace, workspaceRevision, tier]);

  const handleSave = async () => {
    if (!weights) return;
    setSaving(true);
    try {
      const updated = await api.updateSettings({
        weights,
        solver_timeout_seconds: timeoutSec,
      });
      setSettings(updated);
      pushToast({ type: "success", title: "Settings Saved to SQLite" });
    } catch (err: any) {
      pushToast({ type: "error", title: "Save failed", description: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDemo = async () => {
    setResetting(true);
    try {
      await api.resetDemoWorkspace();
      bumpRevision();
      setConfirmReset(false);
      pushToast({
        type: "success",
        title: "Demo Workspace Reset Complete",
        description: "Synthetic demo dataset restored. Real Institution Workspace records were untouched.",
      });
    } catch (err: any) {
      pushToast({ type: "error", title: "Demo reset failed", description: err.message });
    } finally {
      setResetting(false);
    }
  };

  const handleSavePrefs = async () => {
    setSavingPrefs(true);
    try {
      const updated = await api.updateNotificationPrefs(prefs);
      setPrefs(updated);
      pushToast({ type: "success", title: "Notification Preferences Saved" });
    } catch (err: any) {
      pushToast({ type: "error", title: "Save failed", description: err.message });
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleTriggerSync = async () => {
    setSyncingNow(true);
    try {
      const res = await api.runDailySync({ force: true });
      pushToast({
        type: "success",
        title: `06:00 IST Sync Complete (${res.status})`,
        description: res.summary,
      });
      await loadNotificationsAndSync();
    } catch (err: any) {
      pushToast({ type: "error", title: "Daily sync failed", description: err.message });
    } finally {
      setSyncingNow(false);
    }
  };

  const handleRetryEmail = async (emailId: number) => {
    try {
      await api.retryEmailDelivery(emailId);
      pushToast({ type: "success", title: "Email Re-dispatched" });
      await loadNotificationsAndSync();
    } catch (err: any) {
      pushToast({ type: "error", title: "Retry failed", description: err.message });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform Settings & AI Adapter Status"
        subtitle="Configure default OR-Tools CP-SAT optimization weights and inspect server-side environment status"
        actions={
          <Button icon={<Save className="w-4 h-4" />} loading={saving} onClick={handleSave}>
            Save Preferences
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader title="Default Solver Configuration" subtitle="Persisted in SQLite system_settings" />
          {weights && (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Default Timeout (seconds): {timeoutSec}s</label>
                <input
                  type="range"
                  min={2}
                  max={60}
                  value={timeoutSec}
                  onChange={(e) => setTimeoutSec(Number(e.target.value))}
                  className="w-full accent-[#167A55]"
                />
              </div>
              {(Object.keys(weights) as (keyof SolverWeights)[]).map((k) => (
                <div key={k} className="flex items-center justify-between gap-4">
                  <span className="capitalize text-[#3D4F49]">{k.replace(/_/g, " ")}</span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={weights[k]}
                    onChange={(e) =>
                      setWeights((prev) => (prev ? { ...prev, [k]: Number(e.target.value) } : prev))
                    }
                    className="w-24 h-8 px-2.5 rounded-lg border border-[#DCE3DF] text-right tabular-nums"
                  />
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Security & AI Adapter Diagnostics"
            subtitle="All credentials remain strictly server-side"
            action={<Shield className="w-4 h-4 text-[#167A55]" />}
          />
          {settings && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between py-2 border-b border-[#EFF3F1]">
                <span className="text-[#5B6D67]">Gemini API Adapter</span>
                <Badge tone={settings.gemini_configured ? "green" : "amber"}>
                  {settings.gemini_configured ? "Configured (Server-side)" : "Deterministic Fallback"}
                </Badge>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-[#EFF3F1]">
                <span className="text-[#5B6D67]">Configured Gemini Model</span>
                <span className="font-semibold">{settings.gemini_model}</span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-[#EFF3F1]">
                <span className="text-[#5B6D67]">Dataset Classification</span>
                <Badge tone="amber">Synthetic Demo Data</Badge>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-[#EFF3F1]">
                <span className="text-[#5B6D67]">Active Workspace Boundary</span>
                <Badge tone={isDemo ? "amber" : "blue"}>
                  {workspace === "demo" ? "Synthetic Demo Data" : "Real Institution Workspace"}
                </Badge>
              </div>
              <p className="text-[11px] text-[#5B6D67] leading-relaxed">
                {settings.dataset_meta?.banner ||
                  "Synthetic Demo Dataset — Not Official RMKCET Institutional Data"}
              </p>
              <div className="pt-3 border-t border-[#EFF3F1] flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#5B6D67]">
                  {isDemo
                    ? "Reset only restores synthetic Demo Workspace baseline."
                    : "Demo reset is disabled while in Real Institution Workspace."}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!isDemo}
                  icon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={() => setConfirmReset(true)}
                >
                  Reset Demo Data
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader
            title="Notification & Email Alert Preferences"
            subtitle="Per-user alert channels persisted in SQLite"
            action={<Bell className="w-4 h-4 text-[#167A55]" />}
          />
          <div className="space-y-3 text-xs">
            <label className="flex items-center justify-between p-2.5 rounded-lg border border-[#E3E9E3]">
              <span>In-App Real-Time Notifications</span>
              <input
                type="checkbox"
                checked={prefs.in_app_enabled}
                onChange={(e) => setPrefs((p) => ({ ...p, in_app_enabled: e.target.checked }))}
              />
            </label>
            <label className="flex items-center justify-between p-2.5 rounded-lg border border-[#E3E9E3]">
              <span>Email Alerts (SMTP or Safe Simulated Log)</span>
              <input
                type="checkbox"
                checked={prefs.email_enabled}
                onChange={(e) => setPrefs((p) => ({ ...p, email_enabled: e.target.checked }))}
              />
            </label>
            <label className="flex items-center justify-between p-2.5 rounded-lg border border-[#E3E9E3]">
              <span>Immediate Emergency Leave & Substitute Alerts</span>
              <input
                type="checkbox"
                checked={prefs.emergency_immediate}
                onChange={(e) => setPrefs((p) => ({ ...p, emergency_immediate: e.target.checked }))}
              />
            </label>
            <div className="flex justify-end">
              <Button size="sm" loading={savingPrefs} onClick={handleSavePrefs}>
                Save Alert Preferences
              </Button>
            </div>
          </div>
        </Card>

        {(tier === "ADMIN" || tier === "HOD") && (
          <Card>
            <CardHeader
              title="Daily 06:00 AM IST Schedule Sync (Celery Beat)"
              subtitle={syncStatus?.scheduled_cron || "06:00 IST Daily • Asia/Kolkata"}
              action={
                <Button size="sm" variant="outline" icon={<RefreshCw className="w-3.5 h-3.5" />} loading={syncingNow} onClick={handleTriggerSync}>
                  Run Sync Now
                </Button>
              }
            />
            <div className="space-y-2 text-xs">
              {syncStatus?.latest_run ? (
                <div className="p-3 rounded-xl border border-[#DCE4DE] bg-[#F8FAF8]">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#17211C]">Last Run: {syncStatus.latest_run.sync_date}</span>
                    <StatusBadge status={syncStatus.latest_run.status} />
                  </div>
                  <p className="text-[#586962] mt-1">{syncStatus.latest_run.summary}</p>
                </div>
              ) : (
                <p className="text-[#586962]">No daily sync runs recorded in this workspace yet.</p>
              )}

              {emailLogs.length > 0 && (
                <div className="pt-2 space-y-1.5 max-h-40 overflow-y-auto">
                  <div className="text-[11px] font-bold uppercase text-[#586962] flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5" /> Email Delivery Audit ({emailLogs.length})
                  </div>
                  {emailLogs.slice(0, 6).map((em) => (
                    <div key={em.id} className="p-2 rounded-lg border border-[#E3E9E3] flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{em.subject}</div>
                        <div className="text-[11px] text-[#586962] truncate">
                          {em.recipient_email} • {em.delivery_mode} ({em.attempts}x)
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Badge tone={em.status === "sent" ? "green" : em.status === "simulated" ? "amber" : "red"}>
                          {em.status}
                        </Badge>
                        {tier === "ADMIN" && (
                          <Button size="sm" variant="outline" onClick={() => handleRetryEmail(em.id)}>
                            Retry
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        )}
      </div>

      <ConfirmDialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        onConfirm={handleResetDemo}
        loading={resetting}
        title="Reset Demo Workspace Only?"
        description="This restores the synthetic campus demo dataset (24 classrooms, 6 labs, 42 faculty, 12 batches, 20 courses, v1 baseline). Real Institution Workspace data is completely isolated and never modified."
        confirmLabel="Reset Demo Workspace"
      />
    </div>
  );
};
