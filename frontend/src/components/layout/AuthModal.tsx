import React, { useState } from "react";
import { KeyRound, Lock, LogOut, ShieldCheck, UserCheck } from "lucide-react";
import { api } from "../../api/client";
import { useWorkspace } from "../../context/WorkspaceContext";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { useToast } from "../ui/Toast";

const DEMO_ROLES = [
  { role: "super_admin", label: "Super Admin", desc: "Full cross-module administrative governance" },
  { role: "campus_admin", label: "Campus Admin", desc: "Timetable generation, rescheduling, and campus ops" },
  { role: "hod", label: "HOD (CSE)", desc: "Department-scoped faculty, course, leaves & reports" },
  { role: "department_coordinator", label: "Dept Coordinator (CSE)", desc: "Draft & validate CSE Timetable Studio edits (admin publish required)" },
  { role: "maintenance_admin", label: "Maintenance Admin", desc: "Room outages, restoration & 3D geometry updates" },
  { role: "faculty", label: "Staff / Faculty", desc: "Syllabus progress updates, leave requests & timetable" },
  { role: "student", label: "Student (CSE-2A)", desc: "Batch schedule, calendar & anonymous issue reporting" },
];

export const AuthModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { actor, capabilities, switchDemoRole, loginRealAccount, logout, isDemo } = useWorkspace();
  const { pushToast } = useToast();
  const [tab, setTab] = useState<"demo" | "real" | "password">(
    capabilities.can_access_demo_workspace && isDemo ? "demo" : "real"
  );
  const [username, setUsername] = useState("rmkcet_admin");
  const [password, setPassword] = useState("");
  const [curPass, setCurPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [busy, setBusy] = useState(false);

  const handleDemoPick = async (role: string) => {
    setBusy(true);
    try {
      await switchDemoRole(role);
      pushToast({
        type: "success",
        title: `Demo Persona: ${role}`,
        description: "Signed demo Bearer token active — backend RBAC checks enforce role restrictions.",
      });
      onClose();
    } catch (err: any) {
      pushToast({ type: "error", title: "Role switch failed", description: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleRealLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await loginRealAccount(username, password);
      pushToast({ type: "success", title: "Signed In", description: `Authenticated as ${username}.` });
      onClose();
    } catch (err: any) {
      pushToast({ type: "error", title: "Authentication failed", description: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleChangePass = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.changeOwnPassword(curPass, newPass);
      setCurPass("");
      setNewPass("");
      pushToast({ type: "success", title: "Password Updated", description: "Your account password has been updated." });
      onClose();
    } catch (err: any) {
      pushToast({ type: "error", title: "Password update failed", description: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Role Governance & Workspace Authentication"
      subtitle="Switch Demo Personas (ADMIN/DEMO ONLY) or authenticate into Real Institution Workspace"
      maxWidth="max-w-lg"
    >
      <div className="space-y-4">
        <div className="p-3 rounded-xl bg-[#F8FAF8] border border-[#DCE4DE] flex items-center justify-between text-xs">
          <div>
            <div className="font-bold text-[#17211C]">{actor.full_name}</div>
            <div className="text-[#586962]">
              Role: <span className="font-semibold uppercase">{actor.role}</span>
              {actor.department ? ` • Dept: ${actor.department}` : ""}
              {actor.roll_number ? ` • Roll: ${actor.roll_number}` : ""}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={actor.is_demo ? "amber" : "green"}>
              {actor.is_demo ? "DEV / DEMO" : "VERIFIED AUTH"}
            </Badge>
            {actor.authenticated && (
              <Button
                size="sm"
                variant="outline"
                icon={<LogOut className="w-3 h-3" />}
                onClick={() => {
                  logout();
                  pushToast({ type: "info", title: "Signed out" });
                }}
              >
                Reset
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-[#E7ECE9] pb-2">
          {capabilities.can_access_demo_workspace && (
            <button
              type="button"
              onClick={() => setTab("demo")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                tab === "demo" ? "bg-[#0F5132] text-white" : "bg-[#F3F6F4] text-[#586962]"
              }`}
            >
              <UserCheck className="w-3.5 h-3.5 inline mr-1" /> Demo Persona Switcher
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab("real")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              tab === "real" ? "bg-[#0F5132] text-white" : "bg-[#F3F6F4] text-[#586962]"
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 inline mr-1" /> Real Institution Login
          </button>
          {actor.authenticated && (
            <button
              type="button"
              onClick={() => setTab("password")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                tab === "password" ? "bg-[#0F5132] text-white" : "bg-[#F3F6F4] text-[#586962]"
              }`}
            >
              <Lock className="w-3.5 h-3.5 inline mr-1" /> Change Password
            </button>
          )}
        </div>

        {tab === "demo" && capabilities.can_access_demo_workspace ? (
          <div className="space-y-2">
            <p className="text-[11px] text-[#586962]">
              Issues a real HMAC-signed Demo token (`is_demo=true`). Demo personas enforce live 403 RBAC checks in Demo Workspace and cannot mutate Real Institution Workspace.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DEMO_ROLES.map((item) => {
                const active = actor.role === item.role;
                return (
                  <button
                    key={item.role}
                    type="button"
                    disabled={busy}
                    onClick={() => handleDemoPick(item.role)}
                    className={`text-left p-2.5 rounded-xl border transition-colors ${
                      active
                        ? "bg-[#C8F169]/35 border-[#0F5132]"
                        : "bg-white border-[#DCE4DE] hover:bg-[#F8FAF8]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#17211C]">{item.label}</span>
                      {active && <ShieldCheck className="w-3.5 h-3.5 text-[#0F5132]" />}
                    </div>
                    <p className="text-[11px] text-[#586962] mt-0.5 leading-snug">{item.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        ) : tab === "password" ? (
          <form onSubmit={handleChangePass} className="space-y-3 text-xs">
            <p className="text-[11px] text-[#586962]">
              Update your account password securely (`scrypt` hashed in SQLite).
            </p>
            <label className="block">
              <span className="font-semibold text-[#586962]">Current Password</span>
              <input
                required
                type="password"
                value={curPass}
                onChange={(e) => setCurPass(e.target.value)}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-[#586962]">New Password (min 6 chars)</span>
              <input
                required
                minLength={6}
                type="password"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                Save New Password
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleRealLogin} className="space-y-3 text-xs">
            <p className="text-[11px] text-[#586962]">
              Real Institution Workspace requires server-verified credentials (`scrypt` + HMAC Bearer token).
            </p>
            <label className="block">
              <span className="font-semibold text-[#586962]">Username</span>
              <input
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-[#586962]">Password</span>
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Institution password"
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#DCE4DE]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                Authenticate
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
};
