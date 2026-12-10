# CAMPUSNEXUS — 3D Campus Digital Twin Guide

## Overview
The **3D Campus Digital Twin** (`/digital-twin`) provides an interactive spatial view of campus buildings, storeys, exterior zones, classrooms, and laboratories backed strictly by active timetable allocations and disruption records in SQLite.

## Data Honesty & Provenance
- **RMKCET Visual Inspiration vs. Measurements**: Synthetic demo campus topology (`Academic Block A`, `Academic Block B`, `Innovation & Lab Center`, `4` green zones, `1` sports court, `2` road segments) is visually inspired by campus architecture (`https://www.rmkcet.ac.in/360/collegeview/img/bird.jpg`) and explicitly labelled `"RMKCET-inspired schematic digital twin — geometry is estimated and editable"`.
- **No Unverified Claims**: Physical coordinates, dimensions, floor counts, and exterior zones store `source` (`estimated` | `verified` | `uploaded`), `source_ref`, and `source_date`.
- **Solver Isolation**: Editing building footprints, storey counts, roof styles, or room coordinates via the **Campus Editor** updates spatial metadata only and never bypasses or alters OR-Tools CP-SAT hard constraints.

## Interactive Features
1. **Camera Presets**: `Campus Aerial`, `Focus Block`, and `Floor Cutaway`.
2. **Floor Cutaway Isolation**: Selecting a floor (`Floor 1–3`) hides upper storeys and roof geometry to expose interactive 3D room volumes colored by real occupancy (`occupied`, `available`, `upcoming`, `unavailable`) or utilization heatmap.
3. **Room Detail Drawer (`Sheet`)**: Clicking a room shows capacity, equipment inventory, active timetable allocation, next scheduled session, next available slot, clickable `5×8` weekly slot matrix, **Mark Unavailable & Trigger Reschedule**, **Restore Availability**, and **Edit Geometry**.
4. **Campus Editor (`CampusEditorModal`)**: Edit building coordinates/dimensions/roofs/colors, add schematic blocks (`POST /api/digital-twin/buildings`), update room coordinates (`PUT /api/digital-twin/rooms/{id}/geometry`), and attach plan reference provenance metadata.
5. **Automatic 2D Blueprint Fallback**: Automatically switches to `CampusFloorPlan2D` (SVG site blueprint + accessible room cards) on WebGL unavailability or `webglcontextlost`, or manually via the `2D Blueprint` toggle.
