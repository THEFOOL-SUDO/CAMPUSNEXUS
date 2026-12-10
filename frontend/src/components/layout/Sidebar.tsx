import React from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookCheck,
  BookOpen,
  Building2,
  CalendarCheck2,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Compass,
  Cpu,
  FileSpreadsheet,
  Flag,
  GraduationCap,
  Home,
  LayoutDashboard,
  Map,
  PlayCircle,
  Settings,
  Sparkles,
  Upload,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { RoleTier, useWorkspace } from "../../context/WorkspaceContext";

interface NavItemDef {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: RoleTier[];
}

interface NavGroupDef {
  label: string;
  items: NavItemDef[];
}

export const NAV_GROUPS: NavGroupDef[] = [
  {
    label: "Operations",
    items: [
      { to: "/dashboard", label: "Overview", icon: LayoutDashboard, roles: ["ADMIN", "HOD", "STAFF", "STUDENT"] },
      { to: "/timetable", label: "Timetables & Studio", icon: CalendarDays, roles: ["ADMIN", "HOD", "STAFF", "STUDENT"] },
      { to: "/calendar", label: "Academic Calendar", icon: CalendarRange, roles: ["ADMIN", "HOD", "STAFF", "STUDENT"] },
      { to: "/syllabus", label: "Syllabus Progress", icon: BookCheck, roles: ["ADMIN", "HOD", "STAFF"] },
      { to: "/leaves", label: "Leaves & Substitutes", icon: CalendarCheck2, roles: ["ADMIN", "HOD", "STAFF"] },
      { to: "/reports-center", label: "Issue Reports", icon: Flag, roles: ["ADMIN", "HOD", "STAFF", "STUDENT"] },
      { to: "/planning", label: "Annual Planning", icon: Compass, roles: ["ADMIN", "HOD"] },
      { to: "/scheduler", label: "AI Scheduler", icon: Cpu, roles: ["ADMIN"] },
      { to: "/rescheduling", label: "Emergency Reschedule", icon: AlertTriangle, roles: ["ADMIN", "HOD"] },
    ],
  },
  {
    label: "Campus & Academics",
    items: [
      { to: "/digital-twin", label: "3D Digital Twin", icon: Map, roles: ["ADMIN", "HOD"] },
      { to: "/resources", label: "Rooms & Labs", icon: Building2, roles: ["ADMIN"] },
      { to: "/faculty", label: "Faculty", icon: Users, roles: ["ADMIN", "HOD"] },
      { to: "/batches", label: "Student Batches", icon: GraduationCap, roles: ["ADMIN"] },
      { to: "/courses", label: "Courses", icon: BookOpen, roles: ["ADMIN", "HOD"] },
      { to: "/imports", label: "Import Center", icon: Upload, roles: ["ADMIN", "HOD"] },
      { to: "/users", label: "User Management", icon: UserCog, roles: ["ADMIN"] },
    ],
  },
  {
    label: "Intelligence",
    items: [
      { to: "/copilot", label: "Gemini Copilot", icon: Sparkles, roles: ["ADMIN", "HOD", "STAFF", "STUDENT"] },
      { to: "/analytics", label: "Analytics", icon: BarChart3, roles: ["ADMIN", "HOD"] },
      { to: "/jobs", label: "Background Jobs", icon: Activity, roles: ["ADMIN"] },
      { to: "/reports", label: "Audit & Exports", icon: FileSpreadsheet, roles: ["ADMIN", "HOD"] },
      { to: "/demo", label: "18-Step Guided Demo", icon: PlayCircle, roles: ["ADMIN"] },
      { to: "/settings", label: "Settings", icon: Settings, roles: ["ADMIN", "HOD", "STAFF", "STUDENT"] },
    ],
  },
];

