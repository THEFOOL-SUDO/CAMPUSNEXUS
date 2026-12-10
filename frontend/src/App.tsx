import React, { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/layout/AppShell";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { LoadingScreen } from "./components/ui/LoadingScreen";
import { BrandReveal, MotionRoot } from "./components/ui/MotionPrimitives";
import { DashboardSkeleton } from "./components/ui/Skeleton";
import { ToastProvider } from "./components/ui/Toast";
import { ThemeProvider } from "./context/ThemeContext";
import { WorkspaceProvider } from "./context/WorkspaceContext";
import { BatchesPage } from "./pages/BatchesPage";
import { CopilotPage } from "./pages/CopilotPage";
import { CoursesPage } from "./pages/CoursesPage";
import { DashboardPage } from "./pages/DashboardPage";
import { FacultyPage } from "./pages/FacultyPage";
import { LandingPage } from "./pages/LandingPage";
import { ResourcesPage } from "./pages/ResourcesPage";
import { SettingsPage } from "./pages/SettingsPage";

// Route-level code splitting for heavy visualization, optimization & analytics bundles
const TimetablePage = lazy(() =>
  import("./pages/TimetablePage").then((m) => ({ default: m.TimetablePage }))
);
const SchedulerPage = lazy(() =>
  import("./pages/SchedulerPage").then((m) => ({ default: m.SchedulerPage }))
);
const EmergencyReschedulingPage = lazy(() =>
  import("./pages/EmergencyReschedulingPage").then((m) => ({
    default: m.EmergencyReschedulingPage,
  }))
);
const DigitalTwinPage = lazy(() =>
  import("./pages/DigitalTwinPage").then((m) => ({ default: m.DigitalTwinPage }))
);
const AnalyticsPage = lazy(() =>
  import("./pages/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage }))
);
const JobsMonitorPage = lazy(() =>
  import("./pages/JobsMonitorPage").then((m) => ({ default: m.JobsMonitorPage }))
);
const ReportsPage = lazy(() =>
  import("./pages/ReportsPage").then((m) => ({ default: m.ReportsPage }))
);
const ImportWizardPage = lazy(() =>
  import("./pages/ImportWizardPage").then((m) => ({ default: m.ImportWizardPage }))
);
const CalendarPage = lazy(() =>
  import("./pages/CalendarPage").then((m) => ({ default: m.CalendarPage }))
);
const PlanningPage = lazy(() =>
  import("./pages/PlanningPage").then((m) => ({ default: m.PlanningPage }))
);
const SyllabusPage = lazy(() =>
  import("./pages/SyllabusPage").then((m) => ({ default: m.SyllabusPage }))
);
const LeavesAndSubstitutesPage = lazy(() =>
  import("./pages/LeavesAndSubstitutesPage").then((m) => ({ default: m.LeavesAndSubstitutesPage }))
);
const ReportsCenterPage = lazy(() =>
  import("./pages/ReportsCenterPage").then((m) => ({ default: m.ReportsCenterPage }))
);
const UsersManagementPage = lazy(() =>
  import("./pages/UsersManagementPage").then((m) => ({ default: m.UsersManagementPage }))
);
const GuidedDemoPage = lazy(() =>
  import("./pages/GuidedDemoPage").then((m) => ({ default: m.GuidedDemoPage }))
);

import { RoleTier, useWorkspace } from "./context/WorkspaceContext";

const RoleGuard: React.FC<{ allow: RoleTier[]; children: React.ReactElement }> = ({ allow, children }) => {
  const { tier } = useWorkspace();
  if (!allow.includes(tier)) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
};

export function App() {
  return (
    <ThemeProvider>
      <MotionRoot>
        <WorkspaceProvider>
          <ToastProvider>
            <LoadingScreen />
            <BrandReveal />
          <BrowserRouter>
            <ErrorBoundary>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route
                  path="/*"
                  element={
                    <AppShell>
                      <ErrorBoundary>
                        <Suspense fallback={<DashboardSkeleton />}>
                          <Routes>
                            <Route path="/dashboard" element={<DashboardPage />} />
                            <Route path="/timetable" element={<TimetablePage />} />
                            <Route path="/calendar" element={<CalendarPage />} />
                            <Route path="/syllabus" element={<RoleGuard allow={["ADMIN", "HOD", "STAFF"]}><SyllabusPage /></RoleGuard>} />
                            <Route path="/leaves" element={<RoleGuard allow={["ADMIN", "HOD", "STAFF"]}><LeavesAndSubstitutesPage /></RoleGuard>} />
                            <Route path="/reports-center" element={<ReportsCenterPage />} />
                            <Route path="/planning" element={<RoleGuard allow={["ADMIN", "HOD"]}><PlanningPage /></RoleGuard>} />
                            <Route path="/scheduler" element={<RoleGuard allow={["ADMIN"]}><SchedulerPage /></RoleGuard>} />
                            <Route path="/rescheduling" element={<RoleGuard allow={["ADMIN", "HOD"]}><EmergencyReschedulingPage /></RoleGuard>} />
                            <Route path="/resources" element={<RoleGuard allow={["ADMIN"]}><ResourcesPage /></RoleGuard>} />
                            <Route path="/faculty" element={<RoleGuard allow={["ADMIN", "HOD"]}><FacultyPage /></RoleGuard>} />
                            <Route path="/batches" element={<RoleGuard allow={["ADMIN"]}><BatchesPage /></RoleGuard>} />
                            <Route path="/courses" element={<RoleGuard allow={["ADMIN", "HOD"]}><CoursesPage /></RoleGuard>} />
                            <Route path="/imports" element={<RoleGuard allow={["ADMIN", "HOD"]}><ImportWizardPage /></RoleGuard>} />
                            <Route path="/users" element={<RoleGuard allow={["ADMIN"]}><UsersManagementPage /></RoleGuard>} />
                            <Route path="/demo" element={<RoleGuard allow={["ADMIN"]}><GuidedDemoPage /></RoleGuard>} />
                            <Route path="/digital-twin" element={<RoleGuard allow={["ADMIN", "HOD"]}><DigitalTwinPage /></RoleGuard>} />
                            <Route path="/copilot" element={<CopilotPage />} />
                            <Route path="/analytics" element={<RoleGuard allow={["ADMIN", "HOD"]}><AnalyticsPage /></RoleGuard>} />
                            <Route path="/jobs" element={<RoleGuard allow={["ADMIN"]}><JobsMonitorPage /></RoleGuard>} />
                            <Route path="/reports" element={<RoleGuard allow={["ADMIN", "HOD"]}><ReportsPage /></RoleGuard>} />
                            <Route path="/settings" element={<SettingsPage />} />
                            <Route path="*" element={<Navigate to="/dashboard" replace />} />
                          </Routes>
                        </Suspense>
                      </ErrorBoundary>
                    </AppShell>
                  }
                />
              </Routes>
            </ErrorBoundary>
          </BrowserRouter>
        </ToastProvider>
      </WorkspaceProvider>
    </MotionRoot>
  </ThemeProvider>
  );
}

export default App;
