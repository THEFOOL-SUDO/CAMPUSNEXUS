export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

export const PERIODS = [
  { p: 1, label: "P1 (08:30–09:20)" },
  { p: 2, label: "P2 (09:20–10:10)" },
  { p: 3, label: "P3 (10:30–11:20)" },
  { p: 4, label: "P4 (11:20–12:10)" },
  { p: 5, label: "P5 (13:00–13:50)" },
  { p: 6, label: "P6 (13:50–14:40)" },
  { p: 7, label: "P7 (14:55–15:45)" },
  { p: 8, label: "P8 (15:45–16:35)" },
];

export type RoomStatus = "available" | "occupied" | "upcoming" | "unavailable";

export const STATUS_META: Record<
  RoomStatus,
  {
    fill: string;
    stroke: string;
    text: string;
    hex3d: string;
    badgeTone: "green" | "blue" | "amber" | "red";
    label: string;
    shortTag: string;
  }
> = {
  available: {
    fill: "#E8F5EF",
    stroke: "#16865B",
    text: "#0F5132",
    hex3d: "#16865B",
    badgeTone: "green",
    label: "Available",
    shortTag: "OPEN",
  },
  occupied: {
    fill: "#EFF6FF",
    stroke: "#2563EB",
    text: "#1E3A8A",
    hex3d: "#2563EB",
    badgeTone: "blue",
    label: "Occupied",
    shortTag: "LIVE",
  },
  upcoming: {
    fill: "#FEF7E8",
    stroke: "#D99B32",
    text: "#7C4D07",
    hex3d: "#D99B32",
    badgeTone: "amber",
    label: "Upcoming Session",
    shortTag: "NEXT",
  },
  unavailable: {
    fill: "#FEF0F0",
    stroke: "#C93B3B",
    text: "#7F1D1D",
    hex3d: "#C93B3B",
    badgeTone: "red",
    label: "Maintenance / Offline",
    shortTag: "DOWN",
  },
};

export function getHeatmapColors(pct: number): { fill: string; stroke: string; text: string; hex3d: string } {
  if (pct === 0) return { fill: "#F5F7F6", stroke: "#CBD5D0", text: "#455751", hex3d: "#CBD5D0" };
  if (pct < 15) return { fill: "#E8F5EF", stroke: "#86CBB0", text: "#0F3D2C", hex3d: "#76C7A3" };
  if (pct < 30) return { fill: "#BFE3D2", stroke: "#16865B", text: "#0F3D2C", hex3d: "#16865B" };
  return { fill: "#0F5132", stroke: "#0B3B24", text: "#FFFFFF", hex3d: "#0F5132" };
}

export interface RoomRecord {
  id: number;
  room_code: string;
  name: string;
  building: string;
  building_id?: number;
  floor: number;
  floor_id?: number;
  capacity: number;
  room_type: string;
  x_pos: number;
  y_pos: number;
  wing?: string;
  width_units?: number;
  depth_units?: number;
  source?: "verified" | "estimated" | "uploaded";
  source_ref?: string;
  source_date?: string;
  equipment: string[];
  supported_subjects?: string[];
  is_available: boolean;
  unavailable_reason?: string | null;
  status: RoomStatus;
  departments: string[];
  used_hours: number;
  utilization_pct: number;
  current_allocation?: {
    course_code: string;
    course_name: string;
    department: string;
    batch_code: string;
    batch_strength: number;
    faculty_name: string;
    period_label: string;
    is_changed?: boolean;
  } | null;
  next_session?: {
    day_name: string;
    period: number;
    course_code: string;
    batch_code: string;
  } | null;
  next_available_slot?: {
    label: string;
  } | null;
  weekly_matrix?: { day: string; slots: string[] }[];
}

export interface BuildingFloorRecord {
  id: number;
  floor_number: number;
  label: string;
  corridor_label?: string;
  svg_width?: number;
  svg_height?: number;
  source?: string;
}

export interface BuildingRecord {
  id: number;
  code: string;
  name: string;
  short_name: string;
  description?: string;
  wing_layout?: string;
  site_x: number;
  site_y: number;
  site_z: number;
  footprint_w: number;
  footprint_d: number;
  floor_height: number;
  schematic_floors: number;
  roof_type: "hipped" | "parapet" | string;
  facade_color: string;
  roof_color: string;
  window_density: number;
  source: "verified" | "estimated" | "uploaded";
  source_ref?: string;
  source_date?: string;
  floors: BuildingFloorRecord[];
  stats: {
    total: number;
    available: number;
    occupied: number;
    upcoming: number;
    unavailable: number;
    used_hours: number;
    utilization_pct: number;
  };
}

export interface CampusZone {
  id: string;
  kind: "green" | "sports" | "road";
  label: string;
  x: number;
  z: number;
  w: number;
  d: number;
  source: string;
}

export interface DigitalTwinPayload {
  workspace: "demo" | "real";
  day: number;
  day_name: string;
  period: number;
  period_label: string;
  geometry_notice: string;
  provenance_summary: Record<string, number>;
  selected_version: {
    id: number;
    version_number: number;
    label?: string;
    solver_status: string;
    is_active: boolean;
  } | null;
  available_versions: {
    id: number;
    version_number: number;
    label?: string;
    solver_status: string;
    is_active: boolean;
  }[];
  buildings: BuildingRecord[];
  campus_zones: CampusZone[];
  rooms: RoomRecord[];
  summary: Record<RoomStatus, number>;
  departments: string[];
  slot_heatmap: {
    day: string;
    day_index: number;
    periods: { period: number; occupied_rooms: number }[];
  }[];
}
