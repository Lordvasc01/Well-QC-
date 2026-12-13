import React, { useState } from "react";
import { Upload, FileSpreadsheet, RotateCcw, Sparkles, AlertCircle } from "lucide-react";
import type {
  ColumnConfig,
  ConfigChangeEvent,
  CurveRole,
  DataPointRow,
  ParsedWorkbookInfo,
  WellHeaderMetadata,
} from "../types/well";

interface ImportMappingViewProps {
  info: ParsedWorkbookInfo;
  wellHeader: WellHeaderMetadata;
  configEvents: ConfigChangeEvent[];
  columns: ColumnConfig[];
  rows: DataPointRow[];
  isParsing: boolean;
  parseError: string | null;
  onFileSelected: (file: File) => void;
  onLoadHawkDemo: () => void;
  onUpdateColumn: (colId: string, patch: Partial<ColumnConfig>) => void;
  onAutoMapWithAi: () => Promise<void>;
  isAiMapping: boolean;
  aiMappingError: string | null;
  onContinueToQc: () => void;
}

const ROLE_OPTIONS: Array<{ value: CurveRole; label: string }> = [
  { value: "oilRate", label: "Débit Huile (Oil Rate)" },
  { value: "gasRate", label: "Débit Gaz (Gas Rate)" },
  { value: "waterRate", label: "Débit Eau (Water Rate)" },
  { value: "bhp", label: "Pression Fond (BHP)" },
  { value: "thp", label: "Pression Tête (THP)" },
  { value: "casingPressure", label: "Pression Casing" },
  { value: "gasLift", label: "Injection Gas Lift" },
  { value: "choke", label: "Duse (Choke)" },
  { value: "gammaRay", label: "Gamma Ray (GR)" },
  { value: "resistivity", label: "Résistivité (RT)" },
  { value: "density", label: "Densité (RHOB)" },
  { value: "neutron", label: "Neutron (NPHI)" },
  { value: "sonic", label: "Sonic (DT)" },
  { value: "other", label: "Autre courbe" },
];

