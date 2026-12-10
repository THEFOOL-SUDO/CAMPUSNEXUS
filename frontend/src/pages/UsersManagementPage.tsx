import React, { useEffect, useState } from "react";
import { KeyRound, Plus, RefreshCw, ShieldCheck, UserCog } from "lucide-react";
import { api } from "../api/client";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card, CardHeader } from "../components/ui/Card";
import { Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";

const ROLE_OPTIONS = [
  { value: "super_admin", label: "Super Admin (ADMIN)" },
  { value: "campus_admin", label: "Campus Admin (ADMIN)" },
  { value: "hod", label: "HOD (HOD)" },
  { value: "department_coordinator", label: "Dept Coordinator (HOD)" },
  { value: "faculty", label: "Staff / Faculty (STAFF)" },
  { value: "student", label: "Student (STUDENT)" },
  { value: "maintenance_admin", label: "Maintenance Admin (ADMIN)" },
];

export const UsersManagementPage: React.FC = () => {
  const { workspaceRevision } = useWorkspace();
  const { pushToast } = useToast();
  const [users, setUsers] = useState<any[]>([]);
  const [faculty, setFaculty] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [resetModal, setResetModal] = useState<{ open: boolean; userId: number | null; username: string; pass: string }>({
    open: false,
    userId: null,
    username: "",
    pass: "RMKCET#Reset2026",
  });

  const [form, setForm] = useState({
    username: "",
    full_name: "",
    email: "",
    password: "RMKCET#User2026",
    role: "faculty",
    department: "CSE",
    faculty_id: "",
    batch_id: "",
    roll_number: "",
    is_demo: false,
  });

  const load = async () => {
    setLoading(true);
    try {
      const [uList, fList, bList] = await Promise.all([api.listUsers(), api.getFaculty(), api.getBatches()]);
      setUsers(uList || []);
      setFaculty(fList || []);
      setBatches(bList || []);
    } catch (err: any) {
      pushToast({ type: "error", title: "Unable to load user directory", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [workspaceRevision]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createUser({
        username: form.username,
        full_name: form.full_name,
        email: form.email,
        password: form.password,
        role: form.role,
        department: form.department || null,
        faculty_id: form.faculty_id ? Number(form.faculty_id) : null,
        batch_id: form.batch_id ? Number(form.batch_id) : null,
        roll_number: form.roll_number || null,
        is_demo: form.is_demo,
      });
      setCreateOpen(false);
      setForm((p) => ({ ...p, username: "", full_name: "", email: "", roll_number: "" }));
      pushToast({ type: "success", title: "User Provisioned" });
      await load();
    } catch (err: any) {
      pushToast({ type: "error", title: "Create user failed", description: err.message });
    }
  };

  const handleToggleActive = async (u: any) => {
    try {
      await api.updateUser(u.id, { is_active: !u.is_active });
      pushToast({ type: "success", title: u.is_active ? "Account Deactivated" : "Account Activated" });
      await load();
    } catch (err: any) {
      pushToast({ type: "error", title: "Update failed", description: err.message });
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetModal.userId) return;
    try {
      await api.resetUserPassword(resetModal.userId, resetModal.pass);
      setResetModal({ open: false, userId: null, username: "", pass: "RMKCET#Reset2026" });
      pushToast({ type: "success", title: "Password Reset Saved" });
    } catch (err: any) {
      pushToast({ type: "error", title: "Reset failed", description: err.message });
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      <PageHeader
        breadcrumbs={[{ label: "Campus & Academics" }, { label: "User Management" }]}
        title="Institutional User Provisioning & RBAC Governance"
        subtitle="Admin-only management for Admin, HOD, Staff, and Student accounts (scrypt authentication + department/batch binding)"
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
              Refresh
            </Button>
            <Button size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setCreateOpen(true)}>
              Provision User
            </Button>
          </div>
        }
      />

      <Card>
        <CardHeader title="Registered Accounts" subtitle={`${users.length} account(s) across Institutional & Demo scopes`} />
        {loading ? (
          <div className="py-8 text-center text-xs text-[#586962]">Loading accounts...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E3E9E3] text-[#586962]">
                  <th className="py-2.5 pr-4">User</th>
                  <th className="py-2.5 pr-4">Role / Tier</th>
                  <th className="py-2.5 pr-4">Department & Binding</th>
                  <th className="py-2.5 pr-4">Scope</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF3F0]">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 pr-4">
                      <div className="font-bold text-[#17211C]">{u.full_name}</div>
                      <div className="text-[11px] text-[#586962]">
                        @{u.username} • {u.email}
                      </div>
                    </td>
                    <td className="py-2.5 pr-4">
                      <Badge tone="green">{u.role}</Badge>
                      <span className="ml-1.5 text-[11px] text-[#586962] font-semibold">({u.role_tier})</span>
                    </td>
                    <td className="py-2.5 pr-4 text-[#455751]">
                      {u.department || "Institution-Wide"}
                      {u.roll_number ? ` • Roll ${u.roll_number}` : ""}
                    </td>
                    <td className="py-2.5 pr-4">
                      <Badge tone={u.is_demo ? "amber" : "blue"}>{u.is_demo ? "Demo Persona" : "Real Institution"}</Badge>
                    </td>
                    <td className="py-2.5 pr-4">
                      <Badge tone={u.is_active ? "green" : "red"}>{u.is_active ? "Active" : "Disabled"}</Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          icon={<KeyRound className="w-3 h-3" />}
                          onClick={() => setResetModal({ open: true, userId: u.id, username: u.username, pass: "RMKCET#Reset2026" })}
                        >
                          Reset Pass
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => handleToggleActive(u)}>
                          {u.is_active ? "Disable" : "Enable"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Provision New Institutional Account" maxWidth="max-w-lg">
        <form onSubmit={handleCreate} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="font-semibold text-[#586962]">Username</span>
              <input
                required
                value={form.username}
                onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-[#586962]">Full Name</span>
              <input
                required
                value={form.full_name}
                onChange={(e) => setForm((p) => ({ ...p, full_name: e.target.value }))}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="font-semibold text-[#586962]">Email</span>
              <input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-[#586962]">Initial Password</span>
              <input
                required
                minLength={6}
                value={form.password}
                onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="font-semibold text-[#586962]">Role</span>
              <select
                value={form.role}
                onChange={(e) => setForm((p) => ({ ...p, role: e.target.value }))}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              >
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-[#586962]">Department</span>
              <input
                value={form.department}
                onChange={(e) => setForm((p) => ({ ...p, department: e.target.value }))}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="font-semibold text-[#586962]">Faculty Link</span>
              <select
                value={form.faculty_id}
                onChange={(e) => setForm((p) => ({ ...p, faculty_id: e.target.value }))}
                className="mt-1 w-full h-9 px-2 rounded-lg border border-[#DCE4DE]"
              >
                <option value="">None</option>
                {faculty.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-[#586962]">Batch Link</span>
              <select
                value={form.batch_id}
                onChange={(e) => setForm((p) => ({ ...p, batch_id: e.target.value }))}
                className="mt-1 w-full h-9 px-2 rounded-lg border border-[#DCE4DE]"
              >
                <option value="">None</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batch_code}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-[#586962]">Roll Number</span>
              <input
                value={form.roll_number}
                onChange={(e) => setForm((p) => ({ ...p, roll_number: e.target.value }))}
                className="mt-1 w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE]"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" icon={<ShieldCheck className="w-3.5 h-3.5" />}>
              Provision Account
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={resetModal.open} onClose={() => setResetModal((p) => ({ ...p, open: false }))} title={`Reset Password — @${resetModal.username}`}>
        <form onSubmit={handleResetPassword} className="space-y-3 text-xs">
          <label className="block">
            <span className="font-semibold text-[#586962]">Temporary Password</span>
            <input
              required
              minLength={6}
              value={resetModal.pass}
              onChange={(e) => setResetModal((p) => ({ ...p, pass: e.target.value }))}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setResetModal((p) => ({ ...p, open: false }))}>
              Cancel
            </Button>
            <Button type="submit">Reset Password</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
