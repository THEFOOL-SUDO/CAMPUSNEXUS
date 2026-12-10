import csv
from datetime import datetime, timezone
from io import BytesIO, StringIO
from typing import Any, Dict, List, Tuple

from reportlab.lib import colors
from reportlab.lib.pagesizes import landscape, A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session as DBSession

from app.models import AuditLog, DAYS, Disruption, PERIOD_LABELS
from app.services.analytics_service import (
    compute_faculty_workload,
    compute_utilization_analytics,
)
from app.services.timetable_service import (
    get_active_version,
    serialize_disruption,
    serialize_version,
)


REPORT_TYPES = {
    "weekly_timetable": "Weekly Campus Timetable Report",
    "faculty_workload": "Faculty Workload Distribution Report",
    "room_utilization": "Classroom & Room Utilization Report",
    "lab_utilization": "Laboratory Utilization & Capacity Report",
    "emergency_rescheduling": "Emergency Rescheduling Comparison Report",
    "disruption_history": "Campus Disruption & Resolution History",
    "resource_optimization": "Resource Optimization & Audit Summary",
}


def _collect_report_data(db: DBSession, report_type: str, workspace: str = "demo") -> Tuple[str, List[str], List[List[str]], Dict[str, Any]]:
    active = get_active_version(db, workspace=workspace)
    version_label = f"v{active.version_number} ({active.solver_status})" if active else "No Active Version"
    title = REPORT_TYPES.get(report_type, "CAMPUSNEXUS Summary Report")
    meta = {
        "version": version_label,
        "workspace": workspace,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "dataset_notice": (
            "Synthetic Demo Dataset — Not Official RMKCET Institutional Data"
            if workspace == "demo"
            else "Real Institution Workspace (RMKCET)"
        ),
    }

    if report_type == "weekly_timetable":
        headers = ["Day", "Period", "Time", "Course", "Batch", "Faculty", "Room", "Type", "Rescheduled"]
        rows: List[List[str]] = []
        if active:
            vdata = serialize_version(db, active, include_allocations=True)
            for a in vdata["allocations"]:
                rows.append([
                    a["day_name"],
                    f"P{a['period']}",
                    a["period_label"],
                    f"{a['course_code']} {a['course_name']}",
                    a["batch_code"] or "",
                    a["faculty_name"] or "",
                    a["room_name"] or "",
                    a["room_type"] or "",
                    "Yes" if a["is_changed"] else "No",
                ])
        return title, headers, rows, meta

    if report_type == "faculty_workload":
        wl = compute_faculty_workload(db, workspace=workspace)
        headers = ["Code", "Faculty Name", "Department", "Assigned Hrs", "Max Workload", "Utilization %", "Status"]
        rows = [
            [
                f["faculty_code"],
                f["name"],
                f["department"],
                str(f["assigned_hours"]),
                str(f["max_workload"]),
                f"{f['utilization_pct']}%",
                "Active" if f["is_active"] else "Inactive",
            ]
            for f in wl["faculty"]
        ]
        return title, headers, rows, meta

    if report_type in ("room_utilization", "lab_utilization"):
        util = compute_utilization_analytics(db, workspace=workspace)
        headers = ["Code", "Room Name", "Building", "Type", "Capacity", "Used Hrs", "Available Hrs", "Unused Hrs", "Utilization %"]
        rooms = util["room_breakdown"]
        if report_type == "lab_utilization":
            rooms = [r for r in rooms if r["room_type"] == "laboratory"]
        rows = [
            [
                r["room_code"],
                r["name"],
                r["building"],
                r["room_type"],
                str(r["capacity"]),
                str(r["used_hours"]),
                str(r["available_hours"]),
                str(r["unused_hours"]),
                f"{r['utilization_pct']}%",
            ]
            for r in rooms
        ]
        return title, headers, rows, meta

    if report_type == "emergency_rescheduling":
        headers = ["Session", "Course", "Batch", "Previous Slot/Room", "New Slot/Room", "Reason"]
        rows = []
        if active:
            vdata = serialize_version(db, active, include_allocations=True)
            for a in vdata["allocations"]:
                if a["is_changed"]:
                    prev = f"{a['previous_room_name'] or '-'} ({a['previous_day_name'] or ''} P{a['previous_period'] or ''})"
                    curr = f"{a['room_name']} ({a['day_name']} P{a['period']})"
                    rows.append([
                        a["session_code"] or "",
                        a["course_name"] or "",
                        a["batch_code"] or "",
                        prev,
                        curr,
                        a["change_reason"] or "Emergency optimization shift",
                    ])
        return title, headers, rows, meta

    if report_type == "disruption_history":
        headers = ["ID", "Title", "Type", "Resource", "Reason", "Severity", "Affected", "Status"]
        disruptions = db.query(Disruption).filter(Disruption.workspace == workspace).order_by(Disruption.id.desc()).all()
        rows = []
        for d in disruptions:
            sd = serialize_disruption(db, d)
            rows.append([
                str(sd["id"]),
                sd["title"],
                sd["disruption_type"],
                sd["resource_label"],
                sd["reason"],
                sd["severity"],
                str(sd["affected_sessions_count"]),
                sd["status"],
            ])
        return title, headers, rows, meta

    # resource_optimization
    util = compute_utilization_analytics(db, workspace=workspace)
    logs = db.query(AuditLog).filter(AuditLog.workspace == workspace).order_by(AuditLog.id.desc()).limit(25).all()
    headers = ["Timestamp", "Action", "Entity", "Actor", "Summary"]
    rows = [
        [
            l.created_at.strftime("%Y-%m-%d %H:%M") if l.created_at else "",
            l.action,
            l.entity_type,
            l.actor,
            l.summary,
        ]
        for l in logs
    ]
    meta["summary"] = util["summary"]
    return title, headers, rows, meta


