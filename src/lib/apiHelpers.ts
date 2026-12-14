import { getCurrentIdToken } from "./firebase";

export async function fetchWithFirebaseAuth(
  url: string,
  body: unknown
): Promise<Response> {
  const payload = JSON.stringify(body);
  const token = await getCurrentIdToken(false);

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: payload,
  });

  if (response.status === 401) {
    const refreshedToken = await getCurrentIdToken(true);
    return fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${refreshedToken}`,
      },
      body: payload,
    });
  }

  return response;
}

export async function parseApiJsonResponse<T>(
  response: Response,
  fallbackError: string
): Promise<T> {
  const rawText = await response.text();
  let parsed: unknown = null;

  if (rawText.trim().length > 0) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      if (!response.ok) {
        throw new Error(
          `Le serveur IA est momentanément indisponible (HTTP ${response.status}). Réessayez dans quelques secondes.`
        );
      }
      throw new Error(
        `Réponse serveur inattendue (format non JSON, HTTP ${response.status}).`
      );
    }
  }

  if (!response.ok) {
    const errMsg =
      parsed &&
      typeof parsed === "object" &&
      "error" in parsed &&
      typeof (parsed as { error?: unknown }).error === "string"
        ? (parsed as { error: string }).error
        : `${fallbackError} (HTTP ${response.status})`;
    throw new Error(errMsg);
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error(fallbackError);
  }

  return parsed as T;
}
