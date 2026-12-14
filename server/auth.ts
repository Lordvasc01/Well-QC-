import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import firebaseConfig from "../firebase-applet-config.json" with { type: "json" };

const SECURETOKEN_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

export interface AuthenticatedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

let cachedCerts: Record<string, string> = {};
let certsExpireAt = 0;

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  if (!forceRefresh && Object.keys(cachedCerts).length > 0 && Date.now() < certsExpireAt) {
    return cachedCerts;
  }

  const response = await fetch(SECURETOKEN_CERTS_URL);
  if (!response.ok) {
    throw new Error(`Unable to fetch Firebase public certificates (${response.status})`);
  }

  const cacheControl = response.headers.get("cache-control") ?? "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

  const json = (await response.json()) as Record<string, string>;
  cachedCerts = json;
  certsExpireAt = Date.now() + Math.max(60, maxAgeSec) * 1000;
  return cachedCerts;
}

export async function verifyFirebaseIdToken(token: string): Promise<AuthenticatedUser | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  let header: { alg?: unknown; kid?: unknown };
  let payload: {
    aud?: unknown;
    iss?: unknown;
    sub?: unknown;
    exp?: unknown;
    iat?: unknown;
    auth_time?: unknown;
    email?: unknown;
    email_verified?: unknown;
  };

  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    return null;
  }

  const projectId = firebaseConfig.projectId;
  if (!projectId) return null;

  let certs = await fetchGooglePublicCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await fetchGooglePublicCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) return null;

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${parts[0]}.${parts[1]}`);
  const signatureOk = verifier.verify(pem, parts[2], "base64url");
  if (!signatureOk) return null;

  const nowMs = Date.now();
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.sub !== "string" || payload.sub.length === 0 || payload.sub.length > 128) {
    return null;
  }
  if (typeof payload.exp !== "number" || payload.exp * 1000 <= nowMs) return null;
  if (typeof payload.iat !== "number" || payload.iat * 1000 > nowMs + 60_000) return null;
  if (
    payload.auth_time !== undefined &&
    (typeof payload.auth_time !== "number" || payload.auth_time * 1000 > nowMs + 60_000)
  ) {
    return null;
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === "string" ? payload.email : "",
    emailVerified: Boolean(payload.email_verified),
  };
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authentification requise." });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: "Jeton d'authentification manquant." });
    return;
  }

  try {
    const user = await verifyFirebaseIdToken(token);
    if (!user || !user.emailVerified) {
      res.status(401).json({ error: "Session invalide ou e-mail non vérifié. Veuillez vous reconnecter." });
      return;
    }
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: "Impossible de vérifier la session Firebase." });
  }
}
