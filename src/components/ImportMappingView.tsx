import React, { useState } from "react";
import {
  Upload,
  FileSpreadsheet,
  RotateCcw,
  Sparkles,
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Layers,
  RefreshCw,
} from "lucide-react";
import type {
  ColumnConfig,
  ConfigChangeEvent,
  CurveRole,
  DataPointRow,
  IndexBasisReport,
  ParsedWorkbookInfo,
  WellHeaderMetadata,
} from "../types/well";
import { getAliasDictionaryGroups } from "../lib/mnemonicAliases";

interface ImportMappingViewProps {
  info: ParsedWorkbookInfo;
  wellHeader: WellHeaderMetadata;
  configEvents: ConfigChangeEvent[];
  columns: ColumnConfig[];
  rows: DataPointRow[];
  isParsing: boolean;
  parseError: string | null;
  batchStatusMessage?: string | null;
  basisReport: IndexBasisReport;
  onFilesSelected: (files: File[]) => void;
  onMergeRunFile: (file: File) => void;
  onResampleBasis: (targetStep?: number) => void;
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
  { value: "casingPressure", label: "Pression Casing (CHP)" },
  { value: "gasLift", label: "Injection Gas Lift (GLIR)" },
  { value: "choke", label: "Duse (Choke)" },
  { value: "gammaRay", label: "Gamma Ray (GR)" },
  { value: "resistivity", label: "Résistivité (RT)" },
  { value: "density", label: "Densité (RHOB)" },
  { value: "neutron", label: "Neutron (NPHI)" },
  { value: "sonic", label: "Sonic (DT)" },
  { value: "caliper", label: "Diamètre Puits (CALI)" },
  { value: "sp", label: "Polarisation Spontanée (SP)" },
  { value: "photoelectric", label: "Facteur Photoélectrique (PE)" },
  { value: "porosity", label: "Porosité Densité/Sonique (PHID)" },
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
  batchStatusMessage,
  basisReport,
  onFilesSelected,
  onMergeRunFile,
  onResampleBasis,
  onLoadHawkDemo,
  onUpdateColumn,
  onAutoMapWithAi,
  isAiMapping,
  aiMappingError,
  onContinueToQc,
}: ImportMappingViewProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [showAliasDict, setShowAliasDict] = useState(false);
  const [customStepInput, setCustomStepInput] = useState("");
  const aliasGroups = getAliasDictionaryGroups();
  const totalAliasesCount = aliasGroups.reduce((acc, g) => acc + g.totalAliases, 0);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) onFilesSelected(files);
  };

  return (
    <div className="space-y-8">
      {/* Drag & Drop Excel / CSV / LAS Multi-Well Import Zone */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`lg:col-span-7 bg-white border-2 border-dashed rounded-xl p-6 sm:p-8 flex flex-col justify-between transition-colors ${
            isDragging ? "border-blue-600 bg-blue-50/40" : "border-slate-300 hover:border-slate-400"
          }`}
        >
          <div className="space-y-3">
            <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-slate-100 text-slate-700">
              <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Importer vos fichiers SPE / LAS (.xlsx, .csv, .las)
            </h1>
            <p className="text-sm text-slate-600 max-w-xl leading-relaxed">
              Déposez un fichier ou un lot multi-puits (Excel multi-onglets, CSV ou logs Wireline LAS 2.0). WellQC extrait l'en-tête puits (<span className="font-mono text-xs text-slate-800">~W / Well Header</span>), résout les alias mnémoniques vendeurs et archive chaque puits dans la Matrice Multi-Puits.
            </p>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap">
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>
                {isParsing ? "Import & audit en cours..." : "Sélectionner un ou plusieurs fichiers"}
              </span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv,.las"
                multiple
                className="sr-only"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  if (files.length > 0) onFilesSelected(files);
                  e.target.value = "";
                }}
              />
            </label>

            <label className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap">
              <Layers className="w-4 h-4" aria-hidden="true" />
              <span>Fusionner un run (.las / .xlsx)</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv,.las"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onMergeRunFile(file);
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

          {batchStatusMessage && !parseError && (
            <div className="mt-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{batchStatusMessage}</span>
            </div>
          )}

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
              <span className="text-xs font-mono text-slate-500 truncate max-w-[210px]">
                {(info.fileFormat ?? "xlsx").toUpperCase()} · {info.fileName}
              </span>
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
                <span className="text-slate-500 block">Index / Sentinelle</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {info.indexType === "depth" ? "Profondeur" : "Temps"} ·{" "}
                  {info.nullSentinel !== null && info.nullSentinel !== undefined ? info.nullSentinel : "-999.25"} · {rows.length} lig.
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

      {/* Index Basis Audit & Uniform Resampling Bar */}
      <section className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-900">
              Audit d'index ({info.indexType === "depth" ? "Profondeur" : "Temps"})
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className={`font-medium ${basisReport.needsNormalization ? "text-amber-700" : "text-emerald-700"}`}>
              {basisReport.needsNormalization ? "▲ Pas irrégulier / normalisation recommandée" : "● Base uniforme conforme"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-600">
            <span>
              Plage : {basisReport.minIndex} → {basisReport.maxIndex}
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span>Pas médian : {basisReport.medianStep || "—"}</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className={basisReport.isDescending ? "text-amber-700 font-semibold" : ""}>
              Sens : {basisReport.isDescending ? "Inversé (desc.)" : "Croissant"}
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className={basisReport.duplicateCount > 0 ? "text-rose-700 font-semibold" : ""}>
              Doublons : {basisReport.duplicateCount}
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className={basisReport.irregularStepCount > 0 ? "text-amber-700 font-semibold" : ""}>
              Sauts de pas : {basisReport.irregularStepCount}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <span>Pas cible :</span>
            <input
              type="number"
              step="any"
              min="0.0001"
              value={customStepInput}
              onChange={(e) => setCustomStepInput(e.target.value)}
              placeholder={basisReport.medianStep ? String(basisReport.medianStep) : "Auto"}
              className="w-20 px-2 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              const parsed = Number(customStepInput);
              onResampleBasis(
                customStepInput.trim() !== "" && Number.isFinite(parsed) && parsed > 0
                  ? parsed
                  : undefined
              );
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Normaliser / Rééchantillonner</span>
          </button>
        </div>
      </section>

      {/* Column Mapping Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/70">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Mapping des courbes &amp; Alias canoniques ({columns.length} courbes)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Vérifiez l'alias standard et le rôle physique attribué à chaque colonne avant d'exécuter l'imputation.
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
                <th className="py-2.5 px-4 font-medium">Courbe source</th>
                <th className="py-2.5 px-4 font-medium">Alias std</th>
                <th className="py-2.5 px-4 font-medium">Libellé affiché</th>
                <th className="py-2.5 px-4 font-medium">Rôle physique</th>
                <th className="py-2.5 px-4 font-medium">Unité</th>
                <th className="py-2.5 px-4 font-medium text-right">Aperçu (3 valeurs)</th>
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
                    <td className="px-4 py-2 font-mono text-slate-600 whitespace-nowrap">
                      {col.standardMnemonic || "—"}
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

        {/* Collapsible SPE & Wireline Alias Dictionary Reference */}
        <div className="border-t border-slate-200 bg-slate-50/50">
          <button
            type="button"
            onClick={() => setShowAliasDict((v) => !v)}
            className="w-full px-6 py-3 flex items-center justify-between text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <BookOpen className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>
                Dictionnaire d'alias SPE &amp; Crain Spec2000 reconnu automatiquement ({aliasGroups.length} standards · {totalAliasesCount} mnémoniques)
              </span>
            </span>
            {showAliasDict ? (
              <ChevronUp className="w-4 h-4 text-slate-500" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500" aria-hidden="true" />
            )}
          </button>

          {showAliasDict && (
            <div className="px-6 pb-5 pt-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {aliasGroups.map((g) => (
                <div
                  key={g.standardMnemonic}
                  className="bg-white border border-slate-200 rounded-lg p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-slate-900">{g.standardMnemonic}</span>
                    <span className="font-mono text-[11px] text-slate-500">{g.defaultUnit || "—"}</span>
                  </div>
                  <p className="text-slate-700 font-medium">{g.labelFr}</p>
                  <p className="font-mono text-[11px] text-slate-500 leading-relaxed">
                    {g.aliases.join(" · ")}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
