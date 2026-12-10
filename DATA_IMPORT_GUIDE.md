# CAMPUSNEXUS — Multi-Sheet Excel & CSV Data Import Guide

## Supported Formats & Upload Hygiene
- **Accepted Extensions:** `.xlsx` (OpenPyXL read-only/data-only), `.xls` (xlrd), `.csv` (UTF-8 BOM safe).
- **Size & Zip Safety Limits:** 5 MB compressed upload limit; 30 MB decompressed zip-bomb protection for `.xlsx`.
- **Formula Injection Sanitization:** Leading `=`, `+`, `@`, `\t`, and `\r` characters are stripped on ingest; `.xlsx` and `.csv` exports prefix potentially dangerous cells cleanly with `'`.
- **Execution Routing:** Workbooks <= `150` rows validate/commit synchronously; workbooks > `150` rows enqueue the `campusnexus.multi_sheet_import` Celery task returning HTTP `202` with `job_uuid`.

## Guided 4-Step Import Workflow (`/imports`)
1. **Download Template & Upload:** Use `GET /api/imports/template?format=xlsx` (`Instructions`, `Rooms`, `Faculty`, `Batches`, `Courses`) or `.csv`, or upload existing spreadsheets via `POST /api/imports/inspect`.
2. **Map Sheets & Select Duplicate Policy:** Assign each detected sheet to `rooms`, `faculty`, `batches`, or `courses`, map source headers, and choose duplicate policy (`skip` idempotent, `update` in active workspace, or `fail`).
3. **Dry-Run Validation Preview:** Execute `POST /api/imports/commit` with `dry_run=true` (zero writes) to inspect row counts and blocking foreign-key/type errors.
4. **Atomic Commit & Error Reports:** Commits execute in a single SQLAlchemy transaction scoped to active `workspace` (`demo` or `real`). Any blocking validation error triggers a full `db.rollback()`, stores an `ImportBatch` row, and provides `GET /api/imports/batches/{batch_uuid}/errors.csv`.
