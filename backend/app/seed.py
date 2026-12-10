from sqlalchemy.orm import Session as DBSession

from app.audit import record_audit
from app.models import (
    Availability,
    Batch,
    Building,
    Course,
    Equipment,
    Faculty,
    FacultyCourse,
    Floor,
    Room,
    RoomEquipment,
    SystemSetting,
)
from app.services.session_sync import sync_all_sessions


DEFAULT_WEIGHTS = {
    "faculty_idle_gap": 10,
    "workload_balance": 8,
    "consecutive_sessions": 12,
    "room_changes": 6,
    "capacity_fit": 4,
    "week_distribution": 7,
    "disruption_change_penalty": 100,
}


def ensure_buildings_and_floors(db: DBSession) -> None:
    """Migration-safe seeding for synthetic Building & Floor metadata linked to existing demo rooms."""
    ref_url = "https://www.rmkcet.ac.in/360/collegeview/img/bird.jpg (visual reference only; geometry estimated)"
    building_specs = [
        {
            "code": "BLD-A",
            "name": "Academic Block A",
            "short_name": "Block A",
            "description": "Primary Engineering Lecture Complex (Schematic 2 Active Floors)",
            "wing_layout": "double_loaded_corridor",
            "site_x": -20,
            "site_y": 40,
            "site_z": -14.0,
            "footprint_w": 24.0,
            "footprint_d": 12.0,
            "floor_height": 3.8,
            "schematic_floors": 3,
            "roof_type": "terracotta_hip",
            "facade_color": "#F3EFE6",
            "roof_color": "#A6523B",
            "window_density": 7,
        },
        {
            "code": "BLD-B",
            "name": "Academic Block B",
            "short_name": "Block B",
            "description": "Departmental Theory & Elective Wing",
            "wing_layout": "double_loaded_corridor",
            "site_x": 18,
            "site_y": 40,
            "site_z": -14.0,
            "footprint_w": 20.0,
            "footprint_d": 11.0,
            "floor_height": 3.8,
            "schematic_floors": 2,
            "roof_type": "terracotta_hip",
            "facade_color": "#F6F3EC",
            "roof_color": "#A6523B",
            "window_density": 6,
        },
        {
            "code": "BLD-ILC",
            "name": "Innovation & Lab Center",
            "short_name": "Lab Center",
            "description": "High-Performance Computing, AI & Engineering Laboratories",
            "wing_layout": "lab_bay_corridor",
            "site_x": -1,
            "site_y": 210,
            "site_z": 15.0,
            "footprint_w": 26.0,
            "footprint_d": 12.0,
            "floor_height": 4.0,
            "schematic_floors": 3,
            "roof_type": "flat_parapet",
            "facade_color": "#EFECE4",
            "roof_color": "#8E4A36",
            "window_density": 6,
        },
    ]
    b_map = {}
    for spec in building_specs:
        b = db.query(Building).filter(Building.name == spec["name"]).first()
        if not b:
            b = Building(
                **spec,
                source="estimated",
                source_ref=ref_url,
                source_date="2026-12-09",
                workspace="demo",
                is_synthetic=True,
            )
            db.add(b)
            db.flush()
        else:
            # Ensure migration-upgraded buildings get clean 3D schematic defaults
            if b.site_z == 0.0 or not b.source_ref:
                b.site_x = spec["site_x"]
                b.site_z = spec["site_z"]
                b.footprint_w = spec["footprint_w"]
                b.footprint_d = spec["footprint_d"]
                b.floor_height = spec["floor_height"]
                b.schematic_floors = spec["schematic_floors"]
                b.roof_type = spec["roof_type"]
                b.facade_color = spec["facade_color"]
                b.roof_color = spec["roof_color"]
                b.window_density = spec["window_density"]
                b.source = b.source or "estimated"
                b.source_ref = b.source_ref or ref_url
                b.source_date = b.source_date or "2026-12-09"
                b.workspace = b.workspace or "demo"
        b_map[spec["name"]] = b

    rooms = db.query(Room).filter(Room.workspace == "demo").all()
    floor_map = {}
    for r in rooms:
        b = b_map.get(r.building)
        if not b:
            b = Building(
                code="BLD-" + "".join(c for c in r.building.upper() if c.isalnum())[:8],
                name=r.building,
                short_name=r.building[:14],
                description="Campus Academic Building (Synthetic Demo)",
                source="estimated",
                source_ref=ref_url,
                source_date="2026-12-09",
                workspace="demo",
                is_synthetic=True,
            )
            db.add(b)
            db.flush()
            b_map[r.building] = b

        fk = (b.id, r.floor)
        fl = floor_map.get(fk) or db.query(Floor).filter(Floor.building_id == b.id, Floor.floor_number == r.floor).first()
        if not fl:
            fl = Floor(
                building_id=b.id,
                floor_number=r.floor,
                label=f"Floor {r.floor}",
                corridor_label=f"{b.short_name} — Level {r.floor} Main Concourse",
                source="estimated",
                source_ref=ref_url,
                source_date="2026-12-09",
                workspace="demo",
                is_synthetic=True,
            )
            db.add(fl)
            db.flush()
        floor_map[fk] = fl
        r.building_id = b.id
        r.floor_id = fl.id
        r.wing = "north" if (r.y_pos or 0) == 0 else "south"
        if not r.source_ref:
            r.source = "estimated"
            r.source_ref = ref_url
            r.source_date = "2026-12-09"

    db.flush()


