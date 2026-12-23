"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import styles from "./consent.module.css";
import { logOut } from "../api";
import { oauthApi } from "@/lib/oauthClient";
import { createSingleFlight, isEmbedded, loginUrl, type ApiErrorKind, type ConsentInfo } from "@/lib/oauth";

type State =
    | { status: "loading" }
    | { status: "ready"; info: ConsentInfo }
    | { status: "error"; kind: ApiErrorKind; retry: "load" | "submit"; info?: ConsentInfo };

const ERROR_MESSAGES: Record<ApiErrorKind, string> = {
    unauthorized: "Votre session a expiré. Redirection vers la connexion…",
    wrong_user: "Vous êtes connecté avec un autre compte que celui qui a lancé cette demande.",
    invalid_request: "Cette demande a expiré, relancez la connexion depuis votre application.",
    not_found: "Cette demande est introuvable, relancez la connexion depuis votre application.",
    network: "Impossible de joindre le serveur. Vérifiez votre connexion puis réessayez.",
    server: "Une erreur est survenue. Réessayez dans un instant.",
};

function ConsentContent() {
    const searchParams = useSearchParams();
    const request = searchParams.get("request");
    const embedded = isEmbedded(searchParams);
    const [state, setState] = useState<State>({ status: "loading" });
    const [submitting, setSubmitting] = useState<"approve" | "deny" | null>(null);
    const singleFlight = useRef(createSingleFlight()).current;

    const goToLogin = useCallback(() => {
        window.location.href = loginUrl(window.location.href, { embedded });
    }, [embedded]);

    const load = useCallback(async () => {
        if (!request) {
            setState({ status: "error", kind: "invalid_request", retry: "load" });
            return;
        }
        setState({ status: "loading" });
        const res = await oauthApi.getConsent(request);
        if (res.ok) {
            setState({ status: "ready", info: res.data });
        } else if (res.kind === "unauthorized") {
            setState({ status: "error", kind: "unauthorized", retry: "load" });
            goToLogin();
        } else {
            setState({ status: "error", kind: res.kind, retry: "load" });
        }
    }, [request, goToLogin]);

    useEffect(() => {
        void load();
    }, [load]);

    // La décision vient toujours d'un clic ; singleFlight bloque les doubles clics
    // avant même que React n'ait re-rendu les boutons désactivés.
    const decide = (approve: boolean, info: ConsentInfo) => {
        if (!request) return;
        void singleFlight(async () => {
            setSubmitting(approve ? "approve" : "deny");
            const res = await oauthApi.postConsent(request, approve);
            if (res.ok && res.data?.redirect_to) {
                // On garde les boutons désactivés pendant la redirection.
                window.location.href = res.data.redirect_to;
                return;
            }
            setSubmitting(null);
            const kind = res.ok ? "server" : res.kind;
            if (kind === "unauthorized") goToLogin();
            setState({ status: "error", kind, retry: "submit", info });
        });
    };

    const changeAccount = async () => {
        try {
            await logOut();
        } finally {
            goToLogin();
        }
    };

    const info = state.status === "ready" ? state.info : state.status === "error" ? state.info : undefined;

    return (
        <div className={styles.container} data-display={embedded ? "embedded" : undefined}>
            <div className={styles.card}>
                <Image src="/brand-icon-dark.png" alt="Logo" width={50} height={50} quality={75} />

                {state.status === "loading" && <p className={styles.muted} role="status">Chargement de la demande…</p>}

                {state.status === "ready" && (
                    <>
                        <h1>{state.info.client_name} demande l&apos;accès à votre compte</h1>
                        <p className={styles.muted}>
                            Connecté en tant que <strong>{state.info.user.pseudo}</strong>
                        </p>
                        <ConsentBody info={state.info} />
                        <div className={styles.actions}>
                            <button
                                type="button"
                                className="primary"
                                disabled={submitting !== null}
                                onClick={() => decide(true, state.info)}
                            >
                                {submitting === "approve" ? "Autorisation…" : "Autoriser"}
                            </button>
                            <button
                                type="button"
                                className="secondary"
                                disabled={submitting !== null}
                                onClick={() => decide(false, state.info)}
                            >
                                {submitting === "deny" ? "Refus…" : "Refuser"}
                            </button>
                        </div>
                    </>
                )}

                {state.status === "error" && (
                    <>
                        {info && <h1>{info.client_name} demande l&apos;accès à votre compte</h1>}
                        <p className={styles.error} role="alert">{ERROR_MESSAGES[state.kind]}</p>
                        {state.kind === "wrong_user" && (
                            <button type="button" className="primary" onClick={changeAccount}>
                                Changer de compte
                            </button>
                        )}
                        {(state.kind === "network" || state.kind === "server") && (
                            <button
                                type="button"
                                className="primary"
                                onClick={() => (state.retry === "submit" && info ? setState({ status: "ready", info }) : void load())}
                            >
                                Réessayer
                            </button>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}

function ConsentBody({ info }: { info: ConsentInfo }) {
    return (
        <>
            <p className={styles.sectionTitle}>Cette application pourra :</p>
            <ul className={styles.scopes}>
                {info.scope_labels.map(label => <li key={label}>{label}</li>)}
            </ul>
            <p className={styles.muted}>
                Vous serez redirigé vers <strong>{info.redirect_host}</strong> sur cet appareil.
            </p>
        </>
    );
}

export default function ConsentPage() {
    return (
        <Suspense fallback={null}>
            <ConsentContent />
        </Suspense>
    );
}
