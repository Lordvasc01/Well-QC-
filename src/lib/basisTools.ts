import type {
  ColumnConfig,
  ConfigChangeEvent,
  DataPointRow,
  IndexBasisReport,
  ParsedWorkbookInfo,
  WellHeaderMetadata,
} from "../types/well";
import { isSentinel } from "./qcEngine";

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

const MAX_UNIFORM_GRID_ROWS = 15000;

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function roundClean(val: number, decimals = 6): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function detectIndexUnit(rows: DataPointRow[], indexType: "time" | "depth"): string {
  if (indexType === "time") {
    const first = rows[0]?.indexLabel ?? "";
    return first.startsWith("J") ? "J" : "";
  }
  for (const r of rows.slice(0, 10)) {
    const lbl = r.indexLabel.trim().toLowerCase();
    if (lbl.endsWith(" m") || lbl.endsWith("m")) return "m";
    if (lbl.endsWith(" ft") || lbl.endsWith("ft")) return "ft";
  }
  return "ft";
}

function formatIndexLabel(val: number, indexType: "time" | "depth", unitHint: string): string {
  const numStr = Number.isInteger(val) ? String(val) : String(roundClean(val, 3));
  if (indexType === "depth") {
    return unitHint ? `${numStr} ${unitHint}` : `${numStr} ft`;
  }
  if (unitHint === "J") {
    return `J${numStr}`;
  }
  return numStr;
}

/**
 * Audits index monotonicity, step regularity, and duplicate index entries (welly get_step / basis checks).
 */
export function analyzeIndexBasis(rows: DataPointRow[]): IndexBasisReport {
  if (rows.length === 0) {
    return {
      totalRows: 0,
      minIndex: 0,
      maxIndex: 0,
      medianStep: 0,
      isDescending: false,
      duplicateCount: 0,
      irregularStepCount: 0,
      needsNormalization: false,
    };
  }

  if (rows.length === 1) {
    return {
      totalRows: 1,
      minIndex: rows[0].indexValue,
      maxIndex: rows[0].indexValue,
      medianStep: 0,
      isDescending: false,
      duplicateCount: 0,
      irregularStepCount: 0,
      needsNormalization: false,
    };
  }

  let minIndex = rows[0].indexValue;
  let maxIndex = rows[0].indexValue;
  let negativeSteps = 0;
  let duplicateCount = 0;
  const absPositiveDiffs: number[] = [];

  for (let i = 0; i < rows.length; i++) {
    const v = rows[i].indexValue;
    if (v < minIndex) minIndex = v;
    if (v > maxIndex) maxIndex = v;

    if (i > 0) {
      const diff = v - rows[i - 1].indexValue;
      const absDiff = Math.abs(diff);
      if (absDiff <= 1e-6) {
        duplicateCount++;
      } else {
        if (diff < -1e-6) negativeSteps++;
        absPositiveDiffs.push(absDiff);
      }
    }
  }

  const isDescending =
    rows[rows.length - 1].indexValue < rows[0].indexValue || negativeSteps > 0;
  const medianStep = absPositiveDiffs.length > 0 ? roundClean(median(absPositiveDiffs), 6) : 0;
  const tolerance = Math.max(1e-4, medianStep * 0.02);
  const irregularStepCount =
    medianStep > 0
      ? absPositiveDiffs.filter((d) => Math.abs(d - medianStep) > tolerance).length
      : 0;

  return {
    totalRows: rows.length,
    minIndex: roundClean(minIndex, 4),
    maxIndex: roundClean(maxIndex, 4),
    medianStep,
    isDescending,
    duplicateCount,
    irregularStepCount,
    needsNormalization: isDescending || duplicateCount > 0 || irregularStepCount > 0,
  };
}

function sortAndDeduplicateRows(rows: DataPointRow[], columns: ColumnConfig[]): DataPointRow[] {
  if (rows.length === 0) return [];
  const sorted = [...rows].sort((a, b) => a.indexValue - b.indexValue);
  const deduped: DataPointRow[] = [];

  let i = 0;
  while (i < sorted.length) {
    const base = sorted[i];
    let j = i + 1;
    while (j < sorted.length && Math.abs(sorted[j].indexValue - base.indexValue) <= 1e-6) {
      j++;
    }

    if (j === i + 1) {
      deduped.push({
        ...base,
        rowIndex: deduped.length,
        rawValues: { ...base.rawValues },
        cleanedValues: { ...base.rawValues },
        flags: {},
        imputedBy: {},
      });
    } else {
      const mergedRaw: Record<string, number | null> = {};
      let modeLabel = base.modeLabel;
      for (let k = i; k < j; k++) {
        if (!modeLabel && sorted[k].modeLabel) modeLabel = sorted[k].modeLabel;
      }
      for (const col of columns) {
        const vals: number[] = [];
        for (let k = i; k < j; k++) {
          const v = sorted[k].rawValues[col.id];
          if (v !== null && v !== undefined && Number.isFinite(v)) {
            vals.push(v);
          }
        }
        mergedRaw[col.id] =
          vals.length > 0
            ? roundClean(vals.reduce((s, v) => s + v, 0) / vals.length, 4)
            : null;
      }
      deduped.push({
        rowIndex: deduped.length,
        indexValue: base.indexValue,
        indexLabel: base.indexLabel,
        modeLabel,
        rawValues: mergedRaw,
        cleanedValues: { ...mergedRaw },
        flags: {},
        imputedBy: {},
        isShutInRow: false,
      });
    }
    i = j;
  }

  return deduped;
}

