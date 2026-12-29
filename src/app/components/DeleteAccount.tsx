"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import styles from "./DeleteAccount.module.css";
import LinkWithSearchParams from "./LinkWithSearchParams";
import { deleteAccount, type DeleteAccountResult } from "../api";

const CONFIRMATION_WORD = "SUPPRIMER";

type Failure = Exclude<DeleteAccountResult, "accepted">;

const ERROR_MESSAGES: Record<Failure, string> = {
    unauthorized: "Votre session a expiré. Reconnectez-vous pour recommencer la demande.",
    forbidden: "La demande a été refusée. Votre compte n'a pas été modifié.",
    unavailable: "La suppression de compte n'est pas encore disponible. Votre compte n'a pas été modifié, réessayez plus tard.",
    server: "Une erreur est survenue et la demande n'a pas pu être confirmée. Réessayez dans un instant.",
    network: "Impossible de joindre le serveur, la demande n'a pas pu être confirmée. Vérifiez votre connexion puis réessayez.",
};

export default function DeleteAccount({ onDeleted }: Readonly<{ onDeleted: () => void }>) {
    const [open, setOpen] = useState(false);
    const [word, setWord] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [failure, setFailure] = useState<Failure | null>(null);
    const opener = useRef<HTMLButtonElement>(null);
    const input = useRef<HTMLInputElement>(null);
    const wasOpen = useRef(false);
    const confirmed = word.trim().toUpperCase() === CONFIRMATION_WORD;

    // Le focus suit l'ouverture et la fermeture de la confirmation.
    useEffect(() => {
        if (open) input.current?.focus();
        else if (wasOpen.current) opener.current?.focus();
        wasOpen.current = open;
    }, [open]);

    const close = () => {
        if (submitting) return;
        setOpen(false);
        setWord("");
        setFailure(null);
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!confirmed || submitting) return;
        setSubmitting(true);
        setFailure(null);
        const result = await deleteAccount();
        if (result === "accepted") {
            onDeleted();
            return;
        }
        setSubmitting(false);
        setFailure(result);
    };

    const closeOnEscape = (event: KeyboardEvent) => {
        if (event.key === "Escape") close();
    };

    return (
        <section className={styles.zone} aria-labelledby="delete-account-title">
            <h2 id="delete-account-title">Zone de danger</h2>

            {!open && (
                <div className={styles.intro}>
                    <p className={styles.muted}>Supprimer définitivement votre compte Chauffagistes.</p>
                    <button ref={opener} type="button" className="danger" onClick={() => setOpen(true)}>
                        Supprimer mon compte
                    </button>
                </div>
            )}

            {open && (
                <form className={styles.form} onSubmit={submit} onKeyDown={closeOnEscape}>
                    <div id="delete-account-consequences" className={styles.consequences}>
                        <p>
                            <strong>La suppression est définitive et prend effet sur tous les services Chauffagistes.</strong>
                        </p>
                        <ul>
                            <li>Vos coins, vos paris et vos réglages sont perdus.</li>
                            <li>
                                Le travail miné et les gains non encore versés liés à un workername sur Heatboard sont
                                abandonnés.
                            </li>
                            <li>Les factures de la boutique sont conservées le temps imposé par la loi.</li>
                        </ul>
                    </div>

                    <label htmlFor="delete-account-word">
                        Saisissez <strong>{CONFIRMATION_WORD}</strong> pour confirmer
                    </label>
                    <input
                        ref={input}
                        id="delete-account-word"
                        type="text"
                        value={word}
                        onChange={event => setWord(event.target.value)}
                        readOnly={submitting}
                        autoComplete="off"
                        autoCapitalize="characters"
                        autoCorrect="off"
                        spellCheck={false}
                        aria-describedby="delete-account-consequences"
                    />

                    {failure && (
                        <p className={styles.error} role="alert">
                            {ERROR_MESSAGES[failure]}{" "}
                            {failure === "unauthorized" && (
                                <LinkWithSearchParams href="/login" className={styles.loginLink}>
                                    Se connecter
                                </LinkWithSearchParams>
                            )}
                        </p>
                    )}

                    <div className={styles.actions}>
                        <button type="button" className="secondary" disabled={submitting} onClick={close}>
                            Annuler
                        </button>
                        <button type="submit" className="danger" disabled={!confirmed || submitting}>
                            {submitting ? "Suppression…" : "Supprimer définitivement"}
                        </button>
                    </div>
                </form>
            )}
        </section>
    );
}

export function DeletionRequested() {
    const title = useRef<HTMLHeadingElement>(null);

    useEffect(() => {
        title.current?.focus();
    }, []);

    return (
        <section className={styles.done}>
            <h1 ref={title} tabIndex={-1}>Demande de suppression enregistrée</h1>
            <p>Vous êtes déconnecté.</p>
            <p className={styles.muted}>
                La suppression de votre compte est définitive. Son application à tous les services Chauffagistes
                n&apos;est pas immédiate.
            </p>
        </section>
    );
}
