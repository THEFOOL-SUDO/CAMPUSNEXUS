import React from "react";
import { Building2, Layers, ShieldAlert } from "lucide-react";
import { Button } from "../ui/Button";
import {
  BuildingRecord,
  CampusZone,
  getHeatmapColors,
  RoomRecord,
  RoomStatus,
  STATUS_META,
} from "./types";

interface Props {
  buildings: BuildingRecord[];
  campusZones: CampusZone[];
  rooms: RoomRecord[];
  selectedBuilding: string;
  selectedFloor: number;
  selectedRoomId: number | null;
  viewOverlay: "status" | "heatmap";
  fallbackReason?: string | null;
  onSelectBuilding: (buildingName: string) => void;
  onSelectFloor: (floorNum: number) => void;
  onSelectRoom: (roomId: number) => void;
}

export const CampusFloorPlan2D: React.FC<Props> = ({
  buildings,
  campusZones,
  rooms,
  selectedBuilding,
  selectedFloor,
  selectedRoomId,
  viewOverlay,
  fallbackReason,
  onSelectBuilding,
  onSelectFloor,
  onSelectRoom,
}) => {
  const visibleBuildings = buildings.filter(
    (b) => selectedBuilding === "ALL" || b.name === selectedBuilding
  );

  // Group filtered rooms by building -> floor
  const grouped: Record<string, Record<number, RoomRecord[]>> = {};
  for (const r of rooms) {
    if (!grouped[r.building]) grouped[r.building] = {};
    if (!grouped[r.building][r.floor]) grouped[r.building][r.floor] = [];
    grouped[r.building][r.floor].push(r);
  }

  return (
    <div className="space-y-4">
      {fallbackReason && (
        <div className="rounded-xl border border-[#E5C98E] bg-[#FEF9EC] px-4 py-2.5 flex items-center gap-2.5 text-xs text-[#7C4D07]">
          <ShieldAlert className="w-4 h-4 shrink-0 text-[#D99B32]" />
          <div>
            <span className="font-semibold">2D Blueprint Mode Active:</span> {fallbackReason}. All room statuses and timetable links remain live.
          </div>
        </div>
      )}

      {/* Site Blueprint Overview */}
      <div className="bg-white rounded-xl border border-[#DCE4DE] shadow-card overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E8EEEA] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#17211C]">
              Architectural 2D Site Plan (Estimated Schematic Coordinates)
            </h3>
            <p className="text-xs text-[#586962]">
              Click any block to inspect its floors and room bays. All occupancy derives from active schedule &amp; disruption records.
            </p>
          </div>
          {selectedBuilding !== "ALL" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                onSelectBuilding("ALL");
                onSelectFloor(-1);
              }}
            >
              Show All Buildings
            </Button>
          )}
        </div>

        <div className="p-4 bg-[#F8FAF8]">
          <svg
            viewBox="-45 -32 90 66"
            className="w-full h-64 sm:h-72 rounded-lg border border-[#DCE4DE] bg-[#F3F6F3]"
            role="img"
            aria-label="2D Campus Site Plan"
          >
            {/* Subtle architectural grid */}
            <defs>
              <pattern id="campus-grid-2d" width="5" height="5" patternUnits="userSpaceOnUse">
                <path d="M 5 0 L 0 0 0 5" fill="none" stroke="#E4EBE6" strokeWidth="0.18" />
              </pattern>
            </defs>
            <rect x="-45" y="-32" width="90" height="66" fill="url(#campus-grid-2d)" />

            {/* Campus exterior zones (roads, lawns, sports court) */}
            {campusZones.map((z) => {
              const fill =
                z.kind === "road"
                  ? "#D7DFDA"
                  : z.kind === "sports"
                  ? "#F3DFD6"
                  : "#E1EFE5";
              const stroke =
                z.kind === "road"
                  ? "#B8C4BD"
                  : z.kind === "sports"
                  ? "#D5A391"
                  : "#C4DEC9";
              return (
                <g key={z.id}>
                  <rect
                    x={z.x - z.w / 2}
                    y={z.z - z.d / 2}
                    width={z.w}
                    height={z.d}
                    rx={z.kind === "road" ? 0.5 : 1.2}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth="0.25"
                  />
                  {z.kind !== "road" && (
                    <text
                      x={z.x}
                      y={z.z + 0.6}
                      textAnchor="middle"
                      fontSize="1.6"
                      fontWeight="600"
                      fill="#586962"
                    >
                      {z.label}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Buildings */}
            {buildings.map((b) => {
              const isSelected = selectedBuilding === b.name;
              const bw = b.footprint_w || 18;
              const bd = b.footprint_d || 11;
              const bx = b.site_x - bw / 2;
              const bz = b.site_z - bd / 2;
              const hasOutage = b.stats.unavailable > 0;
              return (
                <g
                  key={b.id}
                  className="cursor-pointer"
                  onClick={() => {
                    if (isSelected) {
                      onSelectBuilding("ALL");
                      onSelectFloor(-1);
                    } else {
                      onSelectBuilding(b.name);
                      onSelectFloor(-1);
                    }
                  }}
                >
                  <rect
                    x={bx}
                    y={bz}
                    width={bw}
                    height={bd}
                    rx={1.2}
                    fill={isSelected ? "#0F5132" : "#FFFFFF"}
                    stroke={hasOutage ? "#C93B3B" : isSelected ? "#0F5132" : "#16865B"}
                    strokeWidth={isSelected ? "0.7" : "0.4"}
                  />
                  {/* Roof ridge line architectural cue */}
                  <line
                    x1={bx + 2}
                    y1={b.site_z}
                    x2={bx + bw - 2}
                    y2={b.site_z}
                    stroke={isSelected ? "#58B98D" : "#D3DDD7"}
                    strokeWidth="0.3"
                    strokeDasharray="1 0.6"
                  />
                  <text
                    x={b.site_x}
                    y={b.site_z - 1.2}
                    textAnchor="middle"
                    fontSize="2.2"
                    fontWeight="700"
                    fill={isSelected ? "#FFFFFF" : "#17211C"}
                  >
                    {b.short_name} ({b.schematic_floors}F)
                  </text>
                  <text
                    x={b.site_x}
                    y={b.site_z + 1.8}
                    textAnchor="middle"
                    fontSize="1.65"
                    fill={isSelected ? "#CDEBD9" : "#586962"}
                  >
                    {b.stats.occupied} live • {b.stats.available} open • {b.stats.unavailable} down
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Floor Blueprint Room Cards per Building */}
      <div className="space-y-4">
        {visibleBuildings.map((b) => {
          const floorMap = grouped[b.name] || {};
          const floorNums = Object.keys(floorMap)
            .map(Number)
            .sort((a, c) => a - c)
            .filter((fn) => selectedFloor === -1 || fn === selectedFloor);

          return (
            <div key={b.id} className="bg-white rounded-xl border border-[#DCE4DE] shadow-card overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E8EEEA] flex flex-wrap items-center justify-between gap-2 bg-[#FAFCFA]">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-[#E9F5EF] text-[#0F5132]">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-bold text-[#17211C]">{b.name}</h4>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#F3F6F4] border border-[#DCE4DE] text-[#586962] font-semibold uppercase">
                        {b.source}
                      </span>
                    </div>
                    <p className="text-xs text-[#586962]">
                      {b.floors.length} floor blueprint(s) • {b.stats.total} rooms • {b.stats.utilization_pct}% weekly utilization
                    </p>
                  </div>
                </div>

                {/* Floor selector pills */}
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onSelectFloor(-1)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      selectedFloor === -1
                        ? "bg-[#0F5132] text-white"
                        : "bg-white border border-[#DCE4DE] text-[#586962] hover:bg-[#F3F6F4]"
                    }`}
                  >
                    All Floors
                  </button>
                  {b.floors.map((fl) => (
                    <button
                      key={fl.id}
                      type="button"
                      onClick={() => {
                        onSelectBuilding(b.name);
                        onSelectFloor(fl.floor_number);
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                        selectedFloor === fl.floor_number && selectedBuilding === b.name
                          ? "bg-[#0F5132] text-white"
                          : "bg-white border border-[#DCE4DE] text-[#586962] hover:bg-[#F3F6F4]"
                      }`}
                    >
                      {fl.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 space-y-4">
                {floorNums.length === 0 ? (
                  <p className="text-xs text-[#586962] py-4 text-center">
                    No rooms match the active filters in {b.name}.
                  </p>
                ) : (
                  floorNums.map((fn) => {
                    const flRooms = floorMap[fn] || [];
                    const flMeta = b.floors.find((f) => f.floor_number === fn);
                    return (
                      <div key={fn} className="rounded-lg border border-[#E5ECE8] bg-[#F8FAF8] p-3">
                        <div className="flex items-center justify-between mb-2.5">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#17211C]">
                            <Layers className="w-3.5 h-3.5 text-[#16865B]" />
                            {flMeta?.label || `Floor ${fn}`}
                            {flMeta?.corridor_label && (
                              <span className="text-[11px] font-normal text-[#586962]">
                                — {flMeta.corridor_label}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-[#586962]">{flRooms.length} room(s)</span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5">
                          {flRooms.map((r) => {
                            const statusStyle = STATUS_META[r.status as RoomStatus] || STATUS_META.available;
                            const colors =
                              viewOverlay === "heatmap"
                                ? getHeatmapColors(r.utilization_pct)
                                : statusStyle;
                            const isSelected = r.id === selectedRoomId;
                            return (
                              <button
                                key={r.id}
                                type="button"
                                onClick={() => onSelectRoom(r.id)}
                                style={{
                                  backgroundColor: colors.fill,
                                  borderColor: isSelected ? "#0F5132" : colors.stroke,
                                  color: colors.text,
                                }}
                                className={`text-left rounded-lg border p-2.5 transition-all hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16865B] ${
                                  isSelected ? "ring-2 ring-[#0F5132] ring-offset-1" : ""
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-xs font-bold truncate">{r.room_code}</span>
                                  <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-white/80 text-[#17211C] border border-black/10">
                                    {viewOverlay === "heatmap" ? `${r.utilization_pct}%` : statusStyle.shortTag}
                                  </span>
                                </div>
                                <div className="text-[11px] font-medium truncate mt-0.5">{r.name}</div>
                                <div className="text-[10px] opacity-85 truncate mt-1">
                                  {r.current_allocation
                                    ? `${r.current_allocation.course_code} • ${r.current_allocation.batch_code}`
                                    : `${r.capacity} seats • ${r.room_type}`}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
