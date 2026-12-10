import React from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Cpu,
  Pencil,
  Users,
} from "lucide-react";
import { Badge, StatusBadge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Sheet } from "../ui/Sheet";
import { RoomRecord, RoomStatus, STATUS_META } from "./types";

interface Props {
  open: boolean;
  onClose: () => void;
  room: RoomRecord | null;
  day: number;
  period: number;
  busy: boolean;
  onSelectSlot: (dayIndex: number, periodNum: number) => void;
  onMarkUnavailable: (room: RoomRecord) => void;
  onRestoreRoom: (room: RoomRecord) => void;
  onEditGeometry: (room: RoomRecord) => void;
}

export const RoomDetailDrawer: React.FC<Props> = ({
  open,
  onClose,
  room,
  day,
  period,
  busy,
  onSelectSlot,
  onMarkUnavailable,
  onRestoreRoom,
  onEditGeometry,
}) => {
  if (!room) return null;
  const st = STATUS_META[room.status as RoomStatus] || STATUS_META.available;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`${room.name} (${room.room_code})`}
      subtitle={`${room.building} • Floor ${room.floor}${room.wing ? ` • ${room.wing}` : ""}`}
      badge={
        <Badge tone={st.badgeTone} dot>
          {st.label}
        </Badge>
      }
    >
      <div className="space-y-4 text-xs">
        {/* Core room metadata */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="p-2.5 rounded-lg bg-[#F8FAF8] border border-[#DCE4DE]">
            <div className="text-[10px] font-semibold uppercase text-[#586962]">Capacity</div>
            <div className="text-sm font-bold text-[#17211C] mt-0.5 flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-[#16865B]" /> {room.capacity} seats
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-[#F8FAF8] border border-[#DCE4DE]">
            <div className="text-[10px] font-semibold uppercase text-[#586962]">Type</div>
            <div className="text-sm font-bold text-[#17211C] mt-0.5 capitalize">{room.room_type}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-[#F8FAF8] border border-[#DCE4DE]">
            <div className="text-[10px] font-semibold uppercase text-[#586962]">Weekly Load</div>
            <div className="text-sm font-bold text-[#17211C] mt-0.5">
              {room.used_hours}/40h ({room.utilization_pct}%)
            </div>
          </div>
        </div>

        {/* Geometry & Provenance Transparency */}
        <div className="p-3 rounded-lg bg-[#FAFCFA] border border-[#DCE4DE] flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 font-semibold text-[#17211C]">
              Schematic Geometry &amp; Provenance
              <StatusBadge status={room.source || "estimated"} />
            </div>
            <p className="text-[11px] text-[#586962] mt-1">
              Schematic coords: ({room.x_pos}, {room.y_pos}) • Wing: {room.wing || "Main"} • Size:{" "}
              {room.width_units ?? 1.8} × {room.depth_units ?? 1.6} units
            </p>
            {room.source_ref && (
              <p className="text-[10px] text-[#73847D] mt-0.5 break-all">
                Source: {room.source_ref} {room.source_date ? `(${room.source_date})` : ""}
              </p>
            )}
          </div>
          <Button
            size="sm"
            variant="outline"
            icon={<Pencil className="w-3 h-3" />}
            onClick={() => onEditGeometry(room)}
          >
            Edit
          </Button>
        </div>

        {/* Current Allocation or Outage Notice */}
        {room.unavailable_reason ? (
          <div className="p-3 rounded-lg bg-[#FEF0F0] border border-[#F5B7B7] text-[#7F1D1D]">
            <div className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Unavailable / Maintenance Record
            </div>
            <p className="mt-1 leading-relaxed">{room.unavailable_reason}</p>
          </div>
        ) : room.current_allocation ? (
          <div className="p-3 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A]">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB]">
              Active Timetable Session ({room.current_allocation.period_label})
            </div>
            <div className="text-sm font-bold text-[#0F1E1A] mt-1">
              {room.current_allocation.course_code} — {room.current_allocation.course_name}
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-[11px] text-[#1E3A8A]">
              <div>
                Batch: <span className="font-semibold">{room.current_allocation.batch_code}</span> (
                {room.current_allocation.batch_strength}/{room.capacity})
              </div>
              <div>
                Faculty: <span className="font-semibold">{room.current_allocation.faculty_name}</span>
              </div>
              <div>
                Dept: <span className="font-semibold">{room.current_allocation.department}</span>
              </div>
              {room.current_allocation.is_changed && (
                <div className="font-semibold text-[#D97706]">Rescheduled Allocation</div>
              )}
            </div>
          </div>
        ) : (
          <div className="p-3 rounded-lg bg-[#E8F5EF] border border-[#BFE3D2] text-[#0F5132] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <div>
              <div className="font-semibold">Room Currently Available</div>
              <div className="text-[11px] opacity-90">No timetable session assigned for the selected time slice.</div>
            </div>
          </div>
        )}

        {/* Equipment */}
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#586962] mb-1.5 flex items-center gap-1">
            <Cpu className="w-3.5 h-3.5 text-[#16865B]" /> Assigned Equipment Inventory
          </div>
          {room.equipment.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {room.equipment.map((eq) => (
                <span
                  key={eq}
                  className="px-2 py-0.5 rounded-md bg-[#F3F6F4] border border-[#DCE4DE] text-[#17211C] text-[11px] font-medium"
                >
                  {eq}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-[#73847D]">Standard lecture furniture (no specialized lab equipment).</p>
          )}
        </div>

        {/* Next session & free slot */}
        <div className="space-y-2">
          <div className="p-2.5 rounded-lg bg-[#F8FAF8] border border-[#DCE4DE] flex items-start gap-2">
            <CalendarClock className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
            <div>
              <div className="text-[10px] font-semibold uppercase text-[#586962]">Next Scheduled Session</div>
              {room.next_session ? (
                <div className="font-semibold text-[#17211C]">
                  {room.next_session.day_name} P{room.next_session.period} • {room.next_session.course_code} (
                  {room.next_session.batch_code})
                </div>
              ) : (
                <div className="text-[#586962]">No upcoming sessions scheduled this week.</div>
              )}
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-[#F8FAF8] border border-[#DCE4DE] flex items-start gap-2">
            <Clock className="w-4 h-4 text-[#16865B] shrink-0 mt-0.5" />
            <div>
              <div className="text-[10px] font-semibold uppercase text-[#586962]">Next Available Slot</div>
              <div className="font-semibold text-[#17211C]">
                {room.next_available_slot?.label || "No free slots remaining"}
              </div>
            </div>
          </div>
        </div>

        {/* Interactive 5x8 Room Weekly Mini-Matrix */}
        {room.weekly_matrix && (
          <div>
            <div className="text-[11px] font-semibold text-[#17211C] mb-1.5">
              Weekly Slot Matrix (Click any cell to inspect that time slice)
            </div>
            <div className="space-y-1">
              {room.weekly_matrix.map((row, dIdx) => (
                <div key={row.day} className="flex items-center gap-1.5">
                  <span className="w-8 text-[10px] font-medium text-[#586962]">{row.day.slice(0, 3)}</span>
                  <div className="flex-1 grid grid-cols-8 gap-1">
                    {row.slots.map((slotState, pIdx) => {
                      const isSelSlot = dIdx === day && pIdx + 1 === period;
                      const color =
                        slotState === "blocked"
                          ? "bg-[#C93B3B]"
                          : slotState === "occupied"
                          ? "bg-[#2563EB]"
                          : "bg-[#DCE4DE]";
                      return (
                        <button
                          key={pIdx}
                          type="button"
                          title={`${row.day} P${pIdx + 1}: ${slotState}`}
                          aria-label={`${row.day} Period ${pIdx + 1}: ${slotState}`}
                          onClick={() => onSelectSlot(dIdx, pIdx + 1)}
                          className={`h-4 rounded-sm transition-transform hover:scale-105 ${color} ${
                            isSelSlot ? "ring-2 ring-[#0F5132] ring-offset-1" : ""
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Disruption / Availability Actions */}
        <div className="pt-3 border-t border-[#E6ECE8] space-y-2">
          {room.is_available ? (
            <Button
              variant="danger"
              className="w-full"
              loading={busy}
              icon={<AlertTriangle className="w-3.5 h-3.5" />}
              onClick={() => onMarkUnavailable(room)}
            >
              Mark Unavailable &amp; Trigger Reschedule
            </Button>
          ) : (
            <Button
              variant="primary"
              className="w-full"
              loading={busy}
              icon={<CheckCircle2 className="w-3.5 h-3.5" />}
              onClick={() => onRestoreRoom(room)}
            >
              Restore Room Availability
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  );
};
