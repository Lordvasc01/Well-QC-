import React, { useMemo, useState } from "react";
import type {
  ColumnConfig,
  ConfigChangeEvent,
  DataPointRow,
  WellHeaderMetadata,
} from "../types/well";
import { isSentinel } from "../lib/qcEngine";

interface MultiTrackChartProps {
  rows: DataPointRow[];
  columns: ColumnConfig[];
  selectedColumnIds: string[];
  onToggleColumn: (colId: string) => void;
  wellHeader: WellHeaderMetadata;
  configEvents: ConfigChangeEvent[];
  nullSentinel?: number | null;
}

export function MultiTrackChart({
  rows,
  columns,
  selectedColumnIds,
  onToggleColumn,
  wellHeader,
  configEvents,
  nullSentinel,
}: MultiTrackChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [showRawDefects, setShowRawDefects] = useState(true);
  const [showImputedOverlay, setShowImputedOverlay] = useState(true);

  const visibleColumns = useMemo(
    () => columns.filter((c) => selectedColumnIds.includes(c.id)).slice(0, 4),
    [columns, selectedColumnIds]
  );

  const shutInBands = useMemo(() => {
    const bands: Array<{ startIdx: number; endIdx: number }> = [];
    let currentStart: number | null = null;
    rows.forEach((r, idx) => {
      if (r.isShutInRow && currentStart === null) {
        currentStart = idx;
      } else if (!r.isShutInRow && currentStart !== null) {
        bands.push({ startIdx: currentStart, endIdx: idx - 1 });
        currentStart = null;
      }
    });
    if (currentStart !== null) {
      bands.push({ startIdx: currentStart, endIdx: rows.length - 1 });
    }
    return bands;
  }, [rows]);

  const chartWidth = 960;
  const padLeft = 66;
  const padRight = 20;
  const plotWidth = chartWidth - padLeft - padRight;
  const trackHeight = 148;
  const trackGap = 24;
  const topHeaderOffset = 28;
  const bottomAxisHeight = 30;
  const totalHeight =
    topHeaderOffset +
    Math.max(1, visibleColumns.length) * trackHeight +
    Math.max(0, visibleColumns.length - 1) * trackGap +
    bottomAxisHeight;

  const xForIdx = (idx: number): number => {
    if (rows.length <= 1) return padLeft;
    return padLeft + (idx / (rows.length - 1)) * plotWidth;
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (rows.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * chartWidth;
    const clamped = Math.max(padLeft, Math.min(padLeft + plotWidth, relX));
    const ratio = (clamped - padLeft) / plotWidth;
    const idx = Math.round(ratio * (rows.length - 1));
    setHoverIdx(Math.max(0, Math.min(rows.length - 1, idx)));
  };

  const hoveredRow = hoverIdx !== null ? rows[hoverIdx] : null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Toolbar */}
      <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/70">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 mr-1">Pistes actives :</span>
          {columns.map((col) => {
            const active = selectedColumnIds.includes(col.id);
            return (
              <button
                key={col.id}
                type="button"
                onClick={() => onToggleColumn(col.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? "bg-white text-slate-900 border-slate-300 shadow-xs"
                    : "bg-transparent text-slate-500 border-transparent hover:bg-slate-100"
                }`}
              >
                <span
                  className="inline-block w-2 h-2 rounded-xs mr-1.5 align-middle"
                  style={{ backgroundColor: active ? col.color : "#94A3B8" }}
                  aria-hidden="true"
                />
                {col.name}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowRawDefects((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              showRawDefects
                ? "bg-rose-50 text-rose-700 border-rose-200"
                : "bg-white text-slate-600 border-slate-200"
            }`}
          >
            {showRawDefects ? "Anomalies visibles" : "Masquer anomalies"}
          </button>
          <button
            type="button"
            onClick={() => setShowImputedOverlay((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              showImputedOverlay
                ? "bg-amber-50 text-amber-800 border-amber-200"
                : "bg-white text-slate-600 border-slate-200"
            }`}
          >
            {showImputedOverlay ? "Imputation visible" : "Masquer imputation"}
          </button>
        </div>
      </div>

      {/* Hover Crosshair Readout Strip */}
      <div className="px-5 py-2 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-4 text-xs min-h-[36px]">
        {hoveredRow ? (
          <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums text-slate-700">
            <span className="font-semibold text-slate-900">
              Index: {hoveredRow.indexLabel}
              {hoveredRow.modeLabel ? ` · ${hoveredRow.modeLabel}` : ""}
            </span>
            {visibleColumns.map((col) => {
              const raw = hoveredRow.rawValues[col.id];
              const clean = hoveredRow.cleanedValues[col.id];
              const isImputed = hoveredRow.imputedBy[col.id];
              return (
                <span key={col.id} className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-xs" style={{ backgroundColor: col.color }} />
                  <span className="text-slate-500">{col.label}:</span>
                  <span className="font-semibold text-slate-900">
                    {clean !== null ? clean.toFixed(1) : "NULL"}
                  </span>
                  {isImputed && (
                    <span className="text-amber-700">
                      (brut: {raw !== null ? raw.toFixed(1) : "NULL"})
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        ) : (
          <span className="text-slate-500">
            Survolez les pistes pour inspecter les valeurs brutes, les anomalies détectées et les reconstructions IA.
          </span>
        )}
      </div>

      {/* SVG Canvas */}
      {visibleColumns.length === 0 ? (
        <div className="py-16 text-center text-sm text-slate-500">
          Sélectionnez au moins une courbe ci-dessus pour afficher le tracé multi-pistes.
        </div>
      ) : (
        <div className="p-4 overflow-x-auto">
          <svg
            viewBox={`0 0 ${chartWidth} ${totalHeight}`}
            className="w-full min-w-[720px] h-auto select-none cursor-crosshair"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
          >
            {/* Config change vertical event markers */}
            {configEvents
              .filter((ev) => ev.day > 0)
              .map((ev) => {
                const matchIdx = rows.findIndex((r) => r.indexValue >= ev.day);
                if (matchIdx === -1) return null;
                const x = xForIdx(matchIdx);
                return (
                  <g key={`ev_${ev.day}`}>
                    <line
                      x1={x}
                      y1={topHeaderOffset - 6}
                      x2={x}
                      y2={totalHeight - bottomAxisHeight}
                      stroke="#64748B"
                      strokeWidth={1}
                      strokeDasharray="4 4"
                    />
                    <text
                      x={x + 4}
                      y={16}
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                      fill="#334155"
                    >
                      J{ev.day}: {ev.productionPath}
                    </text>
                  </g>
                );
              })}

            {visibleColumns.map((col, trackIdx) => {
              const yTop = topHeaderOffset + trackIdx * (trackHeight + trackGap);
              const yBottom = yTop + trackHeight;

              const validValues: number[] = [];
              rows.forEach((r) => {
                const raw = r.rawValues[col.id];
                const clean = r.cleanedValues[col.id];
                const flags = r.flags[col.id] ?? [];
                const isDefect = flags.some((f) => f === "sentinel" || f === "negative" || f === "spike");
                if (raw !== null && !isSentinel(raw, nullSentinel) && !isDefect) validValues.push(raw);
                if (clean !== null && !isSentinel(clean, nullSentinel)) validValues.push(clean);
              });

              const rawMin = validValues.length > 0 ? Math.min(...validValues) : 0;
              const rawMax = validValues.length > 0 ? Math.max(...validValues) : 100;
              const span = Math.max(1, rawMax - rawMin);
              const yMin = rawMin >= 0 ? Math.max(0, rawMin - span * 0.08) : rawMin - span * 0.08;
              const yMax = rawMax + span * 0.12;

              const yForVal = (val: number): number => {
                const clamped = Math.max(yMin, Math.min(yMax, val));
                const norm = (clamped - yMin) / Math.max(1e-6, yMax - yMin);
                return yBottom - norm * trackHeight;
              };

              // Build segmented paths for clean curve (decimated for >600 rows so large LAS files stay 60fps)
              const cleanSegments: string[] = [];
              const stride = rows.length > 600 ? Math.ceil(rows.length / 550) : 1;
              let currentSeg = "";
              for (let idx = 0; idx < rows.length; idx++) {
                if (stride > 1 && idx % stride !== 0 && idx !== rows.length - 1) {
                  continue;
                }
                const v = rows[idx].cleanedValues[col.id];
                if (v === null || isSentinel(v, nullSentinel)) {
                  if (currentSeg) {
                    cleanSegments.push(currentSeg);
                    currentSeg = "";
                  }
                  continue;
                }
                const cmd = currentSeg ? "L" : "M";
                currentSeg += `${cmd}${xForIdx(idx).toFixed(1)},${yForVal(v).toFixed(1)} `;
              }
              if (currentSeg) cleanSegments.push(currentSeg);

              // Build imputed highlight segments
              const imputedPoints = rows
                .map((r, idx) => ({ r, idx, val: r.cleanedValues[col.id] }))
                .filter((item) => item.r.imputedBy[col.id] && item.val !== null);

              const defectPoints = rows
                .map((r, idx) => {
                  const flags = r.flags[col.id] ?? [];
                  const hasDefect = flags.some(
                    (f) =>
                      f === "spike" ||
                      f === "flatline" ||
                      f === "monotonic_drift" ||
                      f === "out_of_bounds" ||
                      f === "negative" ||
                      f === "sentinel" ||
                      f === "missing"
                  );
                  return { r, idx, hasDefect, flags };
                })
                .filter((d) => d.hasDefect);

              const showBubblePoint =
                col.role === "bhp" &&
                wellHeader.bubblePointPsi !== null &&
                wellHeader.bubblePointPsi >= yMin &&
                wellHeader.bubblePointPsi <= yMax;

              return (
                <g key={col.id}>
                  {/* Track frame */}
                  <rect
                    x={padLeft}
                    y={yTop}
                    width={plotWidth}
                    height={trackHeight}
                    fill="#FFFFFF"
                    stroke="#E2E8F0"
                    strokeWidth={1}
                  />

                  {/* Shut-in bands */}
                  {shutInBands.map((band, bIdx) => {
                    const bx1 = xForIdx(band.startIdx);
                    const bx2 = xForIdx(band.endIdx);
                    return (
                      <rect
                        key={bIdx}
                        x={bx1}
                        y={yTop}
                        width={Math.max(4, bx2 - bx1)}
                        height={trackHeight}
                        fill="#F1F5F9"
                      />
                    );
                  })}

                  {/* Horizontal gridlines (3 ticks) */}
                  {[0.25, 0.5, 0.75].map((ratio) => {
                    const gy = yBottom - ratio * trackHeight;
                    const gVal = yMin + ratio * (yMax - yMin);
                    return (
                      <g key={ratio}>
                        <line x1={padLeft} y1={gy} x2={padLeft + plotWidth} y2={gy} stroke="#F1F5F9" strokeWidth={1} />
                        <text
                          x={padLeft - 8}
                          y={gy + 3}
                          textAnchor="end"
                          fontSize="10"
                          fontFamily="JetBrains Mono, monospace"
                          fill="#64748B"
                        >
                          {gVal >= 100 ? Math.round(gVal) : gVal.toFixed(1)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Track title label */}
                  <text
                    x={padLeft + 8}
                    y={yTop + 15}
                    fontSize="11"
                    fontWeight="600"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                    fill="#0F172A"
                  >
                    {col.name}
                  </text>

                  {/* Bubble point reference line for BHP */}
                  {showBubblePoint && wellHeader.bubblePointPsi !== null && (
                    <g>
                      <line
                        x1={padLeft}
                        y1={yForVal(wellHeader.bubblePointPsi)}
                        x2={padLeft + plotWidth}
                        y2={yForVal(wellHeader.bubblePointPsi)}
                        stroke="#D97706"
                        strokeWidth={1.2}
                        strokeDasharray="5 3"
                      />
                      <text
                        x={padLeft + plotWidth - 6}
                        y={yForVal(wellHeader.bubblePointPsi) - 4}
                        textAnchor="end"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                        fill="#B45309"
                      >
                        Pb = {wellHeader.bubblePointPsi} psi
                      </text>
                    </g>
                  )}

                  {/* Main curve path */}
                  {cleanSegments.map((d, sIdx) => (
                    <path
                      key={sIdx}
                      d={d}
                      fill="none"
                      stroke={col.color}
                      strokeWidth={1.8}
                      strokeLinejoin="round"
                    />
                  ))}

                  {/* Imputed points overlay */}
                  {showImputedOverlay &&
                    imputedPoints.map((pt) => (
                      <circle
                        key={`imp_${pt.idx}`}
                        cx={xForIdx(pt.idx)}
                        cy={yForVal(pt.val!)}
                        r={3.2}
                        fill="#F59E0B"
                        stroke="#FFFFFF"
                        strokeWidth={1}
                      />
                    ))}

                  {/* Defect markers */}
                  {showRawDefects &&
                    defectPoints.map((d) => {
                      const rawVal = d.r.rawValues[col.id];
                      const markerY =
                        rawVal !== null && !isSentinel(rawVal, nullSentinel) && rawVal >= yMin && rawVal <= yMax
                          ? yForVal(rawVal)
                          : yBottom - 8;
                      const isCritical = d.flags.some(
                        (f) => f === "missing" || f === "sentinel" || f === "negative"
                      );
                      return (
                        <g key={`def_${d.idx}`}>
                          <circle
                            cx={xForIdx(d.idx)}
                            cy={markerY}
                            r={3.5}
                            fill={isCritical ? "#DC2626" : "#D97706"}
                            opacity={0.9}
                          />
                        </g>
                      );
                    })}
                </g>
              );
            })}

            {/* Bottom X-axis ticks */}
            {rows.length > 1 &&
              [0, 0.2, 0.4, 0.6, 0.8, 1].map((ratio) => {
                const idx = Math.min(rows.length - 1, Math.round(ratio * (rows.length - 1)));
                const x = xForIdx(idx);
                return (
                  <text
                    key={ratio}
                    x={x}
                    y={totalHeight - 10}
                    textAnchor="middle"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                    fill="#64748B"
                  >
                    {rows[idx].indexLabel}
                  </text>
                );
              })}

            {/* Interactive Crosshair */}
            {hoverIdx !== null && (
              <line
                x1={xForIdx(hoverIdx)}
                y1={topHeaderOffset}
                x2={xForIdx(hoverIdx)}
                y2={totalHeight - bottomAxisHeight}
                stroke="#1D4ED8"
                strokeWidth={1}
              />
            )}
          </svg>

          {/* Compact SVG Legend */}
          <div className="mt-2 px-2 flex flex-wrap items-center gap-5 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2.5 bg-slate-100 border border-slate-200 inline-block" />
              Zone Shut-in (débit nul)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" />
              Anomalie critique (manquant / sentinelle / négatif)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
              Point reconstruit (imputé)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t border-dashed border-slate-500 inline-block" />
              Changement Tubing / Gas Lift
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
