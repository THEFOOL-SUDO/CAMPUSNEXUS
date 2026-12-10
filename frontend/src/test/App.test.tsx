import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import App from "../App";
import { ActiveFilterPills } from "../components/ui/ActiveFilterPills";
import { IconButton } from "../components/ui/IconButton";
import { Input, Select } from "../components/ui/Input";
import { AnimatedNumber, HoverSurface, SpotlightCard } from "../components/ui/MotionExtras";
import { ProgressIndicator } from "../components/ui/ProgressIndicator";

const mockDashboard = {
  metrics: {
    total_classrooms: 24,
    available_classrooms: 24,
    total_labs: 6,
    available_labs: 6,
    total_faculty: 42,
    total_batches: 12,
    scheduled_sessions: 134,
    required_sessions: 134,
    unallocated_sessions: 0,
    classroom_utilization_pct: 12.1,
    lab_utilization_pct: 7.5,
    seat_utilization_pct: 91.2,
    scheduling_conflicts: 0,
    average_faculty_workload: 5.4,
    open_disruptions: 0,
    unused_time_slots: 1066,
    peak_slot: { day: "Monday", period: 1, count: 12 },
  },
  active_timetable: {
    id: 1,
    version_number: 1,
    label: "Baseline Campus Timetable",
    solver_status: "OPTIMAL",
    solve_time_ms: 820,
    validation_passed: true,
    activated_at: "2026-12-09T08:00:00Z",
  },
  daily_overview: [{ day: "Monday", sessions: 28 }],
  department_demand: [{ department: "CSE", scheduled_sessions: 40 }],
  recent_disruptions: [],
  recent_activity: [],
  dataset_meta: {
    is_synthetic: true,
    banner: "Synthetic Demo Dataset — Not Official RMKCET Institutional Data",
  },
};

