import React, { useEffect, useRef, useState } from "react";
import { Bot, Send, Sparkles, CheckCircle2, AlertTriangle } from "lucide-react";
import type {
  AiQcReport,
  AnomalyRecord,
  ConfigChangeEvent,
  CurveSummary,
  ImputationMethod,
  ParsedWorkbookInfo,
  WellHeaderMetadata,
} from "../types/well";

export interface CopilotChatMessage {
  role: "user" | "ai";
  text: string;
}

interface AiCopilotPanelProps {
  authToken: string;
  info: ParsedWorkbookInfo;
  wellHeader: WellHeaderMetadata;
  summaries: CurveSummary[];
  anomalies: AnomalyRecord[];
  configEvents: ConfigChangeEvent[];
  aiReport: AiQcReport | null;
  chatHistory: CopilotChatMessage[];
  onChatHistoryChange: React.Dispatch<React.SetStateAction<CopilotChatMessage[]>>;
  onReportGenerated: (report: AiQcReport) => void;
  onApplyAiRecommendations: (plan: Array<{ curveName: string; recommendedMethod: ImputationMethod }>) => void;
}

const METHOD_LABELS: Record<string, string> = {
  linear: "Interpolation linéaire",
  pchip: "Cubique PCHIP",
  multivariate_regression: "Régression multivariée (OLS)",
  median_despike: "Filtre médian (Despike)",
  none: "Aucune",
};