export const Sidebar: React.FC<{
  collapsed: boolean;
  onToggleCollapse: () => void;
  openDisruptions: number;
  onMobileClose?: () => void;
  isMobile?: boolean;
}> = ({ collapsed, onToggleCollapse, openDisruptions, onMobileClose, isMobile = false }) => {
  const navigate = useNavigate();
  const { tier } = useWorkspace();
  const compact = collapsed && !isMobile;

  const visibleGroups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items
      .filter((item) => item.roles.includes(tier))
      .map((item) => {
        if (tier === "STUDENT") {
          if (item.to === "/timetable") return { ...item, label: "My Timetable" };
          if (item.to === "/reports-center") return { ...item, label: "Report an Issue" };
        }
        if (tier === "STAFF") {
          if (item.to === "/timetable") return { ...item, label: "My Timetable" };
          if (item.to === "/reports-center") return { ...item, label: "Student Issues" };
        }
        if (tier === "HOD" && item.to === "/reports-center") {
          return { ...item, label: "Reports & Identity" };
        }
        return item;
      }),
  })).filter((g) => g.items.length > 0);

  return (
    <div
      className={`flex flex-col h-full select-none border-r transition-colors duration-200 ${
        compact
          ? "bg-white dark:bg-[#17211B] border-[#E3E9E3] dark:border-[#2A3A30] text-[#526259] dark:text-[#A0B0A5]"
          : "bg-[#0F492F] dark:bg-[#111D17] border-[#0A3723] dark:border-[#2A3A30] text-white"
      }`}
    >
      {/* Brand Monogram Header */}
      <div
        className={`h-16 flex items-center ${
          compact ? "justify-center px-2 border-b border-[#E3E9E3] dark:border-[#2A3A30]" : "justify-between px-4 border-b border-white/10"
        }`}
      >
        <button
          type="button"
          onClick={() => navigate("/dashboard")}
          className="flex items-center gap-2.5 min-w-0 text-left"
          title="CAMPUSNEXUS Overview"
        >
          <div
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 font-extrabold text-xs tracking-tight shadow-sm ${
              compact
                ? "bg-[#111815] dark:bg-[#45B982] text-white dark:text-[#101713]"
                : "bg-[#198754] text-white border border-white/20"
            }`}
          >
            CN
          </div>
          {!compact && (
            <div className="min-w-0">
              <div className="text-sm font-extrabold tracking-wide text-white truncate">CAMPUSNEXUS</div>
              <div className="text-[10px] text-[#B6DFCA] truncate">RMKCET • Campus OS</div>
            </div>
          )}
        </button>

        {isMobile ? (
          <button
            type="button"
            onClick={onMobileClose}
            className="p-1.5 rounded-lg text-[#B6DFCA] hover:text-white hover:bg-white/10"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        ) : !compact ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="p-1.5 rounded-lg text-[#B6DFCA] hover:text-white hover:bg-white/10"
            aria-label="Collapse sidebar"
            title="Collapse sidebar to icon rail"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        ) : null}
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3.5 space-y-4" aria-label="Main navigation">
        {visibleGroups.map((group) => (
          <div key={group.label}>
            {!compact && (
              <div className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-[#94C9B0]">
                {group.label}
              </div>
            )}
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    title={item.label}
                    aria-label={item.label}
                    className={({ isActive }) =>
                      compact
                        ? `relative mx-auto flex h-10 w-10 items-center justify-center rounded-full transition-colors duration-150 ${
                            isActive
                              ? "text-white"
                              : "text-[#68756C] dark:text-[#A0B0A5] hover:bg-[#F0F3EF] dark:hover:bg-[#1E2B23] hover:text-[#145C3B] dark:hover:text-[#45B982]"
                          }`
                        : `relative flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium transition-colors duration-150 ${
                            isActive
                              ? "text-white"
                              : "text-[#D4ECE0] hover:bg-white/10 hover:text-white"
                          }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <motion.span
                            layoutId={isMobile ? "nav-active-mobile" : "nav-active-desktop"}
                            className={`absolute inset-0 ${
                              compact
                                ? "rounded-full bg-[#16865B] dark:bg-[#45B982] shadow-md"
                                : "rounded-lg bg-[#16865B] shadow-sm border border-white/15"
                            }`}
                            transition={{ type: "spring", stiffness: 450, damping: 36 }}
                          />
                        )}
                        <span
                          className={`relative z-10 flex items-center gap-2.5 min-w-0 ${
                            compact && isActive ? "text-white dark:text-[#101713]" : ""
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          {!compact && <span className="truncate">{item.label}</span>}
                        </span>
                        {!compact && item.to === "/rescheduling" && openDisruptions > 0 && (
                          <span className="relative z-10 px-1.5 py-0.5 rounded-full bg-[#C93B3B] text-white text-[10px] font-bold tabular-nums">
                            {openDisruptions}
                          </span>
                        )}
                        {compact && item.to === "/rescheduling" && openDisruptions > 0 && (
                          <span className="absolute -top-0.5 -right-0.5 z-20 w-4 h-4 rounded-full bg-[#C93B3B] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                            {openDisruptions}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Controls: Expand Rail Toggle + Return to Landing */}
      <div
        className={`p-2.5 flex flex-col gap-2 ${
          compact ? "items-center border-t border-[#E3E9E3] dark:border-[#2A3A30]" : "border-t border-white/10"
        }`}
      >
        {compact && !isMobile && (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="h-9 w-9 rounded-full border border-[#E3E9E3] dark:border-[#2A3A30] flex items-center justify-center text-[#526259] dark:text-[#A0B0A5] hover:bg-[#F0F3EF] dark:hover:bg-[#1E2B23]"
            aria-label="Expand sidebar"
            title="Expand full navigation labels"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => navigate("/")}
          title="Return to Product Landing"
          aria-label="Product Landing"
          className={
            compact
              ? "h-10 w-10 rounded-full bg-[#111815] dark:bg-[#233229] text-white flex items-center justify-center hover:opacity-90 transition-opacity shadow-sm"
              : "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[#D4ECE0] hover:bg-white/10 hover:text-white transition-colors"
          }
        >
          <Home className="w-4 h-4 shrink-0" />
          {!compact && <span>Product Landing</span>}
        </button>
      </div>
    </div>
  );
};
