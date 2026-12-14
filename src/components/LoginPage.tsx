import React, { useState } from "react";
import { AlertCircle, ArrowRight } from "lucide-react";
import { signInWithGoogle } from "../lib/firebase";

export interface AuthSession {
  uid: string;
  username: string;
  email: string;
}

type AuthMode = "login" | "signup";

interface LoginPageProps {
  initialError?: string | null;
}

function formatGoogleAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : "Une erreur est survenue.";
  if (msg.includes("popup-closed-by-user")) {
    return "Fenêtre Google fermée avant la validation.";
  }
  if (msg.includes("popup-blocked")) {
    return "Popup bloquée par le navigateur. Autorisez l'ouverture des popups pour vous connecter avec Google.";
  }
  if (msg.includes("network-request-failed")) {
    return "Connexion réseau interrompue. Vérifiez votre accès internet et réessayez.";
  }
  return msg;
}

function GoogleMark() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function LoginPage({ initialError }: LoginPageProps) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError ?? null);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMsg(null);
  };

  const handleGoogleAuth = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMsg(formatGoogleAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-white text-slate-900 grid grid-cols-1 lg:grid-cols-2">
      {/* Left Auth Column (Revolut-inspired clean surface) */}
      <div className="flex flex-col justify-between px-6 py-8 sm:px-10 lg:px-16 lg:py-10 bg-white">
        <header className="flex items-center justify-between gap-6">
          <span className="font-display text-xl font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0">
            WellQC
          </span>

          <button
            type="button"
            onClick={() => switchMode(mode === "signup" ? "login" : "signup")}
            className="text-sm font-medium text-slate-600 hover:text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {mode === "signup" ? "Déjà un compte ? Se connecter" : "Nouveau ? S'inscrire"}
          </button>
        </header>

        <main className="w-full max-w-[400px] mx-auto my-auto py-10 space-y-6">
          {/* Segmented Control: Se connecter | Créer un compte */}
          <div
            role="tablist"
            aria-label="Mode d'authentification"
            className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              onClick={() => switchMode("login")}
              className={`h-9 text-sm font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                mode === "login"
                  ? "bg-white text-slate-950 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Se connecter
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signup"}
              onClick={() => switchMode("signup")}
              className={`h-9 text-sm font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                mode === "signup"
                  ? "bg-white text-slate-950 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Créer un compte
            </button>
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-slate-950 text-balance">
              {mode === "signup"
                ? "Créer votre espace WellQC"
                : "Bon retour sur WellQC"}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              {mode === "signup"
                ? "Inscrivez-vous en un clic avec votre compte Google ou Gmail pour archiver vos fichiers .las et .xlsx sans limite de 1 Mo."
                : "Connectez-vous avec votre compte Google pour retrouver votre historique Zone 1 / Zone 2 et votre Matrice Multi-Puits."}
            </p>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2.5 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Primary Revolut-style Action */}
          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={handleGoogleAuth}
              disabled={loading}
              className="w-full h-12 inline-flex items-center justify-between px-5 text-sm font-semibold text-white bg-slate-950 hover:bg-slate-800 disabled:opacity-60 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <span className="inline-flex items-center gap-3">
                <span className="w-6 h-6 rounded-md bg-white flex items-center justify-center shrink-0">
                  <GoogleMark />
                </span>
                <span>
                  {loading
                    ? "Ouverture de Google..."
                    : mode === "signup"
                    ? "S'inscrire avec Google (Gmail)"
                    : "Continuer avec Google (Gmail)"}
                </span>
              </span>
              <ArrowRight className="w-4 h-4 text-slate-300 shrink-0" aria-hidden="true" />
            </button>

            <p className="text-xs text-slate-500 leading-relaxed">
              {mode === "signup"
                ? "Votre profil personnel et votre historique cloud sont créés automatiquement dès la validation Google."
                : "Vous pouvez utiliser votre adresse Gmail personnelle ou votre compte Google Workspace d'entreprise."}
            </p>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-2.5 text-xs text-slate-600">
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-slate-500">Formats archivés</span>
              <span className="font-mono font-medium text-slate-900">.las · .xlsx · .csv</span>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-slate-500">Capacité par fichier</span>
              <span className="font-mono font-medium text-slate-900">Jusqu&apos;à ~25 Mo</span>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-slate-500">Accès aux données</span>
              <span className="font-medium text-slate-900">Strictement isolé par compte</span>
            </div>
          </div>
        </main>

        <footer className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>Authentification Google OAuth</span>
          <span aria-hidden="true">·</span>
          <span>Synchronisation cloud permanente</span>
        </footer>
      </div>

      {/* Right Showcase Column (Desktop Revolut-inspired Dark Slate Surface) */}
      <aside className="hidden lg:flex flex-col justify-between bg-slate-950 text-slate-100 px-12 py-12 xl:px-16 border-l border-slate-900">
        <div className="space-y-3 max-w-lg">
          <p className="text-xs font-medium text-blue-400">
            Contrôle qualité pétrophysique &amp; séries de production
          </p>
          <h2 className="font-display text-3xl xl:text-4xl font-bold tracking-tight text-white leading-tight text-balance">
            Auditez vos données puits en secondes, pas en heures.
          </h2>
          <p className="text-sm text-slate-400 leading-relaxed">
            Standardisez vos alias mnémoniques, purgez les sentinelles -999.25, préservez les shut-ins réels et retrouvez chaque analyse dans votre Matrice Multi-Puits.
          </p>
        </div>

        {/* Single-Elevation Product Preview Card */}
        <div className="my-auto py-8">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-6 max-w-xl">
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <p className="font-display text-sm font-semibold text-white">
                  HAWK #14 · Bakken Shale
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Import LAS &amp; Excel · Audit physique &amp; OLS
                </p>
              </div>
              <span className="font-mono tabular-nums text-xs font-semibold text-emerald-400">
                99.4% complet
              </span>
            </div>

            <div className="grid grid-cols-3 gap-4 border-b border-slate-800 pb-5">
              <div>
                <span className="text-xs text-slate-400">Courbes alignées</span>
                <p className="mt-1 font-mono tabular-nums text-lg font-semibold text-white">
                  14 / 14
                </p>
              </div>
              <div>
                <span className="text-xs text-slate-400">Anomalies tracées</span>
                <p className="mt-1 font-mono tabular-nums text-lg font-semibold text-white">
                  142
                </p>
              </div>
              <div>
                <span className="text-xs text-slate-400">Points imputés</span>
                <p className="mt-1 font-mono tabular-nums text-lg font-semibold text-blue-400">
                  38 pts
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>OIL (BOPD)</span>
                <span>BHP (PSI)</span>
                <span>GAMMA RAY (API)</span>
              </div>
              <svg
                viewBox="0 0 460 120"
                className="w-full h-28 rounded-xl bg-slate-950 border border-slate-800"
                aria-hidden="true"
              >
                <line x1="0" y1="30" x2="460" y2="30" stroke="#1E293B" strokeWidth="1" />
                <line x1="0" y1="60" x2="460" y2="60" stroke="#1E293B" strokeWidth="1" />
                <line x1="0" y1="90" x2="460" y2="90" stroke="#1E293B" strokeWidth="1" />
                <line x1="153" y1="0" x2="153" y2="120" stroke="#1E293B" strokeWidth="1" />
                <line x1="306" y1="0" x2="306" y2="120" stroke="#1E293B" strokeWidth="1" />
                <path
                  d="M12 24 C45 28, 70 42, 105 46 L130 92 L155 48 C195 50, 235 58, 285 65 C340 72, 395 78, 448 84"
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="2"
                />
                <path
                  d="M12 52 C55 54, 90 60, 128 32 L156 64 C205 68, 255 72, 310 76 C365 80, 410 83, 448 88"
                  fill="none"
                  stroke="#60A5FA"
                  strokeWidth="2"
                  strokeDasharray="4 3"
                />
                <path
                  d="M12 96 L48 76 L84 98 L120 72 L156 92 L192 80 L228 96 L264 68 L300 94 L336 74 L372 90 L408 70 L448 88"
                  fill="none"
                  stroke="#34D399"
                  strokeWidth="1.75"
                />
              </svg>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
          <span>Dictionnaire SPE &amp; LAS</span>
          <span aria-hidden="true">·</span>
          <span>Matrice Multi-Puits</span>
          <span aria-hidden="true">·</span>
          <span>Export Excel &amp; PDF d&apos;audit</span>
        </div>
      </aside>
    </div>
  );
}
