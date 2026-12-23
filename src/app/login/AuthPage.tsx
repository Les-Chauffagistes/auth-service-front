"use client";

import { Suspense, useEffect, useState } from "react";
import "./login.css";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import LightningQrCode from "../components/LightningQrCode";
import { getLNChallenge, getMe, getProviders, LinkedProviders } from "../api";
import { components } from "@chauffagistes/cmn";
import { config } from "@/lib/config";
import { isEmbedded } from "@/lib/oauth";

export type AuthMode = "login" | "register";

const LIGHTNING_SIGNUP_DISABLED_MESSAGE =
    "Les inscriptions via Lightning sont désactivées. Connectez-vous avec un compte existant ou utilisez un autre moyen de connexion.";

function DiscordIcon() {
    return (
        <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.947 2.418-2.157 2.418z" />
        </svg>
    );
}

function LightningIcon() {
    return (
        <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
        </svg>
    );
}

/** Replie/déplie son contenu avec une transition de hauteur (grid 0fr -> 1fr). */
function Collapse({ open, unmountWhenClosed = false, children }: Readonly<{
    open: boolean;
    /** Retire les enfants du DOM une fois replié (nécessaire pour les champs de formulaire : cf. autofill Safari). */
    unmountWhenClosed?: boolean;
    children: React.ReactNode;
}>) {
    const [mounted, setMounted] = useState(open);
    const [visible, setVisible] = useState(open);

    useEffect(() => {
        // setState uniquement dans des callbacks asynchrones (pas de rendu en cascade)
        if (open) {
            // laisse le navigateur peindre l'état replié avant d'ouvrir, pour que la transition joue
            const raf = requestAnimationFrame(() => {
                setMounted(true);
                setVisible(true);
            });
            return () => cancelAnimationFrame(raf);
        }
        const t = setTimeout(() => {
            setVisible(false);
            setMounted(false);
        }, 400);
        return () => clearTimeout(t);
    }, [open]);

    return (
        <div className={`collapse${open && visible ? " open" : ""}`} aria-hidden={!open} inert={!open}>
            <div className="collapse-inner">{(!unmountWhenClosed || open || mounted) && children}</div>
        </div>
    );
}

