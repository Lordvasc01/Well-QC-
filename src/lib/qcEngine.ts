import type {
  AnomalyRecord,
  ColumnConfig,
  CurveSummary,
  DataPointRow,
  ImputationMethod,
  QcFlagType,
  WellHeaderMetadata,
} from "../types/well";
import { getPhysicalBoundsForCurve } from "./mnemonicAliases";

const SENTINEL_VALUES = [-999.25, -999, -9999, 999.25, 9999];

export function isSentinel(val: number | null, customNullSentinel?: number | null): boolean {
  if (val === null) return false;
  if (
    customNullSentinel !== null &&
    customNullSentinel !== undefined &&
    Number.isFinite(customNullSentinel) &&
    Math.abs(val - customNullSentinel) < 0.01
  ) {
    return true;
  }
  return SENTINEL_VALUES.some((s) => Math.abs(val - s) < 0.01);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[maxRow][col])) {
        maxRow = row;
      }
    }
    [M[col], M[maxRow]] = [M[maxRow], M[col]];
    if (Math.abs(M[col][col]) < 1e-10) {
      return null;
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

function fitMultivariateOls(
  rows: DataPointRow[],
  targetId: string,
  predictorIds: string[],
  customNullSentinel?: number | null
): { weights: number[]; rSquared: number } | null {
  const validRows: Array<{ x: number[]; y: number }> = [];

  for (const row of rows) {
    if (row.isShutInRow) continue;
    const y = row.rawValues[targetId];
    if (y === null || isSentinel(y, customNullSentinel) || y < 0) continue;

    const x: number[] = [1];
    let allPredictorsValid = true;
    for (const pid of predictorIds) {
      const pv = row.cleanedValues[pid] ?? row.rawValues[pid];
      if (pv === null || isSentinel(pv, customNullSentinel)) {
        allPredictorsValid = false;
        break;
      }
      x.push(pv);
    }
    if (allPredictorsValid) {
      validRows.push({ x, y });
    }
  }

  if (validRows.length < predictorIds.length + 5) return null;

  const p = predictorIds.length + 1;
  const XtX: number[][] = Array.from({ length: p }, () => Array(p).fill(0));
  const Xty: number[] = Array(p).fill(0);

  for (const { x, y } of validRows) {
    for (let i = 0; i < p; i++) {
      Xty[i] += x[i] * y;
      for (let j = 0; j < p; j++) {
        XtX[i][j] += x[i] * x[j];
      }
    }
  }

  // Tiny ridge regularization for numerical stability
  for (let i = 1; i < p; i++) {
    XtX[i][i] += 1e-4;
  }

  const weights = solveLinearSystem(XtX, Xty);
  if (!weights) return null;

  const meanY = validRows.reduce((s, r) => s + r.y, 0) / validRows.length;
  let ssTot = 0;
  let ssRes = 0;
  for (const { x, y } of validRows) {
    const pred = x.reduce((s, xi, idx) => s + xi * weights[idx], 0);
    ssTot += (y - meanY) ** 2;
    ssRes += (y - pred) ** 2;
  }
  const rSquared = ssTot > 0 ? Math.max(0, Math.min(1, 1 - ssRes / ssTot)) : 0;

  return { weights, rSquared };
}

function interpolateLinear(xs: number[], ys: (number | null)[], targetIdx: number): number | null {
  let left = targetIdx - 1;
  while (left >= 0 && ys[left] === null) left--;
  let right = targetIdx + 1;
  while (right < ys.length && ys[right] === null) right++;

  if (left >= 0 && right < ys.length && ys[left] !== null && ys[right] !== null) {
    const t = (xs[targetIdx] - xs[left]) / Math.max(1e-9, xs[right] - xs[left]);
    return ys[left]! + t * (ys[right]! - ys[left]!);
  }
  if (left >= 0 && ys[left] !== null) return ys[left]!;
  if (right < ys.length && ys[right] !== null) return ys[right]!;
  return null;
}

function interpolatePchip(xs: number[], ys: (number | null)[], targetIdx: number): number | null {
  const validIndices: number[] = [];
  for (let i = 0; i < ys.length; i++) {
    if (ys[i] !== null) validIndices.push(i);
  }
  if (validIndices.length < 3) {
    return interpolateLinear(xs, ys, targetIdx);
  }

  let k = 0;
  while (k < validIndices.length - 1 && validIndices[k + 1] < targetIdx) {
    k++;
  }
  if (targetIdx <= validIndices[0]) return ys[validIndices[0]];
  if (targetIdx >= validIndices[validIndices.length - 1]) {
    return ys[validIndices[validIndices.length - 1]];
  }

  const i0 = validIndices[k];
  const i1 = validIndices[k + 1];
  const x0 = xs[i0];
  const x1 = xs[i1];
  const y0 = ys[i0]!;
  const y1 = ys[i1]!;
  const h = Math.max(1e-9, x1 - x0);
  const delta = (y1 - y0) / h;

  const slopeAt = (idxInValid: number): number => {
    if (idxInValid === 0) {
      const next = validIndices[1];
      return (ys[next]! - ys[validIndices[0]]!) / Math.max(1e-9, xs[next] - xs[validIndices[0]]);
    }
    if (idxInValid === validIndices.length - 1) {
      const prev = validIndices[idxInValid - 1];
      return (ys[validIndices[idxInValid]]! - ys[prev]!) / Math.max(1e-9, xs[validIndices[idxInValid]] - xs[prev]);
    }
    const prevIdx = validIndices[idxInValid - 1];
    const currIdx = validIndices[idxInValid];
    const nextIdx = validIndices[idxInValid + 1];
    const d1 = (ys[currIdx]! - ys[prevIdx]!) / Math.max(1e-9, xs[currIdx] - xs[prevIdx]);
    const d2 = (ys[nextIdx]! - ys[currIdx]!) / Math.max(1e-9, xs[nextIdx] - xs[currIdx]);
    if (d1 * d2 <= 0) return 0;
    return (2 * d1 * d2) / (d1 + d2);
  };

  const m0 = slopeAt(k);
  const m1 = slopeAt(k + 1);
  const t = (xs[targetIdx] - x0) / h;
  const t2 = t * t;
  const t3 = t2 * t;

  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;

  const result = h00 * y0 + h10 * h * m0 + h01 * y1 + h11 * h * m1;
  if (!Number.isFinite(result)) return delta * (xs[targetIdx] - x0) + y0;
  return result;
}

export function runQcAndImputation(
  rawRows: DataPointRow[],
  columns: ColumnConfig[],
  wellHeader: WellHeaderMetadata,
  imputationMethods: Record<string, ImputationMethod>,
  despikeThreshold = 4.2,
  customNullSentinel?: number | null
): {
  rows: DataPointRow[];
  anomalies: AnomalyRecord[];
  summaries: CurveSummary[];
} {
  const rows: DataPointRow[] = rawRows.map((r) => ({
    ...r,
    rawValues: { ...r.rawValues },
    cleanedValues: { ...r.rawValues },
    flags: {},
    imputedBy: {},
    isShutInRow: false,
  }));

  const rateCols = columns.filter((c) => c.role === "oilRate" || c.role === "gasRate" || c.role === "waterRate");

  // Step 1: Detect Shut-in rows (when production rates are all ~0 or mode explicitly says shut-in)
  for (const row of rows) {
    if (row.modeLabel && row.modeLabel.toLowerCase().includes("shut")) {
      row.isShutInRow = true;
      continue;
    }
    if (rateCols.length >= 1) {
      const rateVals = rateCols.map((c) => row.rawValues[c.id]);
      const validNonNull = rateVals.filter((v) => v !== null && !isSentinel(v, customNullSentinel));
      if (validNonNull.length === rateCols.length && validNonNull.every((v) => Math.abs(v!) < 0.05)) {
        row.isShutInRow = true;
      }
    }
  }

  const anomalies: AnomalyRecord[] = [];
  const xs = rows.map((r) => r.indexValue);
  const bubblePoint = wellHeader.bubblePointPsi;

  // Step 2: Flag raw anomalies per curve
  const countsMap: Record<
    string,
    {
      missing: number;
      sentinel: number;
      negative: number;
      flatline: number;
      monotonic: number;
      spike: number;
      outOfBounds: number;
      belowPb: number;
      imputed: number;
    }
  > = {};

  for (const col of columns) {
    countsMap[col.id] = {
      missing: 0,
      sentinel: 0,
      negative: 0,
      flatline: 0,
      monotonic: 0,
      spike: 0,
      outOfBounds: 0,
      belowPb: 0,
      imputed: 0,
    };

    const rawSeries = rows.map((r) => r.rawValues[col.id]);

    // Detect flatlines (>= 4 identical non-zero consecutive values outside shut-in)
    const flatlineIndices = new Set<number>();
    let runStart = 0;
    for (let i = 1; i <= rows.length; i++) {
      const prev = rawSeries[i - 1];
      const curr = i < rows.length ? rawSeries[i] : null;
      const same =
        curr !== null &&
        prev !== null &&
        !isSentinel(curr, customNullSentinel) &&
        Math.abs(curr - prev) < 1e-6 &&
        Math.abs(curr) > 1e-4 &&
        !rows[i]?.isShutInRow &&
        !rows[i - 1]?.isShutInRow;

      if (!same) {
        if (i - runStart >= 4) {
          for (let k = runStart + 1; k < i; k++) {
            flatlineIndices.add(k);
          }
        }
        runStart = i;
      }
    }

    // Detect monotonic constant-slope drift (welly no_monotonic: >= 6 consecutive steps with identical non-zero delta)
    const monotonicIndices = new Set<number>();
    let monoStart = 1;
    let prevDelta: number | null = null;
    for (let i = 1; i <= rows.length; i++) {
      const prev = rawSeries[i - 1];
      const curr = i < rows.length ? rawSeries[i] : null;
      const delta =
        curr !== null &&
        prev !== null &&
        !isSentinel(curr, customNullSentinel) &&
        !isSentinel(prev, customNullSentinel) &&
        !rows[i]?.isShutInRow &&
        !rows[i - 1]?.isShutInRow
          ? curr - prev
          : null;

      const isConstantSlope =
        delta !== null &&
        prevDelta !== null &&
        Math.abs(delta) > 1e-4 &&
        Math.abs(delta - prevDelta) < Math.max(1e-4, Math.abs(prevDelta) * 1e-3);

      if (!isConstantSlope) {
        if (i - monoStart >= 6) {
          for (let k = monoStart; k < i; k++) {
            monotonicIndices.add(k);
          }
        }
        monoStart = i;
      }
      prevDelta = delta;
    }

    // Physical bounds for this curve (welly all_between)
    const nonSentinelVals = rawSeries.filter(
      (v): v is number => v !== null && !isSentinel(v, customNullSentinel)
    );
    const sampleMed = nonSentinelVals.length > 0 ? median(nonSentinelVals) : null;
    const bounds = getPhysicalBoundsForCurve(col.role, col.unit, sampleMed);

    // Detect spikes via rolling Hampel filter (window radius = 5)
    const spikeIndices = new Set<number>();
    for (let i = 0; i < rows.length; i++) {
      const v = rawSeries[i];
      if (v === null || isSentinel(v, customNullSentinel) || v < 0 || rows[i].isShutInRow) continue;

      const neighbors: number[] = [];
      for (let j = Math.max(0, i - 5); j <= Math.min(rows.length - 1, i + 5); j++) {
        if (j === i) continue;
        const nv = rawSeries[j];
        if (nv !== null && !isSentinel(nv, customNullSentinel) && nv >= 0 && !rows[j].isShutInRow) {
          neighbors.push(nv);
        }
      }
      if (neighbors.length >= 4) {
        const med = median(neighbors);
        const absDevs = neighbors.map((n) => Math.abs(n - med));
        const mad = Math.max(1e-3, median(absDevs) * 1.4826);
        const z = Math.abs(v - med) / mad;
        // Also ensure absolute relative jump is significant (> 28%) to avoid false positives on low-noise plateaus
        if (z > despikeThreshold && Math.abs(v - med) / Math.max(1, Math.abs(med)) > 0.28) {
          spikeIndices.add(i);
        }
      }
    }

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const v = row.rawValues[col.id];
      const rowFlags: QcFlagType[] = [];

      if (v === null) {
        rowFlags.push("missing");
        countsMap[col.id].missing++;
        anomalies.push({
          id: `${col.id}_${i}_missing`,
          rowIndex: i,
          indexLabel: row.indexLabel,
          indexValue: row.indexValue,
          columnId: col.id,
          columnName: col.name,
          flag: "missing",
          severity: "critical",
          rawValue: null,
          cleanedValue: null,
          message: `Valeur manquante (cellule vide) sur ${col.name}`,
        });
      } else if (isSentinel(v, customNullSentinel)) {
        rowFlags.push("sentinel");
        countsMap[col.id].sentinel++;
        anomalies.push({
          id: `${col.id}_${i}_sentinel`,
          rowIndex: i,
          indexLabel: row.indexLabel,
          indexValue: row.indexValue,
          columnId: col.id,
          columnName: col.name,
          flag: "sentinel",
          severity: "critical",
          rawValue: v,
          cleanedValue: null,
          message: `Valeur sentinelle (${v}) détectée — à remplacer`,
        });
      } else if (
        v < 0 &&
        [
          "oilRate",
          "gasRate",
          "waterRate",
          "bhp",
          "thp",
          "casingPressure",
          "gasLift",
          "choke",
          "gammaRay",
          "resistivity",
          "density",
          "sonic",
          "caliper",
          "photoelectric",
        ].includes(col.role)
      ) {
        rowFlags.push("negative");
        countsMap[col.id].negative++;
        anomalies.push({
          id: `${col.id}_${i}_negative`,
          rowIndex: i,
          indexLabel: row.indexLabel,
          indexValue: row.indexValue,
          columnId: col.id,
          columnName: col.name,
          flag: "negative",
          severity: "critical",
          rawValue: v,
          cleanedValue: null,
          message: `Valeur négative physiquement impossible (${v} ${col.unit})`,
        });
      } else if (flatlineIndices.has(i)) {
        rowFlags.push("flatline");
        countsMap[col.id].flatline++;
        anomalies.push({
          id: `${col.id}_${i}_flatline`,
          rowIndex: i,
          indexLabel: row.indexLabel,
          indexValue: row.indexValue,
          columnId: col.id,
          columnName: col.name,
          flag: "flatline",
          severity: "warning",
          rawValue: v,
          cleanedValue: null,
          message: `Capteur figé (flatline à ${v} ${col.unit})`,
        });
      } else if (monotonicIndices.has(i)) {
        rowFlags.push("monotonic_drift");
        countsMap[col.id].monotonic++;
        anomalies.push({
          id: `${col.id}_${i}_monotonic`,
          rowIndex: i,
          indexLabel: row.indexLabel,
          indexValue: row.indexValue,
          columnId: col.id,
          columnName: col.name,
          flag: "monotonic_drift",
          severity: "warning",
          rawValue: v,
          cleanedValue: null,
          message: `Dérive linéaire constante suspecte (${v} ${col.unit})`,
        });
      } else if (spikeIndices.has(i)) {
        rowFlags.push("spike");
        countsMap[col.id].spike++;
        anomalies.push({
          id: `${col.id}_${i}_spike`,
          rowIndex: i,
          indexLabel: row.indexLabel,
          indexValue: row.indexValue,
          columnId: col.id,
          columnName: col.name,
          flag: "spike",
          severity: "warning",
          rawValue: v,
          cleanedValue: null,
          message: `Pic aberrant détecté (${v} ${col.unit}) via filtre Hampel`,
        });
      } else if (bounds && (v < bounds.min || v > bounds.max) && !row.isShutInRow) {
        rowFlags.push("out_of_bounds");
        countsMap[col.id].outOfBounds++;
        anomalies.push({
          id: `${col.id}_${i}_bounds`,
          rowIndex: i,
          indexLabel: row.indexLabel,
          indexValue: row.indexValue,
          columnId: col.id,
          columnName: col.name,
          flag: "out_of_bounds",
          severity: "warning",
          rawValue: v,
          cleanedValue: v,
          message: `Valeur hors bornes physiques (${v} ${col.unit || bounds.unitHint} vs [${bounds.min}, ${bounds.max}])`,
        });
      }

      if (col.role === "bhp" && bubblePoint && v !== null && !isSentinel(v, customNullSentinel) && v > 0 && v < bubblePoint) {
        rowFlags.push("below_bubble_point");
        countsMap[col.id].belowPb++;
      }

      if (row.isShutInRow && rowFlags.length === 0) {
        rowFlags.push("shut_in");
      }

      if (rowFlags.length === 0) {
        rowFlags.push("nominal");
      }

      row.flags[col.id] = rowFlags;
    }
  }

  // Step 3: Imputation pass (first pass: linear/pchip/despike; second pass: multivariate regression)
  const rSquaredMap: Record<string, number | null> = {};

  const isImputableDefect = (flags: QcFlagType[] | undefined): boolean => {
    if (!flags) return false;
    return flags.some((f) => f === "missing" || f === "sentinel" || f === "negative" || f === "flatline" || f === "spike");
  };

  // Pass 3A: Prepare clean base series (nulling out defective points when imputation is enabled)
  for (const col of columns) {
    const method = imputationMethods[col.id] ?? "none";
    if (method === "none") continue;

    const validOnlySeries: (number | null)[] = rows.map((r) => {
      const f = r.flags[col.id];
      if (isImputableDefect(f)) return null;
      return r.rawValues[col.id];
    });

    if (method === "linear" || method === "pchip" || method === "median_despike") {
      for (let i = 0; i < rows.length; i++) {
        if (!isImputableDefect(rows[i].flags[col.id])) continue;

        let imputed: number | null = null;
        if (method === "linear") {
          imputed = interpolateLinear(xs, validOnlySeries, i);
        } else if (method === "pchip") {
          imputed = interpolatePchip(xs, validOnlySeries, i);
        } else {
          // median_despike: rolling local median first, fallback to PCHIP
          const localVals: number[] = [];
          for (let j = Math.max(0, i - 4); j <= Math.min(rows.length - 1, i + 4); j++) {
            if (validOnlySeries[j] !== null) localVals.push(validOnlySeries[j]!);
          }
          imputed = localVals.length >= 2 ? median(localVals) : interpolatePchip(xs, validOnlySeries, i);
        }

        if (imputed !== null && Number.isFinite(imputed)) {
          const clamped =
            ["oilRate", "gasRate", "waterRate", "bhp", "thp", "casingPressure", "gasLift", "choke"].includes(col.role)
              ? Math.max(0, imputed)
              : imputed;
          rows[i].cleanedValues[col.id] = Number(clamped.toFixed(2));
          rows[i].imputedBy[col.id] = method;
          if (!rows[i].flags[col.id].includes("imputed")) {
            rows[i].flags[col.id].push("imputed");
          }
          countsMap[col.id].imputed++;
        }
      }
    }
  }

  // Pass 3B: Multivariate OLS Regression (runs after Pass 3A so predictors are already clean!)
  for (const col of columns) {
    const method = imputationMethods[col.id] ?? "none";
    if (method !== "multivariate_regression") continue;

    const predictorCols = columns.filter((c) => c.id !== col.id).slice(0, 5);
    const predictorIds = predictorCols.map((c) => c.id);
    const ols = fitMultivariateOls(rows, col.id, predictorIds, customNullSentinel);

    if (ols) {
      rSquaredMap[col.id] = ols.rSquared;
    }

    const fallbackSeries: (number | null)[] = rows.map((r) =>
      isImputableDefect(r.flags[col.id]) ? null : r.rawValues[col.id]
    );

    for (let i = 0; i < rows.length; i++) {
      if (!isImputableDefect(rows[i].flags[col.id])) continue;

      let imputed: number | null = null;
      if (ols) {
        const xVals: number[] = [1];
        let validX = true;
        for (const pid of predictorIds) {
          const pv = rows[i].cleanedValues[pid];
          if (pv === null || isSentinel(pv, customNullSentinel)) {
            validX = false;
            break;
          }
          xVals.push(pv);
        }
        if (validX) {
          imputed = xVals.reduce((sum, xi, idx) => sum + xi * ols.weights[idx], 0);
        }
      }

      if (imputed === null) {
        imputed = interpolatePchip(xs, fallbackSeries, i);
      }

      if (imputed !== null && Number.isFinite(imputed)) {
        const clamped =
          [
            "oilRate",
            "gasRate",
            "waterRate",
            "bhp",
            "thp",
            "casingPressure",
            "gasLift",
            "choke",
            "gammaRay",
            "resistivity",
            "density",
            "sonic",
            "caliper",
          ].includes(col.role)
            ? Math.max(0, imputed)
            : imputed;
        rows[i].cleanedValues[col.id] = Number(clamped.toFixed(2));
        rows[i].imputedBy[col.id] = "multivariate_regression";
        if (!rows[i].flags[col.id].includes("imputed")) {
          rows[i].flags[col.id].push("imputed");
        }
        countsMap[col.id].imputed++;
      }
    }
  }

  // Update anomaly cleanedValue references for audit trail
  for (const a of anomalies) {
    a.cleanedValue = rows[a.rowIndex]?.cleanedValues[a.columnId] ?? null;
  }

  // Step 4: Build curve summaries (including welly-style binary QC test score)
  const summaries: CurveSummary[] = columns.map((col) => {
    const c = countsMap[col.id];
    const validRawValues = rows
      .map((r) => r.rawValues[col.id])
      .filter((v): v is number => v !== null && !isSentinel(v, customNullSentinel) && v >= 0);

    const defectCount = c.missing + c.sentinel + c.negative + c.flatline + c.spike;
    const validPoints = Math.max(0, rows.length - defectCount);
    const completenessPct = rows.length > 0 ? (validPoints / rows.length) * 100 : 100;

    // 6-check welly quality score: non-empty, no missing/sentinel, no negative, no flatline/monotonic, no spikes, within bounds
    const passedChecks =
      (rows.length > 0 ? 1 : 0) +
      (c.missing + c.sentinel === 0 ? 1 : 0) +
      (c.negative === 0 ? 1 : 0) +
      (c.flatline + c.monotonic === 0 ? 1 : 0) +
      (c.spike === 0 ? 1 : 0) +
      (c.outOfBounds === 0 ? 1 : 0);
    const qualityScorePct = (passedChecks / 6) * 100;

    return {
      columnId: col.id,
      name: col.name,
      standardMnemonic: col.standardMnemonic,
      label: col.label,
      unit: col.unit,
      role: col.role,
      totalPoints: rows.length,
      validPoints,
      missingCount: c.missing,
      sentinelCount: c.sentinel,
      negativeCount: c.negative,
      flatlineCount: c.flatline,
      monotonicCount: c.monotonic,
      spikeCount: c.spike,
      outOfBoundsCount: c.outOfBounds,
      belowPbCount: c.belowPb,
      imputedCount: c.imputed,
      min: validRawValues.length ? Math.min(...validRawValues) : null,
      max: validRawValues.length ? Math.max(...validRawValues) : null,
      mean: validRawValues.length ? validRawValues.reduce((s, v) => s + v, 0) / validRawValues.length : null,
      completenessPct,
      qualityScorePct,
      appliedMethod: imputationMethods[col.id] ?? "none",
      rSquared: rSquaredMap[col.id] ?? null,
    };
  });

  return { rows, anomalies, summaries };
}
