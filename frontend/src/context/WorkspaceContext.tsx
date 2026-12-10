import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, WorkspaceId, setClientToken, setClientWorkspace } from "../api/client";

export type RoleTier = "ADMIN" | "HOD" | "STAFF" | "STUDENT";

export function roleTier(role: string): RoleTier {
  const r = (role || "student").toLowerCase();
  if (r === "super_admin" || r === "campus_admin" || r === "admin" || r === "maintenance_admin") return "ADMIN";
  if (r === "hod" || r === "department_coordinator") return "HOD";
  if (r === "faculty" || r === "staff") return "STAFF";
  return "STUDENT";
}

export interface ActorCapabilities {
  can_edit_studio_draft: boolean;
  can_publish_timetable: boolean;
  can_manage_calendar: boolean;
  can_manage_imports: boolean;
  can_trigger_reschedule: boolean;
  can_manage_users: boolean;
  can_run_guided_demo: boolean;
  can_access_demo_workspace: boolean;
  can_manage_syllabus: boolean;
  can_submit_leave: boolean;
  can_approve_leave: boolean;
  can_reveal_report_identity: boolean;
}

export function deriveRoleCapabilities(role: string, isDemo = true): ActorCapabilities {
  const tier = roleTier(role);
  const isAdmin = tier === "ADMIN";
  const isDeptLead = tier === "HOD";
  const isStaff = tier === "STAFF";
  return {
    can_edit_studio_draft: isAdmin || isDeptLead,
    can_publish_timetable: isAdmin,
    can_manage_calendar: isAdmin || isDeptLead,
    can_manage_imports: isAdmin || isDeptLead,
    can_trigger_reschedule: isAdmin || isDeptLead,
    can_manage_users: isAdmin,
    can_run_guided_demo: isAdmin,
    can_access_demo_workspace: isAdmin || isDemo,
    can_manage_syllabus: isAdmin || isDeptLead || isStaff,
    can_submit_leave: isAdmin || isDeptLead || isStaff,
    can_approve_leave: isAdmin || isDeptLead,
    can_reveal_report_identity: isAdmin || isDeptLead,
  };
}

export interface ActorState {
  user_id?: number | null;
  username: string;
  full_name: string;
  role: string;
  department?: string | null;
  faculty_id?: number | null;
  batch_id?: number | null;
  roll_number?: string | null;
  is_demo: boolean;
  authenticated: boolean;
}

const DEFAULT_DEMO_ACTOR: ActorState = {
  user_id: null,
  username: "demo_campus_admin",
  full_name: "Campus Admin (Demo)",
  role: "campus_admin",
  department: null,
  faculty_id: null,
  batch_id: null,
  roll_number: null,
  is_demo: true,
  authenticated: false,
};

interface WorkspaceContextValue {
  workspace: WorkspaceId;
  setWorkspace: (ws: WorkspaceId) => void;
  isDemo: boolean;
  workspaceRevision: number;
  bumpRevision: () => void;
  actor: ActorState;
  tier: RoleTier;
  capabilities: ActorCapabilities;
  switchDemoRole: (role: string) => Promise<void>;
  loginRealAccount: (username: string, password: string) => Promise<void>;
  logout: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue>({
  workspace: "demo",
  setWorkspace: () => {},
  isDemo: true,
  workspaceRevision: 0,
  bumpRevision: () => {},
  actor: DEFAULT_DEMO_ACTOR,
  tier: "ADMIN",
  capabilities: deriveRoleCapabilities("campus_admin", true),
  switchDemoRole: async () => {},
  loginRealAccount: async () => {},
  logout: () => {},
});

export const useWorkspace = () => useContext(WorkspaceContext);

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [workspace, setWsState] = useState<WorkspaceId>(() => {
    try {
      const saved = localStorage.getItem("campusnexus_workspace");
      const initial: WorkspaceId = saved === "real" ? "real" : "demo";
      setClientWorkspace(initial);
      return initial;
    } catch {
      return "demo";
    }
  });

