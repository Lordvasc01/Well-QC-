import React, { useMemo, useState } from "react";
import {
  Download,
  FolderOpen,
  Save,
  Trash2,
  FileSpreadsheet,
  FileCheck2,
  Grid2X2,
  Upload,
  Search,
} from "lucide-react";
import type { WellMatrixMeta } from "../types/well";

export interface HistoryItemSummary {
  id: string;
  user_id: string;
  well_label: string;
  raw_file_name: string;
  cleaned_file_name: string;
  total_rows: number;
  anomalies_count: number;
  imputed_count: number;
  completeness_pct: number;
  matrix_meta_json?: string | null;
  created_at: string;
  updated_at: string;
}

interface HistoryViewProps {
  items: HistoryItemSummary[];
  loading: boolean;
  savingCurrent: boolean;
  isParsingBatch: boolean;
  activeHistoryId: string | null;
  currentFileName: string;
  onSaveCurrentToHistory: () => Promise<void>;
  onBatchFilesSelected: (files: File[]) => void;
  onLoadHistoryItem: (id: string) => Promise<void>;
  onDownloadHistoryFile: (id: string, kind: "raw" | "cleaned", fileName: string) => Promise<void>;
  onDeleteHistoryItem: (id: string) => Promise<void>;
}

type HistorySubView = "zones" | "matrix";

function parseMatrixMeta(item: HistoryItemSummary): WellMatrixMeta {
  if (item.matrix_meta_json) {
    try {
      const parsed = JSON.parse(item.matrix_meta_json) as WellMatrixMeta;
      if (parsed && Array.isArray(parsed.curves)) {
        return parsed;
      }
    } catch {
      // ignore malformed JSON and fall back
    }
  }
  const lower = item.raw_file_name.toLowerCase();
  const fileFormat: "xlsx" | "csv" | "las" = lower.endsWith(".las")
    ? "las"
    : lower.endsWith(".csv")
    ? "csv"
    : "xlsx";
  return {
    fileFormat,
    indexType: fileFormat === "las" ? "depth" : "time",
    curves: [],
  };
}

function completenessGlyph(pct: number): { symbol: string; cls: string } {
  if (pct >= 98) return { symbol: "●", cls: "text-emerald-700" };
  if (pct >= 85) return { symbol: "▲", cls: "text-amber-700" };
  return { symbol: "✖", cls: "text-rose-700" };
}

