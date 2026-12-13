import * as XLSX from "xlsx";
import type {
  AnomalyRecord,
  ColumnConfig,
  ConfigChangeEvent,
  CurveRole,
  CurveSummary,
  DataPointRow,
  ParsedWorkbookInfo,
  WellHeaderMetadata,
} from "../types/well";

const CURVE_PALETTE = [
  "#059669",
  "#DC2626",
  "#0284C7",
  "#1D4ED8",
  "#D97706",
  "#6366F1",
  "#0D9488",
  "#9333EA",
];

export function parseLocaleNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : null;
  }
  const str = String(val).trim();
  if (!str || /^(-|null|na|n\/a|nan)$/i.test(str)) return null;

  // Handle European decimals like "67,17" vs thousands "38,064,782"
  let normalized = str.replace(/\s+/g, "");
  const commaCount = (normalized.match(/,/g) || []).length;
  const dotCount = (normalized.match(/\./g) || []).length;

  if (commaCount === 1 && dotCount === 0) {
    normalized = normalized.replace(",", ".");
  } else if (commaCount > 1 && dotCount === 0) {
    normalized = normalized.replace(/,/g, "");
  } else if (commaCount >= 1 && dotCount === 1) {
    normalized = normalized.replace(/,/g, "");
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function inferColumnRole(headerName: string): {
  role: CurveRole;
  unit: string;
  label: string;
} {
  const clean = headerName.trim();
  const lower = clean.toLowerCase();

  // Extract unit inside parentheses if present
  const unitMatch = clean.match(/\(([^)]+)\)/);
  const extractedUnit = unitMatch ? unitMatch[1].trim() : "";

  if (
    /^(date|time|day|days|t_|elapsed|days since|prod_day|dept|depth|md|tvd)/.test(lower) ||
    lower.includes("days since") ||
    lower.includes("depth")
  ) {
    return { role: "index", unit: extractedUnit || (lower.includes("depth") || lower === "md" ? "ft" : "j"), label: clean };
  }
  if (lower.includes("oil") || lower.includes("qo") || lower.includes("bopd") || lower.includes("huile")) {
    return { role: "oilRate", unit: extractedUnit || "STB/d", label: "Débit Huile" };
  }
  if ((lower.includes("gas") && !lower.includes("lift")) || lower.includes("qg") || lower.includes("mcfd") || lower.includes("gaz")) {
    return { role: "gasRate", unit: extractedUnit || "Mcf/d", label: "Débit Gaz" };
  }
  if (lower.includes("water") || lower.includes("qw") || lower.includes("bwpd") || lower.includes("eau")) {
    return { role: "waterRate", unit: extractedUnit || "STB/d", label: "Débit Eau" };
  }
  if (lower.includes("bhp") || lower.includes("bottomhole") || lower.includes("fbhp") || lower.includes("fond")) {
    return { role: "bhp", unit: extractedUnit || "psi", label: "Pression Fond (BHP)" };
  }
  if (lower.includes("thp") || lower.includes("whp") || lower.includes("tubing") || lower.includes("wellhead") || lower.includes("tête")) {
    return { role: "thp", unit: extractedUnit || "psi", label: "Pression Tête (THP)" };
  }
  if (lower.includes("casing") || lower.includes("chp") || lower.includes("annul")) {
    return { role: "casingPressure", unit: extractedUnit || "psi", label: "Pression Casing" };
  }
  if (lower.includes("lift") || lower.includes("glir") || lower.includes("inj")) {
    return { role: "gasLift", unit: extractedUnit || "Mcf/d", label: "Injection Gas Lift" };
  }
  if (lower.includes("choke") || lower.includes("duse")) {
    return { role: "choke", unit: extractedUnit || "1/64 in", label: "Duse (Choke)" };
  }
  if (lower === "gr" || lower.includes("gamma")) {
    return { role: "gammaRay", unit: extractedUnit || "API", label: "Gamma Ray (GR)" };
  }
  if (lower.includes("rhob") || lower.includes("dens")) {
    return { role: "density", unit: extractedUnit || "g/cm3", label: "Densité (RHOB)" };
  }
  if (lower.includes("nphi") || lower.includes("neut")) {
    return { role: "neutron", unit: extractedUnit || "v/v", label: "Neutron (NPHI)" };
  }
  if (lower === "rt" || lower.includes("ild") || lower.includes("res")) {
    return { role: "resistivity", unit: extractedUnit || "ohm.m", label: "Résistivité (RT)" };
  }
  if (lower === "dt" || lower.includes("sonic") || lower.includes("dtc")) {
    return { role: "sonic", unit: extractedUnit || "us/ft", label: "Sonic (DT)" };
  }
  if (lower.includes("mode") || lower.includes("config") || lower.includes("path") || lower.includes("status")) {
    return { role: "mode", unit: "", label: "Mode Activation" };
  }

  return { role: "other", unit: extractedUnit, label: clean };
}

