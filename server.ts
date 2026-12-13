import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { db, type DbUser, type DbWellFileRow, type DbWellFileSummary } from "./server/db.ts";
import {
  hashPassword,
  requireAuth,
  signSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from "./server/auth.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("Clé GEMINI_API_KEY manquante côté serveur.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function extractErrorDetails(err: unknown): { status: number; message: string } {
  if (err && typeof err === "object") {
    const anyErr = err as { status?: number; message?: string; code?: number };
    const status = typeof anyErr.status === "number" ? anyErr.status : 500;
    const message = anyErr.message || "Erreur lors de l'appel à l'API Gemini.";
    return { status, message };
  }
  return { status: 500, message: "Erreur interne du serveur." };
}

function sanitizeDownloadFilename(name: string, fallback: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/_{2,}/g, "_");
  return cleaned.length > 0 ? cleaned.slice(0, 120) : fallback;
}

const USERNAME_REGEX = /^[a-zA-Z0-9._@+-]{3,80}$/;

async function startServer() {
  const app = express();
  const port = 3000;

  app.use(express.json({ limit: "20mb" }));

  // ==================== AUTH ROUTES ====================
  app.post("/api/auth/register", (req, res) => {
    try {
      const { username, password } = req.body ?? {};
      if (typeof username !== "string" || typeof password !== "string") {
        res.status(400).json({ error: "Identifiant et mot de passe requis." });
        return;
      }
      const trimmedUser = username.trim();
      if (!USERNAME_REGEX.test(trimmedUser)) {
        res.status(400).json({
          error: "L'identifiant doit contenir 3 à 80 caractères (lettres, chiffres, @ . _ + -).",
        });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({
          error: "Le mot de passe doit contenir entre 6 et 128 caractères.",
        });
        return;
      }

      const existing = db
        .prepare("SELECT id FROM users WHERE LOWER(username) = LOWER(?)")
        .get(trimmedUser) as { id: number } | undefined;

      if (existing) {
        res.status(409).json({ error: "Cet identifiant est déjà utilisé." });
        return;
      }

      const passwordHash = hashPassword(password);
      const now = new Date().toISOString();
      const result = db
        .prepare("INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)")
        .run(trimmedUser, passwordHash, now);

      const userId = Number(result.lastInsertRowid);
      const user = { id: userId, username: trimmedUser };
      const token = signSessionToken(user);

      res.status(201).json({ token, user });
    } catch {
      res.status(500).json({ error: "Erreur lors de la création du compte." });
    }
  });

  app.post("/api/auth/login", (req, res) => {
    try {
      const { username, password } = req.body ?? {};
      if (typeof username !== "string" || typeof password !== "string") {
        res.status(400).json({ error: "Identifiant et mot de passe requis." });
        return;
      }
      const trimmedUser = username.trim();
      const row = db
        .prepare("SELECT id, username, password_hash, created_at FROM users WHERE LOWER(username) = LOWER(?)")
        .get(trimmedUser) as DbUser | undefined;

      if (!row || !verifyPassword(password, row.password_hash)) {
        res.status(401).json({ error: "Identifiant ou mot de passe incorrect." });
        return;
      }

      const user = { id: row.id, username: row.username };
      const token = signSessionToken(user);
      res.json({ token, user });
    } catch {
      res.status(500).json({ error: "Erreur lors de la connexion." });
    }
  });

  app.get("/api/auth/me", requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // ==================== USER FILE HISTORY ROUTES ====================
  app.get("/api/history", requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const rows = db
        .prepare(
          `SELECT id, user_id, well_label, raw_file_name, cleaned_file_name,
                  total_rows, anomalies_count, imputed_count, completeness_pct,
                  created_at, updated_at
           FROM well_files
           WHERE user_id = ?
           ORDER BY updated_at DESC
           LIMIT 100`
        )
        .all(req.user!.id) as unknown as DbWellFileSummary[];

      res.json({ items: rows });
    } catch {
      res.status(500).json({ error: "Impossible de charger l'historique des fichiers." });
    }
  });

  app.post("/api/history", requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const {
        historyId,
        wellLabel,
        rawFileName,
        rawMime,
        rawDataB64,
        cleanedFileName,
        cleanedXlsxB64,
        totalRows,
        anomaliesCount,
        imputedCount,
        completenessPct,
        snapshotJson,
      } = req.body ?? {};

      if (
        typeof wellLabel !== "string" ||
        typeof rawFileName !== "string" ||
        typeof rawDataB64 !== "string" ||
        typeof cleanedFileName !== "string" ||
        typeof cleanedXlsxB64 !== "string" ||
        typeof snapshotJson !== "string"
      ) {
        res.status(400).json({ error: "Données d'archive incomplètes." });
        return;
      }

      if (rawDataB64.length > 14_000_000 || cleanedXlsxB64.length > 14_000_000) {
        res.status(413).json({ error: "Fichier trop volumineux (limite 10 Mo par fichier)." });
        return;
      }

      const safeMime =
        typeof rawMime === "string" && rawMime.length > 0 && rawMime.length < 150
          ? rawMime
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      const safeRows = Number.isFinite(Number(totalRows)) ? Math.max(0, Math.round(Number(totalRows))) : 0;
      const safeAnomalies = Number.isFinite(Number(anomaliesCount)) ? Math.max(0, Math.round(Number(anomaliesCount))) : 0;
      const safeImputed = Number.isFinite(Number(imputedCount)) ? Math.max(0, Math.round(Number(imputedCount))) : 0;
      const safeCompleteness = Number.isFinite(Number(completenessPct))
        ? Math.max(0, Math.min(100, Number(completenessPct)))
        : 100;
      const now = new Date().toISOString();

      if (historyId !== undefined && historyId !== null && Number.isInteger(Number(historyId))) {
        const existing = db
          .prepare("SELECT id FROM well_files WHERE id = ? AND user_id = ?")
          .get(Number(historyId), req.user!.id) as { id: number } | undefined;

        if (existing) {
          db.prepare(
            `UPDATE well_files
             SET well_label = ?, cleaned_file_name = ?, cleaned_xlsx_b64 = ?,
                 total_rows = ?, anomalies_count = ?, imputed_count = ?,
                 completeness_pct = ?, snapshot_json = ?, updated_at = ?
             WHERE id = ? AND user_id = ?`
          ).run(
            wellLabel.slice(0, 120),
            cleanedFileName.slice(0, 160),
            cleanedXlsxB64,
            safeRows,
            safeAnomalies,
            safeImputed,
            safeCompleteness,
            snapshotJson,
            now,
            existing.id,
            req.user!.id
          );

          const updated = db
            .prepare(
              `SELECT id, user_id, well_label, raw_file_name, cleaned_file_name,
                      total_rows, anomalies_count, imputed_count, completeness_pct,
                      created_at, updated_at
               FROM well_files WHERE id = ? AND user_id = ?`
            )
            .get(existing.id, req.user!.id) as unknown as DbWellFileSummary;

          res.json({ item: updated });
          return;
        }
      }

      const insert = db
        .prepare(
          `INSERT INTO well_files (
            user_id, well_label, raw_file_name, raw_mime, raw_data_b64,
            cleaned_file_name, cleaned_xlsx_b64, total_rows, anomalies_count,
            imputed_count, completeness_pct, snapshot_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          req.user!.id,
          wellLabel.slice(0, 120),
          rawFileName.slice(0, 160),
          safeMime,
          rawDataB64,
          cleanedFileName.slice(0, 160),
          cleanedXlsxB64,
          safeRows,
          safeAnomalies,
          safeImputed,
          safeCompleteness,
          snapshotJson,
          now,
          now
        );

      const created = db
        .prepare(
          `SELECT id, user_id, well_label, raw_file_name, cleaned_file_name,
                  total_rows, anomalies_count, imputed_count, completeness_pct,
                  created_at, updated_at
           FROM well_files WHERE id = ? AND user_id = ?`
        )
        .get(Number(insert.lastInsertRowid), req.user!.id) as unknown as DbWellFileSummary;

      res.status(201).json({ item: created });
    } catch {
      res.status(500).json({ error: "Impossible d'enregistrer le fichier dans l'historique." });
    }
  });

  app.get("/api/history/:id", requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "Identifiant de fichier invalide." });
        return;
      }

      const row = db
        .prepare(
          `SELECT id, well_label, raw_file_name, raw_mime, raw_data_b64, cleaned_file_name, snapshot_json, created_at, updated_at
           FROM well_files WHERE id = ? AND user_id = ?`
        )
        .get(id, req.user!.id) as unknown as Partial<DbWellFileRow> | undefined;

      if (!row) {
        res.status(404).json({ error: "Fichier introuvable dans votre historique." });
        return;
      }

      res.json({
        id: row.id,
        wellLabel: row.well_label,
        rawFileName: row.raw_file_name,
        rawMime: row.raw_mime,
        rawDataB64: row.raw_data_b64,
        cleanedFileName: row.cleaned_file_name,
        snapshot: JSON.parse(row.snapshot_json ?? "{}"),
      });
    } catch {
      res.status(500).json({ error: "Erreur lors du chargement du fichier." });
    }
  });

  app.get("/api/history/:id/download/:kind", requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const kind = req.params.kind;
      if (!Number.isInteger(id) || id <= 0 || (kind !== "raw" && kind !== "cleaned")) {
        res.status(400).json({ error: "Paramètres de téléchargement invalides." });
        return;
      }

      const row = db
        .prepare(
          `SELECT raw_file_name, raw_mime, raw_data_b64, cleaned_file_name, cleaned_xlsx_b64
           FROM well_files WHERE id = ? AND user_id = ?`
        )
        .get(id, req.user!.id) as unknown as Partial<DbWellFileRow> | undefined;

      if (!row) {
        res.status(404).json({ error: "Fichier introuvable." });
        return;
      }

      const isRaw = kind === "raw";
      const fileName = sanitizeDownloadFilename(
        (isRaw ? row.raw_file_name : row.cleaned_file_name) ?? "wellqc_export.xlsx",
        "wellqc_export.xlsx"
      );
      const b64 = isRaw ? row.raw_data_b64 : row.cleaned_xlsx_b64;
      const mime = isRaw
        ? row.raw_mime || "application/octet-stream"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

      const buffer = Buffer.from(b64 ?? "", "base64");
      res.setHeader("Content-Type", mime);
      res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
      res.send(buffer);
    } catch {
      res.status(500).json({ error: "Erreur lors du téléchargement du fichier." });
    }
  });

  app.delete("/api/history/:id", requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "Identifiant invalide." });
        return;
      }
      const result = db
        .prepare("DELETE FROM well_files WHERE id = ? AND user_id = ?")
        .run(id, req.user!.id);

      if (result.changes === 0) {
        res.status(404).json({ error: "Fichier introuvable." });
        return;
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Impossible de supprimer cet enregistrement." });
    }
  });

  // ==================== GEMINI AI ROUTES ====================
  app.post("/api/ai/analyze-qc", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { wellHeader, datasetMeta, curveSummaries, anomaliesSample, configEvents } = req.body ?? {};
      if (!curveSummaries || !Array.isArray(curveSummaries)) {
        res.status(400).json({ error: "Résumé des courbes requis pour l'analyse." });
        return;
      }

      const ai = getAiClient();
      const prompt = `Tu es un ingénieur senior en production pétrolière et pétrophysique (SPE).
Analyse ce diagnostic Auto-QC d'un puits à partir des données fournies. Réponds uniquement en français technique précis, sans remplissage.

Métadonnées du puits (Well Header / PVT / Complétion) :
${JSON.stringify(wellHeader ?? {}, null, 2)}

Contexte du jeu de données :
${JSON.stringify(datasetMeta ?? {}, null, 2)}

Historique d'activation / événements configuration :
${JSON.stringify(configEvents ?? [], null, 2)}

Statistiques & QC par courbe :
${JSON.stringify(curveSummaries, null, 2)}

Échantillon des anomalies détectées (trous, flatlines, pics, passages sous point de bulle, shut-ins) :
${JSON.stringify((anomaliesSample ?? []).slice(0, 35), null, 2)}

Consignes :
1. Rédige une synthèse exécutive claire pour un ingénieur réservoir / production (mentionne les risques physiques comme le passage sous Bubble Point, la baisse de productivité post shut-in ou les changements Tubing/Gas Lift si présents).
2. Distingue les vrais phénomènes physiques (shut-in volontaire, changement de mode d'activation) des pannes capteurs (flatline, spike, valeurs nulles -999.25).
3. Pour chaque courbe ayant des trous ou anomalies, recommande la meilleure méthode d'imputation parmi : "linear", "pchip", "multivariate_regression", "median_despike" et indique quelles courbes explicatives utiliser.`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            "Tu es un expert en contrôle qualité de logs pétroliers et séries de production SPE. Tes diagnostics doivent être transparents, auditables, et physiquement fondés.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: { type: Type.STRING },
              reliabilityLabel: { type: Type.STRING },
              shutInAndActivationInsight: { type: Type.STRING },
              keyFindings: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    severity: { type: Type.STRING },
                    observation: { type: Type.STRING },
                    physicalCause: { type: Type.STRING },
                    recommendedAction: { type: Type.STRING },
                  },
                  required: ["title", "severity", "observation", "physicalCause", "recommendedAction"],
                },
              },
              imputationPlan: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    curveName: { type: Type.STRING },
                    recommendedMethod: { type: Type.STRING },
                    predictorCurves: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    rationale: { type: Type.STRING },
                  },
                  required: ["curveName", "recommendedMethod", "predictorCurves", "rationale"],
                },
              },
            },
            required: [
              "executiveSummary",
              "reliabilityLabel",
              "shutInAndActivationInsight",
              "keyFindings",
              "imputationPlan",
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = extractErrorDetails(err);
      res.status(status).json({ error: message });
    }
  });

  app.post("/api/ai/map-columns", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { headers, sampleRows } = req.body ?? {};
      if (!Array.isArray(headers) || headers.length === 0) {
        res.status(400).json({ error: "Liste des colonnes requise." });
        return;
      }

      const ai = getAiClient();
      const prompt = `Mappe ces colonnes d'un fichier Excel/CSV pétrolier SPE vers les rôles standards suivants :
- "index" (Date, Days Since First Prod, Time, Depth, MD, TVD)
- "oilRate" (Débit d'huile, BOPD, Oil Rate)
- "gasRate" (Débit de gaz, MCFD, Gas Rate)
- "waterRate" (Débit d'eau, BWPD, Water Rate)
- "bhp" (Bottomhole Pressure, Pression de fond, FBHP)
- "thp" (Tubing Head Pressure, Wellhead Pressure, WHP, THP)
- "casingPressure" (Casing Pressure, CHP)
- "choke" (Duse, Choke Size)
- "gasLift" (Gas Lift Injection Rate, GLIR)
- "gammaRay" (GR)
- "resistivity" (RT, ILD, LLD)
- "density" (RHOB)
- "neutron" (NPHI)
- "sonic" (DT, DTC)
- "mode" (Configuration / Tubing / Gas Lift / Status texte)
- "other" (Autre courbe numérique)

En-têtes : ${JSON.stringify(headers)}
Aperçu des premières lignes : ${JSON.stringify((sampleRows ?? []).slice(0, 5))}`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                columnName: { type: Type.STRING },
                role: { type: Type.STRING },
                inferredUnit: { type: Type.STRING },
                labelFr: { type: Type.STRING },
              },
              required: ["columnName", "role", "inferredUnit", "labelFr"],
            },
          },
        },
      });

      const mappings = JSON.parse((response.text ?? "[]").trim());
      res.json({ mappings });
    } catch (err) {
      const { status, message } = extractErrorDetails(err);
      res.status(status).json({ error: message });
    }
  });

  app.post("/api/ai/ask", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { question, contextSummary } = req.body ?? {};
      if (!question || typeof question !== "string") {
        res.status(400).json({ error: "Question manquante." });
        return;
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Contexte complet du puits et du QC :\n${JSON.stringify(contextSummary ?? {}, null, 2)}\n\nQuestion de l'ingénieur : ${question}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            "Tu es un ingénieur pétrolier et pétrophysicien assistant l'utilisateur sur WellQC. Réponds en français de façon directe, chiffrée et concise (5 à 8 lignes maximum, sans exposé théorique général). Si une donnée manque, dis-le en une phrase.",
        },
      });

      res.json({ answer: response.text ?? "" });
    } catch (err) {
      const { status, message } = extractErrorDetails(err);
      res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    app.get("/@vite/client", (_req, res) => {
      res.type("application/javascript").send(`
        const sheetsMap = new Map();
        export function createHotContext() {
          return {
            accept() {},
            acceptExports() {},
            dispose() {},
            prune() {},
            decline() {},
            invalidate() {},
            on() {},
            off() {},
            send() {},
            data: {},
          };
        }
        export function updateStyle(id, content) {
          let style = sheetsMap.get(id);
          if (!style) {
            style = document.createElement("style");
            style.setAttribute("type", "text/css");
            style.setAttribute("data-vite-dev-id", id);
            style.textContent = content;
            document.head.appendChild(style);
            sheetsMap.set(id, style);
          } else {
            style.textContent = content;
          }
        }
        export function removeStyle(id) {
          const style = sheetsMap.get(id);
          if (style) {
            style.remove();
            sheetsMap.delete(id);
          }
        }
        export function injectQuery(url) {
          return url;
        }
      `);
    });

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  app.listen(port, "0.0.0.0", () => {
    console.log(`WellQC server running on http://0.0.0.0:${port}`);
  });
}

startServer();
