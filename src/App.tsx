import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LogOut, Save, SlidersHorizontal, Wand2 } from "lucide-react";
import { LoginPage, type AuthSession } from "./components/LoginPage";
import { TopBar, type WorkspaceTab } from "./components/TopBar";
import { MultiTrackChart } from "./components/MultiTrackChart";
import { AiCopilotPanel, type CopilotChatMessage } from "./components/AiCopilotPanel";
import { ImportMappingView } from "./components/ImportMappingView";
import { DataAuditTable } from "./components/DataAuditTable";
import { ExportView } from "./components/ExportView";
import { HistoryView, type HistoryItemSummary } from "./components/HistoryView";
import {
  HAWK_COLUMNS,
  HAWK_CONFIG_EVENTS,
  HAWK_WELL_HEADER,
  HAWK_WORKBOOK_INFO,
  buildHawkSampleRows,
} from "./lib/sampleHawkData";
import {
  buildCleanedWorkbookBase64,
  buildRawWorkbookBase64FromState,
  fileToBase64,
  parseExcelOrCsvFile,
  stripExt,
} from "./lib/excelParser";
import { runQcAndImputation } from "./lib/qcEngine";
import type {
  AiQcReport,
  ColumnConfig,
  ConfigChangeEvent,
  CurveRole,
  DataPointRow,
  ImputationMethod,
  ParsedWorkbookInfo,
  WellHeaderMetadata,
} from "./types/well";

function defaultImputationMap(cols: ColumnConfig[]): Record<string, ImputationMethod> {
  const map: Record<string, ImputationMethod> = {};
  for (const col of cols) {
    if (col.role === "bhp") map[col.id] = "multivariate_regression";
    else if (col.role === "thp" || col.role === "casingPressure") map[col.id] = "pchip";
    else if (col.role === "oilRate" || col.role === "gasRate" || col.role === "waterRate") {
      map[col.id] = "median_despike";
    } else {
      map[col.id] = "pchip";
    }
  }
  return map;
}

