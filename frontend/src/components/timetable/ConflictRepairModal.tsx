import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Cpu, Sparkles } from "lucide-react";
import { AllocationItem, RoomItem } from "../../types";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { StudioAlternative, StudioMoveEvaluation } from "./StudioTypes";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];

interface Props {
  open: boolean;
  sessionItem: AllocationItem | null;
  targetDay: number;
  targetPeriod: number;
  targetRoomId: number;
  rooms: RoomItem[];
  evaluation: StudioMoveEvaluation | null;
  evaluating: boolean;
  repairing: boolean;
  onClose: () => void;
  onEvaluateTarget: (day: number, period: number, roomId: number) => void;
  onApplySlot: (day: number, period: number, roomId: number, reason?: string) => void;
  onApplyAlternative: (alt: StudioAlternative) => void;
  onRepairWithCpsat: () => void;
}

export const ConflictRepairModal: React.FC<Props> = ({
  open,
  sessionItem,
  targetDay,
  targetPeriod,
  targetRoomId,
  rooms,
  evaluation,
  evaluating,
  repairing,
  onClose,
  onEvaluateTarget,
  onApplySlot,
  onApplyAlternative,
  onRepairWithCpsat,
}) => {
  const [day, setDay] = useState(targetDay);
  const [period, setPeriod] = useState(targetPeriod);
  const [roomId, setRoomId] = useState(targetRoomId);

  useEffect(() => {
    setDay(targetDay);
    setPeriod(targetPeriod);
    setRoomId(targetRoomId);
  }, [targetDay, targetPeriod, targetRoomId, open]);

  if (!sessionItem) return null;

  const isConflict = evaluation?.status === "conflict";
  const isWarning = evaluation?.status === "warning";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Slot Inspector & Conflict Assistant — ${sessionItem.course_code}`}
      subtitle={`${sessionItem.course_name} • ${sessionItem.batch_code} (${sessionItem.batch_strength} students) • ${sessionItem.faculty_name}`}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4 text-xs">
        {/* Manual Day / Period / Room Reassignment Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl bg-[#F8FAF8] dark:bg-[#141E19] border border-[#DCE4DE] dark:border-[#2A3A30]">
          <div>
            <label className="block text-[11px] font-semibold text-[#586962] mb-1">Day</label>
            <select
              value={day}
              onChange={(e) => {
                const nextD = Number(e.target.value);
                setDay(nextD);
                onEvaluateTarget(nextD, period, roomId);
              }}
              className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#101713] text-xs"
            >
              {DAYS.map((label, idx) => (
                <option key={label} value={idx}>{label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#586962] mb-1">Period</label>
            <select
              value={period}
              onChange={(e) => {
                const nextP = Number(e.target.value);
                setPeriod(nextP);
                onEvaluateTarget(day, nextP, roomId);
              }}
              className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#101713] text-xs"
            >
              {PERIODS.map((p) => (
                <option key={p} value={p}>Period {p}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#586962] mb-1">Assigned Room / Lab</label>
            <select
              value={roomId}
              onChange={(e) => {
                const nextR = Number(e.target.value);
                setRoomId(nextR);
                onEvaluateTarget(day, period, nextR);
              }}
              className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#101713] text-xs"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.room_code}, cap {r.capacity}, {r.room_type})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Evaluation Result */}
        {evaluating ? (
          <div className="p-4 rounded-xl border border-[#DCE4DE] text-center text-[#586962]">
            Evaluating institutional constraints & capacity rules...
          </div>
        ) : evaluation ? (
          <div className="space-y-3">
            {isConflict && (
              <div className="p-3.5 rounded-xl bg-[#FEF6F6] dark:bg-[#2B1719] border border-[#F5B7B7] dark:border-[#5E292C] space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-[#991B1B] dark:text-[#FCA5A5]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Hard Constraint Conflict ({evaluation.conflicts.length}) — Placement Blocked
                </div>
                <ul className="list-disc pl-5 space-y-1 text-[#7F1D1D] dark:text-[#FECACA]">
                  {evaluation.conflicts.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {isWarning && !isConflict && (
              <div className="p-3.5 rounded-xl bg-[#FEF7E8] dark:bg-[#2E2412] border border-[#F6DDA8] space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-[#8F5B09] dark:text-[#FCD34D]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Soft Preference Warning (Placement Allowed)
                </div>
                <ul className="list-disc pl-5 space-y-1 text-[#8F5B09] dark:text-[#FDE68A]">
                  {evaluation.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {evaluation.status === "valid" && (
              <div className="p-3.5 rounded-xl bg-[#E9F5EF] dark:bg-[#172D22] border border-[#BFE3D2] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-[#0F5132] dark:text-[#45B982]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  Valid Placement — Zero hard constraint conflicts or soft warnings.
                </div>
                <Badge tone="green">Ready</Badge>
              </div>
            )}

            {/* Intelligent Ranked Alternatives */}
            {evaluation.alternatives.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-[#17211C] dark:text-[#F0F5F1] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#16865B]" />
                    Ranked Conflict-Free Alternatives
                  </div>
                  <span className="text-[11px] text-[#586962]">Click to apply immediately</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-1">
                  {evaluation.alternatives.map((alt, idx) => (
                    <button
                      key={`${alt.room_id}-${alt.day}-${alt.period}`}
                      type="button"
                      onClick={() => onApplyAlternative(alt)}
                      className="text-left p-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] hover:border-[#16865B] hover:bg-[#F5FBF8] dark:hover:bg-[#1D2D24] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-[#0F5132] dark:text-[#45B982]">
                          #{idx + 1} {alt.day_name} • P{alt.period}
                        </span>
                        <Badge tone={alt.warnings.length === 0 ? "green" : "amber"}>
                          {alt.room_code}
                        </Badge>
                      </div>
                      <div className="font-medium text-[#17211C] dark:text-[#F0F5F1] mt-0.5 truncate">
                        {alt.room_name} ({alt.building})
                      </div>
                      <div className="text-[11px] text-[#586962] mt-0.5 truncate">{alt.reason}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}

        {/* Footer Actions */}
        <div className="pt-3 border-t border-[#EFF3F0] dark:border-[#2A3A30] flex flex-wrap items-center justify-between gap-2">
          <Button
            size="sm"
            variant="outline"
            icon={<Cpu className="w-3.5 h-3.5" />}
            loading={repairing}
            onClick={onRepairWithCpsat}
          >
            Auto-Repair with CP-SAT
          </Button>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!evaluation?.can_apply}
              onClick={() =>
                onApplySlot(day, period, roomId, "Manual Timetable Studio move")
              }
            >
              Apply Placement
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