function createFetchMock() {
  return vi.fn().mockImplementation((url: string) => {
    if (url.includes("/api/notifications")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          workspace: "demo",
          unread_count: 1,
          notifications: [
            { id: 1, title: "Timetable v1 Activated", message: "134 sessions published", is_read: false, deep_link: "/timetable" },
          ],
        }),
      } as Response);
    }
    if (url.includes("/api/scheduler/resilience-score")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          has_versions: true,
          workspace: "demo",
          formula: "Resilience = w_realloc * Allocated% + w_continuity * Preserved% + w_unresolved * ConflictFree%",
          focused: {
            version_id: 1,
            version_number: 1,
            resilience_score: 99.4,
            reallocation_rate_pct: 100.0,
            preserved_continuity_pct: 98.5,
            unresolved_sessions_count: 0,
            recovery_time_ms: 420,
          },
          comparisons: [
            { version_id: 1, version_number: 1, is_active: true, reallocation_rate_pct: 100, preserved_continuity_pct: 100, unresolved_sessions_count: 0, resilience_score: 100 },
          ],
        }),
      } as Response);
    }
    if (url.includes("/api/imports/batches")) {
      return Promise.resolve({ ok: true, json: async () => [] } as Response);
    }
    if (url.includes("/api/workspaces")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          active_workspace: "demo",
          workspaces: [
            { id: "demo", name: "Demo Workspace (Synthetic Campus)", is_synthetic: true, rooms: 30, faculty: 42, courses: 20, batches: 12, timetable_versions: 1 },
            { id: "real", name: "Real Institution Workspace (RMKCET)", is_synthetic: false, rooms: 0, faculty: 0, courses: 0, batches: 0, timetable_versions: 0 },
          ],
        }),
      } as Response);
    }
    if (url.includes("/api/copilot/status")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          gemini_configured: false,
          mode: "deterministic_fallback",
          model: "deterministic-intent-engine",
        }),
      } as Response);
    }
    if (url.includes("/api/scheduler/current")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ active: false, version: null }),
      } as Response);
    }
    if (url.includes("/api/scheduler/versions")) {
      return Promise.resolve({ ok: true, json: async () => [] } as Response);
    }
    if (url.includes("/api/jobs/health")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          status: "healthy",
          redis_reachable: true,
          broker_url: "127.0.0.1:6390/0",
          workers_online: 1,
          worker_names: ["celery@test"],
        }),
      } as Response);
    }
    if (url.includes("/api/jobs")) {
      return Promise.resolve({ ok: true, json: async () => [] } as Response);
    }
    if (url.includes("/api/digital-twin")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          workspace: "demo",
          day: 0,
          day_name: "Monday",
          period: 1,
          period_label: "08:30 – 09:20",
          geometry_notice: "RMKCET-inspired schematic digital twin — geometry is estimated and editable",
          provenance_summary: { estimated: 2, uploaded: 0, verified: 0 },
          selected_version: { id: 1, version_number: 1, label: "Baseline", solver_status: "OPTIMAL", is_active: true },
          available_versions: [{ id: 1, version_number: 1, label: "Baseline", solver_status: "OPTIMAL", is_active: true }],
          campus_zones: [
            { id: "green-courtyard", kind: "green", label: "Central Academic Lawn", x: 0, z: 1, w: 22, d: 10, source: "estimated" },
          ],
          buildings: [
            {
              id: 1,
              code: "BLD-A",
              name: "Academic Block A",
              short_name: "Block A",
              description: "Primary Lecture Complex",
              site_x: -16,
              site_y: 0,
              site_z: -12,
              footprint_w: 22,
              footprint_d: 12,
              floor_height: 3.4,
              schematic_floors: 3,
              roof_type: "hipped",
              facade_color: "#F3EFE6",
              roof_color: "#A6523B",
              window_density: 6,
              source: "estimated",
              floors: [{ id: 1, floor_number: 1, label: "Floor 1" }],
              stats: { total: 1, available: 0, occupied: 1, upcoming: 0, unavailable: 0, used_hours: 10, utilization_pct: 25 },
            },
          ],
          rooms: [
            {
              id: 1,
              room_code: "RM-A101",
              name: "Classroom A-101",
              building: "Academic Block A",
              floor: 1,
              capacity: 60,
              room_type: "classroom",
              x_pos: 0,
              y_pos: 0,
              equipment: ["Projector"],
              is_available: true,
              status: "occupied",
              used_hours: 10,
              utilization_pct: 25,
              current_allocation: {
                course_code: "CS3301",
                course_name: "Data Structures",
                batch_code: "CSE-2A",
                batch_strength: 60,
                faculty_name: "Prof. Nithya Prakash",
              },
              next_session: null,
              next_available_slot: { immediate: false, label: "Monday P2" },
              weekly_matrix: [{ day: "Monday", slots: ["occupied", "free", "free", "free", "free", "free", "free", "free"] }],
            },
          ],
          summary: { available: 0, occupied: 1, upcoming: 0, unavailable: 0 },
          departments: ["CSE"],
          slot_heatmap: [{ day: "Monday", day_index: 0, periods: [{ period: 1, occupied_rooms: 1 }] }],
        }),
      } as Response);
    }
    if (url.includes("/api/resources")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ rooms: [], equipment_catalog: [], buildings: [] }),
      } as Response);
    }
    if (
      url.includes("/api/faculty") ||
      url.includes("/api/batches") ||
      url.includes("/api/courses") ||
      url.includes("/api/rooms") ||
      url.includes("/api/disruptions") ||
      url.includes("/api/audit-logs")
    ) {
      return Promise.resolve({ ok: true, json: async () => [] } as Response);
    }
    if (url.includes("/api/analytics/utilization")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          has_active_timetable: true,
          active_version_number: 1,
          summary: mockDashboard.metrics,
          room_breakdown: [],
          underutilized_rooms: [],
          department_demand: [],
          heatmap: [{ day: "Monday", P1: 4, P2: 5, P3: 3, P4: 2, P5: 4, P6: 3, P7: 2, P8: 1 }],
          recommendations: [],
          forecast: {
            is_forecast: true,
            methodology: "Heuristic projection",
            projected_weekly_sessions: 147,
            projected_lab_utilization_pct: 8.6,
            projected_classroom_utilization_pct: 13.3,
          },
        }),
      } as Response);
    }
    if (url.includes("/api/analytics/workload")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ has_active_timetable: true, faculty: [] }),
      } as Response);
    }
    if (url.includes("/api/calendar/years")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          years: [
            {
              id: 1,
              code: "AY-2026-27-DEMO",
              name: "Academic Year 2026–2027 (Synthetic Demo)",
              start_date: "2026-07-01",
              end_date: "2027-05-31",
              is_active: true,
              semesters: [
                {
                  id: 1,
                  code: "SEM-ODD-2026",
                  name: "Odd Semester (Jul – Dec 2026)",
                  parity: "odd",
                  start_date: "2026-07-15",
                  end_date: "2026-12-18",
                  is_active: true,
                },
              ],
            },
          ],
          patterns: [{ id: 1, name: "Standard 5-Day Pattern", working_days: [0, 1, 2, 3, 4], periods_per_day: 8 }],
        }),
      } as Response);
    }
    if (url.includes("/api/calendar/events")) {
      return Promise.resolve({
        ok: true,
        json: async () => [
          {
            id: 1,
            title: "Synthetic Demo: Institutional Holiday",
            category: "institutional_holiday",
            start_date: "2026-10-02",
            end_date: "2026-10-02",
            blocks_regular_classes: true,
            notes: "Demo holiday",
          },
        ],
      } as Response);
    }
    if (url.includes("/api/calendar/effective-schedule")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          date: "2026-10-02",
          calendar_weekday: "Friday",
          is_working_day: false,
          status_banner: "Regular classes suspended — Institutional Holiday",
          events: [],
          scheduled_sessions: [],
          suspended_sessions: [],
        }),
      } as Response);
    }
    if (url.includes("/api/auth/demo-login")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          access_token: "demo-tok",
          token_type: "bearer",
          is_demo: true,
          user: {
            id: 9,
            username: "demo_student",
            full_name: "Kavin Kumar (Demo Student)",
            role: "student",
            department: "CSE",
            batch_id: 1,
            roll_number: "111724104001",
          },
        }),
      } as Response);
    }
    if (url.includes("/api/calendar/batch-calendars")) {
      return Promise.resolve({ ok: true, json: async () => [] } as Response);
    }
    if (url.includes("/api/syllabi")) {
      return Promise.resolve({
        ok: true,
        json: async () => [
          {
            id: 1,
            department: "CSE",
            year_of_study: 2,
            batch_code: "CSE-2A",
            title: "CS3301 — Data Structures (Synthetic Demo)",
            faculty_name: "Prof. Nithya Prakash",
            actual_completion_pct: 30,
            expected_completion_pct: 60,
            deficit_pct: 30,
            completed_hours: 9,
            total_planned_hours: 30,
            completed_topics: 3,
            total_topics: 9,
            calculation_method: "hours_weighted",
            units: [{ id: 1, title: "Unit 1", planned_hours: 10, topics: [{ id: 1, title: "Arrays & Linked Lists", planned_hours: 3, is_completed: false }] }],
          },
        ],
      } as Response);
    }
    if (url.includes("/api/leaves")) {
      return Promise.resolve({ ok: true, json: async () => [] } as Response);
    }
    if (url.includes("/api/substitutes")) {
      return Promise.resolve({
        ok: true,
        json: async () => [
          {
            id: 1,
            date: "2026-10-05",
            day_name: "Monday",
            period: 2,
            course_code: "CS3301",
            course_name: "Data Structures",
            batch_code: "CSE-2A",
            room_code: "RM-A101",
            original_faculty_name: "Prof. Nithya Prakash",
            substitute_faculty_id: 2,
            substitute_faculty_name: "Dr. Aravind",
            syllabus_actual_pct: 30,
            syllabus_expected_pct: 60,
            syllabus_deficit_pct: 30,
            urgency_score: 88.5,
            status: "proposed",
            explanation: "Priority increased because syllabus is 30% behind expected pace.",
            candidates: [{ faculty_id: 2, name: "Dr. Aravind", candidate_score: 92, weekly_hours: 6, max_workload: 16 }],
          },
        ],
      } as Response);
    }
    if (url.includes("/api/student-reports")) {
      return Promise.resolve({ ok: true, json: async () => [] } as Response);
    }
    if (url.includes("/api/users")) {
      return Promise.resolve({ ok: true, json: async () => [] } as Response);
    }
    if (url.includes("/api/demo/executions")) {
      return Promise.resolve({ ok: true, json: async () => [] } as Response);
    }
    if (url.includes("/api/sync/status")) {
      return Promise.resolve({ ok: true, json: async () => ({ timezone: "Asia/Kolkata", latest_run: null, history: [] }) } as Response);
    }
    if (url.includes("/api/planning/readiness")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          workspace: "demo",
          ready_steps: 10,
          total_steps: 10,
          missing_curriculum_links: [],
          steps: Array.from({ length: 10 }, (_, idx) => ({
            step: idx + 1,
            key: `step_${idx + 1}`,
            title: `Planning Step ${idx + 1}`,
            ready: true,
            count: 1,
            route: "/calendar",
          })),
        }),
      } as Response);
    }
    if (url.includes("/api/studio/drafts")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          id: 1,
          draft_uuid: "draft-123",
          base_version_id: 1,
          name: "Studio Draft (from v1)",
          department_scope: null,
          allocations: [],
          undo_stack_summary: [],
          validation_passed: true,
          validation_errors: [],
          status: "validated",
          created_by: "Campus Admin",
          workspace: "demo",
        }),
      } as Response);
    }
    if (url.includes("/api/reports/summary")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          available_reports: [{ id: "weekly_timetable", title: "Weekly Campus Timetable Report" }],
          active_version_number: 1,
        }),
      } as Response);
    }
    if (url.includes("/api/settings")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          weights: {
            faculty_idle_gap: 10,
            workload_balance: 8,
            consecutive_sessions: 12,
            room_changes: 6,
            capacity_fit: 4,
            week_distribution: 7,
            disruption_change_penalty: 100,
          },
          solver_timeout_seconds: 15,
          gemini_configured: false,
          gemini_model: "gemini-2.5-flash",
          dataset_meta: mockDashboard.dataset_meta,
        }),
      } as Response);
    }
    return Promise.resolve({
      ok: true,
      json: async () => mockDashboard,
    } as Response);
  });
}