export default function App() {
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>("qc");
  const [info, setInfo] = useState<ParsedWorkbookInfo>(HAWK_WORKBOOK_INFO);
  const [wellHeader, setWellHeader] = useState<WellHeaderMetadata>(HAWK_WELL_HEADER);
  const [configEvents, setConfigEvents] = useState<ConfigChangeEvent[]>(HAWK_CONFIG_EVENTS);
  const [columns, setColumns] = useState<ColumnConfig[]>(HAWK_COLUMNS);
  const [rawRows, setRawRows] = useState<DataPointRow[]>(() => buildHawkSampleRows());
  const [rawFilePayload, setRawFilePayload] = useState<{
    mime: string;
    b64: string;
  } | null>(null);

  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>(() =>
    HAWK_COLUMNS.slice(0, 4).map((c) => c.id)
  );
  const [imputationMethods, setImputationMethods] = useState<Record<string, ImputationMethod>>(() =>
    defaultImputationMap(HAWK_COLUMNS)
  );
  const [despikeThreshold, setDespikeThreshold] = useState<number>(4.2);
  const [manualOverrides, setManualOverrides] = useState<Record<string, number | null>>({});

  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isAiMapping, setIsAiMapping] = useState(false);
  const [aiMappingError, setAiMappingError] = useState<string | null>(null);
  const [aiReport, setAiReport] = useState<AiQcReport | null>(null);
  const [chatHistory, setChatHistory] = useState<CopilotChatMessage[]>([]);

  // Per-account history state
  const [historyItems, setHistoryItems] = useState<HistoryItemSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [savingHistory, setSavingHistory] = useState(false);
  const [activeHistoryId, setActiveHistoryId] = useState<number | null>(null);
  const [historyBanner, setHistoryBanner] = useState<string | null>(null);

  // Deterministic QC + imputation calculation
  const qcResult = useMemo(() => {
    const computed = runQcAndImputation(rawRows, columns, wellHeader, imputationMethods, despikeThreshold);
    const overrideKeys = Object.keys(manualOverrides);
    if (overrideKeys.length > 0) {
      for (const key of overrideKeys) {
        const sepIdx = key.indexOf("::");
        if (sepIdx === -1) continue;
        const rowIdx = Number(key.slice(0, sepIdx));
        const colId = key.slice(sepIdx + 2);
        const targetRow = computed.rows[rowIdx];
        if (targetRow) {
          targetRow.cleanedValues[colId] = manualOverrides[key];
          targetRow.imputedBy[colId] = "linear";
          if (!targetRow.flags[colId]?.includes("imputed")) {
            targetRow.flags[colId] = [...(targetRow.flags[colId] ?? []), "imputed"];
          }
        }
      }
    }
    return computed;
  }, [rawRows, columns, wellHeader, imputationMethods, despikeThreshold, manualOverrides]);

  const fetchHistory = useCallback(async (token: string) => {
    setHistoryLoading(true);
    try {
      const res = await fetch("/api/history", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      setHistoryItems(Array.isArray(data.items) ? data.items : []);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authSession) {
      fetchHistory(authSession.token);
    } else {
      setHistoryItems([]);
      setActiveHistoryId(null);
    }
  }, [authSession, fetchHistory]);

  const saveSnapshotToHistory = useCallback(
    async (opts?: {
      overrideInfo?: ParsedWorkbookInfo;
      overrideWellHeader?: WellHeaderMetadata;
      overrideConfigEvents?: ConfigChangeEvent[];
      overrideColumns?: ColumnConfig[];
      overrideRawRows?: DataPointRow[];
      overrideMethods?: Record<string, ImputationMethod>;
      overrideRawPayload?: { mime: string; b64: string } | null;
      overrideHistoryId?: number | null;
      overrideAiReport?: AiQcReport | null;
    }) => {
      if (!authSession) return;
      setSavingHistory(true);
      setHistoryBanner(null);

      try {
        const targetInfo = opts?.overrideInfo ?? info;
        const targetHeader = opts?.overrideWellHeader ?? wellHeader;
        const targetEvents = opts?.overrideConfigEvents ?? configEvents;
        const targetCols = opts?.overrideColumns ?? columns;
        const targetRawRows = opts?.overrideRawRows ?? rawRows;
        const targetMethods = opts?.overrideMethods ?? imputationMethods;
        const targetAi = opts?.overrideAiReport !== undefined ? opts.overrideAiReport : aiReport;
        const targetHistoryId = opts?.overrideHistoryId !== undefined ? opts.overrideHistoryId : activeHistoryId;

        const computed = runQcAndImputation(
          targetRawRows,
          targetCols,
          targetHeader,
          targetMethods,
          despikeThreshold
        );

        const totalCells = computed.summaries.reduce((acc, s) => acc + s.totalPoints, 0);
        const totalValid = computed.summaries.reduce((acc, s) => acc + s.validPoints, 0);
        const totalImputed = computed.summaries.reduce((acc, s) => acc + s.imputedCount, 0);
        const completenessPct =
          totalCells > 0 ? Math.min(100, ((totalValid + totalImputed) / totalCells) * 100) : 100;

        const rawPayload = opts?.overrideRawPayload ?? rawFilePayload;
        const rawDataB64 =
          rawPayload?.b64 ?? buildRawWorkbookBase64FromState(targetHeader, targetCols, targetRawRows);
        const rawMime =
          rawPayload?.mime ??
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

        const cleanedXlsxB64 = buildCleanedWorkbookBase64(
          targetHeader,
          targetCols,
          computed.rows,
          computed.anomalies,
          computed.summaries
        );

        const cleanedFileName = `${stripExt(targetInfo.fileName)}_WellQC_Cleaned.xlsx`;
        const wellLabel = `${targetHeader.field} #${targetHeader.wellNumber}`.trim();

        const snapshotJson = JSON.stringify({
          info: targetInfo,
          wellHeader: targetHeader,
          configEvents: targetEvents,
          columns: targetCols,
          rawRows: targetRawRows,
          imputationMethods: targetMethods,
          despikeThreshold,
          manualOverrides: opts ? {} : manualOverrides,
          aiReport: targetAi,
          chatHistory: opts ? [] : chatHistory,
        });

        const res = await fetch("/api/history", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${authSession.token}`,
          },
          body: JSON.stringify({
            historyId: targetHistoryId,
            wellLabel,
            rawFileName: targetInfo.fileName,
            rawMime,
            rawDataB64,
            cleanedFileName,
            cleanedXlsxB64,
            totalRows: targetRawRows.length,
            anomaliesCount: computed.anomalies.length,
            imputedCount: totalImputed,
            completenessPct,
            snapshotJson,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Erreur d'archivage.");
        }

        if (data.item?.id) {
          setActiveHistoryId(data.item.id);
        }
        await fetchHistory(authSession.token);
        setHistoryBanner(`Archivé dans votre historique : ${targetInfo.fileName}`);
      } catch (err) {
        setHistoryBanner(
          err instanceof Error ? `Erreur d'archivage : ${err.message}` : "Erreur d'archivage."
        );
      } finally {
        setSavingHistory(false);
      }
    },
    [
      authSession,
      info,
      wellHeader,
      configEvents,
      columns,
      rawRows,
      imputationMethods,
      despikeThreshold,
      manualOverrides,
      aiReport,
      activeHistoryId,
      rawFilePayload,
      fetchHistory,
      chatHistory,
    ]
  );

  const handleFileSelected = async (file: File) => {
    setIsParsing(true);
    setParseError(null);
    setAiReport(null);
    setChatHistory([]);
    setAiMappingError(null);
    setManualOverrides({});
    setHistoryBanner(null);

    try {
      const [parsed, b64] = await Promise.all([parseExcelOrCsvFile(file), fileToBase64(file)]);
      const nextMethods = defaultImputationMap(parsed.columns);
      const nextRawPayload = {
        mime: file.type || "application/octet-stream",
        b64,
      };

      setInfo(parsed.info);
      setWellHeader(parsed.wellHeader);
      setConfigEvents(parsed.configEvents);
      setColumns(parsed.columns);
      setRawRows(parsed.rows);
      setRawFilePayload(nextRawPayload);
      setSelectedTrackIds(parsed.columns.slice(0, 4).map((c) => c.id));
      setImputationMethods(nextMethods);
      setActiveHistoryId(null);
      setActiveTab("qc");

      // Automatically archive imported raw file + generated cleaned file in the user's account
      await saveSnapshotToHistory({
        overrideInfo: parsed.info,
        overrideWellHeader: parsed.wellHeader,
        overrideConfigEvents: parsed.configEvents,
        overrideColumns: parsed.columns,
        overrideRawRows: parsed.rows,
        overrideMethods: nextMethods,
        overrideRawPayload: nextRawPayload,
        overrideHistoryId: null,
        overrideAiReport: null,
      });
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : "Impossible de lire ce fichier Excel ou CSV."
      );
      setActiveTab("import");
    } finally {
      setIsParsing(false);
    }
  };

  const handleLoadHawkDemo = () => {
    setInfo(HAWK_WORKBOOK_INFO);
    setWellHeader(HAWK_WELL_HEADER);
    setConfigEvents(HAWK_CONFIG_EVENTS);
    setColumns(HAWK_COLUMNS);
    setRawRows(buildHawkSampleRows());
    setRawFilePayload(null);
    setSelectedTrackIds(HAWK_COLUMNS.slice(0, 4).map((c) => c.id));
    setImputationMethods(defaultImputationMap(HAWK_COLUMNS));
    setManualOverrides({});
    setAiReport(null);
    setChatHistory([]);
    setParseError(null);
    setActiveHistoryId(null);
    setHistoryBanner(null);
  };

  const handleLoadHistoryItem = async (id: number) => {
    if (!authSession) return;
    setHistoryBanner(null);
    const res = await fetch(`/api/history/${id}`, {
      headers: { Authorization: `Bearer ${authSession.token}` },
    });
    if (!res.ok) return;
    const data = await res.json();
    const snap = data.snapshot;
    if (!snap || !snap.info) return;

    setInfo(snap.info);
    setWellHeader(snap.wellHeader);
    setConfigEvents(snap.configEvents ?? []);
    setColumns(snap.columns ?? []);
    setRawRows(snap.rawRows ?? []);
    setImputationMethods(snap.imputationMethods ?? defaultImputationMap(snap.columns ?? []));
    setDespikeThreshold(typeof snap.despikeThreshold === "number" ? snap.despikeThreshold : 4.2);
    setManualOverrides(snap.manualOverrides ?? {});
    setAiReport(snap.aiReport ?? null);
    setChatHistory(Array.isArray(snap.chatHistory) ? snap.chatHistory : []);
    setSelectedTrackIds((snap.columns ?? []).slice(0, 4).map((c: ColumnConfig) => c.id));
    setRawFilePayload(
      data.rawDataB64
        ? { mime: data.rawMime || "application/octet-stream", b64: data.rawDataB64 }
        : null
    );
    setActiveHistoryId(id);
    setActiveTab("qc");
  };

  const handleDownloadHistoryFile = async (
    id: number,
    kind: "raw" | "cleaned",
    fileName: string
  ) => {
    if (!authSession) return;
    const res = await fetch(`/api/history/${id}/download/${kind}`, {
      headers: { Authorization: `Bearer ${authSession.token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDeleteHistoryItem = async (id: number) => {
    if (!authSession) return;
    const res = await fetch(`/api/history/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${authSession.token}` },
    });
    if (res.ok) {
      if (activeHistoryId === id) setActiveHistoryId(null);
      await fetchHistory(authSession.token);
    }
  };

  const handleToggleTrack = (colId: string) => {
    setSelectedTrackIds((prev) => {
      if (prev.includes(colId)) {
        return prev.filter((id) => id !== colId);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), colId];
      }
      return [...prev, colId];
    });
  };

  const handleUpdateColumn = (colId: string, patch: Partial<ColumnConfig>) => {
    setColumns((prev) => prev.map((c) => (c.id === colId ? { ...c, ...patch } : c)));
  };

  const handleAutoMapWithAi = async () => {
    if (!authSession) return;
    setIsAiMapping(true);
    setAiMappingError(null);
    try {
      const headers = columns.map((c) => c.name);
      const sampleRows = rawRows.slice(0, 4).map((r) => {
        const obj: Record<string, number | null> = {};
        columns.forEach((c) => {
          obj[c.name] = r.rawValues[c.id];
        });
        return obj;
      });

      const response = await fetch("/api/ai/map-columns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify({ headers, sampleRows }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Erreur lors du mapping IA.");
      }

      const mappings = (data.mappings ?? []) as Array<{
        columnName: string;
        role: CurveRole;
        inferredUnit: string;
        labelFr: string;
      }>;

      setColumns((prev) =>
        prev.map((col) => {
          const match = mappings.find(
            (m) => m.columnName.toLowerCase() === col.name.toLowerCase()
          );
          if (!match) return col;
          return {
            ...col,
            role: match.role === "index" || match.role === "mode" ? "other" : match.role,
            unit: match.inferredUnit || col.unit,
            label: match.labelFr || col.label,
          };
        })
      );
    } catch (err) {
      setAiMappingError(err instanceof Error ? err.message : "Erreur de mapping IA.");
    } finally {
      setIsAiMapping(false);
    }
  };

  const handleApplyAiRecommendations = (
    plan: Array<{ curveName: string; recommendedMethod: ImputationMethod }>
  ) => {
    setImputationMethods((prev) => {
      const next = { ...prev };
      for (const rec of plan) {
        const matchedCol = columns.find(
          (c) =>
            c.name.toLowerCase() === rec.curveName.toLowerCase() ||
            c.label.toLowerCase() === rec.curveName.toLowerCase()
        );
        if (matchedCol) {
          next[matchedCol.id] = rec.recommendedMethod;
        }
      }
      return next;
    });
  };

  const handleManualOverride = (rowIndex: number, columnId: string, newValue: number | null) => {
    setManualOverrides((prev) => ({
      ...prev,
      [`${rowIndex}::${columnId}`]: newValue,
    }));
  };

  if (!authSession) {
    return <LoginPage onAuthenticated={(session) => setAuthSession(session)} />;
  }

  // Global KPI stats
  const totalCells = qcResult.summaries.reduce((acc, s) => acc + s.totalPoints, 0);
  const totalValidRaw = qcResult.summaries.reduce((acc, s) => acc + s.validPoints, 0);
  const totalImputed = qcResult.summaries.reduce((acc, s) => acc + s.imputedCount, 0);
  const criticalDefects = qcResult.summaries.reduce(
    (acc, s) => acc + s.missingCount + s.sentinelCount + s.negativeCount,
    0
  );
  const sensorGlitches = qcResult.summaries.reduce(
    (acc, s) => acc + s.flatlineCount + s.spikeCount,
    0
  );
  const shutInRowsCount = qcResult.rows.filter((r) => r.isShutInRow).length;
  const belowPbCount = qcResult.summaries.reduce((acc, s) => acc + s.belowPbCount, 0);

  const rawCompleteness = totalCells > 0 ? (totalValidRaw / totalCells) * 100 : 100;
  const cleanedCompleteness =
    totalCells > 0 ? Math.min(100, ((totalValidRaw + totalImputed) / totalCells) * 100) : 100;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFileSelected(file);
          e.target.value = "";
        }}
      />

      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onTriggerUpload={() => fileInputRef.current?.click()}
      />

      {/* Quiet Unboxed Context Ribbon */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-6 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-2 font-mono">
            <span className="font-semibold text-slate-900">
              {wellHeader.field} #{wellHeader.wellNumber}
            </span>
            {wellHeader.formation && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {wellHeader.formation}
                  {wellHeader.state ? ` (${wellHeader.state})` : ""}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{qcResult.rows.length} pas</span>
            {wellHeader.bubblePointPsi !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Pb = {wellHeader.bubblePointPsi} psi</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-[220px] text-slate-500">{info.fileName}</span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            {historyBanner && (
              <span className="text-emerald-700 font-medium">{historyBanner}</span>
            )}
            <button
              type="button"
              onClick={() => saveSnapshotToHistory()}
              disabled={savingHistory}
              title="Enregistre vos réglages d'imputation actuels et regénère le fichier nettoyé dans l'historique"
              className="inline-flex items-center gap-1 text-blue-700 font-medium hover:underline cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{savingHistory ? "Enregistrement..." : activeHistoryId ? "Enregistrer corrections" : "Sauvegarder"}</span>
            </button>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-800">{authSession.user.username}</span>
            <button
              type="button"
              onClick={() => setAuthSession(null)}
              className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-700 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Déconnexion</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-8 space-y-8">
        {activeTab === "import" && (
          <ImportMappingView
            info={info}
            wellHeader={wellHeader}
            configEvents={configEvents}
            columns={columns}
            rows={qcResult.rows}
            isParsing={isParsing}
            parseError={parseError}
            onFileSelected={handleFileSelected}
            onLoadHawkDemo={handleLoadHawkDemo}
            onUpdateColumn={handleUpdateColumn}
            onAutoMapWithAi={handleAutoMapWithAi}
            isAiMapping={isAiMapping}
            aiMappingError={aiMappingError}
            onContinueToQc={() => setActiveTab("qc")}
          />
        )}

        {(activeTab === "qc" || activeTab === "imputation") && (
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs font-medium text-slate-500">Complétude des courbes</span>
              <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                <span className="text-2xl font-bold text-slate-900">
                  {cleanedCompleteness.toFixed(1)}%
                </span>
                <span className="text-xs text-emerald-700">
                  (brut {rawCompleteness.toFixed(1)}%)
                </span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs font-medium text-slate-500">
                Trous, Sentinelles &amp; Négatifs
              </span>
              <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                <span className="text-2xl font-bold text-slate-900">{criticalDefects}</span>
                <span className="text-xs text-rose-700">
                  {criticalDefects > 0 ? "✖ À reconstruire" : "● Aucun"}
                </span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs font-medium text-slate-500">
                Capteurs figés &amp; Pics (Hampel)
              </span>
              <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                <span className="text-2xl font-bold text-slate-900">{sensorGlitches}</span>
                <span className="text-xs text-amber-700">{totalImputed} pts imputés</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs font-medium text-slate-500">
                Shut-ins &amp; Régime sous Pb
              </span>
              <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                <span className="text-2xl font-bold text-slate-900">{shutInRowsCount} j</span>
                <span className="text-xs text-slate-600">
                  {belowPbCount > 0 ? `▲ ${belowPbCount} pts < Pb` : "Au-dessus de Pb"}
                </span>
              </div>
            </div>
          </section>
        )}

        {activeTab === "qc" && (
          <div className="space-y-8">
            <MultiTrackChart
              rows={qcResult.rows}
              columns={columns}
              selectedColumnIds={selectedTrackIds}
              onToggleColumn={handleToggleTrack}
              wellHeader={wellHeader}
              configEvents={configEvents}
            />

            <AiCopilotPanel
              authToken={authSession.token}
              info={info}
              wellHeader={wellHeader}
              summaries={qcResult.summaries}
              anomalies={qcResult.anomalies}
              configEvents={configEvents}
              aiReport={aiReport}
              chatHistory={chatHistory}
              onChatHistoryChange={setChatHistory}
              onReportGenerated={setAiReport}
              onApplyAiRecommendations={handleApplyAiRecommendations}
            />
          </div>
        )}

        {activeTab === "imputation" && (
          <div className="space-y-8">
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/70">
                <div className="flex items-center gap-2.5">
                  <SlidersHorizontal className="w-4 h-4 text-slate-600" aria-hidden="true" />
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Paramètres d'imputation mathématique &amp; Despike
                    </h2>
                    <p className="text-xs text-slate-500">
                      Chaque correction préserve les périodes de Shut-in réelles et journalise l'écart dans l'audit.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <span>Seuil pics (MAD) :</span>
                    <input
                      type="range"
                      min={2.5}
                      max={6.5}
                      step={0.1}
                      value={despikeThreshold}
                      onChange={(e) => setDespikeThreshold(Number(e.target.value))}
                      className="w-24 accent-blue-700 cursor-pointer"
                    />
                    <span className="font-mono font-semibold tabular-nums w-9">
                      {despikeThreshold.toFixed(1)}σ
                    </span>
                  </label>

                  <button
                    type="button"
                    onClick={() => setImputationMethods(defaultImputationMap(columns))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Auto-régler (OLS + PCHIP)</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Courbe</th>
                      <th className="py-2.5 px-4 font-medium text-right">Défauts détectés</th>
                      <th className="py-2.5 px-4 font-medium">Méthode d'imputation</th>
                      <th className="py-2.5 px-4 font-medium text-right">Points reconstruits</th>
                      <th className="py-2.5 px-4 font-medium text-right">Score R² (OLS)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {qcResult.summaries.map((s) => {
                      const totalDefects =
                        s.missingCount + s.sentinelCount + s.negativeCount + s.flatlineCount + s.spikeCount;
                      const col = columns.find((c) => c.id === s.columnId);
                      return (
                        <tr key={s.columnId} className="h-[42px] hover:bg-slate-50/70">
                          <td className="px-4 py-2 font-medium text-slate-900 whitespace-nowrap">
                            <span
                              className="inline-block w-2 h-2 rounded-xs mr-2"
                              style={{ backgroundColor: col?.color ?? "#64748B" }}
                              aria-hidden="true"
                            />
                            {s.name}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700">
                            {totalDefects}
                          </td>
                          <td className="px-4 py-2">
                            <select
                              value={imputationMethods[s.columnId] ?? "none"}
                              onChange={(e) =>
                                setImputationMethods((prev) => ({
                                  ...prev,
                                  [s.columnId]: e.target.value as ImputationMethod,
                                }))
                              }
                              className="px-2.5 py-1 text-xs bg-white border border-slate-300 rounded text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-600"
                            >
                              <option value="none">Aucune (garder brut)</option>
                              <option value="linear">Interpolation linéaire</option>
                              <option value="pchip">Cubique monotone (PCHIP)</option>
                              <option value="multivariate_regression">
                                Régression multivariée (OLS)
                              </option>
                              <option value="median_despike">Filtre médian (Despike)</option>
                            </select>
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold text-amber-700">
                            {s.imputedCount}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-600">
                            {s.rSquared !== null && s.rSquared !== undefined
                              ? s.rSquared.toFixed(3)
                              : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <MultiTrackChart
              rows={qcResult.rows}
              columns={columns}
              selectedColumnIds={selectedTrackIds}
              onToggleColumn={handleToggleTrack}
              wellHeader={wellHeader}
              configEvents={configEvents}
            />

            <DataAuditTable
              rows={qcResult.rows}
              columns={columns}
              onManualOverride={handleManualOverride}
            />
          </div>
        )}

        {activeTab === "export" && (
          <ExportView
            info={info}
            wellHeader={wellHeader}
            columns={columns}
            rows={qcResult.rows}
            anomalies={qcResult.anomalies}
            summaries={qcResult.summaries}
            aiReport={aiReport}
            username={authSession.user.username}
            onSaveToHistory={() => saveSnapshotToHistory()}
            savingHistory={savingHistory}
          />
        )}

        {activeTab === "history" && (
          <HistoryView
            items={historyItems}
            loading={historyLoading}
            savingCurrent={savingHistory}
            activeHistoryId={activeHistoryId}
            currentFileName={info.fileName}
            onSaveCurrentToHistory={() => saveSnapshotToHistory()}
            onLoadHistoryItem={handleLoadHistoryItem}
            onDownloadHistoryFile={handleDownloadHistoryFile}
            onDeleteHistoryItem={handleDeleteHistoryItem}
          />
        )}
      </main>
    </div>
  );
}
