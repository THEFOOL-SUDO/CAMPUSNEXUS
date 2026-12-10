# CAMPUSNEXUS — Optimization, Diagnostics & Resilience Score Guide

## Engine Architecture
- **Solver:** Google OR-Tools CP-SAT (`backend/app/solver/scheduler.py`) strictly scoped to `workspace` (`demo` vs `real`).
- **Hard Constraints:**
  1. Single session per faculty per `(day, period)`.
  2. Single session per room per `(day, period)`.
  3. Single session per batch per `(day, period)`.
  4. Room capacity >= batch strength.
  5. Mandatory laboratory vs theory room classification match.
  6. Complete room equipment tag coverage (`required_equipment_json`).
  7. Faculty & room availability matrices + open disruption windows.
  8. Optional schedule window rules (`blocked_periods`, e.g., lunch/recess slots).
  9. Complete weekly allocation of required sessions before approval.

## Truthful Solver Status & Infeasibility Corrective Actions
- Reports `OPTIMAL`, `FEASIBLE`, `INFEASIBLE`, or `UNKNOWN` accurately.
- Never activates unvalidated, incomplete, or failed runs—the previous active `TimetableVersion` stays untouched.
- Pre-solve and post-model infeasibility diagnostics populate `explanation["infeasibility_reasons"]` alongside structured `explanation["corrective_actions"]` (`lab_capacity`, `faculty_load`, `room_fit`, `schedule_window`).

## Campus Resilience Score (`GET /api/scheduler/resilience-score`)
- Formula transparently exposed in API and UI (`EmergencyReschedulingPage`):
  `Resilience = w_realloc * Allocated% + w_continuity * Preserved% + w_unresolved * ConflictFree%`
- Adjustable component weights (`w_realloc`, `w_continuity`, `w_unresolved`) update composite scores across the workspace's recent validated versions without hiding `unresolved_sessions_count` or `hard_violations`.
