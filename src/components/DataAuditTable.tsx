import React, { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { ColumnConfig, DataPointRow, QcFlagType } from "../types/well";

interface DataAuditTableProps {
  rows: DataPointRow[];
  columns: ColumnConfig[];
  onManualOverride: (rowIndex: number, columnId: string, newValue: number | null) => void;
}

type TableFilter = "all" | "anomalies" | "imputed" | "shutin";

function renderFlagBadge(flags: QcFlagType[] | undefined): { text: string; toneClass: string } {
  if (!flags || flags.length === 0 || (flags.length === 1 && flags[0] === "nominal")) {
    return { text: "● Nominal", toneClass: "text-emerald-700" };
  }
  if (flags.includes("imputed")) {
    return { text: "◆ Imputé", toneClass: "text-amber-700 font-semibold" };
  }
  if (flags.includes("sentinel")) {
    return { text: "✖ Sentinelle", toneClass: "text-rose-700 font-semibold" };
  }
  if (flags.includes("missing")) {
    return { text: "✖ Manquant", toneClass: "text-rose-700 font-semibold" };
  }
  if (flags.includes("negative")) {
    return { text: "✖ Négatif", toneClass: "text-rose-700 font-semibold" };
  }
  if (flags.includes("spike")) {
    return { text: "▲ Pic aberrant", toneClass: "text-amber-700 font-semibold" };
  }
  if (flags.includes("flatline")) {
    return { text: "▲ Capteur figé", toneClass: "text-amber-700 font-semibold" };
  }
  if (flags.includes("monotonic_drift")) {
    return { text: "▲ Dérive linéaire", toneClass: "text-amber-700 font-semibold" };
  }
  if (flags.includes("out_of_bounds")) {
    return { text: "▲ Hors bornes", toneClass: "text-amber-700 font-semibold" };
  }
  if (flags.includes("below_bubble_point")) {
    return { text: "▲ Sous Pb", toneClass: "text-amber-700" };
  }
  if (flags.includes("shut_in")) {
    return { text: "■ Shut-in", toneClass: "text-slate-600" };
  }
  return { text: "● Nominal", toneClass: "text-emerald-700" };
}

export function DataAuditTable({ rows, columns, onManualOverride }: DataAuditTableProps) {
  const [selectedColId, setSelectedColId] = useState<string>(columns[0]?.id ?? "");
  const [filter, setFilter] = useState<TableFilter>("anomalies");
  const [searchTerm, setSearchTerm] = useState("");
  const [editingRow, setEditingRow] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");

  const activeCol = useMemo(
    () => columns.find((c) => c.id === selectedColId) ?? columns[0],
    [columns, selectedColId]
  );

  const filteredRows = useMemo(() => {
    if (!activeCol) return [];
    const q = searchTerm.trim().toLowerCase();

    return rows.filter((r) => {
      if (q && !r.indexLabel.toLowerCase().includes(q) && !(r.modeLabel ?? "").toLowerCase().includes(q)) {
        return false;
      }
      const flags = r.flags[activeCol.id] ?? [];
      if (filter === "anomalies") {
        return flags.some(
          (f) =>
            f === "missing" ||
            f === "sentinel" ||
            f === "negative" ||
            f === "spike" ||
            f === "flatline" ||
            f === "monotonic_drift" ||
            f === "out_of_bounds" ||
            f === "below_bubble_point"
        );
      }
      if (filter === "imputed") {
        return Boolean(r.imputedBy[activeCol.id]);
      }
      if (filter === "shutin") {
        return r.isShutInRow;
      }
      return true;
    });
  }, [rows, activeCol, filter, searchTerm]);

  const visibleRows = filteredRows.slice(0, 120);

  if (!activeCol) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/70">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs font-medium text-slate-600 flex items-center gap-2">
            <span>Courbe inspectée :</span>
            <select
              value={activeCol.id}
              onChange={(e) => setSelectedColId(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          {/* Segmented Filter Controls */}
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {(
              [
                { id: "anomalies", label: "Anomalies" },
                { id: "imputed", label: "Imputés" },
                { id: "shutin", label: "Shut-in" },
                { id: "all", label: "Toutes" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  filter === tab.id ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filtrer index (ex: J58)..."
            className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md w-48 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      <div className="overflow-x-auto max-h-[420px]">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600 z-10">
            <tr>
              <th className="py-2.5 px-4 font-medium">Index</th>
              <th className="py-2.5 px-4 font-medium">Régime</th>
              <th className="py-2.5 px-4 font-medium text-right">Brut ({activeCol.unit || "u"})</th>
              <th className="py-2.5 px-4 font-medium text-right">Nettoyé / Imputé</th>
              <th className="py-2.5 px-4 font-medium text-right">Écart</th>
              <th className="py-2.5 px-4 font-medium">Statut QC</th>
              <th className="py-2.5 px-4 font-medium text-right">Édition</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center font-sans text-slate-500">
                  Aucune ligne ne correspond à ce filtre pour {activeCol.name}.
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => {
                const raw = row.rawValues[activeCol.id];
                const clean = row.cleanedValues[activeCol.id];
                const delta =
                  raw !== null && clean !== null ? clean - raw : null;
                const badge = renderFlagBadge(row.flags[activeCol.id]);
                const isEditing = editingRow === row.rowIndex;

                return (
                  <tr key={row.rowIndex} className="h-[38px] hover:bg-slate-50/80">
                    <td className="px-4 py-1.5 font-semibold text-slate-900 whitespace-nowrap">
                      {row.indexLabel}
                    </td>
                    <td className="px-4 py-1.5 font-sans text-slate-600 whitespace-nowrap">
                      {row.modeLabel || (row.isShutInRow ? "Shut-in" : "—")}
                    </td>
                    <td className="px-4 py-1.5 text-right text-slate-600 whitespace-nowrap">
                      {raw !== null ? raw.toFixed(2) : "NULL"}
                    </td>
                    <td className="px-4 py-1.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                      {isEditing ? (
                        <input
                          type="number"
                          step="any"
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          className="w-24 px-1.5 py-0.5 text-right border border-blue-500 rounded bg-white text-xs"
                          autoFocus
                        />
                      ) : clean !== null ? (
                        clean.toFixed(2)
                      ) : (
                        "NULL"
                      )}
                    </td>
                    <td className="px-4 py-1.5 text-right text-slate-500 whitespace-nowrap">
                      {delta !== null && Math.abs(delta) > 0.01
                        ? `${delta > 0 ? "+" : ""}${delta.toFixed(1)}`
                        : "—"}
                    </td>
                    <td className={`px-4 py-1.5 font-sans whitespace-nowrap ${badge.toneClass}`}>
                      {badge.text}
                    </td>
                    <td className="px-4 py-1.5 text-right font-sans whitespace-nowrap">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const parsed = editValue.trim() === "" ? null : Number(editValue);
                              onManualOverride(
                                row.rowIndex,
                                activeCol.id,
                                parsed !== null && Number.isFinite(parsed) ? parsed : null
                              );
                              setEditingRow(null);
                            }}
                            className="text-blue-700 font-medium hover:underline cursor-pointer"
                          >
                            Valider
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingRow(null)}
                            className="text-slate-500 hover:underline cursor-pointer"
                          >
                            Annuler
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRow(row.rowIndex);
                            setEditValue(clean !== null ? String(clean) : "");
                          }}
                          className="text-slate-500 hover:text-blue-700 hover:underline cursor-pointer"
                        >
                          Corriger
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {filteredRows.length > 120 && (
        <div className="px-4 py-2 border-t border-slate-100 text-[11px] text-slate-500 bg-slate-50">
          Affichage des 120 premières lignes sur {filteredRows.length} correspondances. Exportez en Excel pour consulter l'ensemble du jeu audité.
        </div>
      )}
    </div>
  );
}
