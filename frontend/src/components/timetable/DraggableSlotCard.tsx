import React from "react";
import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { ArrowRightLeft, GripVertical } from "lucide-react";
import { AllocationItem } from "../../types";
import { Badge } from "../ui/Badge";

interface Props {
  item: AllocationItem;
  studioActive: boolean;
  selected?: boolean;
  onToggleSelect?: (sessionId: number) => void;
  onInspect: (item: AllocationItem) => void;
  onKeyboardMove: (item: AllocationItem) => void;
}

export const DraggableSlotCard: React.FC<Props> = ({
  item,
  studioActive,
  selected = false,
  onToggleSelect,
  onInspect,
  onKeyboardMove,
}) => {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `session-${item.session_id}`,
    data: { item },
    disabled: !studioActive,
  });

  const style = transform
    ? {
        transform: CSS.Translate.toString(transform),
        zIndex: isDragging ? 40 : undefined,
      }
    : undefined;

  const toneClass = item.is_changed
    ? "bg-[#FEF7E8] dark:bg-[#2F2617] border-[#EAB656] dark:border-[#9E7121]"
    : item.room_type === "laboratory"
    ? "bg-[#EFF6FF] dark:bg-[#162336] border-[#93C5FD] dark:border-[#2E5485]"
    : "bg-[#E9F5EF] dark:bg-[#172B21] border-[#9FD5BC] dark:border-[#285C42]";

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group relative w-full text-left p-2.5 rounded-lg border text-xs transition-shadow ${toneClass} ${
        isDragging ? "opacity-60 shadow-lg ring-2 ring-[#16865B]" : "hover:shadow-sm"
      } ${selected ? "ring-2 ring-[#0F5132]" : ""}`}
    >
      <div className="flex items-start justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          {studioActive && (
            <button
              type="button"
              {...listeners}
              {...attributes}
              aria-label={`Drag ${item.course_code} ${item.batch_code}`}
              className="cursor-grab active:cursor-grabbing p-0.5 rounded text-[#586962] hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
              title="Drag to move slot"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </button>
          )}
          {studioActive && onToggleSelect && (
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelect(item.session_id)}
              aria-label={`Select ${item.session_code}`}
              className="accent-[#0F5132] w-3 h-3 shrink-0"
            />
          )}
          <button
            type="button"
            onClick={() => onInspect(item)}
            className="font-bold text-[#17211C] dark:text-[#F0F5F1] truncate hover:underline text-left"
          >
            {item.course_code}
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {item.is_changed ? (
            <Badge tone="amber">Shifted</Badge>
          ) : item.room_type === "laboratory" ? (
            <Badge tone="blue">Lab</Badge>
          ) : null}
          {studioActive && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onKeyboardMove(item);
              }}
              aria-label={`Move or reassign room for ${item.course_code}`}
              title="Move slot / reassign room"
              className="p-1 rounded bg-white/80 dark:bg-[#101713] border border-[#DCE4DE] dark:border-[#2A3A30] text-[#0F5132] dark:text-[#45B982] hover:bg-[#0F5132] hover:text-white transition-colors"
            >
              <ArrowRightLeft className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => onInspect(item)}
        className="w-full text-left mt-1 focus:outline-none"
      >
        <div className="font-medium text-[#1D352E] dark:text-[#DDE7E0] truncate" title={item.course_name || ""}>
          {item.course_name}
        </div>
        <div className="text-[11px] text-[#586962] dark:text-[#A0B0A5] mt-1 truncate">
          {item.room_name} • {item.batch_code}
        </div>
        <div className="text-[11px] text-[#586962] dark:text-[#A0B0A5] truncate">{item.faculty_name}</div>
      </button>
    </div>
  );
};
