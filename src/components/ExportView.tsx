import { Download, FileCode2, FileText, Save, TableProperties } from "lucide-react";
import type {
  AiQcReport,
  AnomalyRecord,
  ColumnConfig,
  CurveSummary,
  DataPointRow,
  ParsedWorkbookInfo,
  WellHeaderMetadata,
} from "../types/well";
import { exportCleanedWorkbook } from "../lib/excelParser";
import { exportCleanedLas } from "../lib/lasParser";
import { downloadQcPdfReport } from "../lib/pdfReport";

interface ExportViewProps {
  info: ParsedWorkbookInfo;
  wellHeader: WellHeaderMetadata;
  columns: ColumnConfig[];
  rows: DataPointRow[];
  anomalies: AnomalyRecord[];
  summaries: CurveSummary[];
  aiReport: AiQcReport | null;
  username: string;
  onSaveToHistory: () => Promise<void>;
  savingHistory: boolean;
}

export function ExportView({
  info,
  wellHeader,
  columns,
  rows,
  anomalies,
  summaries,
  aiReport,
  username,
  onSaveToHistory,
  savingHistory,
}: ExportViewProps) {
  const totalImputed = summaries.reduce((acc, s) => acc + s.imputedCount, 0);
  const remainingUnfixed = anomalies.filter((a) => a.cleanedValue === null).length;

  const handleDownloadPdf = () => {
    downloadQcPdfReport(info, wellHeader, summaries, anomalies, aiReport, username);
  };

  return (
    <div className="space-y-8">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-6">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900">
            Exportation des données nettoyées &amp; Rapport PDF
          </h2>
          <p className="text-sm text-slate-600">
            Exportez le classeur multi-onglets (<span className="font-mono text-xs text-slate-800">Well_Header</span>, <span className="font-mono text-xs text-slate-800">Cleaned_Data</span>, <span className="font-mono text-xs text-slate-800">QC_Summary</span>, <span className="font-mono text-xs text-slate-800">QC_Audit_Log</span>) ou générez un rapport PDF complet.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => exportCleanedWorkbook(info, wellHeader, columns, rows, anomalies, summaries, "xlsx")}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Télécharger Excel (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-4 h-4" aria-hidden="true" />
            <span>Imprimer / Télécharger PDF</span>
          </button>

          <button
            type="button"
            onClick={() => exportCleanedWorkbook(info, wellHeader, columns, rows, anomalies, summaries, "csv")}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <TableProperties className="w-4 h-4" aria-hidden="true" />
            <span>Exporter CSV</span>
          </button>

          <button
            type="button"
            onClick={() => exportCleanedLas(info, wellHeader, columns, rows)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileCode2 className="w-4 h-4" aria-hidden="true" />
            <span>Exporter LAS (.las)</span>
          </button>

          <button
            type="button"
            onClick={onSaveToHistory}
            disabled={savingHistory}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>{savingHistory ? "Sauvegarde..." : "Archiver dans mon compte"}</span>
          </button>
        </div>
      </div>

      {/* Audit Readiness Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <span className="text-xs font-medium text-slate-500">Points reconstruits (imputés)</span>
          <p className="text-2xl font-mono font-bold tabular-nums text-slate-900 mt-1">{totalImputed}</p>
          <p className="text-xs text-slate-500 mt-1">
            Traçabilité conservée dans l'onglet <span className="font-mono">QC_Audit_Log</span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <span className="text-xs font-medium text-slate-500">Anomalies totales détectées</span>
          <p className="text-2xl font-mono font-bold tabular-nums text-slate-900 mt-1">{anomalies.length}</p>
          <p className="text-xs text-slate-500 mt-1">
            {remainingUnfixed} valeurs encore nulles (imputation désactivée ou hors portée)
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <span className="text-xs font-medium text-slate-500">Synthèse IA attachée</span>
          <p className="text-2xl font-mono font-bold tabular-nums text-slate-900 mt-1">
            {aiReport ? `● ${aiReport.reliabilityLabel}` : "Non générée"}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {aiReport ? `${aiReport.keyFindings.length} constats physiques documentés` : "Lancez le diagnostic IA dans l'onglet QC"}
          </p>
        </div>
      </div>

      {/* Curve-by-curve QC Summary Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <h3 className="text-sm font-semibold text-slate-900">Bilan statistique par courbe</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4 font-medium">Courbe</th>
                <th className="py-2.5 px-4 font-medium text-right">Score QC</th>
                <th className="py-2.5 px-4 font-medium text-right">Complétude</th>
                <th className="py-2.5 px-4 font-medium text-right">Manquants / Sentinelles</th>
                <th className="py-2.5 px-4 font-medium text-right">Pics / Dérives / Bornes</th>
                <th className="py-2.5 px-4 font-medium text-right">Imputés</th>
                <th className="py-2.5 px-4 font-medium">Méthode appliquée</th>
                <th className="py-2.5 px-4 font-medium text-right">R² OLS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
              {summaries.map((s) => {
                const scoreGlyph =
                  s.qualityScorePct >= 85
                    ? { sym: "●", cls: "text-emerald-700" }
                    : s.qualityScorePct >= 60
                    ? { sym: "▲", cls: "text-amber-700" }
                    : { sym: "✖", cls: "text-rose-700" };
                return (
                  <tr key={s.columnId} className="h-[40px] hover:bg-slate-50/70">
                    <td className="px-4 py-2 font-sans font-medium text-slate-900">{s.name}</td>
                    <td className={`px-4 py-2 text-right font-semibold ${scoreGlyph.cls}`}>
                      {scoreGlyph.sym} {s.qualityScorePct.toFixed(0)}%
                    </td>
                    <td className="px-4 py-2 text-right">{s.completenessPct.toFixed(1)}%</td>
                    <td className="px-4 py-2 text-right text-rose-700">
                      {s.missingCount + s.sentinelCount + s.negativeCount}
                    </td>
                    <td className="px-4 py-2 text-right text-amber-700">
                      {s.spikeCount + s.flatlineCount + s.monotonicCount + s.outOfBoundsCount}
                    </td>
                    <td className="px-4 py-2 text-right font-semibold text-blue-700">{s.imputedCount}</td>
                    <td className="px-4 py-2 font-sans text-slate-700">{s.appliedMethod}</td>
                    <td className="px-4 py-2 text-right text-slate-600">
                      {s.rSquared !== null && s.rSquared !== undefined ? s.rSquared.toFixed(3) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
