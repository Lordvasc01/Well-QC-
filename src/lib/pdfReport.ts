import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type {
  AiQcReport,
  AnomalyRecord,
  CurveSummary,
  ParsedWorkbookInfo,
  WellHeaderMetadata,
} from "../types/well";
import { stripExt } from "./excelParser";

export function downloadQcPdfReport(
  info: ParsedWorkbookInfo,
  wellHeader: WellHeaderMetadata,
  summaries: CurveSummary[],
  anomalies: AnomalyRecord[],
  aiReport: AiQcReport | null,
  username?: string
): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 26, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("WellQC — Rapport d'Audit QC & Imputation", 14, 12);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const dateStr = new Date().toLocaleString("fr-FR");
  doc.text(
    `Puits : ${wellHeader.field} #${wellHeader.wellNumber} · Fichier : ${info.fileName} · Généré le ${dateStr}${
      username ? ` · Compte : ${username}` : ""
    }`,
    14,
    20
  );

  // Well Metadata Section
  let cursorY = 34;
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("1. Fiche technique du puits (Well Header & PVT)", 14, cursorY);

  cursorY += 3;
  autoTable(doc, {
    startY: cursorY,
    theme: "grid",
    styles: { fontSize: 8.5, cellPadding: 2.2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: "bold" },
    head: [["Paramètre", "Valeur", "Paramètre", "Valeur"]],
    body: [
      [
        "Champ / Puits",
        `${wellHeader.field} #${wellHeader.wellNumber}`,
        "Formation",
        `${wellHeader.formation || "—"} ${wellHeader.state ? `(${wellHeader.state})` : ""}`,
      ],
      [
        "Pression Initiale",
        wellHeader.initialPressurePsi !== null ? `${wellHeader.initialPressurePsi} psi` : "—",
        "Point de Bulle (Pb)",
        wellHeader.bubblePointPsi !== null ? `${wellHeader.bubblePointPsi} psi` : "—",
      ],
      [
        "Porosité / Sw",
        `${wellHeader.porosity !== null ? `${(wellHeader.porosity * 100).toFixed(1)}%` : "—"} / ${
          wellHeader.waterSaturation !== null ? `${(wellHeader.waterSaturation * 100).toFixed(1)}%` : "—"
        }`,
        "GOR Initial / API",
        `${wellHeader.initialGorScfBbl ?? "—"} scf/bbl / ${wellHeader.oilGravityApi ?? "—"} °API`,
      ],
      [
        "TVD / Latéral",
        `${wellHeader.tvdFt ?? "—"} ft / ${wellHeader.lateralLengthFt ?? "—"} ft`,
        "Corrélation Perte Charge",
        wellHeader.pressureLossCorrelation || "—",
      ],
    ],
  });

  cursorY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // Curve Summary Table
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("2. Bilan statistique QC & Imputation par courbe", 14, cursorY);

  cursorY += 3;
  autoTable(doc, {
    startY: cursorY,
    theme: "striped",
    styles: { fontSize: 8, cellPadding: 2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [29, 78, 216], textColor: [255, 255, 255], fontStyle: "bold" },
    head: [["Courbe", "Score QC", "Complétude", "Manq./Sent.", "Glitches/Bornes", "Imputés", "Méthode", "R² OLS"]],
    body: summaries.map((s) => [
      s.name,
      `${s.qualityScorePct.toFixed(0)}%`,
      `${s.completenessPct.toFixed(1)}%`,
      String(s.missingCount + s.sentinelCount + s.negativeCount),
      String(s.spikeCount + s.flatlineCount + s.monotonicCount + s.outOfBoundsCount),
      String(s.imputedCount),
      s.appliedMethod,
      s.rSquared !== null && s.rSquared !== undefined ? s.rSquared.toFixed(3) : "—",
    ]),
  });

  cursorY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // AI Synthesis if present
  if (aiReport) {
    if (cursorY > 235) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(`3. Diagnostic IA Ingénieur (Fiabilité : ${aiReport.reliabilityLabel})`, 14, cursorY);
    cursorY += 5;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const summaryLines = doc.splitTextToSize(aiReport.executiveSummary, pageWidth - 28);
    doc.text(summaryLines, 14, cursorY);
    cursorY += summaryLines.length * 4.2 + 3;

    if (aiReport.shutInAndActivationInsight) {
      const shutInLines = doc.splitTextToSize(
        `Régimes & Shut-in : ${aiReport.shutInAndActivationInsight}`,
        pageWidth - 28
      );
      doc.text(shutInLines, 14, cursorY);
      cursorY += shutInLines.length * 4.2 + 4;
    }

    if (aiReport.keyFindings.length > 0) {
      autoTable(doc, {
        startY: cursorY,
        theme: "grid",
        styles: { fontSize: 7.8, cellPadding: 2 },
        headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42] },
        head: [["Constat", "Sévérité", "Observation & Cause", "Action recommandée"]],
        body: aiReport.keyFindings.map((f) => [
          f.title,
          f.severity,
          `${f.observation} — ${f.physicalCause}`,
          f.recommendedAction,
        ]),
      });
      cursorY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
    }
  }

  // Anomalies Audit Table (first 50)
  if (anomalies.length > 0) {
    if (cursorY > 235) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(
      `${aiReport ? "4" : "3"}. Journal des anomalies (extrait des ${Math.min(50, anomalies.length)} premières sur ${anomalies.length})`,
      14,
      cursorY
    );
    cursorY += 3;

    autoTable(doc, {
      startY: cursorY,
      theme: "striped",
      styles: { fontSize: 7.5, cellPadding: 1.8 },
      headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255] },
      head: [["Index", "Courbe", "Flag", "Brut", "Nettoyé", "Diagnostic"]],
      body: anomalies.slice(0, 50).map((a) => [
        a.indexLabel,
        a.columnName,
        a.flag,
        a.rawValue !== null ? a.rawValue.toFixed(2) : "NULL",
        a.cleanedValue !== null ? a.cleanedValue.toFixed(2) : "NULL",
        a.message,
      ]),
    });
  }

  const outName = `${stripExt(info.fileName)}_WellQC_Rapport.pdf`;
  doc.save(outName);
}