export function AiCopilotPanel({
  authToken,
  info,
  wellHeader,
  summaries,
  anomalies,
  configEvents,
  aiReport,
  chatHistory,
  onChatHistoryChange,
  onReportGenerated,
  onApplyAiRecommendations,
}: AiCopilotPanelProps) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appliedPlan, setAppliedPlan] = useState(false);

  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (chatHistory.length > 0 || asking) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [chatHistory, asking]);

  const runAiDiagnosis = async () => {
    setLoading(true);
    setErrorMsg(null);
    setAppliedPlan(false);
    try {
      const { rawPairs: _omitRawPairs, ...compactHeader } = wellHeader;
      const response = await fetch("/api/ai/analyze-qc", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          wellHeader: compactHeader,
          datasetMeta: {
            fileName: info.fileName,
            indexType: info.indexType,
            totalRows: summaries[0]?.totalPoints ?? 0,
          },
          configEvents,
          curveSummaries: summaries,
          anomaliesSample: anomalies.slice(0, 35),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Impossible d'obtenir le diagnostic IA.");
      }
      onReportGenerated(data as AiQcReport);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erreur réseau lors de l'analyse IA.");
    } finally {
      setLoading(false);
    }
  };

  const handleApplyPlan = () => {
    if (!aiReport?.imputationPlan) return;
    const mapped = aiReport.imputationPlan.map((item) => {
      const valid: ImputationMethod =
        item.recommendedMethod === "linear" ||
        item.recommendedMethod === "pchip" ||
        item.recommendedMethod === "multivariate_regression" ||
        item.recommendedMethod === "median_despike"
          ? item.recommendedMethod
          : "pchip";
      return { curveName: item.curveName, recommendedMethod: valid };
    });
    onApplyAiRecommendations(mapped);
    setAppliedPlan(true);
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || asking) return;

    onChatHistoryChange((prev) => [...prev, { role: "user", text: trimmed }]);
    setQuestion("");
    setAsking(true);

    try {
      const { rawPairs: _omitRawPairs, ...compactHeader } = wellHeader;
      const response = await fetch("/api/ai/ask", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          question: trimmed,
          contextSummary: {
            wellHeader: compactHeader,
            configEvents,
            curveSummaries: summaries,
            totalAnomalies: anomalies.length,
            sampleAnomalies: anomalies.slice(0, 15),
            aiReport,
          },
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Erreur lors de la réponse IA.");
      }

      const answerText =
        typeof data.answer === "string" && data.answer.trim().length > 0
          ? data.answer
          : "Le modèle n'a renvoyé aucun texte pour cette question. Essayez de la reformuler.";

      onChatHistoryChange((prev) => [...prev, { role: "ai", text: answerText }]);
    } catch (err) {
      onChatHistoryChange((prev) => [
        ...prev,
        {
          role: "ai",
          text: err instanceof Error ? `Erreur : ${err.message}` : "Erreur de connexion au serveur.",
        },
      ]);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0">
      <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/70">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">
            Copilote IA d'interprétation QC &amp; Imputation
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Analyse les anomalies par rapport au PVT, aux changements d'activation et au point de bulle.
          </p>
        </div>

        <button
          type="button"
          onClick={runAiDiagnosis}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          <span>
            {loading ? "Analyse IA en cours..." : aiReport ? "Relancer le diagnostic IA" : "Lancer le diagnostic IA"}
          </span>
        </button>
      </div>

      <div className="p-5 sm:p-6 space-y-6">
        {errorMsg && (
          <div className="p-4 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-sm flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-medium">Impossible de contacter le moteur IA</p>
              <p className="text-xs mt-1 text-rose-700">{errorMsg}</p>
            </div>
          </div>
        )}

        {!aiReport && !loading && !errorMsg && (
          <div className="py-8 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
            <Bot className="w-8 h-8 text-slate-400 mx-auto mb-2.5" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-800">
              Prêt pour l'audit physique par IA
            </p>
            <p className="text-xs text-slate-500 max-w-lg mx-auto mt-1">
              Cliquez sur « Lancer le diagnostic IA » pour obtenir un rapport d'ingénieur complet sur la qualité des capteurs, l'impact du shut-in et un plan d'imputation courbe par courbe.
            </p>
          </div>
        )}

        {loading && (
          <div className="space-y-3 animate-pulse">
            <div className="h-4 bg-slate-200 rounded w-3/4" />
            <div className="h-4 bg-slate-200 rounded w-5/6" />
            <div className="h-24 bg-slate-100 rounded w-full mt-4" />
          </div>
        )}

        {aiReport && !loading && (
          <div className="space-y-6">
            {/* Executive summary */}
            <div className="space-y-2 pb-5 border-b border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">Synthèse technique</h3>
                <span className="text-xs font-mono font-semibold text-slate-700">
                  Fiabilité globale :{" "}
                  <span
                    className={
                      aiReport.reliabilityLabel.toLowerCase().includes("fiable")
                        ? "text-emerald-700"
                        : aiReport.reliabilityLabel.toLowerCase().includes("critique")
                        ? "text-rose-700"
                        : "text-amber-700"
                    }
                  >
                    ● {aiReport.reliabilityLabel}
                  </span>
                </span>
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">{aiReport.executiveSummary}</p>
              {aiReport.shutInAndActivationInsight && (
                <p className="text-xs text-slate-600 leading-relaxed pt-1">
                  <span className="font-semibold text-slate-800">Régimes &amp; Shut-in :</span>{" "}
                  {aiReport.shutInAndActivationInsight}
                </p>
              )}
            </div>

            {/* Key Findings */}
            {aiReport.keyFindings.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">Constats physiques &amp; capteurs</h3>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {aiReport.keyFindings.map((finding, idx) => {
                    const sevLower = finding.severity.toLowerCase();
                    const isCrit =
                      sevLower.includes("crit") || sevLower.includes("haut") || sevLower.includes("high");
                    return (
                      <div key={idx} className="p-4 space-y-1.5">
                        <div className="flex items-start justify-between gap-3">
                          <span className="text-sm font-semibold text-slate-900">{finding.title}</span>
                          <span
                            className={`text-xs font-mono font-medium shrink-0 ${
                              isCrit ? "text-rose-700" : "text-amber-700"
                            }`}
                          >
                            {isCrit ? "✖ Critique" : "▲ Attention"}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700">
                          <span className="font-medium text-slate-900">Observation :</span> {finding.observation}
                        </p>
                        <p className="text-xs text-slate-600">
                          <span className="font-medium text-slate-800">Cause probable :</span>{" "}
                          {finding.physicalCause}
                        </p>
                        <p className="text-xs text-blue-800">
                          <span className="font-medium">Action :</span> {finding.recommendedAction}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Imputation Plan */}
            {aiReport.imputationPlan.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Plan d'imputation recommandé par l'IA
                  </h3>
                  <button
                    type="button"
                    onClick={handleApplyPlan}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition-colors cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {appliedPlan ? "Plan appliqué aux courbes" : "Appliquer ce plan automatiquement"}
                    </span>
                  </button>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Courbe</th>
                        <th className="py-2.5 px-3 font-medium">Méthode recommandée</th>
                        <th className="py-2.5 px-3 font-medium">Prédicteurs</th>
                        <th className="py-2.5 px-3 font-medium">Justification physique</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {aiReport.imputationPlan.map((rec, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/60">
                          <td className="py-2.5 px-3 font-mono font-medium text-slate-900">
                            {rec.curveName}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-blue-700 whitespace-nowrap">
                            {METHOD_LABELS[rec.recommendedMethod] ?? rec.recommendedMethod}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-600">
                            {rec.predictorCurves.length > 0 ? rec.predictorCurves.join(", ") : "—"}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{rec.rationale}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Interactive Engineer Q&A */}
        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
              Poser une question technique sur ce puits
            </h3>
            {chatHistory.length > 0 && (
              <button
                type="button"
                onClick={() => onChatHistoryChange([])}
                className="text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Effacer le fil
              </button>
            )}
          </div>

          {(chatHistory.length > 0 || asking) && (
            <div className="space-y-3 max-h-96 overflow-y-auto pr-1 py-1">
              {chatHistory.map((msg, i) => (
                <div
                  key={i}
                  className={`p-3.5 rounded-lg text-xs leading-relaxed ${
                    msg.role === "user"
                      ? "bg-slate-100 text-slate-900 ml-4 sm:ml-8"
                      : "bg-blue-50/70 border border-blue-100 text-slate-800 mr-2 sm:mr-8"
                  }`}
                >
                  <span className="font-semibold block mb-1 text-[11px] text-slate-500">
                    {msg.role === "user" ? "Vous (Ingénieur)" : "Copilote WellQC"}
                  </span>
                  <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                </div>
              ))}

              {asking && (
                <div className="p-3.5 rounded-lg text-xs bg-blue-50/50 border border-blue-100 text-slate-600 mr-2 sm:mr-8">
                  <span className="font-semibold block mb-1 text-[11px] text-slate-500">
                    Copilote WellQC
                  </span>
                  <span>Analyse des données du puits en cours...</span>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>
          )}

          <form onSubmit={handleAsk} className="flex items-center gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ex : Quel est l'impact du shut-in sur la pression ?"
              className="flex-1 min-w-0 px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{asking ? "Réponse..." : "Interroger"}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