export function HistoryView({
  items,
  loading,
  savingCurrent,
  isParsingBatch,
  activeHistoryId,
  currentFileName,
  onSaveCurrentToHistory,
  onBatchFilesSelected,
  onLoadHistoryItem,
  onDownloadHistoryFile,
  onDeleteHistoryItem,
}: HistoryViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [subView, setSubView] = useState<HistorySubView>("zones");
  const [matrixSearch, setMatrixSearch] = useState("");

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return iso;
    }
  };

  const enrichedItems = useMemo(
    () =>
      items.map((item) => ({
        item,
        meta: parseMatrixMeta(item),
      })),
    [items]
  );

  // Collect ordered union of canonical curve mnemonics across all wells for the Matrix columns
  const matrixStandardCurves = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { meta } of enrichedItems) {
      const seenInWell = new Set<string>();
      for (const c of meta.curves) {
        const key = (c.standardMnemonic || c.name).toUpperCase();
        if (!seenInWell.has(key)) {
          seenInWell.add(key);
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10)
      .map(([mnem]) => mnem);
  }, [enrichedItems]);

  const filteredMatrixItems = useMemo(() => {
    const q = matrixSearch.trim().toLowerCase();
    if (!q) return enrichedItems;
    return enrichedItems.filter(
      ({ item, meta }) =>
        item.well_label.toLowerCase().includes(q) ||
        item.raw_file_name.toLowerCase().includes(q) ||
        (meta.formation ?? "").toLowerCase().includes(q) ||
        meta.curves.some(
          (c) =>
            c.standardMnemonic.toLowerCase().includes(q) ||
            c.name.toLowerCase().includes(q)
        )
    );
  }, [enrichedItems, matrixSearch]);

  const portfolioStats = useMemo(() => {
    if (items.length === 0) {
      return { avgCompleteness: 100, totalAnomalies: 0, totalImputed: 0, lasCount: 0 };
    }
    const avgCompleteness =
      items.reduce((acc, it) => acc + it.completeness_pct, 0) / items.length;
    const totalAnomalies = items.reduce((acc, it) => acc + it.anomalies_count, 0);
    const totalImputed = items.reduce((acc, it) => acc + it.imputed_count, 0);
    const lasCount = enrichedItems.filter((e) => e.meta.fileFormat === "las").length;
    return { avgCompleteness, totalAnomalies, totalImputed, lasCount };
  }, [items, enrichedItems]);

  return (
    <div className="space-y-6">
      {/* Top Action Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h1 className="text-lg font-bold text-slate-900">
            Historique &amp; Matrice Multi-Puits
          </h1>
          <p className="text-sm text-slate-600">
            {activeHistoryId
              ? `Session ouverte sur « ${currentFileName} ». Enregistrez vos corrections d'imputation ou comparez la qualité de l'ensemble de vos puits importés.`
              : "Chaque fichier Excel, CSV ou LAS importé est archivé dans votre compte et indexé par mnémonique standard dans la Matrice Multi-Puits."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0">
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>{isParsingBatch ? "Import du lot..." : "Importer un lot (.xlsx / .las)"}</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv,.las"
              multiple
              className="sr-only"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                if (files.length > 0) onBatchFilesSelected(files);
                e.target.value = "";
              }}
            />
          </label>

          <button
            type="button"
            onClick={onSaveCurrentToHistory}
            disabled={savingCurrent}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>
              {savingCurrent
                ? "Enregistrement..."
                : activeHistoryId
                ? "Enregistrer les corrections"
                : "Sauvegarder cette analyse"}
            </span>
          </button>
        </div>
      </div>

      {/* Sub-view Switcher */}
      {items.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setSubView("zones")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subView === "zones"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Zones Import &amp; Export</span>
            </button>
            <button
              type="button"
              onClick={() => setSubView("matrix")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subView === "matrix"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Grid2X2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Matrice Multi-Puits ({items.length})</span>
            </button>
          </div>

          {subView === "matrix" && (
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={matrixSearch}
                onChange={(e) => setMatrixSearch(e.target.value)}
                placeholder="Filtrer puits ou courbe (ex: BHP, GR)..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md w-64 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-3 animate-pulse">
          <div className="h-4 bg-slate-200 rounded w-1/3" />
          <div className="h-12 bg-slate-100 rounded w-full" />
          <div className="h-12 bg-slate-100 rounded w-full" />
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl py-14 px-6 text-center space-y-2">
          <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-900">
            Aucun fichier archivé sur ce compte pour le moment
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Importez un ou plusieurs fichiers (.xlsx, .csv, .las) ou cliquez sur « Sauvegarder cette analyse » ci-dessus pour remplir vos zones Import, Export et Matrice Multi-Puits.
          </p>
        </div>
      ) : subView === "matrix" ? (
        <div className="space-y-5">
          {/* Portfolio Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs font-medium text-slate-500">Puits audités</span>
              <div className="mt-1 font-mono tabular-nums text-xl font-bold text-slate-900">
                {items.length}
                <span className="ml-2 text-xs font-normal text-slate-500">
                  ({portfolioStats.lasCount} LAS · {items.length - portfolioStats.lasCount} Excel/CSV)
                </span>
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs font-medium text-slate-500">Complétude moyenne</span>
              <div className="mt-1 font-mono tabular-nums text-xl font-bold text-emerald-700">
                {portfolioStats.avgCompleteness.toFixed(1)}%
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs font-medium text-slate-500">Anomalies détectées</span>
              <div className="mt-1 font-mono tabular-nums text-xl font-bold text-slate-900">
                {portfolioStats.totalAnomalies}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs font-medium text-slate-500">Points reconstruits</span>
              <div className="mt-1 font-mono tabular-nums text-xl font-bold text-amber-700">
                {portfolioStats.totalImputed}
              </div>
            </div>
          </div>

          {/* Comparative Matrix Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Matrice de qualité &amp; couverture des courbes standards
                </h2>
                <p className="text-xs text-slate-500">
                  Alignement automatique via le dictionnaire d'alias canoniques · ● ≥ 98% · ▲ 85–98% · ✖ &lt; 85% · — absente
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {filteredMatrixItems.length} / {items.length} puits
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4 font-medium sticky left-0 bg-slate-50 z-10">
                      Puits &amp; Fichier
                    </th>
                    <th className="py-2.5 px-3 font-medium">Format</th>
                    <th className="py-2.5 px-3 font-medium text-right">Pas</th>
                    <th className="py-2.5 px-3 font-medium text-right">Complétude</th>
                    <th className="py-2.5 px-3 font-medium text-right">Anom. / Imp.</th>
                    {matrixStandardCurves.map((mnem) => (
                      <th
                        key={mnem}
                        className="py-2.5 px-3 font-mono font-semibold text-center text-slate-800 whitespace-nowrap"
                      >
                        {mnem}
                      </th>
                    ))}
                    <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMatrixItems.map(({ item, meta }) => {
                    const isCurrent = item.id === activeHistoryId;
                    const isBusy = busyId === item.id;
                    const g = completenessGlyph(item.completeness_pct);

                    return (
                      <tr
                        key={`mat_${item.id}`}
                        className={isCurrent ? "bg-blue-50/50" : "hover:bg-slate-50/70"}
                      >
                        <td
                          className={`px-4 py-2.5 sticky left-0 z-10 min-w-[170px] max-w-[230px] border-r border-slate-100 ${
                            isCurrent ? "bg-blue-50" : "bg-white"
                          }`}
                        >
                          <div className="font-semibold text-slate-900 truncate">
                            {item.well_label}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 truncate">
                            {item.raw_file_name}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {meta.fileFormat.toUpperCase()} ·{" "}
                          {meta.indexType === "depth" ? "Prof." : "Temps"}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {item.total_rows}
                        </td>
                        <td className={`px-3 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${g.cls}`}>
                          {g.symbol} {item.completeness_pct.toFixed(1)}%
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {item.anomalies_count} /{" "}
                          <span className="text-amber-700 font-semibold">{item.imputed_count}</span>
                        </td>

                        {matrixStandardCurves.map((mnem) => {
                          const match = meta.curves.find(
                            (c) => (c.standardMnemonic || c.name).toUpperCase() === mnem
                          );
                          if (!match) {
                            return (
                              <td
                                key={mnem}
                                className="px-3 py-2.5 text-center font-mono text-slate-300"
                              >
                                —
                              </td>
                            );
                          }
                          const cg = completenessGlyph(match.completenessPct);
                          return (
                            <td
                              key={mnem}
                              title={`${match.name} (${match.unit || "u"}) : ${match.completenessPct.toFixed(1)}% valide, ${match.defects} défauts, ${match.imputedCount} imputés${match.qualityScorePct !== undefined ? `, Score QC ${match.qualityScorePct.toFixed(0)}%` : ""}`}
                              className="px-3 py-2.5 text-center font-mono tabular-nums whitespace-nowrap"
                            >
                              <div className={`font-semibold ${cg.cls}`}>
                                {cg.symbol} {Math.round(match.completenessPct)}%
                              </div>
                              {match.name.toUpperCase() !== mnem && (
                                <div className="text-[10px] text-slate-400 truncate max-w-[78px] mx-auto">
                                  {match.name}
                                </div>
                              )}
                            </td>
                          );
                        })}

                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyId(item.id);
                                await onLoadHistoryItem(item.id);
                                setBusyId(null);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors cursor-pointer"
                            >
                              <FolderOpen className="w-3 h-3" aria-hidden="true" />
                              <span>Ouvrir</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyId(item.id);
                                await onDownloadHistoryFile(item.id, "cleaned", item.cleaned_file_name);
                                setBusyId(null);
                              }}
                              aria-label={`Télécharger ${item.cleaned_file_name}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded transition-colors cursor-pointer"
                            >
                              <Download className="w-3 h-3" aria-hidden="true" />
                              <span>.xlsx</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {matrixStandardCurves.length === 0 && (
              <div className="px-6 py-4 border-t border-slate-100 text-xs text-slate-500">
                Astuce : ouvrez un ancien puits et cliquez sur « Enregistrer les corrections » pour indexer ses courbes dans la matrice comparative.
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* ZONE 1 : IMPORT (Fichiers bruts importés) */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-4 h-4 text-slate-700" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Zone 1 · Fichiers importés (Bruts)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Fichiers originaux (.xlsx, .csv, .las) tels que reçus avant nettoyage
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {items.length} fichier{items.length > 1 ? "s" : ""}
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {items.map((item) => {
                const isCurrent = item.id === activeHistoryId;
                const isBusy = busyId === item.id;
                return (
                  <div
                    key={`raw_${item.id}`}
                    className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isCurrent ? "bg-blue-50/35" : "hover:bg-slate-50/70"
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-900">{item.well_label}</span>
                        <span className="text-slate-400" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {item.total_rows} lig.
                        </span>
                        {isCurrent && (
                          <>
                            <span className="text-slate-400" aria-hidden="true">·</span>
                            <span className="font-medium text-blue-700">Ouvert</span>
                          </>
                        )}
                      </div>
                      <p className="text-xs font-mono text-slate-800 truncate">{item.raw_file_name}</p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-400">
                        Importé le {formatDate(item.created_at)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyId(item.id);
                          await onDownloadHistoryFile(item.id, "raw", item.raw_file_name);
                          setBusyId(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Télécharger brut</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyId(item.id);
                          await onLoadHistoryItem(item.id);
                          setBusyId(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Ouvrir</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyId(item.id);
                          await onDeleteHistoryItem(item.id);
                          setBusyId(null);
                        }}
                        aria-label={`Supprimer ${item.raw_file_name}`}
                        className="p-1.5 text-slate-400 hover:text-rose-700 rounded-md hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* ZONE 2 : EXPORT (Fichiers nettoyés associés) */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <FileCheck2 className="w-4 h-4 text-blue-700" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Zone 2 · Fichiers nettoyés (Export)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Classeurs Excel corrigés, imputés et audités prêts à l'export
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {items.length} export{items.length > 1 ? "s" : ""}
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {items.map((item) => {
                const isCurrent = item.id === activeHistoryId;
                const isBusy = busyId === item.id;
                return (
                  <div
                    key={`clean_${item.id}`}
                    className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isCurrent ? "bg-blue-50/35" : "hover:bg-slate-50/70"
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-900">{item.well_label}</span>
                        <span className="text-slate-400" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                          {item.completeness_pct.toFixed(1)}% complet
                        </span>
                        <span className="text-slate-400" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-amber-700">
                          {item.imputed_count} imputés
                        </span>
                      </div>
                      <p className="text-xs font-mono text-slate-800 truncate">
                        {item.cleaned_file_name}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-400">
                        Généré le {formatDate(item.updated_at)} · {item.anomalies_count} anomalies tracées
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyId(item.id);
                          await onDownloadHistoryFile(item.id, "cleaned", item.cleaned_file_name);
                          setBusyId(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Télécharger (.xlsx)</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyId(item.id);
                          await onLoadHistoryItem(item.id);
                          setBusyId(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Ouvrir</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
