# WellQC

**Automated Physical QC, Curve Imputation & AI Engineering Diagnostics for SPE Well Logs and Production Excel/CSV Data.**

WellQC helps petroleum, reservoir, production, and geothermal engineers turn messy multi-tab `.xlsx` / `.csv` well datasets into clean, audited, analysis-ready files in under 60 seconds—without black-box magic.

---

## Why WellQC?

Engineers spend 60–80% of their workflow cleaning raw spreadsheets before running Decline Curve Analysis (DCA), nodal analysis, or importing into Petrel/Techlog:
- Mixed decimal formats (`,` vs `.`), inconsistent mnemonics, and null sentinels (`-999.25`, `-999`, blanks)
- Sensor flatlines, impossible negative rates, and Hampel/MAD spike outliers
- Mistaking real **shut-in events** (zero flow + pressure buildup) for missing sensor gaps
- Missing `BHP` intervals and unflagged crossings below **Bubble Point Pressure ($P_b$)**

**WellQC solves this with a transparent hybrid engine:** deterministic physics & math compute every corrected number (with full audit trails and $R^2$ scores), while Google Gemini provides physical diagnostics, column mapping, and interactive Q&A.

---

## Key Features

- **Multi-Sheet SPE Excel & CSV Parser (`xlsx`)**: Automatically extracts Well Header / PVT / Completion metadata (e.g., Bubble Point $P_b$, porosity, Tubing ↔ Gas Lift configuration changes) alongside time-series or depth-log curves. Built-in **HAWK #3 (Eagle Ford)** demo dataset included.
- **Deterministic Physical & Statistical QC Engine**:
  - Detects missing cells, sentinel values (`-999.25`, `-999`, `-9999`), physically impossible negatives, sensor flatlines, and Hampel (MAD) spike outliers.
  - Preserves true **Shut-in** periods and flags `BHP < Bubble Point` intervals.
- **Transparent Curve Imputation**:
  - Linear interpolation, Monotone Cubic Hermite (**PCHIP**), Rolling Median Despike, and **Multivariate OLS Regression** (reconstructing missing `BHP` from `THP`, rates, and lift data with live $R^2$ reporting).
  - Manual cell-by-cell overrides inside the audit table.
- **Synchronized Multi-Track SVG Chart**: Interactive crosshair readout, shut-in bands, activation regime markers, Bubble Point reference line, raw anomaly markers, and imputed overlays.
- **Server-Side AI Copilot (`@google/genai`)**: Structured QC diagnosis, automatic column role mapping, one-click recommended imputation plan, and contextual Q&A chat.
- **Audited Exports & Per-Account History**:
  - 4-sheet `.xlsx` export (`Well_Header`, `Cleaned_Data`, `QC_Summary`, `QC_Audit_Log`), `.csv` export, and vector multi-page **PDF Audit Report** (`jspdf` + `jspdf-autotable`).
  - User accounts (`scrypt` + HMAC-SHA256 Bearer auth) backed by SQLite (`node:sqlite`) with separated **Import (Raw)** and **Export (Cleaned)** history zones.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons
- **Data & Reporting**: SheetJS (`xlsx`), `jspdf`, `jspdf-autotable`
- **Backend**: Node.js (>= 22), Express, `node:sqlite`, `@google/genai`

---

## Quick Start

### Prerequisites
- **Node.js >= 22** (uses built-in `node:sqlite`)
- A **Gemini API Key** from Google AI Studio

### Installation

```bash
git clone https://github.com/<your-username>/wellqc.git
cd wellqc
npm install