  const [actor, setActor] = useState<ActorState>(() => {
    try {
      const savedTok = localStorage.getItem("campusnexus_token");
      const savedActor = localStorage.getItem("campusnexus_actor");
      if (savedTok && savedActor) {
        setClientToken(savedTok);
        return JSON.parse(savedActor);
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_DEMO_ACTOR;
  });

  const [workspaceRevision, setRevision] = useState(0);
  const bumpRevision = useCallback(() => setRevision((r) => r + 1), []);

  const setWorkspace = useCallback(
    (ws: WorkspaceId) => {
      if (ws === "demo" && actor.authenticated && !actor.is_demo && roleTier(actor.role) !== "ADMIN") {
        // Non-admin Real Institution accounts cannot cross into Demo Workspace
        return;
      }
      setClientWorkspace(ws);
      setWsState(ws);
      setRevision((r) => r + 1);
      try {
        localStorage.setItem("campusnexus_workspace", ws);
      } catch {
        // ignore
      }
    },
    [actor]
  );

  useEffect(() => {
    setClientWorkspace(workspace);
  }, [workspace]);

  const switchDemoRole = useCallback(async (role: string) => {
    const res = await api.demoLogin(role);
    setClientToken(res.access_token);
    const nextActor: ActorState = {
      user_id: res.user.id ?? null,
      username: res.user.username,
      full_name: res.user.full_name,
      role: res.user.role,
      department: res.user.department,
      faculty_id: res.user.faculty_id ?? null,
      batch_id: res.user.batch_id ?? null,
      roll_number: res.user.roll_number ?? null,
      is_demo: true,
      authenticated: true,
    };
    setActor(nextActor);
    setClientWorkspace("demo");
    setWsState("demo");
    try {
      localStorage.setItem("campusnexus_token", res.access_token);
      localStorage.setItem("campusnexus_actor", JSON.stringify(nextActor));
      localStorage.setItem("campusnexus_workspace", "demo");
    } catch {
      // ignore
    }
    setRevision((r) => r + 1);
  }, []);

  const loginRealAccount = useCallback(async (username: string, password: string) => {
    const res = await api.realLogin(username, password);
    setClientToken(res.access_token);
    const nextActor: ActorState = {
      user_id: res.user.id ?? null,
      username: res.user.username,
      full_name: res.user.full_name,
      role: res.user.role,
      department: res.user.department,
      faculty_id: res.user.faculty_id ?? null,
      batch_id: res.user.batch_id ?? null,
      roll_number: res.user.roll_number ?? null,
      is_demo: Boolean(res.is_demo),
      authenticated: true,
    };
    setActor(nextActor);
    const targetWs: WorkspaceId = res.is_demo ? "demo" : "real";
    setClientWorkspace(targetWs);
    setWsState(targetWs);
    try {
      localStorage.setItem("campusnexus_token", res.access_token);
      localStorage.setItem("campusnexus_actor", JSON.stringify(nextActor));
      localStorage.setItem("campusnexus_workspace", targetWs);
    } catch {
      // ignore
    }
    setRevision((r) => r + 1);
  }, []);

  const logout = useCallback(() => {
    setClientToken(null);
    setActor(DEFAULT_DEMO_ACTOR);
    try {
      localStorage.removeItem("campusnexus_token");
      localStorage.removeItem("campusnexus_actor");
    } catch {
      // ignore
    }
    setRevision((r) => r + 1);
  }, []);

  return (
    <WorkspaceContext.Provider
      value={{
        workspace,
        setWorkspace,
        isDemo: workspace === "demo",
        workspaceRevision,
        bumpRevision,
        actor,
        tier: roleTier(actor.role),
        capabilities: deriveRoleCapabilities(actor.role, actor.is_demo),
        switchDemoRole,
        loginRealAccount,
        logout,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
};
