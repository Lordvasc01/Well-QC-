import type {
  ColumnConfig,
  ConfigChangeEvent,
  DataPointRow,
  ParsedWorkbookInfo,
  WellHeaderMetadata,
} from "../types/well";
import { resolveMnemonicAlias } from "./mnemonicAliases";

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

interface LasHeaderEntry {
  mnemonic: string;
  unit: string;
  value: string;
  description: string;
}

/**
 * Parses a standard LAS 1.2 / 2.0 line of the form:
 * MNEM.UNIT   DATA_VALUE : DESCRIPTION
 */
function parseLasEntryLine(rawLine: string): LasHeaderEntry | null {
  const line = rawLine.trim();
  if (!line || line.startsWith("#")) return null;

  const firstDot = line.indexOf(".");
  if (firstDot === -1) return null;

  const mnemonic = line.slice(0, firstDot).trim();
  const restAfterDot = line.slice(firstDot + 1);

  const firstColon = restAfterDot.lastIndexOf(":");
  const leftSide = firstColon >= 0 ? restAfterDot.slice(0, firstColon) : restAfterDot;
  const description = firstColon >= 0 ? restAfterDot.slice(firstColon + 1).trim() : "";

  // In LAS spec, UNIT immediately follows the dot with no leading space (until first whitespace)
  let unit = "";
  let value = "";
  if (leftSide.length > 0 && !/^\s/.test(leftSide)) {
    const spaceMatch = leftSide.match(/^(\S+)\s*(.*)$/);
    if (spaceMatch) {
      unit = spaceMatch[1].trim();
      value = spaceMatch[2].trim();
    } else {
      unit = leftSide.trim();
    }
  } else {
    value = leftSide.trim();
  }

  if (!mnemonic) return null;
  return { mnemonic, unit, value, description };
}

function emptyLasHeader(fileName: string): WellHeaderMetadata {
  return {
    field: fileName.replace(/\.las$/i, ""),
    lease: "",
    wellNumber: "LAS",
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
    pressureLossCorrelation: "LAS 2.0",
    description: "",
    rawPairs: [],
  };
}

