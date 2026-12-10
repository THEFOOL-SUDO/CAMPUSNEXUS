export type SolverStatus = "OPTIMAL" | "FEASIBLE" | "INFEASIBLE" | "UNKNOWN";

export interface SolverWeights {
  faculty_idle_gap: number;
  workload_balance: number;
  consecutive_sessions: number;
  room_changes: number;
  capacity_fit: number;
  week_distribution: number;
  disruption_change_penalty: number;
}

export interface AllocationItem {
  id: number;
  version_id: number;
  session_id: number;
  session_code: string | null;
  course_id: number;
  course_code: string | null;
  course_name: string | null;
  department: string | null;
  required_room_type: string;
  batch_id: number;
  batch_code: string | null;
  batch_name: string | null;
  batch_strength: number;
  faculty_id: number;
  faculty_code: string | null;
  faculty_name: string | null;
  room_id: number;
  room_code: string | null;
  room_name: string | null;
  room_type: string | null;
  room_capacity: number;
  building: string | null;
  day: number;
  day_name: string;
  period: number;
  period_label: string;
  is_changed: boolean;
  change_reason: string | null;
  previous_room_id: number | null;
  previous_room_name: string | null;
  previous_day: number | null;
  previous_day_name: string | null;
  previous_period: number | null;
}

export interface TimetableVersion {
  id: number;
  version_number: number;
  label: string;
  status: string;
  solver_status: SolverStatus;
  objective_score: number | null;
  solve_time_ms: number;
  allocated_count: number;
  unallocated_count: number;
  hard_violations: number;
  soft_penalty: number;
  validation_passed: boolean;
  validation_errors: string[];
  explanation: Record<string, any>;
  weights: SolverWeights;
  parent_version_id: number | null;
  is_active: boolean;
  created_at: string | null;
  activated_at: string | null;
  allocations?: AllocationItem[];
}

export interface FacultyMember {
  id: number;
  faculty_code: string;
  name: string;
  email: string;
  department: string;
  specialization: string;
  max_workload: number;
  is_active: boolean;
  is_synthetic: boolean;
  assigned_courses: { id: number; course_code: string; name: string }[];
  current_workload: number;
  unavailable_slots_count: number;
}

export interface RoomItem {
  id: number;
  room_code: string;
  name: string;
  building: string;
  floor: number;
  capacity: number;
  room_type: "classroom" | "laboratory" | "seminar_hall";
  is_available: boolean;
  unavailable_reason: string | null;
  x_pos: number;
  y_pos: number;
  supported_subjects: string[];
  equipment: string[];
  is_synthetic: boolean;
  used_hours?: number;
  utilization_pct?: number;
  status?: "available" | "occupied" | "unavailable";
  current_occupation?: {
    course_code: string;
    course_name: string;
    batch_code: string;
    faculty_name: string;
  } | null;
}

export interface BatchItem {
  id: number;
  batch_code: string;
  name: string;
  department: string;
  year: number;
  strength: number;
  is_synthetic: boolean;
  weekly_sessions_count: number;
}

export interface CourseItem {
  id: number;
  course_code: string;
  name: string;
  department: string;
  weekly_hours: number;
  required_room_type: string;
  required_equipment: string[];
  batch_ids: number[];
  batches: { id: number; batch_code: string; strength: number }[];
  faculty: { id: number; faculty_code: string; name: string }[];
  is_synthetic: boolean;
}

export interface DisruptionItem {
  id: number;
  title: string;
  disruption_type: string;
  resource_type: string;
  resource_id: number;
  resource_label: string;
  reason: string;
  severity: string;
  start_day: number;
  end_day: number;
  affected_periods: number[];
  affected_sessions_count: number;
  affected_sessions: AllocationItem[];
  status: string;
  proposed_version_id: number | null;
  resolved_version_id: number | null;
  created_at: string | null;
  resolved_at: string | null;
}

export interface RescheduleResult {
  success: boolean;
  active_preserved: boolean;
  baseline_version: TimetableVersion;
  proposed_version: TimetableVersion;
  disruption: DisruptionItem;
  before_affected: AllocationItem[];
  after_changed: AllocationItem[];
  changed_count: number;
  preserved_count: number;
}
