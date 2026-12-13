import React, { useState } from "react";
import { Download, FolderOpen, Save, Trash2, FileSpreadsheet, FileCheck2 } from "lucide-react";

export interface HistoryItemSummary {
  id: number;
  user_id: number;
  well_label: string;
  raw_file_name: string;
  cleaned_file_name: string;
  total_rows: number;
  anomalies_count: number;
  imputed_count: number;
  completeness_pct: number;
  created_at: string;
  updated_at: string;
}

interface HistoryViewProps {
  items: HistoryItemSummary[];
  loading: boolean;
  savingCurrent: boolean;
  activeHistoryId: number | null;
  currentFileName: string;
  onSaveCurrentToHistory: () => Promise<void>;
  onLoadHistoryItem: (id: number) => Promise<void>;
  onDownloadHistoryFile: (id: number, kind: "raw" | "cleaned", fileName: string) => Promise<void>;
  onDeleteHistoryItem: (id: number) => Promise<void>;
}

export function HistoryView({
  items,
  loading,
  savingCurrent,
  activeHistoryId,
  currentFileName,
  onSaveCurrentToHistory,
  onLoadHistoryItem,
  onDownloadHistoryFile,
  onDeleteHistoryItem,
}: HistoryViewProps) {
  const [busyId, setBusyId] = useState<number | null>(null);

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

  return (
    <div className="space-y-8">
      {/* Top Action Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h1 className="text-lg font-bold text-slate-900">
            Historique de votre compte
          </h1>
          <p className="text-sm text-slate-600">
            {activeHistoryId
              ? `Session ouverte sur « ${currentFileName} ». Si vous avez ajusté des méthodes d'imputation ou lancé un nouveau diagnostic IA, cliquez à droite pour enregistrer ces corrections et régénérer le fichier nettoyé.`
              : "Chaque fichier importé est archivé automatiquement dans la zone Import et sa version nettoyée dans la zone Export. Vous pouvez aussi sauvegarder la session ouverte à tout moment."}
          </p>
        </div>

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
            Importez un classeur Excel/CSV ou cliquez sur « Sauvegarder cette analyse » ci-dessus pour remplir vos zones Import et Export.
          </p>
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
                    Fichiers originaux tels que reçus avant nettoyage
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
