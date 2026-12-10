import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, Check, Database, Menu, Search } from "lucide-react";
import { api } from "../../api/client";
import { useWorkspace } from "../../context/WorkspaceContext";
import { useOptimisticState } from "../../hooks/useOptimisticState";
import { Badge } from "../ui/Badge";
import { Dropdown } from "../ui/Dropdown";
import { ThemeToggle } from "../ui/ThemeToggle";
import { AuthModal } from "./AuthModal";

export const Topbar: React.FC<{
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
  activeVersion: any;
  openDisruptions: number;
  recentActivity: any[];
}> = ({
  onOpenMobileMenu,
  onOpenCommandPalette,
  activeVersion,
  openDisruptions,
  recentActivity,
}) => {
  const { workspace, setWorkspace, isDemo, workspaceRevision, actor, capabilities } = useWorkspace();
  const [showNotif, setShowNotif] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [optimisticNotifs, , applyOptimisticNotifs] = useOptimisticState<any[]>(notifications);
  const effectiveUnread =
    notifications.length > 0 ? optimisticNotifs.filter((n) => !n.is_read).length : unreadCount;
  const notifRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const loadNotifications = async () => {
    try {
      const res = await api.getNotifications(false);
      setNotifications(res.notifications || []);
      setUnreadCount(res.unread_count || 0);
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    loadNotifications();
  }, [workspace, workspaceRevision, activeVersion?.id]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setShowNotif(false);
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  return (
    <>
      <header className="sticky top-0 z-30 bg-gradient-to-r from-[#0E462D] via-[#135B3B] to-[#186D48] dark:from-[#0E1813] dark:via-[#122019] dark:to-[#172820] border-b border-[#0B3924] dark:border-[#24362C] px-4 sm:px-6 h-16 flex items-center justify-between gap-3 transition-colors">
      <div className="flex items-center gap-2.5 flex-1 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden p-2 rounded-full bg-white/15 border border-white/20 text-white hover:bg-white/25"
          aria-label="Open navigation"
        >
          <Menu className="w-4 h-4" />
        </button>

        {/* Rounded White Command Palette Trigger (Arcedia style) */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Open global search and command palette"
          className="flex items-center justify-between gap-3 max-w-md w-full h-9 px-3.5 rounded-full bg-white/95 dark:bg-[#17211B] border border-white/40 dark:border-[#2A3A30] text-xs text-[#586962] dark:text-[#A0B0A5] shadow-sm hover:bg-white dark:hover:bg-[#1E2B23] transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 text-[#145C3B] dark:text-[#45B982] shrink-0" />
            <span className="truncate">Search rooms, faculty, courses, routes...</span>
          </span>
          <kbd className="hidden sm:inline-flex px-2 py-0.5 rounded-full border border-[#DCE4DE] dark:border-[#2A3A30] bg-[#F7F8F6] dark:bg-[#101713] text-[10px] font-semibold text-[#586962] dark:text-[#A0B0A5] shrink-0">
            Ctrl+K
          </kbd>
        </button>
      </div>

      {/* Right Status, Workspace Switcher, Notifications */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Persistent Active Source Badge & Switcher (Demo switcher gated to Admin/Demo) */}
        {capabilities.can_access_demo_workspace ? (
          <Dropdown
            label={
              <span className="inline-flex items-center gap-1.5">
                <Database className={`w-3.5 h-3.5 ${isDemo ? "text-[#C9821E]" : "text-[#0F5132]"}`} />
                <span className="hidden sm:inline">
                  {isDemo ? "Demo Workspace (Synthetic)" : "Real Workspace (RMKCET)"}
                </span>
                <span className="sm:hidden">{isDemo ? "Demo" : "Real"}</span>
              </span>
            }
            items={[
              {
                id: "demo",
                label: "Demo Workspace (Synthetic Data)",
                description: "24 classrooms, 6 labs, 42 faculty (synthetic)",
                active: workspace === "demo",
                onSelect: () => setWorkspace("demo"),
              },
              {
                id: "real",
                label: "Real Institution Workspace (RMKCET)",
                description: "Isolated institutional records & uploads only",
                active: workspace === "real",
                onSelect: () => setWorkspace("real"),
              },
            ]}
          />
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/95 dark:bg-[#1E2B23] text-xs font-semibold text-[#0F5132] dark:text-[#45B982] shadow-sm">
            <Database className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Real Workspace (RMKCET)</span>
            <span className="sm:hidden">Real</span>
          </span>
        )}

        <div className="hidden md:flex items-center">
          {activeVersion ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 border border-white/25 text-xs font-semibold text-white">
              <span className="w-2 h-2 rounded-full bg-[#C8F169]" />
              v{activeVersion.version_number} • {activeVersion.solver_status}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/20 text-xs font-medium text-[#D4ECE0]">
              No Active Schedule
            </span>
          )}
        </div>

        {/* Notifications + Theme Toggle */}
        <ThemeToggle className="!rounded-full !border-white/25" />
        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => setShowNotif((prev) => !prev)}
            className="relative p-2 rounded-full border border-white/25 bg-white dark:bg-[#1E2B23] text-[#17231D] dark:text-[#F0F5F1] hover:bg-[#F0F3EF] dark:hover:bg-[#2A3A30] transition-colors shadow-sm"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {(effectiveUnread > 0 || openDisruptions > 0) && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#C93B3B] text-white text-[10px] font-bold flex items-center justify-center">
                {effectiveUnread || openDisruptions}
              </span>
            )}
          </button>

          {showNotif && (
            <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#17211B] rounded-xl border border-[#E3E9E3] dark:border-[#2A3A30] shadow-elevated z-50 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#E3E9E3] dark:border-[#2A3A30] flex items-center justify-between">
                <span className="text-xs font-semibold text-[#17231D] dark:text-[#F0F5F1]">
                  Notifications ({effectiveUnread} unread)
                </span>
                {effectiveUnread > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      const next = optimisticNotifs.map((n) => ({ ...n, is_read: true }));
                      applyOptimisticNotifs(next, async () => {
                        await api.markAllNotificationsRead();
                        await loadNotifications();
                      });
                    }}
                    className="text-[11px] font-semibold text-[#0F5132] hover:underline inline-flex items-center gap-1"
                  >
                    <Check className="w-3 h-3" /> Mark all read
                  </button>
                ) : (
                  <span className="text-[11px] text-[#586962]">
                    {openDisruptions} disruption(s)
                  </span>
                )}
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-[#EFF3F0]">
                {optimisticNotifs.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      if (!n.is_read) {
                        const next = optimisticNotifs.map((row) =>
                          row.id === n.id ? { ...row, is_read: true } : row
                        );
                        applyOptimisticNotifs(next, async () => {
                          await api.markNotificationRead(n.id);
                          await loadNotifications();
                        });
                      }
                      setShowNotif(false);
                      if (n.deep_link) navigate(n.deep_link);
                    }}
                    className={`w-full text-left px-4 py-2.5 text-xs hover:bg-[#F8FAF8] ${
                      !n.is_read ? "bg-[#E9F5EF]/45" : ""
                    }`}
                  >
                    <div className="font-semibold text-[#17211C]">{n.title}</div>
                    <div className="text-[11px] text-[#586962] mt-0.5">{n.message}</div>
                  </button>
                ))}
                {notifications.length === 0 &&
                  recentActivity.slice(0, 5).map((act) => (
                    <div key={act.id} className="px-4 py-2.5 text-xs">
                      <div className="font-medium text-[#17211C]">{act.summary}</div>
                      <div className="text-[11px] text-[#586962] mt-0.5">{act.action}</div>
                    </div>
                  ))}
                {notifications.length === 0 && recentActivity.length === 0 && (
                  <div className="px-4 py-6 text-center text-xs text-[#586962]">
                    No notifications or activity recorded in this workspace yet.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Role & Auth Profile Trigger */}
        <button
          type="button"
          onClick={() => setAuthOpen(true)}
          aria-label="Role and Authentication Settings"
          className="flex items-center gap-2 pl-2.5 border-l border-white/20 text-left hover:opacity-90 transition-opacity"
        >
          <div className="w-8 h-8 rounded-full bg-[#C8F169] text-[#0F492F] text-xs font-extrabold flex items-center justify-center uppercase shadow-sm">
            {actor.role.slice(0, 2)}
          </div>
          <div className="hidden xl:block leading-tight">
            <div className="text-xs font-bold text-white truncate max-w-[140px]">
              {actor.full_name}
            </div>
            <div className="text-[10px] text-[#C6E8D7] uppercase">
              {actor.role} {actor.is_demo ? "• Demo" : "• Auth"}
            </div>
          </div>
        </button>
      </div>
    </header>

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
    </>
  );
};