def seed_database(db: DBSession, force: bool = False) -> dict:
    """Populate reproducible synthetic campus dataset (24 classrooms, 6 labs, 42 faculty, 12 batches, 20 courses)."""
    if not force and db.query(Room).count() > 0:
        ensure_buildings_and_floors(db)
        db.commit()
        return {
            "seeded": False,
            "message": "Database already contains campus records.",
            "counts": _get_counts(db),
        }

    # Ensure settings exist
    if not db.query(SystemSetting).filter(SystemSetting.key == "solver_weights").first():
        db.add(SystemSetting(key="solver_weights", value_json=DEFAULT_WEIGHTS))
    if not db.query(SystemSetting).filter(SystemSetting.key == "dataset_meta").first():
        db.add(
            SystemSetting(
                key="dataset_meta",
                value_json={
                    "is_synthetic": True,
                    "banner": "Synthetic Demo Dataset — Not Official RMKCET Institutional Data",
                    "working_days": 5,
                    "periods_per_day": 8,
                },
            )
        )

    # 1. Equipment
    equipment_specs = [
        ("EQ-PROJ", "Projector", "Audio-Visual"),
        ("EQ-SMART", "Smart Board", "Interactive"),
        ("EQ-AUDIO", "Audio System", "Audio-Visual"),
        ("EQ-PC", "High-Spec PCs", "Computing"),
        ("EQ-GPU", "GPU Workstations", "AI & Compute"),
        ("EQ-LINUX", "Linux Dual-Boot", "Computing"),
        ("EQ-NET", "Network Rack", "Networking"),
        ("EQ-OSC", "Oscilloscope", "Electronics"),
        ("EQ-CAD", "CAD & Robotics Rig", "Mechanical"),
    ]
    eq_map = {}
    for code, name, category in equipment_specs:
        eq = Equipment(code=code, name=name, category=category)
        db.add(eq)
        db.flush()
        eq_map[name] = eq

    # 2. Rooms: 24 Classrooms + 6 Laboratories = 30 rooms
    rooms_created = []

    # Academic Block A - Floor 1 (8 classrooms: A-101..A-108)
    for idx in range(1, 9):
        cap = 60 if idx <= 4 else 68
        eqs = ["Projector", "Smart Board"] if idx % 2 == 0 else ["Projector", "Audio System"]
        r = Room(
            room_code=f"RM-A10{idx}",
            name=f"Classroom A-10{idx}",
            building="Academic Block A",
            floor=1,
            capacity=cap,
            room_type="classroom",
            is_available=True,
            x_pos=(idx - 1) % 4,
            y_pos=(idx - 1) // 4,
            supported_subjects_json=["General Theory", "Tutorials"],
            is_synthetic=True,
        )
        db.add(r)
        db.flush()
        for eq_name in eqs:
            db.add(RoomEquipment(room_id=r.id, equipment_id=eq_map[eq_name].id, quantity=1))
        rooms_created.append(r)

    # Academic Block A - Floor 2 (8 classrooms: A-201..A-208)
    for idx in range(1, 9):
        cap = 62 if idx <= 4 else 72
        eqs = ["Projector", "Smart Board", "Audio System"] if idx <= 4 else ["Projector"]
        r = Room(
            room_code=f"RM-A20{idx}",
            name=f"Classroom A-20{idx}",
            building="Academic Block A",
            floor=2,
            capacity=cap,
            room_type="classroom",
            is_available=True,
            x_pos=(idx - 1) % 4,
            y_pos=(idx - 1) // 4,
            supported_subjects_json=["Core Lectures", "Seminars"],
            is_synthetic=True,
        )
        db.add(r)
        db.flush()
        for eq_name in eqs:
            db.add(RoomEquipment(room_id=r.id, equipment_id=eq_map[eq_name].id, quantity=1))
        rooms_created.append(r)

    # Academic Block B - Floor 1 (8 classrooms: B-101..B-108)
    for idx in range(1, 9):
        cap = 56 if idx <= 4 else 65
        eqs = ["Projector", "Smart Board"] if idx <= 4 else ["Projector", "Audio System"]
        r = Room(
            room_code=f"RM-B10{idx}",
            name=f"Classroom B-10{idx}",
            building="Academic Block B",
            floor=1,
            capacity=cap,
            room_type="classroom",
            is_available=True,
            x_pos=(idx - 1) % 4,
            y_pos=(idx - 1) // 4,
            supported_subjects_json=["Department Theory", "Electives"],
            is_synthetic=True,
        )
        db.add(r)
        db.flush()
        for eq_name in eqs:
            db.add(RoomEquipment(room_id=r.id, equipment_id=eq_map[eq_name].id, quantity=1))
        rooms_created.append(r)

    # 6 Laboratories in Innovation & Lab Center
    lab_specs = [
        (
            "LAB-CSE01",
            "CSE Lab 01",
            1,
            64,
            0,
            0,
            ["High-Spec PCs", "Linux Dual-Boot", "GPU Workstations", "Projector"],
            ["Operating Systems Lab", "Compiler & Systems Lab", "Machine Learning Lab"],
        ),
        (
            "LAB-CSE02",
            "CSE Lab 02",
            1,
            64,
            1,
            0,
            ["High-Spec PCs", "Linux Dual-Boot", "GPU Workstations", "Projector"],
            ["Data Structures Lab", "Database Management Lab", "Operating Systems Lab"],
        ),
        (
            "LAB-AIDS01",
            "AI & Data Science Lab",
            1,
            62,
            2,
            0,
            ["High-Spec PCs", "GPU Workstations", "Linux Dual-Boot", "Projector"],
            ["Deep Learning Lab", "Machine Learning Lab", "Big Data Analytics Lab"],
        ),
        (
            "LAB-NET01",
            "Networks & Cloud Lab",
            2,
            60,
            0,
            1,
            ["High-Spec PCs", "Network Rack", "Linux Dual-Boot", "Projector"],
            ["Computer Networks Lab", "Cloud Infrastructure Lab", "Cyber Security Lab"],
        ),
        (
            "LAB-ECE01",
            "ECE Embedded Systems Lab",
            2,
            58,
            1,
            1,
            ["Oscilloscope", "High-Spec PCs", "Projector"],
            ["Embedded Systems Lab", "Digital Signal Processing Lab", "VLSI Lab"],
        ),
        (
            "LAB-MECH01",
            "Mechanical CAD & Robotics Lab",
            2,
            56,
            2,
            1,
            ["CAD & Robotics Rig", "High-Spec PCs", "Projector"],
            ["CAD/CAM & Simulation Lab", "Robotics & Automation Lab"],
        ),
    ]
    for code, name, floor, cap, xpos, ypos, eqs, subjects in lab_specs:
        r = Room(
            room_code=code,
            name=name,
            building="Innovation & Lab Center",
            floor=floor,
            capacity=cap,
            room_type="laboratory",
            is_available=True,
            x_pos=xpos,
            y_pos=ypos,
            supported_subjects_json=subjects,
            is_synthetic=True,
        )
        db.add(r)
        db.flush()
        for eq_name in eqs:
            db.add(RoomEquipment(room_id=r.id, equipment_id=eq_map[eq_name].id, quantity=30 if "PC" in eq_name else 1))
        rooms_created.append(r)

    # 3. 42 Faculty Members (7 per department x 6 departments)
    faculty_specs = [
        # CSE (7)
        ("FAC-001", "Dr. Aravind Ramanathan", "CSE", "Operating Systems & Distributed Systems", 16),
        ("FAC-002", "Prof. Meenakshi Sundaram", "CSE", "Database Management Systems", 16),
        ("FAC-003", "Dr. Karthik Subramanian", "CSE", "Algorithms & Compiler Design", 16),
        ("FAC-004", "Prof. Divya Krishnan", "CSE", "Software Engineering & Cloud", 16),
        ("FAC-005", "Dr. Vigneshwaran Balaji", "CSE", "Computer Architecture", 14),
        ("FAC-006", "Prof. Nithya Prakash", "CSE", "Data Structures & Python", 16),
        ("FAC-007", "Dr. Saravanan Natarajan", "CSE", "Cyber Security & Cryptography", 14),
        # AI&DS (7)
        ("FAC-008", "Dr. Priya Dharshini", "AI&DS", "Machine Learning & Deep Learning", 16),
        ("FAC-009", "Prof. Harishankar Venkat", "AI&DS", "Natural Language Processing", 16),
        ("FAC-010", "Dr. Ananya Seshadri", "AI&DS", "Data Mining & Big Data", 16),
        ("FAC-011", "Prof. Gokulnath Raj", "AI&DS", "Computer Vision & Edge AI", 14),
        ("FAC-012", "Dr. Shalini Mohan", "AI&DS", "Statistical Modeling", 16),
        ("FAC-013", "Prof. Praveen Kumar", "AI&DS", "Reinforcement Learning", 14),
        ("FAC-014", "Dr. Deepika Narayanan", "AI&DS", "Generative AI Systems", 14),
        # IT (7)
        ("FAC-015", "Dr. Ramesh Babu", "IT", "Computer Networks & IoT", 16),
        ("FAC-016", "Prof. Kavitha Selvam", "IT", "Web Engineering & Microservices", 16),
        ("FAC-017", "Dr.Senthil Kumar", "IT", "Cloud Native Computing", 16),
        ("FAC-018", "Prof. Lavanya Murugan", "IT", "Information Security", 14),
        ("FAC-019", "Dr. Naveen Chandran", "IT", "Enterprise Java & APIs", 16),
        ("FAC-020", "Prof. Aishwarya Dev", "IT", "Mobile App Architecture", 14),
        ("FAC-021", "Dr. Manoj Prabhakar", "IT", "DevOps & Site Reliability", 14),
        # ECE (7)
        ("FAC-022", "Dr. Balasubramanian R", "ECE", "Embedded Systems & RTOS", 16),
        ("FAC-023", "Prof. Gayathri Venkatesh", "ECE", "Digital Signal Processing", 16),
        ("FAC-024", "Dr. Thirumurugan K", "ECE", "VLSI & FPGA Design", 16),
        ("FAC-025", "Prof. Keerthana S", "ECE", "Communication Networks", 14),
        ("FAC-026", "Dr. Rajendran P", "ECE", "Microcontrollers & IoT", 16),
        ("FAC-027", "Prof. Nandhini Devi", "ECE", "Control Systems", 14),
        ("FAC-028", "Dr. Ashok Kumar M", "ECE", "RF & Microwave Engineering", 14),
        # MECH (7)
        ("FAC-029", "Dr. Sivakumar V", "MECH", "CAD/CAM & Finite Element Analysis", 16),
        ("FAC-030", "Prof. Muthukumar S", "MECH", "Robotics & Mechatronics", 16),
        ("FAC-031", "Dr. Jagadeeshwaran R", "MECH", "Thermodynamics & Fluid Mechanics", 16),
        ("FAC-032", "Prof. Revathi Kannan", "MECH", "Manufacturing Automation", 14),
        ("FAC-033", "Dr. Dinesh Babu", "MECH", "Design of Machine Elements", 16),
        ("FAC-034", "Prof. Parthiban G", "MECH", "Industrial Engineering", 14),
        ("FAC-035", "Dr. Elangovan T", "MECH", "Additive Manufacturing", 14),
        # S&H (7)
        ("FAC-036", "Dr.Padmavathi Narasimhan", "S&H", "Linear Algebra & Discrete Math", 18),
        ("FAC-037", "Prof. Sundararajan K", "S&H", "Probability & Queueing Theory", 18),
        ("FAC-038", "Dr. Vasudha Srinivasan", "S&H", "Engineering Physics", 16),
        ("FAC-039", "Prof. Raghavan Iyer", "S&H", "Technical Communication", 16),
        ("FAC-040", "Dr. Hemalatha B", "S&H", "Optimization & Operations Research", 16),
        ("FAC-041", "Prof. Krishnan V", "S&H", "Environmental Science", 14),
        ("FAC-042", "Dr. Mythili Rajagopal", "S&H", "Numerical Methods", 16),
    ]
    faculty_list = []
    for idx, (code, name, dept, spec, max_w) in enumerate(faculty_specs):
        clean_name = name.replace("Dr.Senthil", "Dr. Senthil").replace("Dr.Padmavathi", "Dr. Padmavathi")
        email_slug = code.lower().replace("-", "")
        f = Faculty(
            faculty_code=code,
            name=clean_name,
            email=f"{email_slug}@campusnexus.demo.edu",
            department=dept,
            specialization=spec,
            max_workload=max_w,
            is_active=True,
            is_synthetic=True,
        )
        db.add(f)
        db.flush()
        faculty_list.append(f)

        # Realistic faculty availability blocks (2 unavailable slots on Friday P7-P8 for research meetings on every 3rd faculty)
        if idx % 3 == 0:
            for p in (7, 8):
                db.add(
                    Availability(
                        resource_type="faculty",
                        resource_id=f.id,
                        day=4,
                        period=p,
                        is_available=False,
                        reason="Department Research Colloquium",
                    )
                )

    fac_by_code = {f.faculty_code: f for f in faculty_list}

    # 4. 12 Student Batches
    batch_specs = [
        ("CSE-2A", "CSE Year 2 - Section A", "CSE", 2, 60),
        ("CSE-2B", "CSE Year 2 - Section B", "CSE", 2, 58),
        ("CSE-3A", "CSE Year 3 - Section A", "CSE", 3, 56),
        ("CSE-3B", "CSE Year 3 - Section B", "CSE", 3, 55),
        ("AIDS-2A", "AI&DS Year 2 - Section A", "AI&DS", 2, 58),
        ("AIDS-3A", "AI&DS Year 3 - Section A", "AI&DS", 3, 54),
        ("ECE-2A", "ECE Year 2 - Section A", "ECE", 2, 55),
        ("ECE-3A", "ECE Year 3 - Section A", "ECE", 3, 52),
        ("IT-2A", "IT Year 2 - Section A", "IT", 2, 56),
        ("IT-3A", "IT Year 3 - Section A", "IT", 3, 52),
        ("MECH-2A", "MECH Year 2 - Section A", "MECH", 2, 54),
        ("MECH-3A", "MECH Year 3 - Section A", "MECH", 3, 50),
    ]
    batch_by_code = {}
    for code, name, dept, yr, strength in batch_specs:
        b = Batch(
            batch_code=code,
            name=name,
            department=dept,
            year=yr,
            strength=strength,
            is_synthetic=True,
        )
        db.add(b)
        db.flush()
        batch_by_code[code] = b

    # 5. 20 Courses mapped cleanly across the 12 batches and 42 faculty
    # Total sessions: balanced (~14-18 hrs/week per batch, ~176 sessions total)
    # Specifically ensures CSE Lab 01 hosts lab sessions for CSE-2A/2B/3A/AIDS-3A
    course_specs = [
        # CSE Year 2 (4 courses shared across CSE-2A & CSE-2B)
        ("CS3301", "Data Structures & Algorithms", "CSE", 4, "classroom", ["Projector"], ["CSE-2A", "CSE-2B"], ["FAC-006", "FAC-003"]),
        ("CS3302", "Operating Systems Architecture", "CSE", 3, "classroom", ["Projector", "Smart Board"], ["CSE-2A", "CSE-2B"], ["FAC-001", "FAC-005"]),
        ("CS3311", "Operating Systems & Linux Lab", "CSE", 3, "laboratory", ["High-Spec PCs", "Linux Dual-Boot", "GPU Workstations", "Projector"], ["CSE-2A", "CSE-2B"], ["FAC-001", "FAC-004"]),
        ("MA3354", "Discrete Mathematics", "S&H", 3, "classroom", ["Projector"], ["CSE-2A", "CSE-2B", "IT-2A"], ["FAC-036", "FAC-037", "FAC-042"]),
        # CSE Year 3
        ("CS3501", "Compiler Design & Automata", "CSE", 3, "classroom", ["Projector"], ["CSE-3A", "CSE-3B"], ["FAC-003", "FAC-007"]),
        ("CS3502", "Database Management Systems", "CSE", 3, "classroom", ["Projector", "Smart Board"], ["CSE-3A", "CSE-3B"], ["FAC-002", "FAC-004"]),
        ("CS3511", "Database & Systems Lab", "CSE", 3, "laboratory", ["High-Spec PCs", "Linux Dual-Boot", "Projector"], ["CSE-3A", "CSE-3B"], ["FAC-002", "FAC-006"]),
        # AI&DS
        ("AD3301", "Foundations of Data Science", "AI&DS", 4, "classroom", ["Projector", "Smart Board"], ["AIDS-2A"], ["FAC-010"]),
        ("AD3401", "Machine Learning Systems", "AI&DS", 4, "classroom", ["Projector", "Audio System"], ["AIDS-2A", "AIDS-3A"], ["FAC-008", "FAC-009"]),
        ("AD3411", "Deep Learning & GPU Lab", "AI&DS", 3, "laboratory", ["High-Spec PCs", "GPU Workstations", "Linux Dual-Boot", "Projector"], ["AIDS-2A", "AIDS-3A"], ["FAC-008", "FAC-011"]),
        ("AD3501", "Natural Language & GenAI", "AI&DS", 3, "classroom", ["Projector"], ["AIDS-3A"], ["FAC-014"]),
        # IT
        ("IT3401", "Computer Networks & Protocols", "IT", 4, "classroom", ["Projector"], ["IT-2A", "IT-3A"], ["FAC-015", "FAC-018"]),
        ("IT3411", "Networks & Cloud Infrastructure Lab", "IT", 3, "laboratory", ["High-Spec PCs", "Network Rack", "Linux Dual-Boot", "Projector"], ["IT-2A", "IT-3A"], ["FAC-015", "FAC-017"]),
        ("IT3501", "Web Engineering & Microservices", "IT", 4, "classroom", ["Projector", "Smart Board"], ["IT-2A", "IT-3A"], ["FAC-016", "FAC-019"]),
        # ECE
        ("EC3301", "Digital Signal Processing", "ECE", 4, "classroom", ["Projector"], ["ECE-2A", "ECE-3A"], ["FAC-023", "FAC-025"]),
        ("EC3401", "Embedded Systems & RTOS", "ECE", 4, "classroom", ["Projector", "Audio System"], ["ECE-2A", "ECE-3A"], ["FAC-022", "FAC-026"]),
        ("EC3411", "Embedded & VLSI Design Lab", "ECE", 3, "laboratory", ["Oscilloscope", "High-Spec PCs", "Projector"], ["ECE-2A", "ECE-3A"], ["FAC-022", "FAC-024"]),
        # MECH
        ("ME3301", "Thermodynamics & Fluid Systems", "MECH", 4, "classroom", ["Projector"], ["MECH-2A", "MECH-3A"], ["FAC-031", "FAC-033"]),
        ("ME3401", "Robotics & Mechatronics", "MECH", 4, "classroom", ["Projector", "Smart Board"], ["MECH-2A", "MECH-3A"], ["FAC-030", "FAC-032"]),
        ("ME3411", "CAD/CAM & Robotics Lab", "MECH", 3, "laboratory", ["CAD & Robotics Rig", "High-Spec PCs", "Projector"], ["MECH-2A", "MECH-3A"], ["FAC-029", "FAC-030"]),
    ]

    for c_code, c_name, dept, hrs, r_type, req_eq, b_codes, f_codes in course_specs:
        b_ids = [batch_by_code[bc].id for bc in b_codes]
        course = Course(
            course_code=c_code,
            name=c_name,
            department=dept,
            weekly_hours=hrs,
            required_room_type=r_type,
            required_equipment_json=req_eq,
            batch_id=b_ids[0],
            assigned_batch_ids_json=b_ids,
            is_synthetic=True,
        )
        db.add(course)
        db.flush()

        for f_idx, f_code in enumerate(f_codes):
            db.add(
                FacultyCourse(
                    faculty_id=fac_by_code[f_code].id,
                    course_id=course.id,
                    is_primary=(f_idx == 0),
                )
            )

    db.flush()
    ensure_buildings_and_floors(db)
    total_sessions = sync_all_sessions(db)
    from app.services.calendar_service import ensure_demo_calendar_seeded
    ensure_demo_calendar_seeded(db, "demo")

    record_audit(
        db,
        action="SEED_DATASET",
        entity_type="system",
        summary="Initialized synthetic campus dataset (24 classrooms, 6 labs, 42 faculty, 12 batches, 20 courses)",
        details={**_get_counts(db), "sessions": total_sessions},
    )
    db.commit()

    return {
        "seeded": True,
        "message": "Synthetic campus dataset initialized.",
        "counts": _get_counts(db),
        "sessions": total_sessions,
    }


def _get_counts(db: DBSession) -> dict:
    return {
        "classrooms": db.query(Room).filter(Room.room_type != "laboratory").count(),
        "laboratories": db.query(Room).filter(Room.room_type == "laboratory").count(),
        "faculty": db.query(Faculty).count(),
        "batches": db.query(Batch).count(),
        "courses": db.query(Course).count(),
        "equipment": db.query(Equipment).count(),
    }