export async function parseLasFile(file: File): Promise<{
  info: ParsedWorkbookInfo;
  wellHeader: WellHeaderMetadata;
  configEvents: ConfigChangeEvent[];
  columns: ColumnConfig[];
  rows: DataPointRow[];
}> {
  const text = await file.text();
  const lines = text.split(/\r?\n/);

  let currentSection = "";
  let isWrapped = false;
  let nullSentinel: number | null = -999.25;

  const wellHeader = emptyLasHeader(file.name);
  const curveEntries: LasHeaderEntry[] = [];
  const asciiTokens: string[] = [];
  const asciiUnwrappedLines: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (trimmed.startsWith("~")) {
      const secChar = trimmed.slice(1, 2).toUpperCase();
      currentSection = secChar;
      continue;
    }

    if (currentSection === "V") {
      const entry = parseLasEntryLine(trimmed);
      if (entry && entry.mnemonic.toUpperCase() === "WRAP") {
        isWrapped = entry.value.toUpperCase().startsWith("YES");
      }
      if (entry) {
        wellHeader.rawPairs.push({
          key: `LAS.${entry.mnemonic}`,
          value: entry.value || entry.description,
        });
      }
    } else if (currentSection === "W") {
      const entry = parseLasEntryLine(trimmed);
      if (!entry) continue;
      const m = entry.mnemonic.toUpperCase();
      const val = entry.value.trim();
      const numVal = Number(val);

      if (val) {
        wellHeader.rawPairs.push({
          key: entry.description ? `${entry.mnemonic} (${entry.description})` : entry.mnemonic,
          value: entry.unit ? `${val} ${entry.unit}` : val,
        });
      }

      if (m === "NULL" && Number.isFinite(numVal)) {
        nullSentinel = numVal;
      } else if (m === "FLD" && val) {
        wellHeader.field = val;
      } else if (m === "WELL" && val) {
        wellHeader.wellNumber = val;
      } else if ((m === "STAT" || m === "PROV") && val) {
        wellHeader.state = val;
      } else if ((m === "COMP" || m === "LOC") && val && !wellHeader.lease) {
        wellHeader.lease = val;
      } else if ((m === "FORM" || m === "FM") && val) {
        wellHeader.formation = val;
      } else if (m === "UWI" || m === "API") {
        if (!wellHeader.description) {
          wellHeader.description = `${m}: ${val}`;
        }
      }
    } else if (currentSection === "C") {
      const entry = parseLasEntryLine(trimmed);
      if (entry) {
        curveEntries.push(entry);
      }
    } else if (currentSection === "P") {
      const entry = parseLasEntryLine(trimmed);
      if (!entry) continue;
      const m = entry.mnemonic.toUpperCase();
      const numVal = Number(entry.value);
      if (entry.value) {
        wellHeader.rawPairs.push({
          key: `Param.${entry.mnemonic}`,
          value: entry.unit ? `${entry.value} ${entry.unit}` : entry.value,
        });
      }
      if ((m === "BHT" || m === "TRES") && Number.isFinite(numVal)) {
        wellHeader.reservoirTempF = numVal;
      } else if (m === "PB" && Number.isFinite(numVal)) {
        wellHeader.bubblePointPsi = numVal;
      } else if (m === "SW" && Number.isFinite(numVal)) {
        wellHeader.waterSaturation = numVal > 1 ? numVal / 100 : numVal;
      } else if ((m === "PHIE" || m === "PORO") && Number.isFinite(numVal)) {
        wellHeader.porosity = numVal > 1 ? numVal / 100 : numVal;
      }
    } else if (currentSection === "A") {
      if (isWrapped) {
        const tokens = trimmed.split(/\s+/).filter(Boolean);
        asciiTokens.push(...tokens);
      } else {
        asciiUnwrappedLines.push(trimmed);
      }
    }
  }

  if (curveEntries.length < 2) {
    throw new Error("Fichier LAS invalide : section ~C (Curves) introuvable ou incomplète.");
  }

  // First curve in LAS is always the index (DEPTH, DEPT, MD, TIME...)
  const indexEntry = curveEntries[0];
  const indexAlias = resolveMnemonicAlias(
    indexEntry.mnemonic,
    indexEntry.unit,
    indexEntry.description
  );
  const indexLower = indexEntry.mnemonic.toLowerCase();
  const indexType: "time" | "depth" =
    indexLower.includes("time") || indexLower.includes("day") || indexLower === "etim"
      ? "time"
      : "depth";
  const indexUnit = indexEntry.unit || (indexType === "depth" ? "ft" : "j");

  const columns: ColumnConfig[] = curveEntries.slice(1).map((c, idx) => {
    const resolved = resolveMnemonicAlias(c.mnemonic, c.unit, c.description);
    const id = `col_${idx}_${c.mnemonic.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
    return {
      id,
      name: c.mnemonic,
      standardMnemonic: resolved.standardMnemonic,
      label: resolved.matchedAlias ? resolved.label : c.description || c.mnemonic,
      unit: resolved.unit || c.unit,
      role: resolved.role === "index" || resolved.role === "mode" ? "other" : resolved.role,
      isNumeric: true,
      selectedForQc: true,
      color: CURVE_PALETTE[idx % CURVE_PALETTE.length],
    };
  });

  const numCurves = curveEntries.length;
  const numericMatrix: Array<Array<number | null>> = [];

  if (isWrapped) {
    for (let i = 0; i + numCurves <= asciiTokens.length; i += numCurves) {
      const rowVals: Array<number | null> = [];
      for (let j = 0; j < numCurves; j++) {
        const v = Number(asciiTokens[i + j]);
        rowVals.push(Number.isFinite(v) ? v : null);
      }
      numericMatrix.push(rowVals);
    }
  } else {
    for (const line of asciiUnwrappedLines) {
      const parts = line.split(/\s+/).filter(Boolean);
      if (parts.length === 0) continue;
      const rowVals: Array<number | null> = [];
      for (let j = 0; j < numCurves; j++) {
        const rawTok = parts[j];
        if (rawTok === undefined) {
          rowVals.push(null);
        } else {
          const v = Number(rawTok);
          rowVals.push(Number.isFinite(v) ? v : null);
        }
      }
      numericMatrix.push(rowVals);
    }
  }

  if (numericMatrix.length === 0) {
    throw new Error("Section ~A (données ASCII) vide ou illisible dans le fichier LAS.");
  }

  const rows: DataPointRow[] = numericMatrix.map((vals, rIdx) => {
    const idxNum = vals[0] !== null ? vals[0]! : rIdx + 1;
    const indexLabel =
      indexAlias.role === "index"
        ? `${Number.isInteger(idxNum) ? idxNum : idxNum.toFixed(2)} ${indexUnit}`.trim()
        : `${idxNum}`;

    const rawValues: Record<string, number | null> = {};
    const cleanedValues: Record<string, number | null> = {};

    columns.forEach((col, colOffset) => {
      const v = vals[colOffset + 1] ?? null;
      rawValues[col.id] = v;
      cleanedValues[col.id] = v;
    });

    return {
      rowIndex: rIdx,
      indexValue: idxNum,
      indexLabel,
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
      fileFormat: "las",
      sheetNames: ["~V", "~W", "~C", "~P", "~A"],
      headerSheetName: "~W",
      dataSheetName: "~A",
      indexType,
      nullSentinel,
    },
    wellHeader,
    configEvents: [],
    columns,
    rows,
  };
}

function padLasField(str: string, width: number): string {
  return str.length >= width ? `${str} ` : str.padEnd(width, " ");
}

export function buildCleanedLasString(
  info: ParsedWorkbookInfo,
  wellHeader: WellHeaderMetadata,
  columns: ColumnConfig[],
  rows: DataPointRow[]
): string {
  const nullVal = info.nullSentinel ?? -999.25;
  const idxMnem = info.indexType === "depth" ? "DEPT" : "TIME";
  const idxUnit = info.indexType === "depth" ? "FT" : "DAY";
  const startVal = rows[0]?.indexValue ?? 0;
  const stopVal = rows[rows.length - 1]?.indexValue ?? 0;
  const stepVal =
    rows.length >= 2 ? Number((rows[1].indexValue - rows[0].indexValue).toFixed(4)) : 1;

  const lines: string[] = [];
  lines.push("~VERSION INFORMATION");
  lines.push(" VERS.                 2.0 : CWLS LOG ASCII STANDARD - VERSION 2.0");
  lines.push(" WRAP.                  NO : ONE LINE PER DEPTH STEP");
  lines.push("~WELL INFORMATION");
  lines.push(` STRT.${padLasField(idxUnit, 10)} ${String(startVal).padStart(12)} : START INDEX`);
  lines.push(` STOP.${padLasField(idxUnit, 10)} ${String(stopVal).padStart(12)} : STOP INDEX`);
  lines.push(` STEP.${padLasField(idxUnit, 10)} ${String(stepVal).padStart(12)} : STEP`);
  lines.push(` NULL.${padLasField("", 10)} ${String(nullVal).padStart(12)} : NULL VALUE`);
  lines.push(` WELL.${padLasField("", 10)} ${wellHeader.wellNumber || "UNKNOWN"} : WELL`);
  lines.push(` FLD .${padLasField("", 10)} ${wellHeader.field || "UNKNOWN"} : FIELD`);
  if (wellHeader.formation) {
    lines.push(` FORM.${padLasField("", 10)} ${wellHeader.formation} : FORMATION`);
  }
  if (wellHeader.state) {
    lines.push(` STAT.${padLasField("", 10)} ${wellHeader.state} : STATE`);
  }
  lines.push("~CURVE INFORMATION");
  lines.push(` ${padLasField(`${idxMnem}.${idxUnit}`, 20)} : 1  INDEX`);
  columns.forEach((col, i) => {
    const mnem = col.name.replace(/\s+/g, "_").slice(0, 16);
    const unit = (col.unit || "UNKN").replace(/\s+/g, "").slice(0, 10);
    lines.push(
      ` ${padLasField(`${mnem}.${unit}`, 20)} : ${i + 2}  ${col.label} [${col.standardMnemonic ?? mnem}]`
    );
  });

  lines.push("~PARAMETER INFORMATION");
  lines.push(` QC_SW.               WellQC : AUDITED AND IMPUTED LOG EXPORT`);
  if (wellHeader.bubblePointPsi !== null) {
    lines.push(` PB   .PSI        ${wellHeader.bubblePointPsi} : BUBBLE POINT PRESSURE`);
  }

  const headerLine = [
    idxMnem.padStart(12),
    ...columns.map((c) => c.name.replace(/\s+/g, "_").slice(0, 12).padStart(12)),
  ].join(" ");
  lines.push(`~ASCII ${headerLine}`);

  for (const row of rows) {
    const idxToken = row.indexValue.toFixed(4).replace(/\.?0+$/, "");
    const curveTokens = columns.map((col) => {
      const v = row.cleanedValues[col.id];
      const num = v !== null && Number.isFinite(v) ? v : nullVal;
      return num.toFixed(3).padStart(12);
    });
    lines.push(`${idxToken.padStart(12)} ${curveTokens.join(" ")}`);
  }

  return lines.join("\n");
}

export function exportCleanedLas(
  info: ParsedWorkbookInfo,
  wellHeader: WellHeaderMetadata,
  columns: ColumnConfig[],
  rows: DataPointRow[]
): void {
  const lasContent = buildCleanedLasString(info, wellHeader, columns, rows);
  const baseName = info.fileName.replace(/\.(xlsx|xls|csv|las)$/i, "");
  const blob = new Blob([lasContent], { type: "text/plain;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${baseName}_WellQC_Cleaned.las`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