export function ImportMappingView({
  info,
  wellHeader,
  configEvents,
  columns,
  rows,
  isParsing,
  parseError,
  onFileSelected,
  onLoadHawkDemo,
  onUpdateColumn,
  onAutoMapWithAi,
  isAiMapping,
  aiMappingError,
  onContinueToQc,
}: ImportMappingViewProps) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  };

  return (
    <div className="space-y-8">
      {/* Drag & Drop Excel / CSV Import Zone */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`lg:col-span-7 bg-white border-2 border-dashed rounded-xl p-8 flex flex-col justify-between transition-colors ${
            isDragging ? "border-blue-600 bg-blue-50/40" : "border-slate-300 hover:border-slate-400"
          }`}
        >
          <div className="space-y-3">
            <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-slate-100 text-slate-700">
              <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Importer votre fichier SPE (.xlsx, .xls, .csv)
            </h1>
            <p className="text-sm text-slate-600 max-w-xl leading-relaxed">
              Déposez directement votre classeur Excel multi-onglets. WellQC détecte automatiquement la fiche puits (Well Header, PVT, Bubble Point, événements Tubing/Gas Lift) et les courbes de production ou diagraphies.
            </p>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap">
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>{isParsing ? "Lecture en cours..." : "Sélectionner un fichier Excel / CSV"}</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onFileSelected(file);
                  e.target.value = "";
                }}
              />
            </label>

            <button
              type="button"
              onClick={onLoadHawkDemo}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Recharger démo HAWK #3</span>
            </button>
          </div>

          {parseError && (
            <div className="mt-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{parseError}</span>
            </div>
          )}
        </div>

        {/* Active Well Header Summary Card */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900">Fiche Puits extraite</h2>
              <span className="text-xs font-mono text-slate-500 truncate max-w-[200px]">{info.fileName}</span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
              <div>
                <span className="text-slate-500 block">Champ / Puits</span>
                <span className="font-mono font-semibold text-slate-900">
                  {wellHeader.field} #{wellHeader.wellNumber}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Formation</span>
                <span className="font-mono font-semibold text-slate-900">
                  {wellHeader.formation || "—"} {wellHeader.state ? `(${wellHeader.state})` : ""}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Point de bulle (Pb)</span>
                <span className="font-mono tabular-nums font-semibold text-amber-700">
                  {wellHeader.bubblePointPsi !== null ? `${wellHeader.bubblePointPsi} psi` : "Non renseigné"}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Pression initiale</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {wellHeader.initialPressurePsi !== null ? `${wellHeader.initialPressurePsi} psi` : "—"}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Porosité / Sw</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {wellHeader.porosity !== null ? `${(wellHeader.porosity * 100).toFixed(1)}%` : "—"} /{" "}
                  {wellHeader.waterSaturation !== null ? `${(wellHeader.waterSaturation * 100).toFixed(1)}%` : "—"}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Corrélation / Échantillons</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {wellHeader.pressureLossCorrelation || "Auto"} · {rows.length} lig.
                </span>
              </div>
            </div>

            {configEvents.length > 0 && (
              <div className="mt-4 pt-3 border-t border-slate-100">
                <span className="text-[11px] font-semibold text-slate-500 block mb-1.5">
                  Historique d'activation détecté
                </span>
                <div className="text-xs font-mono text-slate-700 flex flex-wrap gap-x-3 gap-y-1">
                  {configEvents.map((ev, i) => (
                    <span key={i}>
                      J{ev.day} → {ev.productionPath}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {wellHeader.description && (
              <p className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-600 leading-relaxed">
                {wellHeader.description}
              </p>
            )}
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 flex justify-end">
            <button
              type="button"
              onClick={onContinueToQc}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              Ouvrir le Diagnostic QC →
            </button>
          </div>
        </div>
      </section>

      {/* Column Mapping Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/70">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Mapping des colonnes &amp; Unités ({columns.length} courbes)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Vérifiez le rôle physique attribué à chaque colonne avant d'exécuter les contrôles et l'imputation.
            </p>
          </div>

          <button
            type="button"
            onClick={onAutoMapWithAi}
            disabled={isAiMapping}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isAiMapping ? "Mapping IA en cours..." : "Auto-mapper avec Gemini"}</span>
          </button>
        </div>

        {aiMappingError && (
          <div className="mx-6 mt-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
            {aiMappingError}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4 font-medium">Colonne Excel source</th>
                <th className="py-2.5 px-4 font-medium">Libellé affiché</th>
                <th className="py-2.5 px-4 font-medium">Rôle physique</th>
                <th className="py-2.5 px-4 font-medium">Unité</th>
                <th className="py-2.5 px-4 font-medium text-right">Aperçu (3 premières valeurs)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {columns.map((col) => {
                const preview = rows
                  .slice(0, 3)
                  .map((r) => (r.rawValues[col.id] !== null ? r.rawValues[col.id] : "NULL"))
                  .join(" · ");
                return (
                  <tr key={col.id} className="h-[42px] hover:bg-slate-50/70">
                    <td className="px-4 py-2 font-mono font-medium text-slate-900 whitespace-nowrap">
                      <span
                        className="inline-block w-2 h-2 rounded-xs mr-2"
                        style={{ backgroundColor: col.color }}
                        aria-hidden="true"
                      />
                      {col.name}
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="text"
                        value={col.label}
                        onChange={(e) => onUpdateColumn(col.id, { label: e.target.value })}
                        className="px-2 py-1 text-xs border border-slate-200 rounded bg-white text-slate-800 w-44 focus:outline-none focus:ring-1 focus:ring-blue-600"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <select
                        value={col.role}
                        onChange={(e) => onUpdateColumn(col.id, { role: e.target.value as CurveRole })}
                        className="px-2 py-1 text-xs border border-slate-200 rounded bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-600"
                      >
                        {ROLE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="text"
                        value={col.unit}
                        onChange={(e) => onUpdateColumn(col.id, { unit: e.target.value })}
                        className="px-2 py-1 text-xs font-mono border border-slate-200 rounded bg-white text-slate-700 w-24 focus:outline-none focus:ring-1 focus:ring-blue-600"
                      />
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {preview}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
