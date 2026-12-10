const API_BASE = "";

export type WorkspaceId = "demo" | "real";

let activeWorkspaceGlobal: WorkspaceId = "demo";
let authTokenGlobal: string | null = null;

export function setClientWorkspace(ws: WorkspaceId) {
  activeWorkspaceGlobal = ws;
}

export function getClientWorkspace(): WorkspaceId {
  return activeWorkspaceGlobal;
}

export function setClientToken(token: string | null) {
  authTokenGlobal = token;
}

export function getClientToken(): string | null {
  return authTokenGlobal;
}

export class ApiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const authHeader: Record<string, string> = authTokenGlobal
    ? { Authorization: `Bearer ${authTokenGlobal}` }
    : {};
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      "X-Workspace": activeWorkspaceGlobal,
      ...authHeader,
      ...(options.headers || {}),
    },
    ...options,
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data.detail === "string") detail = data.detail;
      else if (data.detail?.message) detail = data.detail.message;
      else detail = data.message || detail;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(res.status, detail);
  }
  return res.json() as Promise<T>;
}

async function requestFormData<T>(path: string, formData: FormData): Promise<T> {
  const authHeader: Record<string, string> = authTokenGlobal
    ? { Authorization: `Bearer ${authTokenGlobal}` }
    : {};
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      "X-Workspace": activeWorkspaceGlobal,
      ...authHeader,
    },
    body: formData,
  });
  if (!res.ok) {
    let detail = `Upload failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data.detail === "string") detail = data.detail;
      else if (data.detail?.message) detail = data.detail.message;
      else detail = data.message || detail;
    } catch {
      // ignore
    }
    throw new ApiError(res.status, detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<any>("/api/health"),
  dashboard: () => request<any>("/api/dashboard"),
  search: (q: string, workspace?: WorkspaceId) => {
    const ws = workspace || activeWorkspaceGlobal;
    return request<{ query: string; results: any[] }>(
      `/api/search?q=${encodeURIComponent(q)}&workspace=${ws}`
    );
  },

  // Workspaces
  getWorkspaces: () => request<any>("/api/workspaces"),
  resetDemoWorkspace: () => request<any>("/api/workspaces/demo/reset", { method: "POST" }),

  // Faculty
  getFaculty: (params?: { search?: string; department?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.department) qs.set("department", params.department);
    const suffix = qs.toString() ? `?${qs}` : "";
    return request<any[]>(`/api/faculty${suffix}`);
  },
  createFaculty: (body: any) => request<any>("/api/faculty", { method: "POST", body: JSON.stringify(body) }),
  updateFaculty: (id: number, body: any) => request<any>(`/api/faculty/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteFaculty: (id: number) => request<any>(`/api/faculty/${id}`, { method: "DELETE" }),

  // Rooms
  getRooms: (params?: { room_type?: string; building?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.room_type) qs.set("room_type", params.room_type);
    if (params?.building) qs.set("building", params.building);
    if (params?.search) qs.set("search", params.search);
    const suffix = qs.toString() ? `?${qs}` : "";
    return request<any[]>(`/api/rooms${suffix}`);
  },
  createRoom: (body: any) => request<any>("/api/rooms", { method: "POST", body: JSON.stringify(body) }),
  updateRoom: (id: number, body: any) => request<any>(`/api/rooms/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteRoom: (id: number) => request<any>(`/api/rooms/${id}`, { method: "DELETE" }),

  // Batches
  getBatches: (department?: string) =>
    request<any[]>(`/api/batches${department && department !== "ALL" ? `?department=${encodeURIComponent(department)}` : ""}`),
  createBatch: (body: any) => request<any>("/api/batches", { method: "POST", body: JSON.stringify(body) }),
  updateBatch: (id: number, body: any) => request<any>(`/api/batches/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteBatch: (id: number) => request<any>(`/api/batches/${id}`, { method: "DELETE" }),

  // Courses
  getCourses: (department?: string) =>
    request<any[]>(`/api/courses${department && department !== "ALL" ? `?department=${encodeURIComponent(department)}` : ""}`),
  createCourse: (body: any) => request<any>("/api/courses", { method: "POST", body: JSON.stringify(body) }),
  updateCourse: (id: number, body: any) => request<any>(`/api/courses/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteCourse: (id: number) => request<any>(`/api/courses/${id}`, { method: "DELETE" }),

  // Availability, Resources & Digital Twin
  getAvailability: (resourceType: "faculty" | "room", resourceId: number) =>
    request<any>(`/api/availability?resource_type=${resourceType}&resource_id=${resourceId}`),
  updateAvailability: (slots: any[]) =>
    request<any>("/api/availability", { method: "PUT", body: JSON.stringify({ slots }) }),
  getResources: (day?: number, period?: number) => {
    const qs = new URLSearchParams();
    if (day !== undefined) qs.set("day", String(day));
    if (period !== undefined) qs.set("period", String(period));
    const suffix = qs.toString() ? `?${qs}` : "";
    return request<any>(`/api/resources${suffix}`);
  },
  getDigitalTwin: (params: {
    day: number;
    period: number;
    version_id?: number;
    building?: string;
    floor?: number;
    department?: string;
    room_type?: string;
    status?: string;
  }) => {
    const qs = new URLSearchParams();
    qs.set("day", String(params.day));
    qs.set("period", String(params.period));
    if (params.version_id) qs.set("version_id", String(params.version_id));
    if (params.building && params.building !== "ALL") qs.set("building", params.building);
    if (params.floor !== undefined && params.floor !== -1) qs.set("floor", String(params.floor));
    if (params.department && params.department !== "ALL") qs.set("department", params.department);
    if (params.room_type && params.room_type !== "ALL") qs.set("room_type", params.room_type);
    if (params.status && params.status !== "ALL") qs.set("status", params.status);
    return request<any>(`/api/digital-twin?${qs.toString()}`);
  },
  createBuildingGeometry: (body: any) =>
    request<any>("/api/digital-twin/buildings", { method: "POST", body: JSON.stringify(body) }),
  updateBuildingGeometry: (id: number, body: any) =>
    request<any>(`/api/digital-twin/buildings/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  updateRoomGeometry: (id: number, body: any) =>
    request<any>(`/api/digital-twin/rooms/${id}/geometry`, { method: "PUT", body: JSON.stringify(body) }),

  // Scheduler & Rescheduling
  generateTimetable: (body: any) =>
    request<any>("/api/scheduler/generate", { method: "POST", body: JSON.stringify(body) }),
  currentTimetable: () => request<any>("/api/scheduler/current"),
  getVersions: () => request<any[]>("/api/scheduler/versions"),
  getVersionDetail: (id: number) => request<any>(`/api/scheduler/versions/${id}`),
  validateVersion: (versionId?: number) =>
    request<any>("/api/scheduler/validate", { method: "POST", body: JSON.stringify({ version_id: versionId ?? null }) }),
  reschedule: (body: any) =>
    request<any>("/api/scheduler/reschedule", { method: "POST", body: JSON.stringify(body) }),
  approveVersion: (versionId: number, disruptionId?: number) =>
    request<any>("/api/scheduler/approve", {
      method: "POST",
      body: JSON.stringify({ version_id: versionId, disruption_id: disruptionId ?? null }),
    }),
  rollbackVersion: (targetVersionId: number, reason: string) =>
    request<any>("/api/scheduler/rollback", {
      method: "POST",
      body: JSON.stringify({ target_version_id: targetVersionId, reason }),
    }),
  getResilienceScore: (params?: { candidate_version_id?: number; w_realloc?: number; w_continuity?: number; w_unresolved?: number }) => {
    const qs = new URLSearchParams();
    if (params?.candidate_version_id) qs.set("candidate_version_id", String(params.candidate_version_id));
    if (params?.w_realloc !== undefined) qs.set("w_realloc", String(params.w_realloc));
    if (params?.w_continuity !== undefined) qs.set("w_continuity", String(params.w_continuity));
    if (params?.w_unresolved !== undefined) qs.set("w_unresolved", String(params.w_unresolved));
    const suffix = qs.toString() ? `?${qs}` : "";
    return request<any>(`/api/scheduler/resilience-score${suffix}`);
  },
  triggerDemoScenario: (scenario: string) =>
    request<any>("/api/scheduler/demo-scenario", { method: "POST", body: JSON.stringify({ scenario }) }),

  // Disruptions
  getDisruptions: () => request<any[]>("/api/disruptions"),
  createDisruption: (body: any) =>
    request<any>("/api/disruptions", { method: "POST", body: JSON.stringify(body) }),
  dismissDisruption: (id: number) =>
    request<any>(`/api/disruptions/${id}`, { method: "DELETE" }),

  // Intelligence
  getUtilization: () => request<any>("/api/analytics/utilization"),
  getWorkload: () => request<any>("/api/analytics/workload"),
  getCopilotStatus: () => request<any>("/api/copilot/status"),
  copilotChat: (message: string, history: { role: string; text: string }[] = []) =>
    request<any>("/api/copilot/chat", { method: "POST", body: JSON.stringify({ message, history }) }),
  getReportsSummary: () => request<any>("/api/reports/summary"),
  getAuditLogs: (limit = 100) => request<any[]>(`/api/audit-logs?limit=${limit}`),
  getSettings: () => request<any>("/api/settings"),
  updateSettings: (body: any) => request<any>("/api/settings", { method: "PUT", body: JSON.stringify(body) }),

  // Background Jobs (Redis + Celery)
  getJobsHealth: () => request<any>("/api/jobs/health"),
  getJobs: (limit = 50) => request<any[]>(`/api/jobs?limit=${limit}`),
  getJob: (jobUuid: string) => request<any>(`/api/jobs/${encodeURIComponent(jobUuid)}`),
  cancelJob: (jobUuid: string) => request<any>(`/api/jobs/${encodeURIComponent(jobUuid)}/cancel`, { method: "POST" }),
  enqueueGenerateTimetable: (body: any) =>
    request<any>("/api/jobs/timetable/generate", { method: "POST", body: JSON.stringify(body) }),
  enqueueReschedule: (body: any) =>
    request<any>("/api/jobs/timetable/reschedule", { method: "POST", body: JSON.stringify(body) }),
  enqueueWhatIf: (body: any) =>
    request<any>("/api/jobs/simulate", { method: "POST", body: JSON.stringify(body) }),
  enqueueReport: (body: any) =>
    request<any>("/api/jobs/reports", { method: "POST", body: JSON.stringify(body) }),
  enqueueBulkImport: (body: any) =>
    request<any>("/api/jobs/import", { method: "POST", body: JSON.stringify(body) }),

  // Multi-Sheet Excel / CSV Import Wizard
  inspectImportWorkbook: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return requestFormData<any>("/api/imports/inspect", fd);
  },
  commitImportWorkbook: (params: {
    file: File;
    dry_run: boolean;
    duplicate_policy: "skip" | "update" | "fail";
    sheet_configs: Record<string, any>;
    uploader?: string;
  }) => {
    const fd = new FormData();
    fd.append("file", params.file);
    fd.append("dry_run", String(params.dry_run));
    fd.append("duplicate_policy", params.duplicate_policy);
    fd.append("sheet_configs_json", JSON.stringify(params.sheet_configs));
    fd.append("uploader", params.uploader || "Administrator");
    return requestFormData<any>("/api/imports/commit", fd);
  },
  getImportBatches: () => request<any[]>("/api/imports/batches"),
  diffPreviewImportWorkbook: (file: File, sheet_configs: Record<string, any>) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("sheet_configs_json", JSON.stringify(sheet_configs));
    return requestFormData<any>("/api/imports/diff-preview", fd);
  },
  deriveCourseSessions: () =>
    request<any>("/api/courses/derive-sessions", { method: "POST" }),
  getImportTemplateUrl: (format: "xlsx" | "csv" = "xlsx") => `/api/imports/template?format=${format}`,
  getWorkspaceExportUrl: () => `/api/imports/export?workspace=${activeWorkspaceGlobal}`,
  getBatchErrorsCsvUrl: (batchUuid: string) =>
    `/api/imports/batches/${batchUuid}/errors.csv?workspace=${activeWorkspaceGlobal}`,

  // RBAC Auth & Notifications
  getAuthMe: () => request<any>("/api/auth/me"),
  getDemoPersonas: () => request<any>("/api/auth/demo-personas"),
  demoLogin: (role: string) =>
    request<any>("/api/auth/demo-login", { method: "POST", body: JSON.stringify({ role }) }),
  realLogin: (username: string, password: string) =>
    request<any>("/api/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }),
  getNotifications: (unreadOnly = false) =>
    request<any>(`/api/notifications?unread_only=${unreadOnly}`),
  markNotificationRead: (id: number) =>
    request<any>(`/api/notifications/${id}/read`, { method: "POST" }),
  markAllNotificationsRead: () =>
    request<any>("/api/notifications/read-all", { method: "POST" }),

  // Visual Timetable Studio
  getStudioDrafts: () => request<any[]>("/api/studio/drafts"),
  createStudioDraft: (body: { base_version_id?: number; name?: string }) =>
    request<any>("/api/studio/drafts", { method: "POST", body: JSON.stringify(body) }),
  updateStudioDraft: (draftUuid: string, body: { name?: string; allocations: any[]; undo_stack_summary?: string[] }) =>
    request<any>(`/api/studio/drafts/${encodeURIComponent(draftUuid)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  evaluateStudioMove: (body: {
    allocations: any[];
    session_id: number;
    target_room_id: number;
    target_day: number;
    target_period: number;
  }) => request<any>("/api/studio/evaluate-move", { method: "POST", body: JSON.stringify(body) }),
  repairStudioDraft: (body: { allocations: any[]; focus_session_id?: number | null }) =>
    request<any>("/api/studio/repair-draft", { method: "POST", body: JSON.stringify(body) }),
  publishStudioDraft: (draftUuid: string) =>
    request<any>(`/api/studio/drafts/${encodeURIComponent(draftUuid)}/publish`, { method: "POST" }),

  // Academic Calendar & Annual Planning
  getCalendarYears: () => request<any>("/api/calendar/years"),
  createAcademicYear: (body: any) =>
    request<any>("/api/calendar/years", { method: "POST", body: JSON.stringify(body) }),
  createSemester: (body: any) =>
    request<any>("/api/calendar/semesters", { method: "POST", body: JSON.stringify(body) }),
  getCalendarEvents: (params?: { category?: string; department?: string }) => {
    const qs = new URLSearchParams();
    if (params?.category && params.category !== "ALL") qs.set("category", params.category);
    if (params?.department && params.department !== "ALL") qs.set("department", params.department);
    const suffix = qs.toString() ? `?${qs}` : "";
    return request<any[]>(`/api/calendar/events${suffix}`);
  },
  createCalendarEvent: (body: any) =>
    request<any>("/api/calendar/events", { method: "POST", body: JSON.stringify(body) }),
  deleteCalendarEvent: (id: number) =>
    request<any>(`/api/calendar/events/${id}`, { method: "DELETE" }),
  createCalendarException: (body: any) =>
    request<any>("/api/calendar/exceptions", { method: "POST", body: JSON.stringify(body) }),
  getEffectiveSchedule: (params: { date: string; version_id?: number; department?: string }) => {
    const qs = new URLSearchParams({ date: params.date });
    if (params.version_id) qs.set("version_id", String(params.version_id));
    if (params.department && params.department !== "ALL") qs.set("department", params.department);
    return request<any>(`/api/calendar/effective-schedule?${qs}`);
  },
  previewCalendarImpact: (body: any) =>
    request<any>("/api/calendar/impact-preview", { method: "POST", body: JSON.stringify(body) }),
  getCalendarTemplateUrl: () => "/api/calendar/template",
  analyzeCalendarExcel: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return requestFormData<any>("/api/calendar/analyze-excel", fd);
  },
  commitCalendarExcel: (body: { plan: any; replace_existing_year_events?: boolean }) =>
    request<any>("/api/calendar/commit-excel", { method: "POST", body: JSON.stringify(body) }),
  getPlanningReadiness: () => request<any>("/api/planning/readiness"),

  // Auth & Admin User Management
  changeOwnPassword: (current_password: string, new_password: string) =>
    request<any>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password }),
    }),
  listUsers: () => request<any[]>("/api/users"),
  createUser: (body: any) => request<any>("/api/users", { method: "POST", body: JSON.stringify(body) }),
  updateUser: (userId: number, body: any) =>
    request<any>(`/api/users/${userId}`, { method: "PUT", body: JSON.stringify(body) }),
  resetUserPassword: (userId: number, new_password: string) =>
    request<any>(`/api/users/${userId}/reset-password`, {
      method: "POST",
      body: JSON.stringify({ new_password }),
    }),

  // Departments & Year-Wise Cohort Batch Calendars
  listDepartments: () => request<any[]>("/api/departments"),
  listBatchCalendars: (params?: { department?: string; year_of_study?: number }) => {
    const qs = new URLSearchParams();
    if (params?.department && params.department !== "ALL") qs.set("department", params.department);
    if (params?.year_of_study) qs.set("year_of_study", String(params.year_of_study));
    const suffix = qs.toString() ? `?${qs}` : "";
    return request<any[]>(`/api/calendar/batch-calendars${suffix}`);
  },
  createBatchCalendar: (body: any) =>
    request<any>("/api/calendar/batch-calendars", { method: "POST", body: JSON.stringify(body) }),

  // Syllabus Management
  listSyllabi: (params?: { department?: string; faculty_id?: number; batch_id?: number }) => {
    const qs = new URLSearchParams();
    if (params?.department && params.department !== "ALL") qs.set("department", params.department);
    if (params?.faculty_id) qs.set("faculty_id", String(params.faculty_id));
    if (params?.batch_id) qs.set("batch_id", String(params.batch_id));
    const suffix = qs.toString() ? `?${qs}` : "";
    return request<any[]>(`/api/syllabi${suffix}`);
  },
  createSyllabus: (body: any) => request<any>("/api/syllabi", { method: "POST", body: JSON.stringify(body) }),
  updateTopicProgress: (
    topicId: number,
    body: { is_completed: boolean; hours_spent: number; completed_date?: string; remarks?: string }
  ) =>
    request<any>(`/api/syllabi/topics/${topicId}/progress`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  getSyllabusLogs: (syllabusId: number) => request<any[]>(`/api/syllabi/${syllabusId}/logs`),

  // Leaves & Syllabus-Aware Substitute Allocation
  listLeaves: (status?: string) => {
    const suffix = status && status !== "ALL" ? `?status=${encodeURIComponent(status)}` : "";
    return request<any[]>(`/api/leaves${suffix}`);
  },
  submitLeave: (body: any) => request<any>("/api/leaves", { method: "POST", body: JSON.stringify(body) }),
  reviewLeave: (leaveId: number, approve: boolean, review_notes: string = "") =>
    request<any>(`/api/leaves/${leaveId}/review`, {
      method: "POST",
      body: JSON.stringify({ approve, review_notes }),
    }),
  listSubstitutes: (params?: { leave_id?: number; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.leave_id) qs.set("leave_id", String(params.leave_id));
    if (params?.status && params.status !== "ALL") qs.set("status", params.status);
    const suffix = qs.toString() ? `?${qs}` : "";
    return request<any[]>(`/api/substitutes${suffix}`);
  },
  generateSubstitutes: (leaveId: number) =>
    request<any[]>(`/api/substitutes/generate/${leaveId}`, { method: "POST" }),
  decideSubstitute: (subId: number, action: "approve" | "reject", chosen_faculty_id?: number) =>
    request<any>(`/api/substitutes/${subId}/decide`, {
      method: "POST",
      body: JSON.stringify({ action, chosen_faculty_id }),
    }),

  // Gemini Multimodal Imports (PDF / Image / Excel / CSV)
  listMultimodalDocs: () => request<any[]>("/api/multimodal-imports"),
  extractMultimodalDoc: (file: File, import_kind: "timetable" | "calendar" | "faculty" | "syllabus") => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("import_kind", import_kind);
    return requestFormData<any>("/api/multimodal-imports/extract", fd);
  },
  commitMultimodalDoc: (
    doc_uuid: string,
    body: { reviewed_records: any[]; publish_if_valid?: boolean; meta_overrides?: any }
  ) =>
    request<any>(`/api/multimodal-imports/${doc_uuid}/commit`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // Student Anonymous Reporting & HOD Audited Identity Reveal
  listStudentReports: (status?: string) => {
    const suffix = status && status !== "ALL" ? `?status=${encodeURIComponent(status)}` : "";
    return request<any[]>(`/api/student-reports${suffix}`);
  },
  submitStudentReport: (body: any) =>
    request<any>("/api/student-reports", { method: "POST", body: JSON.stringify(body) }),
  revealStudentReportIdentity: (reportId: number, reason: string = "HOD investigation") =>
    request<any>(`/api/student-reports/${reportId}/identity?reason=${encodeURIComponent(reason)}`),
  reviewStudentReport: (reportId: number, body: { status: string; hod_internal_notes?: string; rejection_reason?: string }) =>
    request<any>(`/api/student-reports/${reportId}/review`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  // Daily 06:00 AM IST Sync & Email/In-App Notification Preferences
  getSyncStatus: () => request<any>("/api/sync/status"),
  runDailySync: (body?: { sync_date?: string; force?: boolean }) =>
    request<any>("/api/sync/run", { method: "POST", body: JSON.stringify(body || {}) }),
  getNotificationPrefs: () => request<any>("/api/notifications/preferences"),
  updateNotificationPrefs: (body: { in_app_enabled: boolean; email_enabled: boolean; emergency_immediate: boolean }) =>
    request<any>("/api/notifications/preferences", { method: "PUT", body: JSON.stringify(body) }),
  listEmailDeliveries: (limit = 40) => request<any[]>(`/api/notifications/emails?limit=${limit}`),
  retryEmailDelivery: (emailId: number) =>
    request<any>(`/api/notifications/emails/${emailId}/retry`, { method: "POST" }),

  // Admin-Only 18-Step Guided Demo Execution
  listDemoExecutions: () => request<any[]>("/api/demo/executions"),
  runGuidedDemo: () => request<any>("/api/demo/run-guided", { method: "POST" }),
};