function emptyWellHeader(): WellHeaderMetadata {
  return {
    field: "Non spécifié",
    lease: "",
    wellNumber: "N/A",
    state: "",
    formation: "",
    initialPressurePsi: null,
    reservoirTempF: null,
    netPayFt: null,
    porosity: null,
    waterSaturation: null,
    oilGravityApi: null,
    initialGorScfBbl: null,
    bubblePointPsi: null,
    tvdFt: null,
    lateralLengthFt: null,
    stages: null,
    clusters: null,
    proppantLbs: null,
    fluidBbls: null,
    pressureLossCorrelation: "",
    description: "",
    rawPairs: [],
  };
}

function parseHeaderSheet(rows: unknown[][]): {
  header: WellHeaderMetadata;
  events: ConfigChangeEvent[];
} {
  const header = emptyWellHeader();
  const events: ConfigChangeEvent[] = [];
  let currentEvent: ConfigChangeEvent | null = null;

  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const rawKey = String(row[0] ?? "").trim();
    const rawVal = row[1] !== undefined && row[1] !== null ? String(row[1]).trim() : "";
    if (!rawKey) continue;

    if (rawVal) {
      header.rawPairs.push({ key: rawKey, value: rawVal });
    }

    const k = rawKey.toLowerCase();
    const numVal = parseLocaleNumber(rawVal);

    if (k === "field") header.field = rawVal || header.field;
    else if (k === "lease") header.lease = rawVal;
    else if (k.includes("well number") || k === "well" || k === "well name") header.wellNumber = rawVal;
    else if (k === "state") header.state = rawVal;
    else if (k.includes("formation") || k.includes("reservoir")) header.formation = rawVal;
    else if (k.includes("initial pressure")) header.initialPressurePsi = numVal;
    else if (k.includes("reservoir temperature")) header.reservoirTempF = numVal;
    else if (k.includes("net pay")) header.netPayFt = numVal;
    else if (k === "porosity") header.porosity = numVal;
    else if (k.includes("water saturation")) header.waterSaturation = numVal;
    else if (k.includes("oil gravity")) header.oilGravityApi = numVal;
    else if (k.includes("initial gor")) header.initialGorScfBbl = numVal;
    else if (k.includes("bubble point")) header.bubblePointPsi = numVal;
    else if (k.includes("tvd")) header.tvdFt = numVal;
    else if (k.includes("lateral length")) header.lateralLengthFt = numVal;
    else if (k === "# stages") header.stages = numVal;
    else if (k === "# clusters") header.clusters = numVal;
    else if (k.includes("total proppant")) header.proppantLbs = numVal;
    else if (k.includes("total fluid")) header.fluidBbls = numVal;
    else if (k === "description") header.description = rawVal;

    if (k === "configuration" && rawVal) {
      currentEvent = { day: 0, productionPath: "", correlation: "", tubingIdIn: null, tubingDepthFt: null };
      events.push(currentEvent);
    } else if (k.includes("configuration change") && numVal !== null) {
      currentEvent = { day: numVal, productionPath: "", correlation: "", tubingIdIn: null, tubingDepthFt: null };
      events.push(currentEvent);
    } else if (currentEvent) {
      if (k.includes("production path") && rawVal) currentEvent.productionPath = rawVal;
      if (k.includes("pressure loss correlation") && rawVal) {
        currentEvent.correlation = rawVal;
        if (!header.pressureLossCorrelation) header.pressureLossCorrelation = rawVal;
      }
      if (k.includes("tubing id") && numVal !== null) currentEvent.tubingIdIn = numVal;
      if (k.includes("tubing depth") && numVal !== null) currentEvent.tubingDepthFt = numVal;
    }
  }

  return {
    header,
    events: events.filter((e) => e.productionPath),
  };
}

