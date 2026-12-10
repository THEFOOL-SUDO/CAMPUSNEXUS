import { AllocationItem } from "../../types";

export interface StudioAlternative {
  room_id: number;
  room_code: string;
  room_name: string;
  building: string;
  capacity: number;
  day: number;
  day_name: string;
  period: number;
  period_label: string;
  warnings: string[];
  penalty_score: number;
  reason: string;
}

export interface StudioMoveEvaluation {
  session_id: number;
  session_code: string;
  status: "valid" | "warning" | "conflict";
  can_apply: boolean;
  conflicts: string[];
  warnings: string[];
  alternatives: StudioAlternative[];
}

export interface StudioDraft {
  id: number;
  draft_uuid: string;
  base_version_id: number;
  name: string;
  department_scope: string | null;
  allocations: AllocationItem[];
  undo_stack_summary: string[];
  validation_passed: boolean;
  validation_errors: string[];
  status: "editing" | "validated" | "published" | "discarded";
  created_by: string;
  workspace: string;
  created_at: string | null;
  updated_at: string | null;
}