describe("CAMPUSNEXUS Frontend — All 13 Routes", () => {
  beforeEach(() => {
    globalThis.fetch = createFetchMock();
  });

  const routeExpectations: [string, RegExp][] = [
    ["/", /A Smarter Way to Run Your Campus/i],
    ["/dashboard", /Campus Operations Dashboard/i],
    ["/timetable", /Master & Role Timetables|Timetable v1/i],
    ["/calendar", /Academic Year 2026–2027|Institutional Academic Year Calendar/i],
    ["/planning", /10-Step Annual Academic Planning Intelligence/i],
    ["/scheduler", /OR-Tools CP-SAT Optimization Studio/i],
    ["/rescheduling", /Autonomous Emergency Rescheduling/i],
    ["/digital-twin", /Campus Digital Twin/i],
    ["/resources", /Rooms & Laboratories Inventory/i],
    ["/faculty", /Faculty Directory & Availability/i],
    ["/batches", /Student Batches/i],
    ["/courses", /Academic Courses & Session Requirements/i],
    ["/imports", /Institutional & Gemini Multimodal Import Center/i],
    ["/syllabus", /Syllabus Management & Deficit Intelligence/i],
    ["/leaves", /Leave Workflow & Syllabus-Aware Substitute Engine/i],
    ["/reports-center", /Student Issue Triage & Protected Identity Governance/i],
    ["/users", /Institutional User Provisioning & RBAC Governance/i],
    ["/demo", /Admin-Only End-to-End 18-Step Guided Demo/i],
    ["/copilot", /Gemini Campus Copilot/i],
    ["/analytics", /Resource Intelligence & Utilization Analytics/i],
    ["/jobs", /Background Jobs, Simulations & Broker Health/i],
    ["/reports", /Reports & Immutable Audit History/i],
    ["/settings", /Platform Settings & AI Adapter Status/i],
  ];

  it.each(routeExpectations)("renders route %s without crashing", async (path, headingRegex) => {
    window.history.pushState({}, "", path);
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: headingRegex })).toBeInTheDocument();
    });
  });

  it("renders dashboard KPIs accurately", async () => {
    window.history.pushState({}, "", "/dashboard");
    render(<App />);
    await waitFor(() => {
      expect(screen.getByText("24 / 24")).toBeInTheDocument();
    });
    expect(screen.getByText("6 / 6")).toBeInTheDocument();
    expect(screen.getByText("134 / 134")).toBeInTheDocument();
    expect(screen.getByText("42 / 12")).toBeInTheDocument();
  });

  it("toggles isolated landing page preview scenarios without mutating live DB", async () => {
    const { fireEvent } = await import("@testing-library/react");
    window.history.pushState({}, "", "/");
    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Isolated Preview \(Zero DB Mutations\)/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("radio", { name: "Faculty Leave" }));
    await waitFor(() => {
      expect(screen.getByText(/Dr\. Aravind Ramanathan marked unavailable/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Try Rescheduling Demo/i }));
    await waitFor(() => {
      expect(screen.getByText(/Room A-102 · Fri 10:30/i)).toBeInTheDocument();
    });
  });

  it("renders Digital Twin 2D fallback cleanly in non-WebGL environment and opens RoomDetailDrawer + CampusEditorModal", async () => {
    const { fireEvent } = await import("@testing-library/react");
    window.history.pushState({}, "", "/digital-twin");
    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/2D Blueprint Mode Active/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/RMKCET-inspired schematic digital twin/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /RM-A101/i }));
    await waitFor(() => {
      expect(screen.getByText(/Classroom A-101 \(RM-A101\)/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Campus Editor" }));
    await waitFor(() => {
      expect(screen.getByText("Campus Schematic Editor")).toBeInTheDocument();
    });
  });

  it("opens CommandPalette on Ctrl+K and supports workspace toggle", async () => {
    const { fireEvent } = await import("@testing-library/react");
    const fetchSpy = globalThis.fetch as any;
    window.history.pushState({}, "", "/dashboard");
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /Campus Operations Dashboard/i })).toBeInTheDocument();
    });

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await waitFor(() => {
      expect(screen.getByPlaceholderText(/Jump to routes, rooms, labs/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Switch to Dark Mode/i)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "ArrowUp" });
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: /Demo Workspace/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Real Institution Workspace \(RMKCET\)/i }));
    await waitFor(() => {
      const calls = fetchSpy.mock.calls;
      const realCall = calls.find((c: any[]) => c?.[1]?.headers?.["X-Workspace"] === "real");
      expect(realCall).toBeTruthy();
    });
  });

  it("renders Campus Resilience Score Studio on rescheduling page and Auth modal via Topbar", async () => {
    const { fireEvent } = await import("@testing-library/react");
    window.history.pushState({}, "", "/rescheduling");
    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Campus Resilience Score Studio/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/99\.4%/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Role and Authentication Settings/i }));
    await waitFor(() => {
      expect(screen.getByText(/Role Governance & Workspace Authentication/i)).toBeInTheDocument();
    });
  });

  it("toggles Light and Dark theme cleanly across Landing and Console", async () => {
    const { fireEvent } = await import("@testing-library/react");
    document.documentElement.classList.remove("dark");
    try {
      window.localStorage?.removeItem?.("campusnexus_theme");
    } catch {
      // ignore unavailable localStorage in node test runner
    }
    window.history.pushState({}, "", "/");
    render(<App />);
    const toggle = await screen.findByTestId("theme-toggle");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    fireEvent.click(toggle);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    fireEvent.click(toggle);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("renders new Design System primitives cleanly with accessibility attributes", () => {
    const onRemove = vi.fn();
    render(
      <SpotlightCard tilt>
        <HoverSurface>
          <IconButton label="Inspect Schedule">
            <span>I</span>
          </IconButton>
          <Input label="Room Code" placeholder="RM-A101" />
          <Select label="Department">
            <option value="CSE">CSE</option>
          </Select>
          <ProgressIndicator label="Seat Fit" value={94} showValue hatched />
          <AnimatedNumber value={134} />
          <ActiveFilterPills chips={[{ key: "dept", label: "Dept", value: "CSE", onRemove }]} />
        </HoverSurface>
      </SpotlightCard>
    );
    expect(screen.getByRole("button", { name: "Inspect Schedule" })).toBeInTheDocument();
    expect(screen.getByLabelText("Room Code")).toBeInTheDocument();
    expect(screen.getByLabelText("Department")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Seat Fit" })).toHaveAttribute("aria-valuenow", "94");
    expect(screen.getByText("134")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Dept filter" })).toBeInTheDocument();
  });

  it("renders Timetable Studio with @dnd-kit grid and Undo/Redo/CP-SAT Repair controls when active version exists", async () => {
    const { fireEvent } = await import("@testing-library/react");
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/scheduler/current")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            active: true,
            version: {
              id: 1,
              version_number: 1,
              label: "Baseline Campus Timetable v1",
              status: "active",
              solver_status: "OPTIMAL",
              solve_time_ms: 412,
              allocated_count: 1,
              unallocated_count: 0,
              hard_violations: 0,
              soft_penalty: 0,
              validation_passed: true,
              validation_errors: [],
              explanation: {},
              weights: {},
              parent_version_id: null,
              is_active: true,
              allocations: [
                {
                  id: 1,
                  version_id: 1,
                  session_id: 101,
                  session_code: "SES-CS3301-1",
                  course_id: 1,
                  course_code: "CS3301",
                  course_name: "Data Structures",
                  department: "CSE",
                  required_room_type: "classroom",
                  batch_id: 1,
                  batch_code: "CSE-2A",
                  batch_name: "CSE 2A",
                  batch_strength: 58,
                  faculty_id: 1,
                  faculty_code: "FAC-001",
                  faculty_name: "Dr. Aravind",
                  room_id: 1,
                  room_code: "RM-A101",
                  room_name: "Classroom A-101",
                  room_type: "classroom",
                  room_capacity: 60,
                  building: "Academic Block A",
                  day: 0,
                  day_name: "Monday",
                  period: 1,
                  period_label: "08:30 – 09:20",
                  is_changed: false,
                  change_reason: null,
                },
              ],
            },
          }),
        } as Response);
      }
      if (url.includes("/api/batches")) {
        return Promise.resolve({
          ok: true,
          json: async () => [{ id: 1, batch_code: "CSE-2A", name: "CSE 2A", department: "CSE", year: 2, strength: 58 }],
        } as Response);
      }
      return createFetchMock()(input, init);
    }) as any;

    window.history.pushState({}, "", "/timetable");
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Edit Studio/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Edit Studio/i }));
    await waitFor(() => {
      expect(screen.getByText(/Edit Studio Active/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /CP-SAT Repair/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Publish Active/i })).toBeInTheDocument();
  });

  it("opens Academic Calendar Excel Analyzer & Auto-Planner modal on /calendar", async () => {
    const { fireEvent } = await import("@testing-library/react");
    window.history.pushState({}, "", "/calendar");
    render(<App />);
    const btn = await screen.findByRole("button", { name: /Import Excel Calendar/i });
    fireEvent.click(btn);
    await waitFor(() => {
      expect(screen.getByText(/Import & Auto-Plan Academic Calendar from Excel/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Template \.xlsx/i)).toBeInTheDocument();
  });

  it("renders Syllabus Progress, Deficit-Prioritized Substitutes, Reports Center, and prunes Student nav", async () => {
    const { cleanup, fireEvent } = await import("@testing-library/react");
    window.history.pushState({}, "", "/syllabus");
    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Syllabus Management & Deficit Intelligence/i)).toBeInTheDocument();
      expect(screen.getByText(/30\.0% Behind Expected/i)).toBeInTheDocument();
    });

    cleanup();
    window.history.pushState({}, "", "/leaves");
    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Syllabus-Aware Substitute Allocation Proposals/i)).toBeInTheDocument();
      expect(screen.getByText(/Urgency 88\.5/i)).toBeInTheDocument();
    });

    cleanup();
    window.history.pushState({}, "", "/reports-center");
    render(<App />);
    // Switch persona to Student via AuthModal and verify pruned Student Portal navigation
    fireEvent.click(await screen.findByLabelText("Role and Authentication Settings"));
    const stuBtn = await screen.findByText(/Student \(CSE-2A\)/i);
    fireEvent.click(stuBtn);

    await waitFor(() => {
      expect(screen.getByLabelText("Report an Issue")).toBeInTheDocument();
      expect(screen.getByLabelText("My Timetable")).toBeInTheDocument();
    });
    expect(screen.queryByLabelText("User Management")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("18-Step Guided Demo")).not.toBeInTheDocument();
  });
});
