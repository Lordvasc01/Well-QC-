import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { requireAuth, type AuthenticatedRequest } from "./server/auth.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getAiClient(timeoutMs = 20_000): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("Clé GEMINI_API_KEY manquante côté serveur.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: timeoutMs,
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function extractErrorDetails(err: unknown): { status: number; message: string } {
  if (err && typeof err === "object") {
    const anyErr = err as { status?: number; message?: string; code?: number };
    const rawStatus = typeof anyErr.status === "number" ? anyErr.status : 500;
    const status = rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
    const message = anyErr.message || "Erreur lors de l'appel à l'API Gemini.";
    return { status, message };
  }
  return { status: 500, message: "Erreur interne du serveur." };
}

function isTransientAiError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const anyErr = err as { status?: number; message?: string; name?: string };
  if (anyErr.status === 503 || anyErr.status === 429 || anyErr.status === 504 || anyErr.status === 500) {
    return true;
  }
  const msg = (anyErr.message ?? "").toLowerCase();
  return (
    msg.includes("high demand") ||
    msg.includes("unavailable") ||
    msg.includes("timeout") ||
    msg.includes("aborted") ||
    msg.includes("503") ||
    anyErr.name === "AbortError"
  );
}

function parseModelJson<T>(rawText: string | undefined, fallback: string): T {
  const cleaned = (rawText ?? fallback)
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  return JSON.parse(cleaned || fallback) as T;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error("Délai d'attente dépassé sur le modèle principal.");
          (timeoutErr as Error & { status?: number }).status = 504;
          reject(timeoutErr);
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateResilientContent(options: {
  contents: string;
  systemInstruction?: string;
  responseMimeType?: string;
  responseSchema?: unknown;
}) {
  const primaryAi = getAiClient(18_000);
  try {
    return await withTimeout(
      primaryAi.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: options.contents,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
          ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
          ...(options.responseSchema ? { responseSchema: options.responseSchema } : {}),
        },
      }),
      20_000
    );
  } catch (err) {
    if (!isTransientAiError(err)) {
      throw err;
    }
    const fallbackAi = getAiClient(22_000);
    return await withTimeout(
      fallbackAi.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: options.contents,
        config: {
          ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
          ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
          ...(options.responseSchema ? { responseSchema: options.responseSchema } : {}),
        },
      }),
      24_000
    );
  }
}

async function startServer() {
  const app = express();
  const port = 3000;

  app.use(express.json({ limit: "20mb" }));

  // ==================== GEMINI AI ROUTES ====================
  app.post("/api/ai/analyze-qc", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { wellHeader, datasetMeta, curveSummaries, anomaliesSample, configEvents } = req.body ?? {};
      if (!curveSummaries || !Array.isArray(curveSummaries)) {
        res.status(400).json({ error: "Résumé des courbes requis pour l'analyse." });
        return;
      }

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

      const response = await generateResilientContent({
        contents: prompt,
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
      });

      const parsed = parseModelJson<Record<string, unknown>>(response.text, "{}");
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
- "gammaRay" (GR, SGR, CGR)
- "resistivity" (RT, ILD, LLD, AT90)
- "density" (RHOB, ZDEN, DEN)
- "neutron" (NPHI, TNPH, NPOR)
- "sonic" (DT, DTC, DTCO)
- "caliper" (CALI, CAL, HCAL)
- "sp" (SP)
- "photoelectric" (PE, PEF, PEFZ)
- "porosity" (PHID, DPHI, PHIS)
- "mode" (Configuration / Tubing / Gas Lift / Status texte)
- "other" (Autre courbe numérique)

En-têtes : ${JSON.stringify(headers)}
Aperçu des premières lignes : ${JSON.stringify((sampleRows ?? []).slice(0, 5))}`;

      const response = await generateResilientContent({
        contents: prompt,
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
      });

      const mappings = parseModelJson<unknown[]>(response.text, "[]");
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

      const response = await generateResilientContent({
        contents: `Contexte complet du puits et du QC :\n${JSON.stringify(contextSummary ?? {}, null, 2)}\n\nQuestion de l'ingénieur : ${question}`,
        systemInstruction:
          "Tu es un ingénieur pétrolier et pétrophysicien assistant l'utilisateur sur WellQC. Réponds en français de façon directe, chiffrée et concise (5 à 8 lignes maximum, sans exposé théorique général). Si une donnée manque, dis-le en une phrase.",
      });

      res.json({ answer: response.text ?? "" });
    } catch (err) {
      const { status, message } = extractErrorDetails(err);
      res.status(status).json({ error: message });
    }
  });

  // Ensure /api/* errors (e.g. JSON parse / payload limits) always return JSON rather than HTML
  app.use(
    "/api",
    (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      const { status, message } = extractErrorDetails(err);
      res.status(status).json({ error: message });
    }
  );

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