function sampleRowsOntoGrid(
  sortedRows: DataPointRow[],
  columns: ColumnConfig[],
  gridXs: number[],
  sourceStep: number,
  targetStep: number,
  nullSentinel?: number | null
): {
  valuesPerGrid: Array<Record<string, number | null>>;
  modesPerGrid: Array<string | undefined>;
} {
  const valuesPerGrid: Array<Record<string, number | null>> = gridXs.map(() => ({}));
  const modesPerGrid: Array<string | undefined> = new Array(gridXs.length).fill(undefined);

  if (sortedRows.length === 0) {
    for (let g = 0; g < gridXs.length; g++) {
      for (const col of columns) {
        valuesPerGrid[g][col.id] = null;
      }
    }
    return { valuesPerGrid, modesPerGrid };
  }

  const effectiveSourceStep = sourceStep > 0 ? sourceStep : targetStep > 0 ? targetStep : 1;
  const exactTol = Math.max(1e-5, Math.min(effectiveSourceStep, targetStep) * 0.05);
  const maxInterpGap = Math.max(effectiveSourceStep, targetStep) * 2.5;
  const firstIdx = sortedRows[0].indexValue;
  const lastIdx = sortedRows[sortedRows.length - 1].indexValue;

  let ptr = 0;
  for (let g = 0; g < gridXs.length; g++) {
    const x = gridXs[g];
    if (x < firstIdx - exactTol || x > lastIdx + exactTol) {
      for (const col of columns) {
        valuesPerGrid[g][col.id] = null;
      }
      continue;
    }

    while (ptr + 1 < sortedRows.length && sortedRows[ptr + 1].indexValue <= x) {
      ptr++;
    }

    const lo = ptr;
    const hi = Math.min(sortedRows.length - 1, ptr + 1);
    const dLo = Math.abs(x - sortedRows[lo].indexValue);
    const dHi = Math.abs(sortedRows[hi].indexValue - x);

    modesPerGrid[g] = dLo <= dHi ? sortedRows[lo].modeLabel : sortedRows[hi].modeLabel;

    if (dLo <= exactTol) {
      for (const col of columns) {
        valuesPerGrid[g][col.id] = sortedRows[lo].rawValues[col.id] ?? null;
      }
      continue;
    }

    if (dHi <= exactTol) {
      for (const col of columns) {
        valuesPerGrid[g][col.id] = sortedRows[hi].rawValues[col.id] ?? null;
      }
      continue;
    }

    const span = sortedRows[hi].indexValue - sortedRows[lo].indexValue;
    if (span <= 0 || span > maxInterpGap) {
      for (const col of columns) {
        valuesPerGrid[g][col.id] = null;
      }
      continue;
    }

    const t = (x - sortedRows[lo].indexValue) / span;
    for (const col of columns) {
      const v0 = sortedRows[lo].rawValues[col.id];
      const v1 = sortedRows[hi].rawValues[col.id];
      if (
        v0 !== null &&
        v0 !== undefined &&
        v1 !== null &&
        v1 !== undefined &&
        !isSentinel(v0, nullSentinel) &&
        !isSentinel(v1, nullSentinel)
      ) {
        valuesPerGrid[g][col.id] = roundClean(v0 + t * (v1 - v0), 4);
      } else {
        valuesPerGrid[g][col.id] = null;
      }
    }
  }

  return { valuesPerGrid, modesPerGrid };
}

function buildUniformGrid(minIndex: number, maxIndex: number, desiredStep: number): {
  gridXs: number[];
  appliedStep: number;
} {
  const span = Math.max(0, maxIndex - minIndex);
  let step = desiredStep > 0 && Number.isFinite(desiredStep) ? desiredStep : 1;
  if (span > 0 && span / step + 1 > MAX_UNIFORM_GRID_ROWS) {
    step = span / (MAX_UNIFORM_GRID_ROWS - 1);
  }
  step = roundClean(step, 6) || 1;

  const gridXs: number[] = [];
  const count = span === 0 ? 1 : Math.floor((span + step * 1e-4) / step) + 1;
  const safeCount = Math.min(MAX_UNIFORM_GRID_ROWS, Math.max(1, count));
  for (let i = 0; i < safeCount; i++) {
    gridXs.push(roundClean(minIndex + i * step, 6));
  }
  return { gridXs, appliedStep: step };
}

