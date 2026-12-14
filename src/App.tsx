import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { LogOut, Save, SlidersHorizontal, Wand2 } from "lucide-react";
import { LoginPage, type AuthSession } from "./components/LoginPage";
import { TopBar, type WorkspaceTab } from "./components/TopBar";
import { MultiTrackChart } from "./components/MultiTrackChart";
import { AiCopilotPanel, type CopilotChatMessage } from "./components/AiCopilotPanel";
import { ImportMappingView } from "./components/ImportMappingView";
import { DataAuditTable } from "./components/DataAuditTable";
import { ExportView } from "./components/ExportView";
import { HistoryView, type HistoryItemSummary } from "./components/HistoryView";
import { auth, getDisplayUsername, logOut } from "./lib/firebase";
import { fetchWithFirebaseAuth, parseApiJsonResponse } from "./lib/apiHelpers";
import {
  deleteWellFromFirestore,
  downloadWellFileFromFirestore,
  ensureUserProfile,
  listWellHistory,
  loadWellSnapshotFromFirestore,
  saveWellToFirestore,
} from "./lib/firestoreHistory";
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
  parseWellFile,
  stripExt,
} from "./lib/excelParser";
import { runQcAndImputation } from "./lib/qcEngine";
import {
  analyzeIndexBasis,
  mergeIncomingWellIntoCurrent,
  resampleRowsToUniformBasis,
} from "./lib/basisTools";
import type {
  AiQcReport,
  ColumnConfig,
  ConfigChangeEvent,
  CurveRole,
  DataPointRow,
  ImputationMethod,
  ParsedWorkbookInfo,
  WellHeaderMetadata,
  WellMatrixMeta,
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

interface WellSnapshotPayload {
  info?: ParsedWorkbookInfo;
  wellHeader?: WellHeaderMetadata;
  configEvents?: ConfigChangeEvent[];
  columns?: ColumnConfig[];
  rawRows?: DataPointRow[];
  imputationMethods?: Record<string, ImputationMethod>;
  despikeThreshold?: number;
  manualOverrides?: Record<string, number | null>;
  aiReport?: AiQcReport | null;
  chatHistory?: CopilotChatMessage[];
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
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
  const [batchStatusMessage, setBatchStatusMessage] = useState<string | null>(null);
  const [isAiMapping, setIsAiMapping] = useState(false);
  const [aiMappingError, setAiMappingError] = useState<string | null>(null);
  const [aiReport, setAiReport] = useState<AiQcReport | null>(null);
  const [chatHistory, setChatHistory] = useState<CopilotChatMessage[]>([]);

  // Per-account history state
  const [historyItems, setHistoryItems] = useState<HistoryItemSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [savingHistory, setSavingHistory] = useState(false);
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);
  const [historyBanner, setHistoryBanner] = useState<string | null>(null);

  const basisReport = useMemo(() => analyzeIndexBasis(rawRows), [rawRows]);

  // Deterministic QC + imputation calculation
  const qcResult = useMemo(() => {
    const computed = runQcAndImputation(
      rawRows,
      columns,
      wellHeader,
      imputationMethods,
      despikeThreshold,
      info.nullSentinel
    );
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
  }, [rawRows, columns, wellHeader, imputationMethods, despikeThreshold, manualOverrides, info.nullSentinel]);

  const fetchHistory = useCallback(async (uid: string) => {
    setHistoryLoading(true);
    try {
      const items = await listWellHistory(uid);
      setHistoryItems(items);
    } catch (err) {
      setHistoryBanner(
        err instanceof Error
          ? `Erreur de chargement de l'historique : ${err.message}`
          : "Impossible de charger l'historique."
      );
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setAuthSession(null);
        setHistoryItems([]);
        setActiveHistoryId(null);
        setAuthReady(true);
        return;
      }

      if (!fbUser.emailVerified) {
        setAuthError("Votre adresse e-mail Google doit être vérifiée pour accéder à votre espace.");
        setAuthSession(null);
        setAuthReady(true);
        return;
      }

      try {
        setAuthError(null);
        await ensureUserProfile(fbUser);
        setAuthSession({
          uid: fbUser.uid,
          username: getDisplayUsername(fbUser),
          email: fbUser.email ?? "",
        });
      } catch (err) {
        setAuthError(
          err instanceof Error
            ? err.message
            : "Impossible d'initialiser votre profil sécurisé."
        );
        setAuthSession(null);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (authSession) {
      void fetchHistory(authSession.uid);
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
      overrideHistoryId?: string | null;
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
          despikeThreshold,
          targetInfo.nullSentinel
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

        const fileFormat: "xlsx" | "csv" | "las" =
          targetInfo.fileFormat ??
          (targetInfo.fileName.toLowerCase().endsWith(".las")
            ? "las"
            : targetInfo.fileName.toLowerCase().endsWith(".csv")
            ? "csv"
            : "xlsx");

        const matrixMeta: WellMatrixMeta = {
          fileFormat,
          indexType: targetInfo.indexType,
          formation: targetHeader.formation || undefined,
          curves: computed.summaries.map((s) => ({
            name: s.name,
            standardMnemonic: s.standardMnemonic ?? s.name.toUpperCase(),
            role: s.role,
            unit: s.unit,
            completenessPct: s.completenessPct,
            qualityScorePct: s.qualityScorePct,
            defects:
              s.missingCount +
              s.sentinelCount +
              s.negativeCount +
              s.flatlineCount +
              s.monotonicCount +
              s.spikeCount +
              s.outOfBoundsCount,
            imputedCount: s.imputedCount,
          })),
        };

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

        const savedId = await saveWellToFirestore({
          uid: authSession.uid,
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
          matrixMeta,
        });

        setActiveHistoryId(savedId);
        await fetchHistory(authSession.uid);
        setHistoryBanner(`Archivé dans votre compte cloud : ${targetInfo.fileName}`);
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

  const handleFilesSelected = async (files: File[]) => {
    if (files.length === 0) return;
    setIsParsing(true);
    setParseError(null);
    setBatchStatusMessage(null);
    setAiReport(null);
    setChatHistory([]);
    setAiMappingError(null);
    setManualOverrides({});
    setHistoryBanner(null);

    let successCount = 0;
    const failedNames: string[] = [];
    let lastParsedFileName = "";

    try {
      for (const file of files) {
        try {
          const [parsed, b64] = await Promise.all([parseWellFile(file), fileToBase64(file)]);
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

          successCount++;
          lastParsedFileName = parsed.info.fileName;
        } catch (fileErr) {
          const msg =
            fileErr instanceof Error ? fileErr.message : "Erreur de lecture.";
          failedNames.push(`${file.name} (${msg})`);
        }
      }

      if (successCount > 0) {
        if (files.length > 1) {
          const msg = `${successCount}/${files.length} fichiers importés, audités et archivés dans la Matrice Multi-Puits (puits ouvert : ${lastParsedFileName}).`;
          setBatchStatusMessage(msg);
          setHistoryBanner(msg);
          if (activeTab !== "history") {
            setActiveTab("history");
          }
        } else {
          setActiveTab("qc");
        }
      }

      if (failedNames.length > 0) {
        setParseError(
          `Impossible de traiter : ${failedNames.join(" · ")}`
        );
        if (successCount === 0) {
          setActiveTab("import");
        }
      }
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

  const handleResampleBasis = (targetStep?: number) => {
    const { rows: normalizedRows, appliedStep } = resampleRowsToUniformBasis(
      rawRows,
      columns,
      info,
      targetStep
    );
    setRawRows(normalizedRows);
    setManualOverrides({});
    setRawFilePayload(null);
    const msg = `Index normalisé en ordre croissant au pas uniforme ${appliedStep} (${normalizedRows.length} pas).`;
    setBatchStatusMessage(msg);
    setHistoryBanner(msg);
  };

  const handleMergeRunFile = async (file: File) => {
    setIsParsing(true);
    setParseError(null);
    setBatchStatusMessage(null);
    try {
      const incoming = await parseWellFile(file);
      const merged = mergeIncomingWellIntoCurrent(
        { info, wellHeader, configEvents, columns, rows: rawRows },
        incoming
      );
      const addedDefaultMethods = defaultImputationMap(merged.columns);
      setInfo(merged.info);
      setWellHeader(merged.wellHeader);
      setConfigEvents(merged.configEvents);
      setColumns(merged.columns);
      setRawRows(merged.rows);
      setRawFilePayload(null);
      setImputationMethods((prev) => ({ ...addedDefaultMethods, ...prev }));
      setSelectedTrackIds((prev) => {
        if (prev.length >= 4) return prev;
        const needed = 4 - prev.length;
        const extra = merged.columns
          .filter((c) => !prev.includes(c.id))
          .slice(0, needed)
          .map((c) => c.id);
        return [...prev, ...extra];
      });
      setManualOverrides({});
      setAiReport(null);
      const msg = `Run « ${file.name} » fusionné (+${merged.addedCount} courbes alignées au pas ${merged.appliedStep} · ${merged.rows.length} pas).`;
      setBatchStatusMessage(msg);
      setHistoryBanner(msg);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : "Erreur lors de la fusion du run.");
    } finally {
      setIsParsing(false);
    }
  };

  const handleLoadHistoryItem = async (id: string) => {
    if (!authSession) return;
    setHistoryBanner(null);
    try {
      const data = await loadWellSnapshotFromFirestore(authSession.uid, id);
      if (!data) return;
      const snap = data.snapshot as WellSnapshotPayload;
      if (!snap || !snap.info || !snap.wellHeader) return;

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
    } catch (err) {
      setHistoryBanner(
        err instanceof Error ? `Erreur d'ouverture : ${err.message}` : "Impossible d'ouvrir ce puits."
      );
    }
  };

  const handleDownloadHistoryFile = async (
    id: string,
    kind: "raw" | "cleaned",
    fileName: string
  ) => {
    if (!authSession) return;
    try {
      await downloadWellFileFromFirestore(authSession.uid, id, kind, fileName);
    } catch (err) {
      setHistoryBanner(
        err instanceof Error
          ? `Erreur de téléchargement : ${err.message}`
          : "Impossible de télécharger le fichier."
      );
    }
  };

  const handleDeleteHistoryItem = async (id: string) => {
    if (!authSession) return;
    try {
      await deleteWellFromFirestore(authSession.uid, id);
      if (activeHistoryId === id) setActiveHistoryId(null);
      await fetchHistory(authSession.uid);
    } catch (err) {
      setHistoryBanner(
        err instanceof Error ? `Erreur de suppression : ${err.message}` : "Suppression impossible."
      );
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

      const response = await fetchWithFirebaseAuth("/api/ai/map-columns", {
        headers,
        sampleRows,
      });
      const data = await parseApiJsonResponse<{
        mappings?: Array<{
          columnName: string;
          role: CurveRole;
          inferredUnit: string;
          labelFr: string;
        }>;
      }>(response, "Erreur lors du mapping IA.");

      const mappings = data.mappings ?? [];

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

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
        <div className="text-center space-y-2">
          <p className="text-xl font-bold tracking-tight text-slate-900">WellQC</p>
          <p className="text-xs text-slate-500">Chargement de votre session sécurisée...</p>
        </div>
      </div>
    );
  }

  if (!authSession) {
    return <LoginPage initialError={authError} />;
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
    (acc, s) => acc + s.flatlineCount + s.monotonicCount + s.spikeCount + s.outOfBoundsCount,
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
        accept=".xlsx,.xls,.csv,.las"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length > 0) handleFilesSelected(files);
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
            <span className="font-mono text-slate-800">{authSession.username}</span>
            <button
              type="button"
              onClick={() => void logOut()}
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
            batchStatusMessage={batchStatusMessage}
            basisReport={basisReport}
            onFilesSelected={handleFilesSelected}
            onMergeRunFile={handleMergeRunFile}
            onResampleBasis={handleResampleBasis}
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
                Glitches, Pics &amp; Bornes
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
              nullSentinel={info.nullSentinel}
            />

            <AiCopilotPanel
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
                        s.missingCount +
                        s.sentinelCount +
                        s.negativeCount +
                        s.flatlineCount +
                        s.monotonicCount +
                        s.spikeCount +
                        s.outOfBoundsCount;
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
              nullSentinel={info.nullSentinel}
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
            username={authSession.username}
            onSaveToHistory={() => saveSnapshotToHistory()}
            savingHistory={savingHistory}
          />
        )}

        {activeTab === "history" && (
          <HistoryView
            items={historyItems}
            loading={historyLoading}
            savingCurrent={savingHistory}
            isParsingBatch={isParsing}
            activeHistoryId={activeHistoryId}
            currentFileName={info.fileName}
            onSaveCurrentToHistory={() => saveSnapshotToHistory()}
            onBatchFilesSelected={handleFilesSelected}
            onLoadHistoryItem={handleLoadHistoryItem}
            onDownloadHistoryFile={handleDownloadHistoryFile}
            onDeleteHistoryItem={handleDeleteHistoryItem}
          />
        )}
      </main>
    </div>
  );
}