def generate_csv_report(db: DBSession, report_type: str, workspace: str = "demo") -> bytes:
    title, headers, rows, meta = _collect_report_data(db, report_type, workspace=workspace)
    buf = StringIO()
    writer = csv.writer(buf)
    writer.writerow(["CAMPUSNEXUS — The Intelligent Campus Operating System"])
    writer.writerow([title])
    writer.writerow([f"Generated: {meta['generated_at']}", f"Timetable Version: {meta['version']}", f"Workspace: {workspace}"])
    writer.writerow([meta["dataset_notice"]])
    writer.writerow([])
    writer.writerow(headers)
    for row in rows:
        writer.writerow([f"'{c}" if isinstance(c, str) and c and c[0] in ("=", "+", "-", "@") else c for c in row])
    return buf.getvalue().encode("utf-8")


def generate_xlsx_report(db: DBSession, report_type: str, workspace: str = "demo") -> bytes:
    import openpyxl

    title, headers, rows, meta = _collect_report_data(db, report_type, workspace=workspace)
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Report"
    ws.append(["CAMPUSNEXUS — The Intelligent Campus Operating System"])
    ws.append([title])
    ws.append([f"Generated: {meta['generated_at']}", f"Version: {meta['version']}", f"Workspace: {workspace}"])
    ws.append([meta["dataset_notice"]])
    ws.append([])
    ws.append(headers)
    for row in rows:
        ws.append([f"'{c}" if isinstance(c, str) and c and c[0] in ("=", "+", "-", "@") else c for c in row])
    out = BytesIO()
    wb.save(out)
    wb.close()
    return out.getvalue()


def generate_pdf_report(db: DBSession, report_type: str, workspace: str = "demo") -> bytes:
    title, headers, rows, meta = _collect_report_data(db, report_type, workspace=workspace)
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(A4),
        leftMargin=24,
        rightMargin=24,
        topMargin=24,
        bottomMargin=24,
    )
    styles = getSampleStyleSheet()
    elements = [
        Paragraph("<b>CAMPUSNEXUS</b> — The Intelligent Campus Operating System", styles["Heading3"]),
        Paragraph(f"<b>{title}</b>", styles["Title"]),
        Paragraph(
            f"Generated: {meta['generated_at']} &nbsp;|&nbsp; Timetable Version: {meta['version']} &nbsp;|&nbsp; {meta['dataset_notice']}",
            styles["Normal"],
        ),
        Spacer(1, 12),
    ]

    if not rows:
        rows = [["No records available for the selected report."] + [""] * (len(headers) - 1)]

    table_data = [headers] + rows[:180]
    table = Table(table_data, repeatRows=1)
    table.setStyle(
        TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#102D26")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#DCE3DF")),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F5F7F6")]),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ])
    )
    elements.append(table)
    doc.build(elements)
    return buf.getvalue()
