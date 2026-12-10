import React, { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "../../api/client";
import { useWorkspace } from "../../context/WorkspaceContext";
import { CommandPalette } from "../ui/CommandPalette";
import { PageTransition } from "../ui/MotionPrimitives";
import { NAV_GROUPS, Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [collapsed, setCollapsed] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [headerInfo, setHeaderInfo] = useState<{
    activeVersion: any;
    recentActivity: any[];
    openDisruptions: number;
  }>({ activeVersion: null, recentActivity: [], openDisruptions: 0 });

  const location = useLocation();
  const { workspace, workspaceRevision, tier } = useWorkspace();

  const paletteRoutes = useMemo(
    () =>
      NAV_GROUPS.flatMap((g) =>
        g.items
          .filter((item) => item.roles.includes(tier))
          .map((item) => ({ to: item.to, label: item.label, group: g.label }))
      ),
    [tier]
  );

  useEffect(() => {
    let mounted = true;
    api
      .dashboard()
      .then((dash) => {
        if (!mounted) return;
        setHeaderInfo({
          activeVersion: dash.active_timetable,
          recentActivity: dash.recent_activity || [],
          openDisruptions: dash.metrics?.open_disruptions || 0,
        });
      })
      .catch(() => {
        // ignore transient errors
      });
    return () => {
      mounted = false;
    };
  }, [location.pathname, workspace, workspaceRevision]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="min-h-screen flex bg-[#F7F8F6] dark:bg-[#101713] text-[#17231D] dark:text-[#F0F5F1] transition-colors duration-200">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-all duration-200 ${
          collapsed ? "w-[68px]" : "w-64"
        }`}
      >
        <Sidebar
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((c) => !c)}
          openDisruptions={headerInfo.openDisruptions}
        />
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#17211C]/45" onClick={() => setMobileOpen(false)} />
          <div className="relative w-64 max-w-[82vw] h-full z-10">
            <Sidebar
              collapsed={false}
              onToggleCollapse={() => {}}
              openDisruptions={headerInfo.openDisruptions}
              isMobile
              onMobileClose={() => setMobileOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <Topbar
          onOpenMobileMenu={() => setMobileOpen(true)}
          onOpenCommandPalette={() => setPaletteOpen(true)}
          activeVersion={headerInfo.activeVersion}
          openDisruptions={headerInfo.openDisruptions}
          recentActivity={headerInfo.recentActivity}
        />

        <main
          className={
            location.pathname === "/dashboard"
              ? "flex-1 w-full pb-8"
              : "flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto"
          }
        >
          <div className="sr-only" aria-live="polite">
            {workspace === "demo" ? "Demo Workspace active." : "Real Institution Workspace active."}{" "}
            {headerInfo.activeVersion
              ? `Active timetable version ${headerInfo.activeVersion.version_number}, status ${headerInfo.activeVersion.solver_status}`
              : "No active timetable scheduled"}
          </div>
          <PageTransition routeKey={`${location.pathname}-${workspaceRevision}`}>
            {children}
          </PageTransition>
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        routes={paletteRoutes}
        workspace={workspace}
      />
    </div>
  );
};
