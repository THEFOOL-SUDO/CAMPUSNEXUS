import React from "react";
import { useDroppable } from "@dnd-kit/core";

interface Props {
  dayIdx: number;
  period: number;
  studioActive: boolean;
  hasConflict: boolean;
  children: React.ReactNode;
  isEmpty: boolean;
}

export const DroppableGridCell: React.FC<Props> = ({
  dayIdx,
  period,
  studioActive,
  hasConflict,
  children,
  isEmpty,
}) => {
  const { setNodeRef, isOver } = useDroppable({
    id: `slot-${dayIdx}-${period}`,
    data: { day: dayIdx, period },
    disabled: !studioActive,
  });

  return (
    <td
      ref={setNodeRef}
      className={`p-2 border-r last:border-r-0 border-[#DCE4DE] dark:border-[#2A3A30] align-top min-w-[168px] transition-colors ${
        isOver ? "bg-[#E9F5EF]/90 dark:bg-[#1A3528] ring-2 ring-inset ring-[#16865B]" : ""
      }`}
    >
      {isEmpty ? (
        <div
          className={`h-16 rounded-lg border border-dashed flex items-center justify-center text-[11px] transition-colors ${
            isOver
              ? "border-[#16865B] text-[#0F5132] dark:text-[#45B982] font-semibold bg-white/60 dark:bg-black/20"
              : "border-[#E4EAE6] dark:border-[#2A3A30] text-[#9AA8A1]"
          }`}
        >
          {isOver ? "Drop Session Here" : "Open"}
        </div>
      ) : (
        <div className={`space-y-1.5 ${hasConflict ? "ring-2 ring-[#C93B3B] rounded-lg p-1" : ""}`}>
          {children}
        </div>
      )}
    </td>
  );
};