function AuthPageContent({ initialMode }: Readonly<{ initialMode: AuthMode }>) {
    // Le mode est un état local : les onglets changent l'URL via l'History API sans remonter la page,
    // ce qui permet d'animer la transition.
    const [mode, setMode] = useState<AuthMode>(initialMode);
    const isRegister = mode === "register";

    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [lnError, setLnError] = useState<string | null>(null);
    const [showLightning, setShowLightning] = useState(false);
    const [challenge, setChallenge] = useState<components["schemas"]["LNChallenge"] | null>(null);
    const [loading, setLoading] = useState(false);
    const [linkedProviders, setLinkedProviders] = useState<LinkedProviders | null>(null);
    const [currentUser, setCurrentUser] = useState<components["schemas"]["User"] | null | undefined>(undefined);

    const searchParams = useSearchParams();
    const redirect = searchParams.get("redirect") || config.BASE_URL;
    // Affichée dans une session d'authentification de l'app (demandé via ?display=embedded).
    const embedded = isEmbedded(searchParams);
    // Le flow "link" (ajout d'une méthode à un compte existant) n'a de sens que sur la page de connexion.
    const isLinkFlow = !isRegister && searchParams.get("flow") === "link";
    const linkUnavailable = isLinkFlow && currentUser === null;
    const discordDisabled = !!linkedProviders?.discord || linkUnavailable;
    const lightningDisabled = !!linkedProviders?.lightning || linkUnavailable;
    const credentialsDisabled = !!linkedProviders?.credentials || linkUnavailable;

    useEffect(() => {
        const onPopState = () => {
            setMode(window.location.pathname.startsWith("/register") ? "register" : "login");
        };
        window.addEventListener("popstate", onPopState);
        return () => window.removeEventListener("popstate", onPopState);
    }, []);

    useEffect(() => {
        // Lightning n'existe pas à l'inscription : on referme le QR code et on repart d'un état propre.
        if (isRegister) setShowLightning(false);
        setError(null);
        setLnError(null);
        setConfirmPassword("");
    }, [isRegister]);

    function switchMode(next: AuthMode) {
        if (next === mode) return;
        const query = searchParams.toString();
        window.history.pushState(null, "", `/${next}${query ? `?${query}` : ""}`);
        setMode(next);
    }

    useEffect(() => {
        if (!isLinkFlow) return;
        getMe().then(user => {
            setCurrentUser(user);
            if (user) getProviders().then(setLinkedProviders);
        });
    }, [isLinkFlow]);

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setError(null);

        if (isRegister && password !== confirmPassword) {
            setError("Les mots de passe ne correspondent pas.");
            return;
        }

        setLoading(true);
        try {
            // Côté backend, la même route gère connexion et inscription.
            const endpoint = isLinkFlow ? "/credentials/link" : "/login-or-register";
            const res = await fetch(`${config.AUTH_API_URL}${endpoint}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({ username, password }),
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                setError(data.error ?? "Erreur inconnue");
                return;
            }
            window.location.href = redirect!;
        } catch {
            setError("Erreur réseau");
        } finally {
            setLoading(false);
        }
    }

    function toggleLightning() {
        if (lightningDisabled) return;
        if (showLightning) {
            setShowLightning(false);
            return;
        }
        setLnError(null);
        getLNChallenge(isLinkFlow ? "link" : "login")
            .then(setChallenge)
            .catch(() => setLnError("Impossible de créer le challenge Lightning."));
        setShowLightning(true);
    }

    let title = "Bon retour parmi nous";
    if (isRegister) title = "Créer un compte";
    if (isLinkFlow) title = "Ajouter une méthode de connexion";

    let subtitle = <>Connectez-vous à votre compte <span>Chauffagistes</span></>;
    if (isRegister) subtitle = <>Rejoignez <span>Chauffagistes</span> en quelques secondes</>;
    if (isLinkFlow) subtitle = <>Liez une nouvelle méthode à votre compte</>;
    if (embedded && !isLinkFlow) {
        subtitle = isRegister
            ? <>Créez votre compte <span>Chauffagistes</span> pour continuer</>
            : <>Connectez-vous avec votre compte <span>Chauffagistes</span> pour continuer</>;
    }

    let submitLabel = isRegister ? "Créer mon compte" : "Se connecter";
    if (isLinkFlow) submitLabel = "Lier l'identifiant";
    if (loading) submitLabel = isRegister ? "Création..." : "Connexion...";

    return (
        <div className="login-container" data-display={embedded ? "embedded" : undefined}>
            <div className="login-header">
                <Image src="/brand-icon-dark.png" alt="Logo" width={50} height={50} quality={75} />
                <div key={mode} className="login-header-text">
                    <h1>{title}</h1>
                    <p>{subtitle}</p>
                </div>
                {linkUnavailable && (
                    <p className="credentials-error" role="alert">Vous devez être connecté pour lier une méthode.</p>
                )}
            </div>

            <div className="auth-card">
                {!isLinkFlow && (
                    <div className="auth-tabs" role="tablist" data-mode={mode}>
                        <span className="auth-tab-indicator" aria-hidden="true" />
                        <button
                            type="button"
                            role="tab"
                            aria-selected={!isRegister}
                            className={`auth-tab${isRegister ? "" : " active"}`}
                            onClick={() => switchMode("login")}
                        >
                            Connexion
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={isRegister}
                            className={`auth-tab${isRegister ? " active" : ""}`}
                            onClick={() => switchMode("register")}
                        >
                            Inscription
                        </button>
                    </div>
                )}

                <div className="auth-providers">
                    <button
                        type="button"
                        className="auth-provider"
                        disabled={discordDisabled}
                        onClick={() => {
                            const flowQuery = isLinkFlow ? "&flow=link" : "";
                            window.location.href = `${config.AUTH_API_URL}/discord/login?redirect=${redirect}${flowQuery}`;
                        }}
                    >
                        <DiscordIcon />
                        <span>
                            {linkedProviders?.discord
                                ? "Discord (déjà lié)"
                                : isRegister ? "S'inscrire avec Discord" : "Continuer avec Discord"}
                        </span>
                    </button>

                    {/* Les inscriptions Lightning sont désactivées : on ne propose Lightning qu'à la connexion. */}
                    <Collapse open={!isRegister}>
                        <div className="auth-lightning-block">
                            <button
                                type="button"
                                className={`auth-provider${showLightning ? " active" : ""}`}
                                disabled={lightningDisabled}
                                onClick={toggleLightning}
                                tabIndex={isRegister ? -1 : 0}
                            >
                                <LightningIcon />
                                <span>
                                    {linkedProviders?.lightning ? "Lightning (déjà lié)" : "Continuer avec Lightning"}
                                </span>
                            </button>

                            {showLightning && (
                                <div className="auth-lightning">
                                    <LightningQrCode
                                        challenge={challenge}
                                        onLogin={(payload) => {
                                            if (payload.status === "logged_in") {
                                                window.location.href = redirect!;
                                            }
                                        }}
                                        onSignupDisabled={() => setLnError(LIGHTNING_SIGNUP_DISABLED_MESSAGE)}
                                    />
                                    {lnError && <p className="credentials-error" role="alert">{lnError}</p>}
                                </div>
                            )}
                        </div>
                    </Collapse>
                </div>

                <div className="auth-separator"><span>ou avec un identifiant</span></div>

                <form className="credentials-form" onSubmit={handleSubmit} method="post" action={isRegister ? "/register" : "/login"}>
                    <label>
                        Nom d&apos;utilisateur
                        <input
                            key={`username-${mode}`}
                            type="text"
                            id="username"
                            name="username"
                            autoComplete="username"
                            enterKeyHint="next"
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            value={username}
                            onChange={e => setUsername(e.target.value)}
                            minLength={3}
                            maxLength={30}
                            aria-invalid={error ? true : undefined}
                            aria-describedby={error ? "auth-error" : undefined}
                            disabled={credentialsDisabled}
                            required
                        />
                    </label>
                    <label>
                        Mot de passe
                        <input
                            // key : on remonte le champ au changement de mode pour que Safari le reclasse
                            // (il ne réévalue pas autocomplete sur un élément déjà présent).
                            key={`password-${mode}`}
                            type="password"
                            id="password"
                            name="password"
                            enterKeyHint={isRegister ? "next" : "go"}
                            autoComplete={isRegister ? "new-password" : "current-password"}
                            // indice Safari pour le mot de passe fort généré
                            {...(isRegister ? { passwordrules: "minlength: 8; required: lower; required: upper; required: digit;" } : {})}
                            value={password}
                            onChange={e => setPassword(e.target.value)}
                            minLength={8}
                            aria-invalid={error ? true : undefined}
                            aria-describedby={[isRegister ? "password-hint" : null, error ? "auth-error" : null].filter(Boolean).join(" ") || undefined}
                            disabled={credentialsDisabled}
                            required
                        />
                    </label>
                    <Collapse open={isRegister} unmountWhenClosed>
                        <div className="auth-confirm">
                            <label>
                                Confirmer le mot de passe
                                <input
                                    type="password"
                                    id="confirm-password"
                                    enterKeyHint="go"
                                    name="confirm-password"
                                    autoComplete="new-password"
                                    value={confirmPassword}
                                    onChange={e => setConfirmPassword(e.target.value)}
                                    minLength={8}
                                    aria-invalid={error ? true : undefined}
                                    aria-describedby={error ? "auth-error" : undefined}
                                    required
                                />
                            </label>
                            <p id="password-hint" className="auth-hint">8 caractères minimum.</p>
                        </div>
                    </Collapse>
                    {error && <p id="auth-error" className="credentials-error" role="alert">{error}</p>}
                    <button type="submit" className="primary" disabled={loading || credentialsDisabled}>
                        {linkedProviders?.credentials
                            ? `Déjà lié (${linkedProviders.username ?? "identifiant"})`
                            : submitLabel}
                    </button>
                </form>

                {!isLinkFlow && (
                    <p className="auth-switch">
                        {isRegister ? "Vous avez déjà un compte ?" : "Pas encore de compte ?"}{" "}
                        <button type="button" onClick={() => switchMode(isRegister ? "login" : "register")}>
                            {isRegister ? "Se connecter" : "Créer un compte"}
                        </button>
                    </p>
                )}
            </div>
        </div>
    );
}

export default function AuthPage({ mode }: Readonly<{ mode: AuthMode }>) {
    return (
        <Suspense fallback={null}>
            <AuthPageContent initialMode={mode} />
        </Suspense>
    );
}