/**
 * Sorts ascending, deduplicates identical index rows, and resamples onto a uniform step grid
 * (equivalent to welly curve.to_basis / well.unify_basis), preserving genuine multi-sample gaps.
 */
export function resampleRowsToUniformBasis(
  rows: DataPointRow[],
  columns: ColumnConfig[],
  info: ParsedWorkbookInfo,
  targetStep?: number
): {
  rows: DataPointRow[];
  appliedStep: number;
} {
  const sorted = sortAndDeduplicateRows(rows, columns);
  if (sorted.length < 2) {
    return { rows: sorted, appliedStep: 0 };
  }

  const report = analyzeIndexBasis(sorted);
  const sourceStep = report.medianStep > 0 ? report.medianStep : 1;
  const desiredStep =
    targetStep !== undefined && Number.isFinite(targetStep) && targetStep > 0
      ? targetStep
      : sourceStep;

  const { gridXs, appliedStep } = buildUniformGrid(
    sorted[0].indexValue,
    sorted[sorted.length - 1].indexValue,
    desiredStep
  );

  const unitHint = detectIndexUnit(sorted, info.indexType);
  const { valuesPerGrid, modesPerGrid } = sampleRowsOntoGrid(
    sorted,
    columns,
    gridXs,
    sourceStep,
    appliedStep,
    info.nullSentinel
  );

  const normalizedRows: DataPointRow[] = gridXs.map((x, idx) => ({
    rowIndex: idx,
    indexValue: x,
    indexLabel: formatIndexLabel(x, info.indexType, unitHint),
    modeLabel: modesPerGrid[idx],
    rawValues: valuesPerGrid[idx],
    cleanedValues: { ...valuesPerGrid[idx] },
    flags: {},
    imputedBy: {},
    isShutInRow: false,
  }));

  return { rows: normalizedRows, appliedStep };
}

export interface WellDatasetPayload {
  info: ParsedWorkbookInfo;
  wellHeader: WellHeaderMetadata;
  configEvents: ConfigChangeEvent[];
  columns: ColumnConfig[];
  rows: DataPointRow[];
}

export interface MergedWellResult extends WellDatasetPayload {
  addedCount: number;
  appliedStep: number;
}

/**
 * Merges an incoming run/file (e.g., LAS Run 2) onto the active well by aligning both
 * onto a common ascending index basis and resolving mnemonic collisions (welly add_curves_from_las).
 */
