# CAMPUSNEXUS — Live Hackathon Demo Guide

Start Redis, Celery Worker, FastAPI, and Vite (see [README.md](./README.md)), then open `http://localhost:5173/dashboard`.

1. **Campus Dashboard**: Verify live database counts (24 classrooms, 6 labs, 42 faculty, 12 batches, synthetic demo dataset badge).
2. **Async Timetable Generation**: Open **AI Scheduler** (`/scheduler`) and click **Generate Optimized Timetable**. Observe the Celery job progress (`QUEUED` → `RUNNING` → `VALIDATING` → `COMPLETED`) and verify `OPTIMAL` (or `FEASIBLE`), `134/134` allocated sessions, and `0 hard violations`.
3. **Interactive 2D Campus Digital Twin**: Open **Campus Digital Twin** (`/digital-twin`). Switch between **Live Occupancy** and **Utilization Heatmap**, click buildings in the site overview SVG, inspect `CSE Lab 01` (`LAB-CSE01`) to view its current allocation, next scheduled session, next available slot, and 5×8 weekly matrix.
4. **Trigger CSE Lab 01 Maintenance**: Click **Mark Unavailable & Trigger Reschedule** on `CSE Lab 01` (or open `/rescheduling` and click **CSE Lab 01 Maintenance**).
5. **Execute Minimum-Disruption Emergency Rescheduling**: Click **Execute Reschedule** to dispatch a Celery OR-Tools recovery job. Review the **Before & After** comparison, confirm `0` hard violations, and click **Approve & Activate**.
6. **What-If Simulation & Background Jobs**: Open **Background Jobs** (`/jobs`) to view Redis/Celery worker health, inspect persistent SQLite job history, and run a non-destructive **What-If Simulation** or **Bulk CSV Import**.
7. **Gemini Campus Copilot & Analytics**: Open **Gemini Copilot** (`/copilot`) and ask *"Why was this class rescheduled?"*, then inspect updated lab utilization in **Resource Intelligence** (`/analytics`) and audit history / PDF exports in **Reports & Audit** (`/reports`).
8. **Truthful Infeasibility Demo**: On `/rescheduling`, click **Infeasible Lab Shutdown** to verify truthful `INFEASIBLE` diagnostics while the active timetable remains completely intact. Click **Reset Availability** afterward.