export async function parseExcelOrCsvFile(file: File): Promise<{
  info: ParsedWorkbookInfo;
  wellHeader: WellHeaderMetadata;
  configEvents: ConfigChangeEvent[];
  columns: ColumnConfig[];
  rows: DataPointRow[];
}> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
  const sheetNames = workbook.SheetNames;

  let headerSheetName: string | null = null;
  let dataSheetName = sheetNames[0];

  // Detect key-value header sheet vs tabular time-series/log sheet
  const sheetMatrices: Record<string, unknown[][]> = {};
  for (const name of sheetNames) {
    const sheet = workbook.Sheets[name];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: null });
    sheetMatrices[name] = matrix;
  }

  let bestDataScore = -1;
  for (const name of sheetNames) {
    const matrix = sheetMatrices[name];
    const nonEmptyRows = matrix.filter((r) => Array.isArray(r) && r.some((c) => c !== null && c !== ""));
    const firstRowCols = nonEmptyRows[0]?.filter((c) => c !== null && c !== "").length ?? 0;

    // Key-value sheets usually have 2 columns and words like "Field", "Bubble Point", "TVD"
    const flatText = nonEmptyRows.slice(0, 20).map((r) => String(r[0] ?? "").toLowerCase()).join(" ");
    const looksLikeHeaderSheet =
      firstRowCols <= 3 &&
      (flatText.includes("field") || flatText.includes("bubble point") || flatText.includes("well number") || flatText.includes("porosity"));

    if (looksLikeHeaderSheet && !headerSheetName) {
      headerSheetName = name;
    } else {
      const score = nonEmptyRows.length * Math.max(1, firstRowCols);
      if (score > bestDataScore) {
        bestDataScore = score;
        dataSheetName = name;
      }
    }
  }

  let wellHeader = emptyWellHeader();
  let configEvents: ConfigChangeEvent[] = [];
  if (headerSheetName) {
    const parsed = parseHeaderSheet(sheetMatrices[headerSheetName]);
    wellHeader = parsed.header;
    configEvents = parsed.events;
  } else {
    wellHeader.field = file.name.replace(/\.(xlsx|xls|csv)$/i, "");
  }

  const dataMatrix = sheetMatrices[dataSheetName] ?? [];
  const cleanedMatrix = dataMatrix.filter((r) => Array.isArray(r) && r.some((c) => c !== null && c !== ""));
  if (cleanedMatrix.length < 2) {
    throw new Error("L'onglet de données ne contient pas assez de lignes exploitables.");
  }

  // Find header row (first row with >= 2 non-empty string headers)
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(10, cleanedMatrix.length); i++) {
    const nonEmpty = cleanedMatrix[i].filter((c) => c !== null && String(c).trim() !== "");
    if (nonEmpty.length >= 2) {
      headerRowIdx = i;
      break;
    }
  }

  const rawHeaders = cleanedMatrix[headerRowIdx].map((h, idx) => {
    const s = h !== null && h !== undefined ? String(h).trim() : "";
    return s || `Colonne_${idx + 1}`;
  });

  const dataRowsRaw = cleanedMatrix.slice(headerRowIdx + 1);

  // Determine index column + numeric columns
  let indexColIdx = rawHeaders.findIndex((h) => inferColumnRole(h).role === "index");
  if (indexColIdx === -1) indexColIdx = 0;

  let modeColIdx = rawHeaders.findIndex((h) => inferColumnRole(h).role === "mode");

  const columns: ColumnConfig[] = [];
  const colIndexMap: Record<string, number> = {};

  rawHeaders.forEach((h, idx) => {
    if (idx === indexColIdx || idx === modeColIdx) return;
    const inferred = inferColumnRole(h);
    // Check if column has numeric values in first 20 rows
    const sampleNumericCount = dataRowsRaw
      .slice(0, 20)
      .filter((r) => parseLocaleNumber(r[idx]) !== null).length;

    if (sampleNumericCount === 0 && inferred.role === "other") {
      return;
    }

    const id = `col_${idx}_${h.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
    colIndexMap[id] = idx;
    columns.push({
      id,
      name: h,
      label: inferred.label,
      unit: inferred.unit,
      role: inferred.role,
      isNumeric: true,
      selectedForQc: true,
      color: CURVE_PALETTE[columns.length % CURVE_PALETTE.length],
    });
  });

  if (columns.length === 0) {
    throw new Error("Aucune courbe numérique détectée dans le fichier.");
  }

  const indexHeaderLower = rawHeaders[indexColIdx].toLowerCase();
  const indexType: "time" | "depth" =
    indexHeaderLower.includes("depth") || indexHeaderLower === "md" || indexHeaderLower === "tvd"
      ? "depth"
      : "time";

  const rows: DataPointRow[] = dataRowsRaw.map((rawRow, rIdx) => {
    const idxCell = rawRow[indexColIdx];
    let indexValue = rIdx + 1;
    let indexLabel = `${rIdx + 1}`;

    if (idxCell instanceof Date) {
      indexValue = rIdx + 1;
      indexLabel = idxCell.toISOString().slice(0, 10);
    } else {
      const parsedIdx = parseLocaleNumber(idxCell);
      if (parsedIdx !== null) {
        indexValue = parsedIdx;
        indexLabel = indexType === "depth" ? `${parsedIdx} ft` : `${parsedIdx}`;
      } else if (idxCell !== null && idxCell !== undefined && String(idxCell).trim() !== "") {
        indexLabel = String(idxCell).trim();
      }
    }

    const rawValues: Record<string, number | null> = {};
    const cleanedValues: Record<string, number | null> = {};

    for (const col of columns) {
      const val = parseLocaleNumber(rawRow[colIndexMap[col.id]]);
      rawValues[col.id] = val;
      cleanedValues[col.id] = val;
    }

    const modeLabel =
      modeColIdx >= 0 && rawRow[modeColIdx] !== null && rawRow[modeColIdx] !== undefined
        ? String(rawRow[modeColIdx]).trim()
        : undefined;

    return {
      rowIndex: rIdx,
      indexValue,
      indexLabel,
      modeLabel,
      rawValues,
      cleanedValues,
      flags: {},
      imputedBy: {},
      isShutInRow: false,
    };
  });

  return {
    info: {
      fileName: file.name,
      sheetNames,
      headerSheetName,
      dataSheetName,
      indexType,
    },
    wellHeader,
    configEvents,
    columns,
    rows,
  };
}

export function exportCleanedWorkbook(
  info: ParsedWorkbookInfo,
  wellHeader: WellHeaderMetadata,
  columns: ColumnConfig[],
  rows: DataPointRow[],
  anomalies: AnomalyRecord[],
  summaries: CurveSummary[],
  format: "xlsx" | "csv"
): void {
  const cleanedTable = rows.map((row) => {
    const record: Record<string, string | number | null> = {
      Index: row.indexLabel,
    };
    if (row.modeLabel) {
      record["Mode_Activation"] = row.modeLabel;
    }
    for (const col of columns) {
      const val = row.cleanedValues[col.id];
      record[col.name] = val !== null ? Number(val.toFixed(3)) : null;
      const flags = row.flags[col.id] ?? [];
      if (flags.length > 0 && !(flags.length === 1 && flags[0] === "nominal")) {
        record[`QC_${col.name}`] = flags.join("|");
      } else {
        record[`QC_${col.name}`] = "nominal";
      }
    }
    return record;
  });

  if (format === "csv") {
    const ws = XLSX.utils.json_to_sheet(cleanedTable);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    triggerDownload(blob, `${stripExt(info.fileName)}_WellQC_Cleaned.csv`);
    return;
  }

  const wb = createCleanedWorkbook(wellHeader, columns, rows, anomalies, summaries, cleanedTable);
  XLSX.writeFile(wb, `${stripExt(info.fileName)}_WellQC_Cleaned.xlsx`);
}

function createCleanedWorkbook(
  wellHeader: WellHeaderMetadata,
  columns: ColumnConfig[],
  rows: DataPointRow[],
  anomalies: AnomalyRecord[],
  summaries: CurveSummary[],
  cleanedTable?: Record<string, string | number | null>[]
): XLSX.WorkBook {
  const table =
    cleanedTable ??
    rows.map((row) => {
      const record: Record<string, string | number | null> = {
        Index: row.indexLabel,
      };
      if (row.modeLabel) {
        record["Mode_Activation"] = row.modeLabel;
      }
      for (const col of columns) {
        const val = row.cleanedValues[col.id];
        record[col.name] = val !== null ? Number(val.toFixed(3)) : null;
        const flags = row.flags[col.id] ?? [];
        if (flags.length > 0 && !(flags.length === 1 && flags[0] === "nominal")) {
          record[`QC_${col.name}`] = flags.join("|");
        } else {
          record[`QC_${col.name}`] = "nominal";
        }
      }
      return record;
    });

  const wb = XLSX.utils.book_new();

  const headerRows = [
    { Parametre: "Field", Valeur: wellHeader.field },
    { Parametre: "Well Number", Valeur: wellHeader.wellNumber },
    { Parametre: "Formation", Valeur: wellHeader.formation },
    { Parametre: "Bubble Point (psi)", Valeur: wellHeader.bubblePointPsi ?? "" },
    { Parametre: "Initial Pressure (psi)", Valeur: wellHeader.initialPressurePsi ?? "" },
    { Parametre: "Description", Valeur: wellHeader.description },
    ...wellHeader.rawPairs.map((p) => ({ Parametre: p.key, Valeur: p.value })),
  ];
  const wsHeader = XLSX.utils.json_to_sheet(headerRows);
  XLSX.utils.book_append_sheet(wb, wsHeader, "Well_Header");

  const wsData = XLSX.utils.json_to_sheet(table);
  XLSX.utils.book_append_sheet(wb, wsData, "Cleaned_Data");

  const summaryRows = summaries.map((s) => ({
    Courbe: s.name,
    Unite: s.unit,
    Total_Points: s.totalPoints,
    Valides_Initiaux: s.validPoints,
    Manquants: s.missingCount,
    Sentinelles: s.sentinelCount,
    Negatifs: s.negativeCount,
    Flatlines: s.flatlineCount,
    Pics_Outliers: s.spikeCount,
    Sous_Point_Bulle: s.belowPbCount,
    Points_Imputes: s.imputedCount,
    Methode_Imputation: s.appliedMethod,
    R2_Regression: s.rSquared !== null && s.rSquared !== undefined ? Number(s.rSquared.toFixed(4)) : "",
  }));
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, "QC_Summary");

  const auditRows = anomalies.map((a) => ({
    Index: a.indexLabel,
    Courbe: a.columnName,
    Type_Anomalie: a.flag,
    Severite: a.severity,
    Valeur_Brute: a.rawValue ?? "NULL",
    Valeur_Corrigee: a.cleanedValue ?? "NULL",
    Diagnostic: a.message,
  }));
  const wsAudit = XLSX.utils.json_to_sheet(auditRows);
  XLSX.utils.book_append_sheet(wb, wsAudit, "QC_Audit_Log");

  return wb;
}

export function buildCleanedWorkbookBase64(
  wellHeader: WellHeaderMetadata,
  columns: ColumnConfig[],
  rows: DataPointRow[],
  anomalies: AnomalyRecord[],
  summaries: CurveSummary[]
): string {
  const wb = createCleanedWorkbook(wellHeader, columns, rows, anomalies, summaries);
  return XLSX.write(wb, { type: "base64", bookType: "xlsx" }) as string;
}

export function buildRawWorkbookBase64FromState(
  wellHeader: WellHeaderMetadata,
  columns: ColumnConfig[],
  rows: DataPointRow[]
): string {
  const wb = XLSX.utils.book_new();
  const headerRows = wellHeader.rawPairs.map((p) => ({
    Parametre: p.key,
    Valeur: p.value,
  }));
  if (headerRows.length > 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(headerRows), "Well_Header");
  }
  const rawTable = rows.map((row) => {
    const rec: Record<string, string | number | null> = { Index: row.indexLabel };
    if (row.modeLabel) rec["Mode"] = row.modeLabel;
    for (const col of columns) {
      rec[col.name] = row.rawValues[col.id];
    }
    return rec;
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rawTable), "Raw_Data");
  return XLSX.write(wb, { type: "base64", bookType: "xlsx" }) as string;
}

export async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function stripExt(name: string): string {
  return name.replace(/\.(xlsx|xls|csv)$/i, "");
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