export function mergeIncomingWellIntoCurrent(
  current: WellDatasetPayload,
  incoming: WellDatasetPayload
): MergedWellResult {
  const sortedCurr = sortAndDeduplicateRows(current.rows, current.columns);
  const sortedInc = sortAndDeduplicateRows(incoming.rows, incoming.columns);

  const reportCurr = analyzeIndexBasis(sortedCurr);
  const reportInc = analyzeIndexBasis(sortedInc);

  const existingNames = new Set(current.columns.map((c) => c.name.toUpperCase()));
  const incomingColsWithRemap: Array<{ origId: string; newCol: ColumnConfig }> = [];

  incoming.columns.forEach((col, idx) => {
    let candidateName = col.name;
    let suffixNum = 2;
    while (existingNames.has(candidateName.toUpperCase())) {
      candidateName = `${col.name}_RUN${suffixNum}`;
      suffixNum++;
    }
    existingNames.add(candidateName.toUpperCase());

    const safeSlug = candidateName.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const newId = `col_merge_${current.columns.length + idx}_${safeSlug}`;
    const wasRenamed = candidateName !== col.name;

    incomingColsWithRemap.push({
      origId: col.id,
      newCol: {
        ...col,
        id: newId,
        name: candidateName,
        label: wasRenamed ? `${col.label} (Run ${suffixNum - 1})` : col.label,
        color: CURVE_PALETTE[(current.columns.length + idx) % CURVE_PALETTE.length],
      },
    });
  });

  const mergedColumns: ColumnConfig[] = [
    ...current.columns,
    ...incomingColsWithRemap.map((item) => item.newCol),
  ];

  // Remap incoming rows to new column IDs before grid sampling
  const remappedIncRows: DataPointRow[] = sortedInc.map((r) => {
    const mappedRaw: Record<string, number | null> = {};
    for (const item of incomingColsWithRemap) {
      mappedRaw[item.newCol.id] = r.rawValues[item.origId] ?? null;
    }
    return {
      ...r,
      rawValues: mappedRaw,
      cleanedValues: { ...mappedRaw },
    };
  });
  const remappedIncCols = incomingColsWithRemap.map((item) => item.newCol);

  const currStep = reportCurr.medianStep > 0 ? reportCurr.medianStep : reportInc.medianStep || 1;
  const incStep = reportInc.medianStep > 0 ? reportInc.medianStep : currStep;
  const unifiedDesiredStep = Math.min(currStep, incStep);

  const minIndex =
    sortedCurr.length > 0 && sortedInc.length > 0
      ? Math.min(sortedCurr[0].indexValue, sortedInc[0].indexValue)
      : sortedCurr[0]?.indexValue ?? sortedInc[0]?.indexValue ?? 0;

  const maxIndex =
    sortedCurr.length > 0 && sortedInc.length > 0
      ? Math.max(
          sortedCurr[sortedCurr.length - 1].indexValue,
          sortedInc[sortedInc.length - 1].indexValue
        )
      : sortedCurr[sortedCurr.length - 1]?.indexValue ??
        sortedInc[sortedInc.length - 1]?.indexValue ??
        0;

  const { gridXs, appliedStep } = buildUniformGrid(minIndex, maxIndex, unifiedDesiredStep);

  const sampledCurr = sampleRowsOntoGrid(
    sortedCurr,
    current.columns,
    gridXs,
    currStep,
    appliedStep,
    current.info.nullSentinel
  );
  const sampledInc = sampleRowsOntoGrid(
    remappedIncRows,
    remappedIncCols,
    gridXs,
    incStep,
    appliedStep,
    incoming.info.nullSentinel
  );

  const unitHint = detectIndexUnit(
    sortedCurr.length > 0 ? sortedCurr : sortedInc,
    current.info.indexType
  );

  const mergedRows: DataPointRow[] = gridXs.map((x, idx) => {
    const combinedRaw: Record<string, number | null> = {
      ...sampledCurr.valuesPerGrid[idx],
      ...sampledInc.valuesPerGrid[idx],
    };
    return {
      rowIndex: idx,
      indexValue: x,
      indexLabel: formatIndexLabel(x, current.info.indexType, unitHint),
      modeLabel: sampledCurr.modesPerGrid[idx] ?? sampledInc.modesPerGrid[idx],
      rawValues: combinedRaw,
      cleanedValues: { ...combinedRaw },
      flags: {},
      imputedBy: {},
      isShutInRow: false,
    };
  });

  // Merge metadata without overwriting existing populated fields
  const existingPairKeys = new Set(
    current.wellHeader.rawPairs.map((p) => `${p.key.toLowerCase()}::${p.value.toLowerCase()}`)
  );
  const extraPairs = incoming.wellHeader.rawPairs.filter(
    (p) => !existingPairKeys.has(`${p.key.toLowerCase()}::${p.value.toLowerCase()}`)
  );

  const mergedHeader: WellHeaderMetadata = {
    ...current.wellHeader,
    formation: current.wellHeader.formation || incoming.wellHeader.formation,
    state: current.wellHeader.state || incoming.wellHeader.state,
    lease: current.wellHeader.lease || incoming.wellHeader.lease,
    bubblePointPsi: current.wellHeader.bubblePointPsi ?? incoming.wellHeader.bubblePointPsi,
    initialPressurePsi:
      current.wellHeader.initialPressurePsi ?? incoming.wellHeader.initialPressurePsi,
    porosity: current.wellHeader.porosity ?? incoming.wellHeader.porosity,
    waterSaturation: current.wellHeader.waterSaturation ?? incoming.wellHeader.waterSaturation,
    rawPairs: [...current.wellHeader.rawPairs, ...extraPairs].slice(0, 120),
  };

  const mergedEvents = [...current.configEvents];
  for (const ev of incoming.configEvents) {
    if (!mergedEvents.some((e) => e.day === ev.day && e.productionPath === ev.productionPath)) {
      mergedEvents.push(ev);
    }
  }
  mergedEvents.sort((a, b) => a.day - b.day);

  const stripExtFn = (name: string) => name.replace(/\.(xlsx|xls|csv|las)$/i, "");
  const extMatch = current.info.fileName.match(/\.(xlsx|xls|csv|las)$/i);
  const ext = extMatch ? extMatch[0] : ".las";
  const mergedName = `${stripExtFn(current.info.fileName).slice(0, 48)}_+_${stripExtFn(
    incoming.info.fileName
  ).slice(0, 32)}${ext}`;

  return {
    info: {
      ...current.info,
      fileName: mergedName,
      nullSentinel: current.info.nullSentinel ?? incoming.info.nullSentinel,
    },
    wellHeader: mergedHeader,
    configEvents: mergedEvents,
    columns: mergedColumns,
    rows: mergedRows,
    addedCount: remappedIncCols.length,
    appliedStep,
  };
}
